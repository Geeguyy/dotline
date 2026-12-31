// The trace of a run of one of the app's agents: what was sent, what came back, and what code did, step by step, while it goes (the seam of the three jobs of 28 Dec 2026).
// A run in a company keeps its words for its makers: the owner of the app reads versions, model, state, times and counts of it, never what was written (ownerRun).
import { AsyncLocalStorage } from 'node:async_hooks';
import type { Db } from '../db.ts';
import { newId, nowIso, Refusal } from '../util.ts';

export type Evidence = 'live' | 'recorded' | 'simulated' | 'code';
export type StepIn = { parent?: number | null; kind: 'agent' | 'tool' | 'check' | 'decision'; name: string; agent?: string | null; version?: number | null; model?: string | null; evidence: Evidence; state: 'running' | 'done' | 'failed' | 'refused' | 'skipped'; ms?: number; tokensIn?: number; tokensOut?: number; input?: string | null; output?: string | null; error?: string | null; tries?: number; by?: string | null };
/** add: a step, its number back · end: what it came to */
export type Trace = { add: (s: StepIn) => number; end: (seq: number, patch: Partial<StepIn>) => void };
/** started with pretend programs (config.pretendAi): whatever they answer is written down as simulated, never as a real AI */
const PRETEND = new WeakSet<Db>();
export const pretendPrograms = (db: Db): void => void PRETEND.add(db);
export const madeBy = <T extends Evidence | null | undefined>(db: Db, e: T): T => (e === 'live' && PRETEND.has(db) ? 'simulated' as T : e);
/** a run that is not kept: the steps are counted and dropped */
export const noTrace = (): Trace => { let n = 0; return { add: () => ++n, end: () => {} }; };

// ---------- kept: the table of migration 074 ----------

export type Place = 'playground' | 'studio' | 'measure';
export type Tests = { passed: number; of: number; cases: { name: string; expected: string; got: string; passed: boolean }[] | null };
/** a run that is kept as it goes. set: the number of the set in use, only when that set is what answered; team: the same number, only when a helper stood in the team. finish: how it ended; the counts are summed from its steps */
export type Opened = { id: string; trace: Trace; finish: (state: 'done' | 'failed' | 'stopped', error?: string) => void };
/** what was sent and what came back stand whole; past a size no question of the app reaches, the cut is said where it is */
const clip = (x: unknown, most = 400_000): string | null => { if (x === undefined || x === null) return null; const t = String(x); return t.length <= most ? t : `${t.slice(0, most)}\n[cut here by the app: ${most} of ${t.length} characters are kept]`; };

export function openRun(db: Db, r: { place: Place; company: string | null; project: string | null; by: number | null; agent: string; version: number; team: number | null; set: number | null; evidence: 'live' | 'recorded' | 'simulated'; kept?: unknown }): Opened {
  r = { ...r, evidence: madeBy(db, r.evidence) };
  const id = newId('R');
  db.prepare("INSERT INTO agent_runs (id, place, company_id, project_id, by_user, at, agent, version, team, set_version, evidence, state, usd_from, kept) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'running', ?, ?)")
    .run(id, r.place, r.company, r.project, r.by, nowIso(), r.agent, r.version, r.team, r.set, r.evidence, r.evidence === 'live' ? 'subscription' : 'none', r.kept === undefined ? null : JSON.stringify(r.kept));
  const press = pressNow.getStore(); if (press) press.run = id;
  return writer(db, id, 0, 0);
}
/** a run that ended goes on within the same press: more questions of it, each a step with its own tokens. Its end counts them all again */
export function goOn(db: Db, id: string): Opened {
  const r = db.prepare('SELECT ms, (SELECT COALESCE(MAX(seq), 0) FROM agent_run_steps WHERE run_id = agent_runs.id) AS seq FROM agent_runs WHERE id = ?').get(id) as { ms: number; seq: number };
  db.prepare("UPDATE agent_runs SET state = 'running' WHERE id = ?").run(id); const press = pressNow.getStore(); if (press) press.run = id;
  return writer(db, id, r.seq, r.ms);
}
function writer(db: Db, id: string, from: number, spent: number): Opened {
  const began = Date.now() - spent; let seq = from;
  const trace: Trace = {
    add(s) {
      seq += 1;
      db.prepare('INSERT INTO agent_run_steps (run_id, seq, parent, kind, name, agent, version, model, evidence, state, at, ms, tokens_in, tokens_out, input, output, error, tries, by_name) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
        .run(id, seq, s.parent ?? null, s.kind, clip(s.name, 300), s.agent ?? null, s.version ?? null, s.model ?? null, madeBy(db, s.evidence), s.state, nowIso(), s.ms ?? 0, s.tokensIn ?? 0, s.tokensOut ?? 0, clip(s.input), clip(s.output), clip(s.error, 4000), s.tries ?? 1, s.by ?? null);
      return seq;
    },
    end(n, p) {
      const cols: [string, unknown][] = [['state', p.state], ['model', p.model], ['evidence', madeBy(db, p.evidence)], ['ms', p.ms], ['tokens_in', p.tokensIn], ['tokens_out', p.tokensOut], ['output', p.output === undefined ? undefined : clip(p.output)], ['error', p.error === undefined ? undefined : clip(p.error, 4000)], ['tries', p.tries]];
      const set = cols.filter(([, v]) => v !== undefined);
      if (set.length) db.prepare(`UPDATE agent_run_steps SET ${set.map(([c]) => `${c} = ?`).join(', ')} WHERE run_id = ? AND seq = ?`).run(...set.map(([, v]) => v as never), id, n);
    },
  };
  return {
    id, trace,
    finish(state, error) {
      if (error) trace.add({ kind: 'check', name: 'จบไม่สำเร็จ', evidence: 'code', state: 'failed', error });
      const sum = db.prepare("SELECT COALESCE(SUM(tokens_in), 0) AS i, COALESCE(SUM(tokens_out), 0) AS o, (SELECT model FROM agent_run_steps WHERE run_id = ? AND kind = 'agent' AND model IS NOT NULL ORDER BY seq DESC LIMIT 1) AS model, (SELECT evidence FROM agent_run_steps WHERE run_id = ? AND kind = 'agent' AND state = 'done' ORDER BY seq DESC LIMIT 1) AS evidence FROM agent_run_steps WHERE run_id = ?").get(id, id, id) as { i: number; o: number; model: string | null; evidence: string | null };
      db.prepare("UPDATE agent_runs SET state = ?, ms = ?, tokens_in = ?, tokens_out = ?, model = ?, evidence = COALESCE(?, evidence), usd_from = CASE WHEN COALESCE(?, evidence) = 'live' THEN 'subscription' ELSE 'none' END WHERE id = ?")
        .run(state, Date.now() - began, sum.i, sum.o, sum.model, sum.evidence === 'code' ? null : sum.evidence, sum.evidence === 'code' ? null : sum.evidence, id);
    },
  };
}
/** one press of Engineering and the run it opened: what is really asked for it is written on the run from outside, since the harness that asks knows only what the agent version names (ai/operator.ts) */
const pressNow = new AsyncLocalStorage<{ run: string | null }>();
export const noted = <T>(work: () => Promise<T>): Promise<T> => pressNow.run({ run: null }, work);
/** the run this press opened, if it opened one */
export const runNow = (): string | null => pressNow.getStore()?.run ?? null;
export function asks(db: Db, who: { provider: string; model: string; effort: string }): void {
  const run = pressNow.getStore()?.run;
  if (!run) return;
  db.prepare('UPDATE agent_runs SET provider = ?, model = ?, effort = ? WHERE id = ?').run(who.provider, who.model, who.effort, run);
  db.prepare("UPDATE agent_run_steps SET model = ? WHERE run_id = ? AND seq = (SELECT MAX(seq) FROM agent_run_steps WHERE run_id = ? AND kind = 'agent' AND state = 'running')").run(who.model, run, run);
}
/** steps added to a run that ended: a press of a person, the cases run after it */
export function laterOn(db: Db, id: string): Trace {
  const next = () => Number((db.prepare('SELECT COALESCE(MAX(seq), 0) AS n FROM agent_run_steps WHERE run_id = ?').get(id) as { n: number }).n) + 1;
  return { add: (s) => { const seq = next(); db.prepare('INSERT INTO agent_run_steps (run_id, seq, parent, kind, name, agent, version, model, evidence, state, at, ms, tokens_in, tokens_out, input, output, error, tries, by_name) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)').run(id, seq, s.parent ?? null, s.kind, clip(s.name, 300), s.agent ?? null, s.version ?? null, s.model ?? null, madeBy(db, s.evidence), s.state, nowIso(), s.ms ?? 0, s.tokensIn ?? 0, s.tokensOut ?? 0, clip(s.input), clip(s.output), clip(s.error, 4000), s.tries ?? 1, s.by ?? null); return seq; }, end: () => {} };
}
/** did the press of this run say already why it ended (studio/report.ts) */
export const ended = (db: Db, id: string): boolean => Boolean(db.prepare("SELECT 1 FROM agent_run_steps WHERE run_id = ? AND kind = 'check' AND name = 'ended'").get(id));
export const setTests = (db: Db, id: string, tests: Tests): void => void db.prepare('UPDATE agent_runs SET tests = ? WHERE id = ?').run(JSON.stringify(tests), id);
export const keptOf = (db: Db, id: string): { company: string | null; project: string | null; by: number | null; kept: any } | null => { const r = db.prepare('SELECT company_id, project_id, by_user, kept FROM agent_runs WHERE id = ?').get(id) as { company_id: string | null; project_id: string | null; by_user: number | null; kept: string | null } | undefined; return r ? { company: r.company_id, project: r.project_id, by: r.by_user, kept: r.kept ? JSON.parse(r.kept) : null } : null; };
export const keep = (db: Db, id: string, kept: unknown): void => void db.prepare('UPDATE agent_runs SET kept = ? WHERE id = ?').run(JSON.stringify(kept), id);

// ---------- read: the two addresses of the owner, and the maker's own ----------
type RunRow = { id: string; place: Place; company_id: string | null; company: string | null; at: string; agent: string; version: number; team: number | null; set_version: number | null; provider: string | null; model: string | null; effort: string | null; evidence: string; state: string; ms: number; tokens_in: number; tokens_out: number; usd: number | null; usd_from: string; tests: string | null };
type StepRow = { seq: number; parent: number | null; kind: string; name: string; agent: string | null; version: number | null; model: string | null; evidence: string; state: string; at: string; ms: number; tokens_in: number; tokens_out: number; input: string | null; output: string | null; error: string | null; tries: number; by_name: string | null };
const SELECT = 'SELECT agent_runs.*, companies.name AS company FROM agent_runs LEFT JOIN companies ON companies.id = agent_runs.company_id';
/** only the words of code reach a page here: what is not one of them is said as nothing */
const one = <T extends string>(x: string, of: T[]): T | null => (of.includes(x as T) ? x as T : null), EVIDENCE = ['live', 'recorded', 'simulated'];
const readTests = (x: string | null): Tests | null => { try { const t = x ? JSON.parse(x) : null; return t && typeof t === 'object' && Number.isInteger(t.passed) ? t as Tests : null; } catch { return null; } };
/** words: whoever reads may see what was written (the owner's own try, a maker's own project); else what a company wrote stays with it */
function runOf(r: RunRow, words: boolean) {
  const tests = readTests(r.tests);
  return { id: r.id, where: one(r.place, ['playground', 'studio', 'measure']), company: r.company_id ? r.company ?? r.company_id : null, at: r.at, agent: r.agent, version: r.version, team: r.team, set: r.set_version, provider: r.provider && one(r.provider, ['claude', 'codex']), model: r.model, effort: r.effort, evidence: one(r.evidence, EVIDENCE), state: r.state, ms: r.ms, tokensIn: r.tokens_in, tokensOut: r.tokens_out, usd: r.usd, usdFrom: one(r.usd_from, ['subscription', 'price-list', 'none']),
    tests: tests ? { passed: tests.passed, of: tests.of, cases: words ? tests.cases : null } : null };
}
const stepOf = (s: StepRow, words: boolean) => ({ seq: s.seq, parent: s.parent, kind: s.kind, name: words ? s.name : hiddenName(s), agent: s.agent, version: s.version, model: s.model, evidence: one(s.evidence, [...EVIDENCE, 'code']), state: s.state, at: s.at, ms: s.ms, tokensIn: s.tokens_in, tokensOut: s.tokens_out,
  input: words ? s.input : null, output: words ? s.output : null, error: words ? s.error : null, tries: s.tries, by: words ? s.by_name : null, hidden: words ? null : 'company' as const });
/** the name of a step of a company, for the owner: what kind of step, never the words a company wrote in it (a refused operation names its step) */
const DECISIONS = ['Apply', 'Discard', 'Undo', 'Retest'];
const hiddenName = (s: StepRow): string => (s.kind === 'agent' ? s.agent ?? 'agent' : s.kind === 'decision' ? DECISIONS.find((d) => s.name.startsWith(d)) ?? 'decision' : s.kind === 'check' ? (s.state === 'refused' ? 'refused' : 'check') : 'tool');

/** who answered, as code wrote it first in the trace (architect/runtime.ts writeIdentity), for whoever may open the run: only these fields, each in its own shape, and the agent and version the step itself names. Nothing else that stands in the step goes out, so no word of a company can */
const HASH = /^[0-9a-f]{64}$/, IDENTITY: Record<string, (x: any) => boolean> = { role: (x) => /^(?:slot:)?[a-z][a-z0-9-]{0,39}$/.test(x), print: (x) => /^[0-9a-f]{6,64}$/.test(x), package_sha256: (x) => HASH.test(x), contract: (x) => Number.isInteger(x) && x > 0, harness_digest: (x) => HASH.test(x), model: (x) => /^[a-z0-9][a-z0-9.:/-]{0,79}$/i.test(x), effort: (x) => ['low', 'medium', 'high', 'xhigh', 'max'].includes(x), evidence: (x) => EVIDENCE.includes(x) };
function readIdentity(s: StepRow): Record<string, unknown> | null {
  let said: any; try { said = JSON.parse(s.output ?? ''); } catch { return null; }
  if (!said || typeof said !== 'object' || said.agent !== s.agent || said.version !== s.version) return null;
  return { role: null, agent: s.agent, version: s.version, ...Object.fromEntries(Object.entries(IDENTITY).map(([k, fits]) => [k, (typeof said[k] === 'string' || typeof said[k] === 'number') && fits(said[k]) ? said[k] : null])) };
}
/** what studio/report.ts wrote under each question, and why the press ended. Without the words: only numbers, and whose doing it was */
const count = (x: unknown): number | null => (Array.isArray(x) ? x.length : null), per = (x: unknown, key: string): Record<string, number> => { const n: Record<string, number> = {}; for (const y of Array.isArray(x) ? x : []) { const k = one(String(y?.[key]), ['app', 'harness', 'agent']); if (k) n[k] = (n[k] ?? 0) + 1; } return n; };
function toldOf(steps: StepRow[], words: boolean) {
  const read = (name: string) => steps.filter((s) => s.kind === 'check' && s.evidence === 'code' && s.name === name).flatMap((s) => { try { return [{ s, x: JSON.parse(s.output ?? '') }]; } catch { return []; } }), end = read('ended').at(-1)?.x ?? null;
  return { reports: read('report').map(({ s, x }) => ({ seq: s.seq, call: s.parent, ...(words ? x : { question: x.question, round: x.round, before: count(x.before), asked: count(x.asked), refused: per(x.refused, 'by'), found: count(x.found), after: count(x.after), stays: per(x.stays, 'from'), person: count(x.person), failed: x.failed ? { from: x.failed.from } : null }) })), ended: end && (words ? end : { stop: end.stop, from: end.from, left: count(end.left) }) };
}
/** GET /api/owner/agents-runs?agent=&days= : newest first, without steps */
export function ownerRuns(db: Db, query: URLSearchParams) {
  const agent = query.get('agent') ?? '', days = Math.min(90, Math.max(1, Number(query.get('days')) || 30)), most = 50;
  const rows = db.prepare(`${SELECT} WHERE agent_runs.agent = ? AND agent_runs.at >= ? ORDER BY agent_runs.at DESC, agent_runs.rowid DESC LIMIT ?`).all(agent, new Date(Date.now() - days * 86_400_000).toISOString(), most + 1) as RunRow[];
  return { runs: rows.slice(0, most).map((r) => runOf(r, r.company_id === null)), more: rows.length > most };
}
/** GET /api/owner/agents-runs/<id>: a run of a company comes without a word of it */
export const ownerRun = (db: Db, id: string) => runWith(db, id, (r) => r.company_id === null);
/** GET /api/architect/runs: the runs of the agents of the app in one project, newest first, for its makers */
export function projectRuns(db: Db, project: string) {
  const most = 50, rows = db.prepare(`${SELECT} WHERE agent_runs.project_id = ? ORDER BY agent_runs.at DESC, agent_runs.rowid DESC LIMIT ?`).all(project, most + 1) as RunRow[];
  return { runs: rows.slice(0, most).map((r) => runOf(r, true)), more: rows.length > most };
}
/** the maker's own: a run of their project, with its words */
export function projectRun(db: Db, id: string, project: string) {
  const r = db.prepare('SELECT project_id FROM agent_runs WHERE id = ?').get(id) as { project_id: string | null } | undefined;
  if (!r || r.project_id !== project) throw new Refusal('ไม่พบการทำงานนี้ในโปรเจกต์นี้', 404);
  return runWith(db, id, () => true);
}
function runWith(db: Db, id: string, words: (r: RunRow) => boolean) {
  const r = db.prepare(`${SELECT} WHERE agent_runs.id = ?`).get(id) as RunRow | undefined;
  if (!r) throw new Refusal('ไม่พบการทำงานนี้', 404);
  const w = words(r), steps = db.prepare('SELECT * FROM agent_run_steps WHERE run_id = ? ORDER BY seq').all(id) as StepRow[];
  // identity: of the agent the run is of · identities: of the others that work in it (the Tool Evaluator beside the Tool Builder)
  const who = steps.filter((s) => s.kind === 'check' && s.name === 'identity' && s.evidence === 'code' && s.state === 'done').map(readIdentity).filter((x) => x !== null), own = who.find((x) => x.agent === r.agent) ?? null;
  return { ...runOf(r, w), identity: own, identities: who.filter((x) => x !== own), ...toldOf(steps, w), steps: steps.map((s) => stepOf(s, w)) };
}
