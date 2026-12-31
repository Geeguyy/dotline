// เทียบผล 3 แบบ: a bare AI that is given the same policy, the version in use, and the new one answer the same cases, some rounds each, on one model and one way. One cell is one answer with its verdict
// (judge.ts). A comparison goes on by itself while the page is closed; it stops when somebody says so, when a limit is reached or when the AI is gone, keeps every cell that is done, and can go on.
// The cases an admin holds back (holdout.ts) are asked too: the builder reads how many, and never which, what or why.
import type { Context } from '../context.ts';
import type { Db } from '../db.ts';
import { printOfPair } from '../important.ts';
import { routeId, type Way } from '../llm.ts';
import { readCases } from '../project.ts';
import { getLive } from '../versions.ts';
import { type Verdict } from './judge.ts';

export const ARMS = ['bare', 'live', 'next'] as const;
export type Arm = (typeof ARMS)[number];
export type Setup = { arms: Arm[]; rounds: number; way: Way; model: string; effort: string; judge: string | null; cases: string[]; held: number[]; left: number; agent?: number }; // agent: the version of the app's agent that judges, the same in every cell; none: 1
type Run = { id: string; project: string; live: string; next: string; setup: Setup; print: string; state: 'running' | 'done' | 'stopped'; told: string; by: string; at: string; endedAt: string | null };

// ---------- what is asked of each way ----------

// ---------- one cell ----------

// ---------- a run ----------

const alive = new Map<string, { stop: string | null }>(); // the runs this app works on now
const runOf = (row: Record<string, any>): Run => ({ id: row.id, project: row.project, live: row.live, next: row.next, setup: JSON.parse(row.setup), print: row.print, state: row.state === 'running' && !alive.has(row.id) ? 'stopped' : row.state, told: row.state === 'running' && !alive.has(row.id) ? 'แอปถูกปิดระหว่างเทียบ ช่องที่ทำแล้วยังอยู่' : row.told, by: row.by, at: row.run_at, endedAt: row.ended_at });
const SELECT = 'SELECT compare_runs.*, users.display_name AS by FROM compare_runs JOIN users ON users.id = compare_runs.run_by';
export const runsOf = (db: Db, project: string): Run[] => (db.prepare(`${SELECT} WHERE project = ? AND kind = 'ways' ORDER BY run_at DESC, compare_runs.rowid DESC LIMIT 20`).all(project) as Record<string, any>[]).map(runOf);

/** for tests, and for an app that closes: resolves when nothing is being compared */
/** is this run going on in this app now? A row that says so after a stop does not */
export const isComparing = (run: string): boolean => alive.has(run);
export const quiet = async (): Promise<void> => { while (alive.size) await new Promise((r) => setTimeout(r, 10)); };

// ---------- what the page is given ----------

export type Sum = { right: number; wrong: number; none: number; broke: number; skip: number; open: number };
const EMPTY = (): Sum => ({ right: 0, wrong: 0, none: 0, broke: 0, skip: 0, open: 0 });
/** the word for a case from its rounds: what most of them say; no majority is "none" */
export function wordOf(rounds: { verdict: string }[]): keyof Sum {
  if (!rounds.length) return 'open';
  const n = (v: string) => rounds.filter((r) => r.verdict === v).length, half = rounds.length / 2;
  return (['right', 'wrong', 'skip', 'broke'] as const).find((v) => n(v) > half) ?? 'none';
}
/** what moved between two ways, the one rule for every page: only the cases that both were judged on are held against each other, so now - was = better - worse. A case the older one had right and nobody can
 *  judge in the newer one is none of these: it is counted by itself (lost), and while there is one, "better" is not said alone */
export type Moved = { base: 'live' | 'bare'; of: number; both: number; was: number; now: number; better: number; worse: number; lost: number; rest: number; open: number; right: Partial<Record<Arm, number>>; word: 'better' | 'worse' | 'mixed' | 'same' | 'unknown' };
export function movedOf(arms: Arm[], cases: Partial<Record<Arm, keyof Sum>>[]): Moved {
  const base = arms.includes('live') ? 'live' : 'bare', judged = (w: string | undefined) => w === 'right' || w === 'wrong', open = cases.filter((c) => c[base] === 'open' || c.next === 'open'), done = cases.filter((c) => !open.includes(c)), both = done.filter((c) => judged(c[base]) && judged(c.next));
  const n = (list: typeof cases, was: string, now: string) => list.filter((c) => c[base] === was && c.next === now).length, better = n(both, 'wrong', 'right'), worse = n(both, 'right', 'wrong'), lost = done.filter((c) => c[base] === 'right' && !judged(c.next)).length;
  const right = Object.fromEntries(arms.map((a) => [a, both.filter((c) => c[a] === 'right').length])) as Moved['right'];
  return { base, of: cases.length, both: both.length, was: right[base]!, now: right.next!, better, worse, lost, rest: done.length - both.length - lost, open: open.length, right, word: better && worse ? 'mixed' : worse ? 'worse' : lost || !both.length ? 'unknown' : better ? 'better' : 'same' };
}
type CellRow = { case_id: string; held: 0 | 1; arm: Arm; round: number; verdict: Verdict; why: string; answer: string; llm_mode: string | null; model: string | null; judge: string | null; calls: number; tokens_in: number; tokens_out: number; cost_usd: number; ms: number };

/** one run: the grid of the open cases, every cell with its answers; of the held back ones only the counts, for everybody */
export function viewOfRun(context: Context, run: Run) {
  const { db, project } = context, rows = db.prepare('SELECT * FROM compare_cells WHERE run_id = ? ORDER BY round').all(run.id) as CellRow[], names = new Map(readCases(project).map((c) => [c.id, c])), { setup } = run;
  const of = (held: number, id: string, arm: Arm) => rows.filter((r) => r.held === held && r.case_id === id && r.arm === arm);
  const moved = (held: number, ids: string[]) => movedOf(setup.arms, ids.map((id) => Object.fromEntries(setup.arms.map((arm) => [arm, wordOf(of(held, id, arm))]))));
  const sums = (held: number, ids: string[]) => Object.fromEntries(setup.arms.map((arm) => { const s = EMPTY(); for (const id of ids) s[wordOf(of(held, id, arm))] += 1; return [arm, s]; }));
  const spent = (arm: Arm) => { const mine = rows.filter((r) => r.arm === arm), sum = (k: 'calls' | 'tokens_in' | 'tokens_out' | 'cost_usd' | 'ms') => mine.reduce((n, r) => n + r[k], 0), ran = mine.filter((r) => r.calls).length; return { calls: sum('calls'), tokens: sum('tokens_in') + sum('tokens_out'), usd: sum('cost_usd'), msEach: ran ? Math.round(sum('ms') / ran) : null }; };
  return {
    id: run.id, live: run.live, next: run.next, state: run.state, told: run.told, by: run.by, at: run.at, endedAt: run.endedAt, fresh: run.print === printOfPair(context, run.live, run.next),
    setup: { arms: setup.arms, rounds: setup.rounds, way: routeId({ brand: 'claude', way: setup.way }), model: setup.way === 'stand-in' ? null : setup.model, judge: setup.judge, left: setup.left }, cells: { done: rows.length, all: (setup.cases.length + setup.held.length) * setup.arms.length * setup.rounds },
    cases: setup.cases.map((id) => { const c = names.get(id); return { id, name: c?.name ?? id, message: c?.message ?? '', important: c?.important === true, arms: Object.fromEntries(setup.arms.map((arm) => { const mine = of(0, id, arm); return [arm, { word: wordOf(mine), rounds: mine.map((r) => ({ round: r.round, verdict: r.verdict, why: r.why, answer: r.answer, mode: r.llm_mode, model: r.model, judge: r.judge, calls: r.calls, tokens: r.tokens_in + r.tokens_out, usd: r.cost_usd, ms: r.ms })) }]; })) }; }),
    inUse: getLive(db, project.workflowDir).version, moved: moved(0, setup.cases), open: sums(0, setup.cases), held: { of: setup.held.length, arms: sums(1, setup.held.map(String)), moved: moved(1, setup.held.map(String)) }, spent: Object.fromEntries(setup.arms.map((a) => [a, spent(a)])),
  };
}
/** the newest comparison a version was the new one of, in figures only: for the page of the version and for whoever approves it. null: it was never compared */
export function waysOf(context: Context, version: string) {
  const run = runsOf(context.db, context.project.id).find((r) => r.next === version && r.state !== 'running');
  if (!run) return null;
  const v = viewOfRun(context, run);
  return { id: v.id, live: v.live, next: v.next, at: v.at, state: v.state, fresh: v.fresh, setup: v.setup, cases: v.cases.length, inUse: v.inUse, moved: v.moved, held: v.held, cells: v.cells };
}
