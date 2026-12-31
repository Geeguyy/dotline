// What the work was worth so far, from what people really decided in this app (D06 in the decision records): how many jobs were accepted at the
// first draft, how many had to be done again, how long until one was accepted, and the AI money of all of them. Trial jobs are not counted.
import type { AppContext } from './context.ts';
import type { Db } from './db.ts';
import { moneyOf, type Money } from './usage.ts';

export type Decided = { returns: number; edited: number; createdAt: string; approvedAt: string | null };

/** decided: a person answered at least once · firstDraft: accepted as it was, never sent back, no word changed · reworked: sent back at least once
 *  · medianMs: from sending the job to accepting it, half of the accepted ones took less */
export function measure(jobs: Decided[]) {
  const accepted = jobs.filter((j) => j.approvedAt), times = accepted.map((j) => Date.parse(j.approvedAt as string) - Date.parse(j.createdAt)).sort((a, b) => a - b);
  const half = Math.floor(times.length / 2);
  return {
    decided: jobs.length, accepted: accepted.length,
    firstDraft: accepted.filter((j) => !j.returns && !j.edited).length,
    reworked: jobs.filter((j) => j.returns).length,
    edited: accepted.filter((j) => j.edited).length,
    medianMs: !times.length ? null : times.length % 2 ? times[half] : (times[half - 1] + times[half]) / 2,
  };
}

export function valueOf(db: Db, project: string) {
  const jobs = db.prepare(`SELECT jobs.created_at AS createdAt, SUM(approvals.decision = 'return') AS returns, COUNT(approvals.edited_text) AS edited, MAX(CASE WHEN approvals.decision = 'approve' THEN approvals.decided_at END) AS approvedAt
    FROM jobs JOIN approvals ON approvals.job_id = jobs.id WHERE jobs.project = ? AND jobs.trial = 0 GROUP BY jobs.id`).all(project) as Decided[];
  // the money of every job, the ones nobody accepted too: they were paid for as well
  const money = db.prepare(`SELECT ${moneyOf('steps.llm_mode', 'steps.cost_usd')} FROM steps JOIN runs ON runs.id = steps.run_id JOIN jobs ON jobs.id = runs.job_id WHERE jobs.project = ? AND jobs.trial = 0`).get(project) as Money;
  const { sent } = db.prepare('SELECT COUNT(*) AS sent FROM jobs WHERE project = ? AND trial = 0').get(project) as { sent: number };
  return { sent, ...measure(jobs), money };
}

export const valueByProject = (context: AppContext) => ({ projects: context.projects().filter((p) => p.hasWorkflow).map((p) => ({ id: p.id, name: p.name, ...valueOf(context.db, p.id) })) });
