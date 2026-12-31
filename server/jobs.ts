// Jobs: a customer message, the drafts made for it, and the person's decision. Everything here is read from SQL.
import { isForAnother } from './ai/recorded.ts';
import { isOutside, isPaused, mustBeOpen } from './access.ts';
import type { User } from './auth.ts';
import { currentCompany } from './companyScope.ts';
import { currentFollow } from './follow.ts';
import { mayByMcp } from './capability/grants.ts';
import type { Context } from './context.ts';
import { batchOfJob, stoppedBy, type JobState } from './jobState.ts';
import { whyNotOpen } from './front.ts';
import { notReady } from './local/ready.ts';
import { can } from './permissions.ts';
import { departmentName, departmentOf, peopleOf } from './departments.ts';
import { nameOfUpload, putInJob, uploadFor } from './uploads.ts';
import { inTransaction } from './db.ts';
import { fill, type Filled } from './forms.ts';
import { maskPersonalInfo } from './pii.ts';
import { MADE_WORKFLOW } from './project.ts';
import { openRun } from './workflow.ts';
import { refuseWhenFull } from './quota.ts';
import { Refusal, newId, nowIso } from './util.ts';
import { getLive, getVersion, listVersions, VERSION_OF_JOB, type Form } from './versions.ts';
import { roundNeed } from './workflow.ts';

export const MAX_MESSAGE = 1500;

/** real jobs and trial jobs never meet in one list, one count or one address */
const isTrial = (context: Context): 0 | 1 => (context.trial ? 1 : 0);

/**
 * requestId: made by the page once for each message it sends. Pressing twice, or sending again after the network dropped,
 * brings the same id, and the job made the first time comes back instead of a second job.
 */
export function createJob(context: Context, user: User, body: { message?: unknown; input?: unknown; app?: unknown; requestId?: unknown }, pinnedVersion: string | null = null): { id: string; again: boolean } {
  const requestId = typeof body.requestId === 'string' ? body.requestId : null;
  if (requestId !== null && !/^[A-Za-z0-9-]{8,64}$/.test(requestId)) throw new Refusal('รหัสคำขอไม่ถูกรูปแบบ เปิดหน้าใหม่แล้วส่งอีกครั้ง');
  const app = context.project.made ? MADE_WORKFLOW : null; // a project made on the pages has one app, its own
  if (body.app !== undefined && body.app !== app) throw new Refusal('ไม่พบแอปนี้', 404);
  let filledIn: Filled | null = null;
  const filled = app ? null : oneMessage(body.message), form = app && !whyNotOpen(context.db, context.project) || pinnedVersion ? formOf(context, pinnedVersion) : null;
  const { text, count, input } = filled ?? (form ? asOne(filledIn = fill(form, body.input, (field, given) => nameOfUpload(context.db, { project: context.project.id, user: user.id, field }, given))) : { text: '', count: 0, input: null }), masked = { text, count };
  const earlier = requestId ? findByRequest(context, user, requestId, masked.text) : null;
  if (earlier) return { id: earlier, again: true };
  if (context.trial) mustBeOpen(context);
  const closed = context.trial ? null : whyNotOpen(context.db, context.project);
  if (closed) throw new Refusal(`งานนี้ยังไม่เปิดรับงานใหม่ (${closed}) ข้อความในช่องยังอยู่ ถามผู้ดูแลของคุณ`, 409);
  const version = getVersion(context.project.workflowDir, pinnedVersion ?? getLive(context.db, context.project.workflowDir).version);
  const cannot = context.project.hasWorkflow ? notReady(context, context.project, version.id) : null;
  if (cannot) throw new Refusal(`${cannot} สิ่งที่กรอกยังอยู่ ถามทีมที่ดูแลแอป`, 409); // said now, not after a job has waited in line
  refuseWhenFull(context, user, { project: context.project.id, need: roundNeed(context, context.project, version), ...(context.trial ? {} : { job: true }), ...(context.batch ? { batch: context.batch } : {}) }); // counted and kept with nothing in between, so two at once cannot both be the last one
  const id = newId('J');
  const at = nowIso(), files = Object.entries((filledIn as Filled | null)?.files ?? {});
  if (form?.fields.some((f) => f.drawn && !(filledIn as Filled | null)?.files[f.id])) throw new Refusal('แอปนี้วาดภาพในหน้าเว็บก่อนส่ง เปิดหน้าของแอปแล้วส่งจากที่นั่น', 409);
  for (const [field, given] of files) uploadFor(context.db, { project: context.project.id, user: user.id, field }, given); // theirs, for this field, and in no job yet
  try {
    inTransaction(context.db, () => {
      context.db.prepare(`INSERT INTO jobs (id, project, message, masked_count, state, created_by, created_at, updated_at, queued_at, request_id, trial, pinned_version, follow, input_json, app, door, key_id)
                        VALUES (?, ?, ?, ?, 'queued', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .run(id, context.project.id, masked.text, masked.count, user.id, at, at, at, requestId, isTrial(context), pinnedVersion, currentFollow(), input && JSON.stringify(input), app, context.door ?? 'web', context.keyId ?? null);
      for (const [, given] of files) putInJob(context.db, given, id);
    });
  } catch (error) {
    // the same id arrived twice at the same moment: the database lets only one in, and the other gets that one back
    const first = requestId ? findByRequest(context, user, requestId, masked.text) : null;
    if (first) return { id: first, again: true };
    throw error;
  }
  context.queue.kick();
  return { id, again: false };
}

/** a job that is one message: the reply workflow, and every version from before there were forms */
function oneMessage(asked: unknown): { text: string; count: number; input: null } {
  const message = typeof asked === 'string' ? asked.trim() : '';
  if (!message) throw new Refusal('ยังไม่มีข้อความลูกค้า วางข้อความก่อนกดส่ง');
  if ([...message].length > MAX_MESSAGE) throw new Refusal(`ข้อความยาวเกิน ${MAX_MESSAGE} ตัวอักษร ตัดให้สั้นลงก่อน`);
  return { ...maskPersonalInfo(message), input: null };
}
const asOne = ({ message, masked, input }: Filled) => ({ text: message, count: masked, input });
/** the form of the version that will do the work: the one in use, or the one that is tried */
export const formOf = (context: Context, pinned: string | null = null): Form | null => (context.project.made ? getVersion(context.project.workflowDir, pinned ?? getLive(context.db, context.project.workflowDir).version).form ?? null : null);

/** what the person is asked to look at; a round that ended at its last gate keeps it when this machine made something */
const doesOf = ({ db }: Context, id: string): string => { const run = db.prepare('SELECT kept FROM runs WHERE job_id = ? ORDER BY round DESC LIMIT 1').get(id) as { kept: string | null } | undefined; return run?.kept ? (JSON.parse(run.kept) as { does?: string }).does ?? '' : ''; };
/** does this job have something of this machine, or a list to answer (local/view.ts)? Then its page asks for that too */
const hasMachine = ({ db }: Context, id: string): boolean => db.prepare("SELECT 1 FROM job_tasks WHERE job_id = ? UNION ALL SELECT 1 FROM runs WHERE job_id = ? AND (kept LIKE '%\"list\":true%' OR kept LIKE '%\"machine\":true%') LIMIT 1").get(id, id) !== undefined;
/** the job made earlier with this id; the same id with other words is refused, so new words are never lost behind an old job */
function findByRequest(context: Context, user: User, requestId: string, message: string): string | null {
  const row = context.db.prepare('SELECT id, project, message, trial FROM jobs WHERE created_by = ? AND request_id = ?').get(user.id, requestId) as { id: string; project: string; message: string; trial: number } | undefined;
  if (row && (row.project !== context.project.id || row.trial !== isTrial(context))) throw new Refusal('รหัสคำขอนี้ใช้กับโปรเจกต์อื่นไปแล้ว เปิดหน้าใหม่แล้วส่งอีกครั้ง', 409);
  if (row && row.message !== message) throw new Refusal('ข้อความไม่ตรงกับที่ส่งครั้งก่อนด้วยรหัสเดียวกัน ข้อความในช่องยังอยู่ กดส่งอีกครั้งเพื่อส่งเป็นงานใหม่', 409);
  return row?.id ?? null;
}

export type JobRow = { id: string; project: string; message: string; masked_count: number; state: JobState; created_by: number; owner: string; created_at: string; updated_at: string; error: string | null; queued_at: string | null;
  risk: 'normal' | 'high' | null; risk_why: string | null; risk_by: 'code' | 'ai' | null; attempts: number; step_now: string | null; trial: 0 | 1; pinned_version: string | null; sent_by: number | null; sent_at: string | null; input_json: string | null; app: string | null; follow: string | null; told: string | null; waits_user: number | null; waits_dept: string | null; door: 'web' | 'mcp'; key_id: string | null; mark: string | null };

export const JOB_SELECT = `SELECT jobs.*, users.display_name AS owner FROM jobs JOIN users ON users.id = jobs.created_by`;

/** the jobs of this request's project; a user sees only their own, whatever the URL asks for */
export function listJobs(context: Context, user: User, onlyMine: boolean) {
  const mine = onlyMine || !can(user.role, 'job.readAll');
  const project = context.project.id;
  const rows = mine
    ? context.db.prepare(`${JOB_SELECT} WHERE jobs.project = ? AND jobs.trial = ? AND jobs.created_by = ? ORDER BY jobs.created_at DESC LIMIT 200`).all(project, isTrial(context), user.id)
    : context.db.prepare(`${JOB_SELECT} WHERE jobs.project = ? AND jobs.trial = ? ORDER BY jobs.created_at DESC LIMIT 200`).all(project, isTrial(context));
  return (rows as JobRow[]).map((row) => ({ ...publicJob(row, user), queuePosition: queuePosition(context, row), ...(context.config.latest ? { waitsFor: waitsForOf(context, context.project.company, row), forMe: row.state === 'waiting' && isTheirs(context, user, row) } : {}) }));
}

/** a job as it may leave the server; without `user`, as an engineer reads it (the trace, which only they reach) */
export function publicJob(row: JobRow, user?: User) {
  return { id: row.id, message: row.message, maskedCount: row.masked_count, state: row.state, owner: row.owner, ownerId: row.created_by, createdAt: row.created_at, updatedAt: row.updated_at, error: user ? errorFor(user, row) : row.error, ...(stoppedBy(row) ? { stoppedBy: stoppedBy(row) } : {}) };
}

/** an engineer reads the real error; a user a plain sentence that names no brand or model */
export function errorFor(user: User, row: JobRow): string | null {
  if (can(user.role, 'job.readAll')) return row.error;
  if (row.state === 'held' && row.told) return row.told; // it stopped by a rule of the workflow, not because something broke
  if (row.state === 'held') return 'งานนี้ทำต่อไม่ได้ตอนนี้ จึงพักไว้ ทีมสร้างได้รับเรื่องแล้ว จะกดลองใหม่ให้';
  if (row.state === 'queued' && row.attempts > 0) return `AI ไม่ตอบในเวลา กำลังลองใหม่ (ครั้งที่ ${row.attempts + 1} จาก 3)`;
  return null;
}

// one worker serves every company, but how much work another company has is not this person's to know:
// every queue number counts the jobs of their own company only. Trial jobs are not told to anyone but the person trying,
// and jobs of a paused project are not in line
const IN_LINE = "FROM jobs JOIN projects ON projects.id = jobs.project WHERE projects.company_id = ? AND (projects.status = 'active' OR jobs.state = 'running') AND NOT EXISTS (SELECT 1 FROM runs WHERE runs.job_id = jobs.id AND runs.state = 'running' AND runs.wait = 'client')"; // one that waits for the AI of a person keeps nobody waiting

export function queuePosition(context: Context, row: JobRow): number | null {
  if (row.state !== 'queued' || isPaused(context.db, row.project)) return null;
  const ahead = context.db.prepare(`SELECT COUNT(*) AS n ${IN_LINE} ${row.trial ? '' : 'AND jobs.trial = 0'} AND (jobs.state = 'running' OR (jobs.state = 'queued' AND jobs.queued_at < ?))`).get(currentCompany(), row.queued_at) as { n: number };
  return ahead.n + 1;
}

/** does this job wait for this person: named by the step it stands at, or one of the department it names. Nobody named: whoever sent it */
export const isTheirs = (context: Pick<Context, 'db'>, user: Pick<User, 'id'>, row: Pick<JobRow, 'created_by' | 'waits_user' | 'waits_dept'>): boolean =>
  (row.waits_user !== null ? row.waits_user === user.id : row.waits_dept !== null ? departmentOf(context, user.id) === row.waits_dept : row.created_by === user.id);
/** what somebody has decided they may still read */
const decidedBy = ({ db }: Pick<Context, 'db'>, user: User, row: JobRow): boolean => db.prepare('SELECT 1 FROM approvals WHERE job_id = ? AND decided_by = ?').get(row.id, user.id) !== undefined;
/** whom it waits for, by the name people know; null: whoever sent it */
export function waitsForOf(context: Pick<Context, 'db' | 'companies'>, company: string | null, row: Pick<JobRow, 'state' | 'waits_user' | 'waits_dept'>): string | null {
  if (row.state !== 'waiting') return null;
  if (row.waits_user !== null) return (context.db.prepare('SELECT display_name AS name FROM users WHERE id = ?').get(row.waits_user) as { name: string }).name;
  return row.waits_dept === null ? null : `แผนก${departmentName(context, company, row.waits_dept)}`;
}

/** the job, if this person may see it; 404 for someone else's job so its existence is not given away */
export function getJobFor(context: Context, user: User, id: string): JobRow {
  const row = context.db.prepare(`${JOB_SELECT} WHERE jobs.id = ?`).get(id) as JobRow | undefined;
  // a job of another project looks like it does not exist, even to someone who may see all jobs here
  const allowed = row && row.project === context.project.id && row.trial === isTrial(context) && (row.created_by === user.id || can(user.role, 'job.readAll') || isTheirs(context, user, row) || decidedBy(context, user, row));
  if (!allowed) throw new Refusal('ไม่พบงานนี้', 404);
  return row;
}

/** latest app only: the release a job is tied to, null until its first round has one. The person who sent it may know which release answered, not what is in it */
export const releaseOfJob = ({ config, db }: Pick<Context, 'config' | 'db'>, id: string): { release?: string | null } =>
  (config.latest ? { release: (db.prepare(`SELECT ${VERSION_OF_JOB} AS version FROM jobs WHERE id = ?`).get(id) as { version: string | null }).version } : {});

/**
 * How an AI's words or verdict came to be, for whoever reads them, the person who sent the job too: 'real' or 'recorded',
 * never which AI. null = no AI was asked. Sent in the latest app only.
 */
export const proofOf = (mode: string | null | undefined): 'real' | 'recorded' | 'stand-in' | 'client' | null => (!mode ? null : mode === 'recorded' || mode === 'stand-in' || mode === 'client' ? mode : 'real');

/** the same of a whole round: 'code' when no step of it asked an AI (tools, systems of the company and rules alone), so nobody reads that a stand-in wrote it */
export const proofOfRound = (db: Db, run: string, mode: string | null | undefined): ReturnType<typeof proofOf> | 'code' => (mode === 'client' || !db.prepare("SELECT 1 FROM steps WHERE run_id = ? AND kind = 'tool' LIMIT 1").get(run) || db.prepare('SELECT 1 FROM steps WHERE run_id = ? AND llm_mode IS NOT NULL LIMIT 1').get(run) ? proofOf(mode) : 'code');

/** who sorted the risk, and when an AI did, how: the round that asked it, as later rounds only keep the answer */
export function riskOf(context: Pick<Context, 'config' | 'db'>, row: JobRow) {
  if (!row.risk) return null;
  const said = { level: row.risk, why: row.risk_why, by: row.risk_by };
  if (!context.config.latest || row.risk_by !== 'ai') return said;
  const step = context.db.prepare(`SELECT steps.llm_mode AS mode FROM steps JOIN runs ON runs.id = steps.run_id WHERE runs.job_id = ? AND steps.kind = 'risk-sort' AND steps.llm_mode IS NOT NULL ORDER BY runs.round DESC LIMIT 1`).get(row.id) as { mode: string } | undefined;
  return { ...said, proof: proofOf(step?.mode) };
}

/**
 * One job as its page shows it while it waits: where it is in line, which step runs, the questions back,
 * the way it went and why, and what the person may do now. A user reads a plain sentence where an engineer reads the error.
 */
export function jobStatus(context: Context, user: User, id: string) {
  const row = getJobFor(context, user, id);
  const paused = isPaused(context.db, row.project); // read only until the admin opens the project again
  const mine = row.created_by === user.id && !paused, theirs = isTheirs(context, user, row) && !paused, waitsFor = waitsForOf(context, context.project.company, row), open = row.state === 'waiting' ? openRun(context.db, id) : undefined;
  const questions = context.db.prepare(`SELECT id, position, question, answer FROM job_questions WHERE job_id = ? AND run_id =
      (SELECT run_id FROM job_questions WHERE job_id = ? ORDER BY id DESC LIMIT 1) ORDER BY position`).all(id, id) as { id: number; position: number; question: string; answer: string | null }[];
  const approval = context.db.prepare(`SELECT approvals.run_id AS run, approvals.edited_text, approvals.ai_checked, runs.draft, runs.llm_mode AS mode, (SELECT detail FROM steps WHERE run_id = runs.id AND kind = 'llm-draft') AS made FROM approvals JOIN runs ON runs.id = approvals.run_id
      WHERE approvals.job_id = ? AND approvals.decision = 'approve' ORDER BY approvals.id DESC LIMIT 1`).get(id) as { run: string; edited_text: string | null; ai_checked: number; draft: string; mode: string; made: string | null } | undefined;
  // for those who build: also which version is in use now
  const versions = can(user.role, 'job.readAll') ? {
    runsOn: (context.db.prepare(`SELECT ${VERSION_OF_JOB} AS version FROM jobs WHERE id = ?`).get(id) as { version: string | null }).version,
    liveVersion: getLive(context.db, context.project.workflowDir).version || null,
    ...(context.config.latest ? { newestVersion: listVersions(context.project.workflowDir).at(-1)?.id ?? null } : {}),
  } : {};
  const sentBy = row.sent_by ? (context.db.prepare('SELECT display_name FROM users WHERE id = ?').get(row.sent_by) as { display_name: string }).display_name : null;
  return {
    ...publicJob(row, user), ...versions, ...releaseOfJob(context, id),
    paused,
    queuePosition: queuePosition(context, row),
    stepNow: row.state === 'running' ? row.step_now : null,
    risk: riskOf(context, row),
    attempts: row.attempts,
    questions: row.state === 'asking' || questions.some((q) => q.answer) ? questions : [],
    finalText: approval ? approval.edited_text ?? approval.draft : null,
    editedByPerson: Boolean(approval?.edited_text),
    ...(context.config.latest && approval ? { finalProof: proofOfRound(context.db, approval.run, approval.mode), ...(!approval.edited_text && isForAnother(approval.made) ? { finalForAnother: true } : {}) } : {}),
    sentBy, sentAt: row.sent_at,
    canDecide: row.state === 'waiting' && theirs,
    ...(context.config.latest ? { follow: row.follow, app: row.app, input: row.input_json ? inputView(context, id, row) : null, waitsFor, ...(row.state === 'waiting' && row.waits_user === null && row.waits_dept !== null ? { waitsPeople: peopleOf(context, context.project.company, row.waits_dept) } : {}), ...(isOutside(context.db, user, context.project) ? { reads: { app: context.project.name } } : {}), does: open || row.state === 'waiting' ? doesOf(context, id) : '', middle: Boolean(open), ...(mine && batchOfJob(context.db, id) ? { batch: batchOfJob(context.db, id) } : {}), machine: hasMachine(context, id), ...(row.door === 'mcp' ? { client: clientView(context, row) } : {}) } : {}), // middle: other steps come after this decision · reads: this person does not have the app, only this job of it
    canAnswer: row.state === 'asking' && mine,
    canSend: row.state === 'approved' && mine,
    canRetry: row.state === 'held' && !paused && can(user.role, 'job.retry'),
    ...(context.config.latest && row.state === 'held' && stoppedByRules(context.db, id) ? { byRules: true } : {}),
    ...(context.config.latest && mine && row.input_json ? { filled: filledAgain(context, id, row) } : {}),
  };
}

/** a job from the person's own AI: which program (as it says itself), and while it waits for that AI, since when and whether a key still opens the app */
export function clientView({ db }: Pick<Context, 'db'>, row: Pick<JobRow, 'id' | 'key_id' | 'project' | 'created_by' | 'step_now'>) {
  const last = db.prepare("SELECT client, client_version AS version FROM mcp_calls WHERE job_id = ? AND result = 'ok' ORDER BY id DESC LIMIT 1").get(row.id) as { client: string; version: string | null } | undefined;
  const wait = db.prepare("SELECT json_extract(kept, '$.client.open.since') AS since FROM runs WHERE job_id = ? AND state = 'running' AND wait = 'client'").get(row.id) as { since: string } | undefined;
  const key = db.prepare('SELECT 1 FROM mcp_keys WHERE id = ? AND revoked_at IS NULL AND expires_at > ?').get(row.key_id, nowIso());
  const sender = db.prepare('SELECT id, username, display_name AS displayName, role, company_id AS companyId FROM users WHERE id = ?').get(row.created_by) as User;
  return { step: row.step_now, doorOpen: mayByMcp(db, sender, row.project), name: last ? [last.client, last.version].filter(Boolean).join(' ') : null, waitsSince: wait?.since ?? null, keyWorks: key !== undefined };
}

/** the last round was stopped by a check of the workflow, or a tool that did not find what it must or found numbers that do not hold: the same version would stop the same words again, so its owner has to mend it */
const stoppedByRules = (db: Db, id: string): boolean => { const last = db.prepare('SELECT steps.kind, steps.ok, steps.failed, steps.path FROM steps JOIN runs ON runs.id = steps.run_id WHERE runs.job_id = ? ORDER BY runs.round DESC, steps.position DESC LIMIT 1').get(id) as { kind: string; ok: number | null; failed: number; path: string | null } | undefined; return Boolean(last) && (last!.kind === 'check' || (last!.kind === 'tool' && last!.path === 'stop')) && last!.ok === 0 && !last!.failed; };
/** what its sender may begin again with: the words and choices, by field; a file has to be given anew */
function filledAgain(context: Context, id: string, row: JobRow): Record<string, string> {
  try { const { version } = context.db.prepare(`SELECT ${VERSION_OF_JOB} AS version FROM jobs WHERE id = ?`).get(id) as { version: string | null }, form = formOf(context, version), had = JSON.parse(row.input_json as string) as Record<string, string>; return Object.fromEntries((form?.fields ?? []).filter((f) => f.kind !== 'file' && had[f.id]).map((f) => [f.id, had[f.id]])); } catch { return {}; }
}

/** what was filled in, with the names the form had in the version that read it: [[name, value]] */
function inputView(context: Context, id: string, row: JobRow): [string, string][] {
  const { version } = context.db.prepare(`SELECT ${VERSION_OF_JOB} AS version FROM jobs WHERE id = ?`).get(id) as { version: string | null };
  let form: Form | null = null;
  try { form = formOf(context, version); } catch { /* its file is gone: the ids stand for the names */ }
  const drawn = new Set((form?.fields ?? []).filter((f) => f.drawn).map((f) => f.id)); // the page drew these: nobody sent them, and they stand as the result
  return Object.entries(JSON.parse(row.input_json as string) as Record<string, string>).filter(([key]) => !drawn.has(key)).map(([key, value]) => { const f = form?.fields.find((x) => x.id === key); return [f?.name ?? key, f?.options?.find(([v]) => v === value)?.[1] ?? value]; });
}
