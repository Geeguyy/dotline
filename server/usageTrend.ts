// What the graphs of "การใช้งานและโควตา" read: the jobs sent and the AI calls made in each hour of today or each day of this month, by the
// company, narrowed to one project, one person or one way of paying, and the rows behind one bar. Counted from SQL when asked; no text of any job is here.
import { currentCompany } from './companyScope.ts';
import type { AppContext } from './context.ts';
import { personOf } from './people.ts';
import { usagePage } from './quota.ts';
import { CALLS, moneyOf, PEOPLE, since, type Money, type Per } from './usage.ts';
import { Refusal } from './util.ts';
import { valueByProject } from './value.ts';

const WAYS = { api: '%api', plan: '%-local', recorded: 'recorded' } as const; // as Money counts them
const KINDS: Record<string, string> = { try: 'ลองข้อความเดียว', test: 'รันชุดทดสอบ', brain: 'ถาม Brain' };
const MOST_ROWS = 100;
type Bucket = { at: string; jobs: number; calls: number; tokens: number; noTokens: number; usd: number; unknown: number }; // usd: paid on an API way · unknown: such calls without a price

/** GET /api/admin/usage: the page with its limits, or with view=trend the graphs, or with view=value what the work was worth so far */
export function usageView(context: AppContext, query: URLSearchParams) {
  if (query.get('view') === 'trend') return usageTrend(context, query);
  if (query.get('view') === 'value') return valueByProject(context);
  return usagePage(context, query.get('per'));
}

export function usageTrend(context: AppContext, query: URLSearchParams) {
  const { db } = context, company = currentCompany();
  const per: Per = query.get('per') === 'month' ? 'month' : 'day', part = per === 'day' ? '%H' : '%d', from = since(per);
  const projects = context.projects().filter((p) => p.hasWorkflow).map((p) => ({ id: p.id, name: p.name }));
  const people = db.prepare('SELECT id, display_name AS name FROM users WHERE company_id = ? ORDER BY display_name').all(company) as { id: number; name: string }[];

  // what the person chose to look at; a project or a person of another company is "not found"
  const project = query.get('project') || null, person = query.get('person') || null, way = (query.get('way') || null) as keyof typeof WAYS | null;
  if (project && !projects.some((p) => p.id === project)) throw new Refusal('ไม่พบโปรเจกต์นี้ในบริษัทของคุณ', 404);
  if (person) personOf(db, person);
  if (way && !Object.hasOwn(WAYS, way)) throw new Refusal('เลือกทางเรียก AI จาก API บัญชีสมาชิก หรือคำตอบที่อัดไว้');

  const calls = { where: `calls.person IN ${PEOPLE} AND at >= ?`, values: [company, from] as (string | number)[] };
  const jobs = { where: 'jobs.project IN (SELECT id FROM projects WHERE company_id = ?) AND jobs.trial = 0 AND jobs.created_at >= ?', values: [company, from] as (string | number)[] };
  const narrow = (inCalls: string, inJobs: string, value: string | number) => { calls.where += ` AND ${inCalls}`; calls.values.push(value); jobs.where += ` AND ${inJobs}`; jobs.values.push(value); };
  if (project) narrow('calls.project = ?', 'jobs.project = ?', project);
  if (person) narrow('calls.person = ?', 'jobs.created_by = ?', Number(person));
  if (way) narrow('calls.mode LIKE ?', 'EXISTS (SELECT 1 FROM runs JOIN steps ON steps.run_id = runs.id WHERE runs.job_id = jobs.id AND steps.llm_mode LIKE ?)', WAYS[way]);

  const byCalls = db.prepare(`SELECT strftime('${part}', at, 'localtime') AS at, COUNT(*) AS calls, SUM(tokens) AS tokens, COUNT(CASE WHEN tokens = 0 THEN 1 END) AS noTokens,
      COALESCE(SUM(CASE WHEN mode LIKE '%api' THEN cost ELSE 0 END), 0) AS usd, COUNT(CASE WHEN mode LIKE '%api' AND cost = 0 THEN 1 END) AS unknown FROM ${CALLS} WHERE ${calls.where} GROUP BY 1`).all(...calls.values) as Omit<Bucket, 'jobs'>[];
  const byJobs = db.prepare(`SELECT strftime('${part}', jobs.created_at, 'localtime') AS at, COUNT(*) AS jobs FROM jobs WHERE ${jobs.where} GROUP BY 1`).all(...jobs.values) as { at: string; jobs: number }[];
  const money = db.prepare(`SELECT ${moneyOf('mode', 'cost')} FROM ${CALLS} WHERE ${calls.where}`).get(...calls.values) as Money;

  // every hour or day up to now, the empty ones too: a gap in the work must be seen
  const now = new Date(), [first, last] = per === 'day' ? [0, now.getHours()] : [1, now.getDate()];
  const buckets: Bucket[] = Array.from({ length: last - first + 1 }, (_, i) => String(first + i).padStart(2, '0'))
    .map((at) => ({ calls: 0, tokens: 0, noTokens: 0, usd: 0, unknown: 0, ...byCalls.find((b) => b.at === at), jobs: byJobs.find((b) => b.at === at)?.jobs ?? 0, at }));

  const at = query.get('at');
  return { per, from, chosen: { project, person, way }, projects, people: people.map((p) => ({ id: String(p.id), name: p.name })), buckets, money, rows: at && /^\d\d$/.test(at) ? rowsOf(at) : null };

  /** what stands behind one bar: which jobs and calls, whose, and what they used. Not what anyone wrote */
  function rowsOf(bucket: string) {
    const names = new Map(people.map((p) => [p.id, p.name])), nameOf = (id: string | null) => context.projects().find((p) => p.id === id)?.name ?? null;
    const callRows = db.prepare(`SELECT job, kind, project, person, at, tokens, cost AS costUsd, mode AS llmMode, model, version FROM ${CALLS} WHERE ${calls.where} AND strftime('${part}', at, 'localtime') = ? ORDER BY at DESC LIMIT ${MOST_ROWS}`).all(...calls.values, bucket) as { job: string | null; kind: string | null; project: string | null; person: number }[];
    const jobRows = db.prepare(`SELECT jobs.id AS job, jobs.project, jobs.created_by AS person, jobs.created_by AS ownerId, jobs.created_at AS at, jobs.state FROM jobs WHERE ${jobs.where} AND strftime('${part}', jobs.created_at, 'localtime') = ? ORDER BY jobs.created_at DESC LIMIT ${MOST_ROWS}`).all(...jobs.values, bucket) as { job: string; project: string; person: number }[];
    const named = <T extends { project: string | null; person: number }>(r: T) => ({ ...r, projectName: nameOf(r.project), person: names.get(r.person) ?? '–' });
    return { at: bucket, most: MOST_ROWS, calls: callRows.map((r) => ({ ...named(r), kind: r.kind ? KINDS[r.kind] : 'งาน' })), jobs: jobRows.map(named) };
  }
}
