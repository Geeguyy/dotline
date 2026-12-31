// The limits a company's admin sets: for the whole company, one project or one person, per day and per month.
// A full limit stops only new work (a job, a trial, a try, a test run, a Brain question). A job already sent goes on to its end, and
// a round sent back is the same job, so neither is ever cut; what they use still counts (usage.ts).
// What is accepted and not done yet is held against the AI limits: a job in line has used nothing so far, but it will. New work comes
// in only while the open work leaves room, so a limit is passed by one job at most (and by rounds sent back, and tries again when the AI does not answer).
// A test run makes many calls, so it starts only when the calls left are enough for all of them.
import { record } from './audit.ts';
import type { User } from './auth.ts';
import { currentCompany } from './companyScope.ts';
import type { AppContext } from './context.ts';
import type { Db } from './db.ts';
import { companyName } from './front.ts';
import { personOf } from './people.ts';
import { ROLE_NAMES, type Role } from './permissions.ts';
import { nowIso, Refusal } from './util.ts';
import { largestCall, openJobs, usedOf, type Per, type Scope, type Used } from './usage.ts';
import { getLive, getVersion } from './versions.ts';
import { roundNeed, type Need } from './workflow.ts';

type Measure = 'jobs' | 'calls' | 'tokens' | 'apiUsd';
export type Limit = Record<Measure, number | null>;
type QuotaRow = Limit & { scope: Scope; scopeId: string; per: Per; warnAt: number };
const MEASURES: Measure[] = ['jobs', 'calls', 'tokens', 'apiUsd'];
const NAMES: Record<Measure, string> = { jobs: 'งาน', calls: 'เรียก AI', tokens: 'token', apiUsd: 'เงิน API' };
const NOW: Record<Per, string> = { day: 'วันนี้', month: 'เดือนนี้' };
const NEXT: Record<Per, string> = { day: 'พรุ่งนี้', month: 'เดือนหน้า' };

const SELECT = 'SELECT scope, scope_id AS scopeId, per, max_jobs AS jobs, max_ai_calls AS calls, max_tokens AS tokens, max_api_usd AS apiUsd, warn_at AS warnAt FROM quotas WHERE company_id = ?';
const quotaOf = (db: Db, scope: Scope, id: string, per: Per) => db.prepare(`${SELECT} AND scope = ? AND scope_id = ? AND per = ?`).get(currentCompany(), scope, id, per) as QuotaRow | undefined;

/** what a person reads when a limit is full: whose limit, and when they can send again. No model, no money */
function fullWords(scope: Scope, per: Per, measure: Measure, most: number): string {
  const again = `ส่งได้อีก${NEXT[per]} หรือแจ้งผู้ดูแลของคุณ`;
  if (measure !== 'jobs') return `${NOW[per]}ใช้ AI ครบจำนวนที่${scope === 'user' ? 'ตั้งไว้ให้คุณ' : scope === 'project' ? 'ตั้งไว้ให้โปรเจกต์นี้' : 'บริษัทตั้งไว้'}แล้ว งานที่ส่งไว้ยังทำต่อจนเสร็จ ${again}`;
  if (scope === 'company') return `${NOW[per]}ส่งงานครบจำนวนที่บริษัทตั้งไว้แล้ว (${most} งาน) ${again}`;
  return `${NOW[per]}${scope === 'user' ? 'คุณส่งงานครบจำนวนที่ตั้งไว้ให้คุณแล้ว' : 'งานของโปรเจกต์นี้ครบจำนวนที่ตั้งไว้แล้ว'} (${most} งาน) ${again}`;
}

/** the limit is not used up, but what is left is held for work that was accepted before */
const busyWords = (per: Per): string => `โควตา AI ${NOW[per]}ที่เหลือกันไว้ให้งานที่กำลังทำอยู่แล้ว ลองส่งอีกครั้งเมื่องานก่อนหน้าเสร็จ หรือแจ้งผู้ดูแลของคุณ`;

/** tries, test runs and Brain questions being answered now; they are no jobs, so only this memory knows they are open */
type Open = { company: string; project: string | null; user: string; need: Need };
const nowOpen = new WeakMap<Db, Set<Open>>();
const openOf = (db: Db): Set<Open> => nowOpen.get(db) ?? nowOpen.set(db, new Set()).get(db) as Set<Open>;

/** the AI calls that open work may still make */
function heldCalls(context: AppContext, scope: Scope, id: string): { calls: number; apiCalls: number } {
  const held = { calls: 0, apiCalls: 0 };
  const add = (need: Need, n = 1) => { held.calls += need.calls * n; if (need.api) held.apiCalls += need.calls * n; };
  for (const j of openJobs(context.db, scope, id)) {
    const project = context.projects().find((p) => p.id === j.project);
    const version = project && (j.version ?? getLive(context.db, project.workflowDir).version);
    if (!project || !version) continue;
    let need: Need = { calls: 1, api: context.llm.route.way === 'api' }; // its version's file cannot be read: that is for the job to say when its turn comes, not for new work
    try { need = roundNeed(context, project, getVersion(project.workflowDir, version)); } catch { /* one call, as above */ }
    add(need, j.n);
  }
  for (const o of openOf(context.db)) if (o[scope] === id) add(o.need);
  return held;
}

/** rows of a batch that were accepted and have no job yet (batch.ts): each will be a job of the day, and make the calls of one. but: the batch that asks, whose own rows do not stand in its way */
function waitingRows(context: AppContext, scope: Scope, id: string, but: string | null): { rows: number; calls: number; apiCalls: number } {
  const where = { company: 'projects.company_id = ?', project: 'projects.id = ?', user: 'batches.user_id = CAST(? AS INTEGER)' }[scope], out = { rows: 0, calls: 0, apiCalls: 0 };
  for (const r of context.db.prepare(`SELECT batches.project, batch_rows.release, COUNT(*) AS n, COUNT(CASE WHEN batch_rows.job_id IS NULL THEN 1 END) AS fresh FROM batch_rows JOIN batches ON batches.id = batch_rows.batch_id JOIN projects ON projects.id = batches.project
      WHERE batch_rows.state = 'wait' AND batches.state = 'running' AND projects.status = 'active' AND ${where} AND batches.id <> ? GROUP BY 1, 2`).all(id, but ?? '') as { project: string; release: string; n: number; fresh: number }[]) {
    const project = context.projects().find((p) => p.id === r.project); let need: Need = { calls: 1, api: false };
    try { if (project) need = roundNeed(context, project, getVersion(project.workflowDir, r.release)); } catch { /* one call each, as for a job whose version cannot be read */ }
    out.rows += r.fresh; out.calls += need.calls * r.n; if (need.api) out.apiCalls += need.calls * r.n;
  }
  return out;
}

/** job: a job of the day, which the limit on jobs counts · whole: many calls at once (a test run), so it starts only when there is room for all of them · batch: the batch the job is a row of */
export type Work = { project: string | null; need: Need; job?: true; whole?: true; batch?: string };

/** a test run needs more calls than are left: how many, and what to do. A limit smaller than one test run is not helped by waiting */
const shortWords = (per: Per, need: number, left: number, most: number): string => `ทดสอบครั้งนี้ต้องเรียก AI ${need} ครั้ง แต่โควตา${NOW[per]}เหลือ ${left} ครั้ง จึงยังไม่เริ่ม ${need > most ? 'แจ้งผู้ดูแลของคุณให้เพิ่มโควตา' : `ลองอีกครั้ง${NEXT[per]} หรือแจ้งผู้ดูแลของคุณ`}`;

/** before new work: refused (429) when a limit of the company, the project or the person is full, or when open work holds the rest of it */
export function refuseWhenFull(context: AppContext, user: User, work: Work): void {
  const scopes: [Scope, string][] = [['company', currentCompany()], ...(work.project ? [['project', work.project] as [Scope, string]] : []), ['user', String(user.id)]];
  for (const per of ['day', 'month'] as const) for (const [scope, id] of scopes) {
    const limit = quotaOf(context.db, scope, id, per);
    if (!limit) continue;
    const measures = MEASURES.filter((m) => limit[m] !== null && (m === 'jobs' ? work.job : work.need.calls > 0));
    const used = usedOf(context.db, scope, id, per);
    const full = measures.find((m) => used[m] >= (limit[m] as number));
    if (full) throw new Refusal(fullWords(scope, per, full, limit[full] as number), 429);
    const rows = waitingRows(context, scope, id, work.batch ?? null);
    if (work.job && limit.jobs !== null && used.jobs + rows.rows >= limit.jobs) throw new Refusal(`โควตางาน${NOW[per]}ที่เหลือกันไว้ให้งานชุดที่ส่งไว้แล้ว ลองส่งอีกครั้ง${NEXT[per]} หรือแจ้งผู้ดูแลของคุณ`, 429);
    if (!measures.some((m) => m !== 'jobs')) continue;
    const jobs = heldCalls(context, scope, id), held = { calls: jobs.calls + rows.calls, apiCalls: jobs.apiCalls + rows.apiCalls }, largest = largestCall(context.db, currentCompany());
    // with nothing to go by, one open call holds all that is left: one at a time until the first is done
    const hold = { jobs: 0, calls: held.calls, tokens: held.calls && held.calls * (largest.tokens ?? Infinity), apiUsd: held.apiCalls && held.apiCalls * (largest.apiUsd ?? Infinity) };
    if (measures.some((m) => used[m] + hold[m] >= (limit[m] as number))) throw new Refusal(busyWords(per), 429);
    if (!work.whole || limit.calls === null) continue;
    const left = limit.calls - used.calls - held.calls;
    if (work.need.calls > left) throw new Refusal(shortWords(per, work.need.calls, left, limit.calls), 429);
  }
}

/** work that is no job (a try, a test run, a Brain question): let in like a job, and held while it is being done */
export async function withinLimits<T>(context: AppContext, user: User, work: Work, run: () => Promise<T>): Promise<T> {
  refuseWhenFull(context, user, work);
  const open: Open = { company: currentCompany(), project: work.project, user: String(user.id), need: work.need };
  openOf(context.db).add(open);
  try { return await run(); } finally { openOf(context.db).delete(open); }
}

/** used against the limit: 'ok', 'near' from warn_at on, 'full' */
function stateOf(used: Used, limit: QuotaRow | undefined): 'ok' | 'near' | 'full' | null {
  if (!limit) return null;
  const shares = MEASURES.filter((m) => limit[m] !== null).map((m) => used[m] / (limit[m] as number));
  const most = Math.max(...shares);
  return most >= 1 ? 'full' : most >= limit.warnAt ? 'near' : 'ok';
}

export function usageRow(db: Db, scope: Scope, id: string, name: string, per: Per) {
  const limit = quotaOf(db, scope, id, per);
  const used = usedOf(db, scope, id, per);
  return { scope, id, name, used, limit: limit ? (Object.fromEntries(MEASURES.map((m) => [m, limit[m]])) as Limit) : null, state: stateOf(used, limit) };
}

/** the admin's page: the company, each project and each person, in the order of their names (not of how much they used) */
export function usagePage(context: AppContext, asked: unknown) {
  const { db } = context;
  const per: Per = asked === 'month' ? 'month' : 'day';
  const people = db.prepare('SELECT id, display_name AS name, role, active FROM users WHERE company_id = ? ORDER BY display_name').all(currentCompany()) as { id: number; name: string; role: Role; active: number }[];
  return {
    per,
    company: usageRow(db, 'company', currentCompany(), companyName(db, currentCompany()), per),
    projects: context.projects().filter((p) => p.hasWorkflow).map((p) => usageRow(db, 'project', p.id, p.name, per)),
    people: people.map((p) => ({ ...usageRow(db, 'user', String(p.id), p.name, per), roleName: ROLE_NAMES[p.role], active: p.active === 1 })).filter((p) => p.active || p.used.jobs || p.used.calls),
  };
}

/** whose limit: the name people read, and the id it is kept under (the real one: "07" and "7" are the same person) */
const whose = (context: AppContext, scope: Scope, id: string): { id: string; name: string } => {
  if (scope === 'company') return { id: currentCompany(), name: 'ทั้งบริษัท' };
  if (scope === 'user') { const person = personOf(context.db, id); return { id: String(person.id), name: person.display_name }; }
  const project = context.projects().find((p) => p.id === id);
  if (!project) throw new Refusal('ไม่พบโปรเจกต์นี้ในบริษัทของคุณ', 404);
  return { id: project.id, name: project.name };
};

/** an empty box is "no limit"; anything else must be a number above zero */
function limitFrom(value: unknown, measure: Measure): number | null {
  if (value === undefined || value === null || String(value).trim() === '') return null;
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0 || n > 1e12 || (measure !== 'apiUsd' && !Number.isInteger(n))) throw new Refusal(`เพดานของ "${NAMES[measure]}" ต้องเป็นตัวเลขมากกว่า 0 หรือเว้นว่างถ้าไม่จำกัด`);
  return n;
}

export function saveQuota(context: AppContext, admin: User, body: Record<string, unknown>) {
  const scope = body.scope as Scope, per = body.per as Per;
  if (!['company', 'project', 'user'].includes(scope) || !['day', 'month'].includes(per)) throw new Refusal('เลือกว่าตั้งโควตาของใคร ต่อวันหรือต่อเดือน');
  const { id, name } = whose(context, scope, String(body.id ?? '')); // of this company, or "not found"
  const limit = Object.fromEntries(MEASURES.map((m) => [m, limitFrom(body[m], m)])) as Limit;
  if (MEASURES.every((m) => limit[m] === null)) context.db.prepare('DELETE FROM quotas WHERE scope = ? AND scope_id = ? AND per = ?').run(scope, id, per);
  else {
    context.db.prepare(`INSERT INTO quotas (company_id, scope, scope_id, per, max_jobs, max_ai_calls, max_tokens, max_api_usd, set_by, set_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(scope, scope_id, per) DO UPDATE SET max_jobs = excluded.max_jobs, max_ai_calls = excluded.max_ai_calls, max_tokens = excluded.max_tokens, max_api_usd = excluded.max_api_usd, set_by = excluded.set_by, set_at = excluded.set_at`)
      .run(currentCompany(), scope, id, per, limit.jobs, limit.calls, limit.tokens, limit.apiUsd, admin.id, nowIso());
  }
  record(context.db, admin, 'quota.set', `${scope}/${id}`, { name, per, ...limit });
  return usagePage(context, per);
}
