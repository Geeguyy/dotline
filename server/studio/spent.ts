// What a project used of AI, from the calls already recorded: one count for each call, read from the row that call wrote of itself. Agent and building: the questions of its runs (agent_run_steps). Workflow tests: the steps of
// its rounds that asked (studio_test_steps). Outside: the steps a person's own AI did (steps, mode client), whose tokens nobody here knows. Released: the jobs of released versions. other_ai_calls holds the first two once more
// for the limits, so it is not read here. A pretend program is counted apart and added to nothing; a recorded answer was no call.
import type { Context } from '../context.ts';
import type { Db } from '../db.ts';

/** reported: the calls that said their tokens. in and out are null when no call did: not known is not nothing */
export type Sum = { calls: number; reported: number; in: number | null; out: number | null; runs: number };
type Row = { run: string; sham: 0 | 1; i: number; o: number };
const sum = (rows: Row[]): Sum => { const told = rows.filter((r) => r.i + r.o > 0), add = (k: 'i' | 'o') => (told.length ? told.reduce((n, r) => n + r[k], 0) : null); return { calls: rows.length, reported: told.length, in: add('i'), out: add('o'), runs: new Set(rows.map((r) => r.run)).size }; };
const ASKED = "kind = 'agent' AND evidence IN ('live', 'simulated') AND state NOT IN ('refused', 'skipped', 'running')";

export function spentOf({ db, project }: Pick<Context, 'db' | 'project'>) {
  const all = (sql: string) => db.prepare(sql).all(project.id) as Row[], jobs = (which: string) => all(`SELECT jobs.id AS run, 0 AS sham, steps.tokens_in AS i, steps.tokens_out AS o FROM steps JOIN runs ON runs.id = steps.run_id JOIN jobs ON jobs.id = runs.job_id WHERE jobs.project = ? AND steps.llm_mode ${which}`);
  const agent = all(`SELECT s.run_id AS run, s.evidence = 'simulated' AS sham, s.tokens_in AS i, s.tokens_out AS o FROM agent_run_steps s JOIN agent_runs r ON r.id = s.run_id WHERE r.project_id = ? AND s.${ASKED.replaceAll('AND ', 'AND s.')}`);
  const tests = all("SELECT s.run, s.evidence = 'simulated' AS sham, s.tokens_in AS i, s.tokens_out AS o FROM studio_test_steps s JOIN studio_tests t ON t.id = s.run WHERE t.project = ? AND s.asked = 1"), outside = jobs("= 'client'"), released = jobs("NOT IN ('client', 'recorded', 'stand-in')");
  const real = (rows: Row[]) => rows.filter((r) => !r.sham);
  return { total: sum([...agent, ...tests, ...outside, ...released].filter((r) => !r.sham)), agent: sum(real(agent)), tests: sum(real(tests)), outside: sum(outside), released: sum(released), simulated: sum([...agent, ...tests].filter((r) => r.sham)) };
}
/** the same count for the Overview, in two numbers. real: a model answered. simulated: a pretend program did */
type Used = { calls: number; tokens: number | null };
export const useOf = ({ total, simulated }: Pick<ReturnType<typeof spentOf>, 'total' | 'simulated'>): { real: Used; simulated: Used } => { const of = (s: Sum): Used => ({ calls: s.calls, tokens: s.reported ? s.in! + s.out! : s.calls ? null : 0 }); return { real: of(total), simulated: of(simulated) }; };
/** the calls of one run of the agent, for Run info */
export const spentIn = (db: Db, run: string): Sum & { ms: number } => { const rows = db.prepare(`SELECT run_id AS run, 0 AS sham, tokens_in AS i, tokens_out AS o, ms FROM agent_run_steps WHERE run_id = ? AND ${ASKED}`).all(run) as (Row & { ms: number })[]; return { ...sum(rows), ms: rows.reduce((n, r) => n + r.ms, 0) }; };
