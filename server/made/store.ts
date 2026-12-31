// The made tools of a company in SQL (migration 075). Every query names the company: a tool of another company does not exist here, not even as a refusal of its own.
import crypto from 'node:crypto';
import type { Db } from '../db.ts';
import { newId, nowIso } from '../util.ts';
import type { Value } from './run.ts';
import { printOf, testsPrint, type Proposal, type State, type Test, type ToolSpec } from './spec.ts';

export type ToolRow = { company: string; id: string; project: string; requirement: string; createdBy: number | null; createdAt: string; offAt: string | null; offWhy: string | null };
export type VersionRow = { tool: string; version: number; print: string; spec: Proposal; tests: Test[]; testsPrint: string; state: State; simulated: boolean; why: string | null; madeBy: 'proposal' | 'builder' | 'person'; repairs: number; at: string; registeredAt: string | null; registeredBy: number | null };
export type ResultRow = { test: string; passed: boolean; got: string; ms: number; at: string };

const TOOL = 'SELECT company_id AS company, id, project_id AS project, requirement, created_by AS createdBy, created_at AS createdAt, off_at AS offAt, off_why AS offWhy FROM made_tools';
const VERSION = 'SELECT tool, version, print, spec, tests, tests_print AS testsPrint, state, simulated, why, made_by AS madeBy, repairs, at, registered_at AS registeredAt, registered_by AS registeredBy FROM made_versions';
/** JSON as it was kept; what cannot be read is nothing, never a crash of the page */
const json = <T>(x: unknown, or: T): T => { try { const v = JSON.parse(String(x)); return v ?? or; } catch { return or; } };
const asVersion = (r: Record<string, unknown> | undefined): VersionRow | null => (r ? { ...(r as unknown as VersionRow), spec: json(r.spec, {} as Proposal), tests: json<Test[]>(r.tests, []).filter((t) => t && typeof t === 'object'), simulated: Boolean(r.simulated) } : null);

export const toolOf = (db: Db, company: string, id: string): ToolRow | null => (db.prepare(`${TOOL} WHERE company_id = ? AND id = ?`).get(company, id) as ToolRow | undefined) ?? null;
export const toolsOf = (db: Db, company: string): ToolRow[] => db.prepare(`${TOOL} WHERE company_id = ? ORDER BY created_at, id`).all(company) as ToolRow[];
export const versionOf = (db: Db, company: string, tool: string, version: number): VersionRow | null => asVersion(db.prepare(`${VERSION} WHERE company_id = ? AND tool = ? AND version = ?`).get(company, tool, version) as Record<string, unknown> | undefined);
export const versionsOf = (db: Db, company: string, tool: string): VersionRow[] => (db.prepare(`${VERSION} WHERE company_id = ? AND tool = ? ORDER BY version`).all(company, tool) as Record<string, unknown>[]).map((r) => asVersion(r)!);
export const newestOf = (db: Db, company: string, tool: string): VersionRow | null => asVersion(db.prepare(`${VERSION} WHERE company_id = ? AND tool = ? ORDER BY version DESC LIMIT 1`).get(company, tool) as Record<string, unknown> | undefined);

export function addTool(db: Db, company: string, project: string, by: number, proposal: Proposal, requirement: string): void {
  const at = nowIso(), { tests, ...spec } = proposal;
  db.prepare('INSERT INTO made_tools (company_id, id, project_id, requirement, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?)').run(company, proposal.id, project, requirement, by, at);
  db.prepare("INSERT INTO made_versions (company_id, tool, version, print, spec, tests, tests_print, state, made_by, at) VALUES (?, ?, 1, ?, ?, ?, ?, 'proposed', 'proposal', ?)")
    .run(company, proposal.id, printOf(proposal), JSON.stringify({ ...spec, version: 1 }), JSON.stringify(tests ?? []), testsPrint(tests ?? []), at);
}
/** a new version after a registered one: n+1, of the spec given, in state built */
export function addVersion(db: Db, company: string, tool: string, spec: ToolSpec, madeBy: VersionRow['madeBy'], simulated: boolean): number {
  const n = (newestOf(db, company, tool)?.version ?? 0) + 1, { tests, ...rest } = { ...spec, version: n };
  db.prepare("INSERT INTO made_versions (company_id, tool, version, print, spec, tests, tests_print, state, simulated, made_by, at) VALUES (?, ?, ?, ?, ?, ?, ?, 'built', ?, ?, ?)")
    .run(company, tool, n, printOf(rest as ToolSpec), JSON.stringify(rest), JSON.stringify(tests), testsPrint(tests), simulated ? 1 : 0, madeBy, nowIso());
  return n;
}
/** the code and tests of a version that is not registered (a repair, a person's edit before registration): a new print, and nothing of the old one stands */
export function rewrite(db: Db, company: string, tool: string, version: number, spec: ToolSpec, patch: { madeBy?: VersionRow['madeBy']; simulated?: boolean; repairs?: number } = {}): string {
  const { tests, ...rest } = { ...spec, version }, print = printOf(rest as ToolSpec);
  db.prepare('UPDATE made_versions SET print = ?, spec = ?, tests = ?, tests_print = ?, made_by = COALESCE(?, made_by), simulated = COALESCE(?, simulated), repairs = COALESCE(?, repairs), at = ? WHERE company_id = ? AND tool = ? AND version = ? AND registered_at IS NULL')
    .run(print, JSON.stringify(rest), JSON.stringify(tests), testsPrint(tests), patch.madeBy ?? null, patch.simulated === undefined ? null : patch.simulated ? 1 : 0, patch.repairs ?? null, nowIso(), company, tool, version);
  return print;
}
export function setState(db: Db, company: string, tool: string, version: number, state: State, why: string | null = null): void {
  db.prepare('UPDATE made_versions SET state = ?, why = ? WHERE company_id = ? AND tool = ? AND version = ?').run(state, why, company, tool, version);
}
export function markRegistered(db: Db, company: string, tool: string, version: number, by: number): void {
  db.prepare("UPDATE made_versions SET state = 'registered', why = NULL, registered_at = ?, registered_by = ? WHERE company_id = ? AND tool = ? AND version = ? AND registered_at IS NULL").run(nowIso(), by, company, tool, version);
}
export function switchOff(db: Db, company: string, tool: string, why: string): void {
  db.prepare('UPDATE made_tools SET off_at = ?, off_why = ? WHERE company_id = ? AND id = ?').run(nowIso(), why, company, tool);
}

// ---------- presses ----------

export type Press = 'build' | 'register' | 'off' | 'code' | 'repair';
export function addApproval(db: Db, company: string, tool: string, version: number, print: string, press: Press, by: number, words: string | null = null): void {
  db.prepare('INSERT INTO made_approvals (company_id, tool, version, print, press, by_user, at, words) VALUES (?, ?, ?, ?, ?, ?, ?, ?)').run(company, tool, version, print, press, by, nowIso(), words);
}
export const approvalsOf = (db: Db, company: string, tool: string): { version: number; print: string; press: Press; by: string; at: string; words: string | null }[] =>
  db.prepare('SELECT a.version, a.print, a.press, COALESCE(users.display_name, \'\') AS by, a.at, a.words FROM made_approvals a LEFT JOIN users ON users.id = a.by_user WHERE a.company_id = ? AND a.tool = ? ORDER BY a.id').all(company, tool) as never;

// ---------- results and runs ----------

export function keepResult(db: Db, company: string, v: Pick<VersionRow, 'tool' | 'version' | 'print' | 'testsPrint'>, test: string, passed: boolean, got: string, ms: number): void {
  db.prepare('INSERT OR REPLACE INTO made_results (company_id, tool, version, print, tests_print, test, passed, got, ms, at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)').run(company, v.tool, v.version, v.print, v.testsPrint, test, passed ? 1 : 0, got.slice(0, 4000), ms, nowIso());
}
/** what each test of exactly this print and these tests got; a test that did not run this way is not there */
export const resultsOf = (db: Db, company: string, v: Pick<VersionRow, 'tool' | 'version' | 'print' | 'testsPrint'>): ResultRow[] =>
  (db.prepare('SELECT test, passed, got, ms, at FROM made_results WHERE company_id = ? AND tool = ? AND version = ? AND print = ? AND tests_print = ?').all(company, v.tool, v.version, v.print, v.testsPrint) as Record<string, unknown>[]).map((r) => ({ ...(r as unknown as ResultRow), passed: Boolean(r.passed) }));
/** passed: every test of this print and these tests ran and passed */
export function allPassed(db: Db, company: string, v: VersionRow): { passed: number; of: number; all: boolean } {
  const results = resultsOf(db, company, v), passed = v.tests.filter((t) => results.find((r) => r.test === t.id)?.passed).length;
  return { passed, of: v.tests.length, all: v.tests.length > 0 && passed === v.tests.length };
}

const hash = (x: unknown): string => crypto.createHash('sha256').update(typeof x === 'string' ? x : JSON.stringify(x ?? null)).digest('hex');
export type RunRow = { company: string; tool: string; version: number; print: string; project: string | null; sort: 'job' | 'try' | 'test'; job: string | null; test: string | null; inputs: Record<string, unknown>; fileShas: Record<string, string>; outputs: Record<string, Value>; files: Record<string, { name: string; bytes: number; sha256: string }>; ms: number; ended: string; error: string | null };
export function keepRun(db: Db, r: RunRow): string {
  const id = newId('MR'), inputs = { ...Object.fromEntries(Object.entries(r.inputs).map(([k, v]) => [k, hash(v)])), ...r.fileShas };
  db.prepare('INSERT INTO made_runs (id, company_id, tool, version, print, project_id, sort, job_id, test, inputs, outputs, ms, ended, error, at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
    .run(id, r.company, r.tool, r.version, r.print, r.project, r.sort, r.job, r.test, JSON.stringify(inputs), JSON.stringify({ ...r.outputs, ...Object.fromEntries(Object.entries(r.files).map(([k, f]) => [k, { name: f.name, bytes: f.bytes, sha256: f.sha256 }])) }), r.ms, r.ended, r.error, nowIso());
  return id;
}
export const runsOf = (db: Db, company: string, tool: string, most = 50): { id: string; version: number; sort: string; job: string | null; test: string | null; ms: number; ended: string; error: string | null; at: string }[] =>
  db.prepare('SELECT id, version, sort, job_id AS job, test, ms, ended, error, at FROM made_runs WHERE company_id = ? AND tool = ? ORDER BY at DESC LIMIT ?').all(company, tool, most) as never;
