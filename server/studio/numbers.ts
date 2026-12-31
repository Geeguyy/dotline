// The numbers of a project's Overview, counted from rows: what the app's agents used in it (agent_runs), and every test round (eval_runs) and run (runs) that has ended. No word of a customer goes with them. What nobody counted is null, never 0.
import type { Db } from '../db.ts';

type Used = { calls: number; tokens: number | null };
export type Ran = { id: string; kind: 'test' | 'run'; at: string; ms: number; ok: boolean; passed: number | null; of: number | null; version: string; by: 'code' | 'recorded' | 'ai' };
const MOST = 40; // the newest ones a chart has room for; of says how many there are

/** real: a model answered. simulated: a pretend program or an answer kept from before */
export function useOf(db: Db, project: string): { real: Used; simulated: Used } {
  const rows = db.prepare("SELECT evidence = 'live' AS real, COUNT(*) AS calls, SUM(tokens_in + tokens_out) AS tokens FROM agent_runs WHERE project_id = ? GROUP BY 1").all(project) as { real: number; calls: number; tokens: number }[];
  rows.push(...db.prepare("SELECT evidence = 'live' AS real, COUNT(*) AS calls, SUM(tokens_in + tokens_out) AS tokens FROM studio_test_steps WHERE asked = 1 AND run IN (SELECT id FROM studio_tests WHERE project = ?) GROUP BY 1").all(project) as typeof rows); // the steps of its tests
  const of = (real: number): Used => { const all = rows.filter((x) => x.real === real), tokens = all.reduce((n, r) => n + r.tokens, 0); return all.length ? { calls: all.reduce((n, r) => n + r.calls, 0), tokens: tokens || null } : { calls: 0, tokens: 0 }; };
  return { real: of(1), simulated: of(0) };
}

/** nobody real answered, or not every time: such a round never counts as passed */
const SHAM = ['recorded', 'stand-in', 'mixed'];
const byOf = (mode: string): Ran['by'] => (mode === 'code' ? 'code' : SHAM.includes(mode) ? 'recorded' : 'ai');
/** oldest first. A test the agent asked for is a round of eval_runs already, so agent_runs.tests is not counted a second time */
export function ranOf(db: Db, project: string): { rows: Ran[]; of: number } {
  const tests = db.prepare(`SELECT id, run_at AS at, ms, passed AS ok, version, llm_mode AS mode, CASE WHEN json_valid(results) THEN json_array_length(results) END AS "of",
    CASE WHEN json_valid(results) THEN (SELECT COUNT(*) FROM json_each(results) WHERE json_extract(value, '$.right') = 1) END AS passed FROM eval_runs WHERE project = ? ORDER BY run_at DESC, rowid DESC LIMIT ${MOST}`).all(project) as { id: string; at: string; ms: number; ok: number; version: string; mode: string; of: number | null; passed: number | null }[];
  const runs = db.prepare(`SELECT runs.id, started_at AS at, ended_at AS "end", runs.state = 'done' AND COALESCE(passed, 1) = 1 AS ok, version, llm_mode AS mode FROM runs JOIN jobs ON jobs.id = runs.job_id WHERE jobs.project = ? AND ended_at IS NOT NULL ORDER BY started_at DESC, runs.rowid DESC LIMIT ${MOST}`).all(project) as { id: string; at: string; end: string; ok: number; version: string; mode: string }[];
  const own = db.prepare(`SELECT id, at, ended_at AS "end", state, (SELECT SUM(ms) FROM studio_test_cases WHERE run = t.id) AS ms, (SELECT COUNT(*) FROM studio_test_cases WHERE run = t.id) AS "of", (SELECT COUNT(*) FROM studio_test_cases WHERE run = t.id AND ok = 1) AS passed,
    (SELECT COUNT(*) FROM studio_test_steps WHERE run = t.id AND evidence = 'simulated') AS sham, (SELECT COUNT(*) FROM studio_test_steps WHERE run = t.id AND evidence = 'live') AS live FROM studio_tests AS t WHERE project = ? AND state = 'done' ORDER BY at DESC, rowid DESC LIMIT ${MOST}`).all(project) as { id: string; at: string; ms: number; of: number; passed: number; sham: number; live: number }[];
  const count = (db.prepare("SELECT (SELECT COUNT(*) FROM studio_tests WHERE project = :p AND state = 'done') + (SELECT COUNT(*) FROM eval_runs WHERE project = :p) + (SELECT COUNT(*) FROM runs JOIN jobs ON jobs.id = runs.job_id WHERE jobs.project = :p AND ended_at IS NOT NULL) AS n").get({ p: project }) as { n: number }).n;
  const rows: Ran[] = [...tests.reverse().map((r) => ({ id: r.id, kind: 'test' as const, at: r.at, ms: r.ms, ok: r.ok === 1 && !SHAM.includes(r.mode), passed: r.passed, of: r.of, version: r.version, by: byOf(r.mode) })),
    ...own.reverse().map((r) => ({ id: r.id, kind: 'test' as const, at: r.at, ms: r.ms, ok: r.of > 0 && r.passed === r.of && !r.sham, passed: r.passed, of: r.of, version: 'draft', by: r.sham ? 'recorded' as const : r.live ? 'ai' as const : 'code' as const })),
    ...runs.reverse().map((r) => ({ id: r.id, kind: 'run' as const, at: r.at, ms: Math.max(0, Date.parse(r.end) - Date.parse(r.at)), ok: r.ok === 1, passed: null, of: null, version: r.version, by: byOf(r.mode) }))];
  return { rows: rows.sort((a, b) => a.at.localeCompare(b.at)).slice(-MOST), of: count };
}
