// How much was used today or this month, by a company, one project or one person, counted from SQL each time it is asked:
// jobs people sent (trial jobs are not jobs of the day), and every AI call that was made: of every round of every job, trial jobs,
// rounds sent back and rounds that failed too, and the calls that belong to no job (a try, a test run, a Brain question).
// Three kinds of money, never added together (MONEY below); the limits count only the first, money really paid on an API way.
import type { User } from './auth.ts';
import type { AppContext } from './context.ts';
import type { Db } from './db.ts';
import { routeId, wasAsked, type Llm } from './llm.ts';
import { costOf, priceForAnswer } from './settings.ts';
import { nowIso } from './util.ts';
import { VERSION_OF_JOB } from './versions.ts';

export type Scope = 'company' | 'project' | 'user';
export type Per = 'day' | 'month';
type Ai = { calls: number; tokens: number; apiUsd: number };
/**
 * api = money paid; plan = an account, inside its plan, usd is only what the same tokens would cost on the API; recorded = nothing paid now; client = the person's own AI, whose tokens and money nobody here knows.
 * unknown: calls whose cost is not known (no price for the model, or no answer), so it is said and not shown as $0.
 */
export type Money = { apiCalls: number; apiUsd: number; apiUnknown: number; planCalls: number; planUsd: number; planUnknown: number; recordedCalls: number; clientCalls: number };
/** other: the part of calls, tokens and money that belongs to no job */
export type Used = Ai & Money & { jobs: number; other: Ai };

/** the SQL columns of Money, over the columns that hold the way and the cost of a call */
export const moneyOf = (mode: string, cost: string): string => [['api', '%api'], ['plan', '%-local']].map(([kind, way]) => `COUNT(CASE WHEN ${mode} LIKE '${way}' THEN 1 END) AS ${kind}Calls,
  COALESCE(SUM(CASE WHEN ${mode} LIKE '${way}' THEN ${cost} ELSE 0 END), 0) AS ${kind}Usd, COUNT(CASE WHEN ${mode} LIKE '${way}' AND ${cost} = 0 THEN 1 END) AS ${kind}Unknown,`).join(' ')
  + ` COUNT(CASE WHEN ${mode} = 'recorded' THEN 1 END) AS recordedCalls, COUNT(CASE WHEN ${mode} = 'client' THEN 1 END) AS clientCalls`;

/** midnight today, or the first of this month, on this machine's clock */
export function since(per: Per): string {
  const d = new Date();
  if (per === 'month') d.setDate(1);
  d.setHours(0, 0, 0, 0);
  return d.toISOString();
}

/** every AI call of the app in one list, wherever it is kept; other = 1 when it belongs to no job; job and kind say which job, or what else it was for; model and version are NULL where the app does not keep them (other_ai_calls) */
export const CALLS = `(
  SELECT jobs.id AS job, NULL AS kind, jobs.project, jobs.created_by AS person, runs.started_at AS at, steps.tokens_in + steps.tokens_out AS tokens, steps.cost_usd AS cost, steps.llm_mode AS mode, 0 AS other, steps.model AS model, runs.version AS version
    FROM steps JOIN runs ON runs.id = steps.run_id JOIN jobs ON jobs.id = runs.job_id WHERE steps.llm_mode IS NOT NULL AND steps.llm_mode NOT IN ('stand-in', 'client')
  UNION ALL SELECT NULL, kind, project, user_id, created_at, tokens_in + tokens_out, cost_usd, llm_mode, 1, NULL, NULL FROM other_ai_calls
  UNION ALL SELECT NULL, 'brain', NULL, user_id, created_at, tokens_in + tokens_out, cost_usd, llm_mode, 1, model, NULL FROM brain_questions WHERE output_text IS NOT NULL
) AS calls`;
export const PEOPLE = '(SELECT id FROM users WHERE company_id = ?)';
const JOBS_OF: Record<Scope, string> = { company: 'jobs.project IN (SELECT id FROM projects WHERE company_id = ?)', project: 'jobs.project = ?', user: 'jobs.created_by = CAST(? AS INTEGER)' };
const CALLS_OF: Record<Scope, string> = { company: `calls.person IN ${PEOPLE}`, project: 'calls.project = ?', user: 'calls.person = CAST(? AS INTEGER)' };

export function usedOf(db: Db, scope: Scope, id: string, per: Per): Used {
  const from = since(per);
  const { jobs } = db.prepare(`SELECT COUNT(*) AS jobs FROM jobs WHERE ${JOBS_OF[scope]} AND jobs.trial = 0 AND jobs.created_at >= ?`).get(id, from) as { jobs: number };
  const ai = db.prepare(`SELECT COUNT(*) AS calls, COALESCE(SUM(tokens), 0) AS tokens, ${moneyOf('mode', 'cost')},
      COALESCE(SUM(other), 0) AS otherCalls, COALESCE(SUM(other * tokens), 0) AS otherTokens, COALESCE(SUM(CASE WHEN mode LIKE '%api' THEN other * cost ELSE 0 END), 0) AS otherUsd
    FROM ${CALLS} WHERE ${CALLS_OF[scope]} AND at >= ?`).get(id, from) as Omit<Used, 'jobs' | 'other'> & { otherCalls: number; otherTokens: number; otherUsd: number };
  const { otherCalls, otherTokens, otherUsd, ...sum } = ai;
  return { jobs, ...sum, other: { calls: otherCalls, tokens: otherTokens, apiUsd: otherUsd } };
}

/** the open jobs of a company, project or person, counted by the project and version they will run with (null = the one in use). A job in line in a paused project is not taken (queue.ts), so it holds nothing until the project opens again */
export const openJobs = (db: Db, scope: Scope, id: string) => db.prepare(`SELECT jobs.project, ${VERSION_OF_JOB} AS version, COUNT(*) AS n FROM jobs
  WHERE jobs.door = 'web' AND ${JOBS_OF[scope]} AND (jobs.state = 'running' OR (jobs.state = 'queued' AND NOT EXISTS (SELECT 1 FROM projects WHERE projects.id = jobs.project AND projects.status = 'archived')))
  GROUP BY 1, 2`).all(id) as { project: string; version: string | null; n: number }[];

/** the most one answered call used among the company's last 50: what a limit on tokens or money holds for a call not made yet. null = none to go by */
export function largestCall(db: Db, company: string): { tokens: number | null; apiUsd: number | null } {
  const most = (what: string, where: string) => (db.prepare(`SELECT MAX(${what}) AS n FROM (SELECT ${what} FROM ${CALLS} WHERE calls.person IN ${PEOPLE} AND ${where} ORDER BY at DESC LIMIT 50)`).get(company) as { n: number | null }).n;
  return { tokens: most('tokens', 'tokens > 0'), apiUsd: most('cost', "mode LIKE '%api' AND cost > 0 AND tokens > 0") };
}

/** the same AI, writing down each call that belongs to no job; project null = a Brain question, whose answers brain_questions keeps already */
export function counted(context: AppContext, userId: User['id'], project: string | null, kind: 'try' | 'test' | 'brain'): Llm {
  const { db, llm } = context;
  const write = (failed: 0 | 1, mode: string, tokensIn: number, tokensOut: number, cost: number, ms: number) =>
    db.prepare('INSERT INTO other_ai_calls (user_id, project, kind, failed, llm_mode, tokens_in, tokens_out, cost_usd, ms, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .run(userId, project, kind, failed, mode, tokensIn, tokensOut, cost, Math.round(ms), nowIso());
  return {
    ...llm,
    ask: async (request) => {
      const started = Date.now();
      let held = 0; // API money held for this call: what it counts as when it gets no answer (apiMoney.ts)
      try {
        if ((request.route ?? llm.route).way === 'stand-in') return await llm.ask(request); // no AI is called: there is nothing to count
        const a = await llm.ask({ ...request, onHold: (usd) => { held = usd; request.onHold?.(usd); } });
        if (kind !== 'brain') write(0, a.mode, a.tokensIn, a.tokensOut, costOf(priceForAnswer(db, a), a.tokensIn, a.tokensOut), a.ms);
        return a;
      } catch (error) {
        if (wasAsked(error)) write(1, routeId(request.route ?? llm.route), 0, 0, held, Date.now() - started);
        throw error;
      }
    },
  };
}
