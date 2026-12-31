// What a person does with a job that is on the machine: stop it, let it go on. Who may is decided before (routes/m2-local.ts).
import { restClient, wakeClient } from '../capability/rest.ts';
import type { AppContext } from '../context.ts';
import { inTransaction } from '../db.ts';
import { move, stoppedBy } from '../jobState.ts';
import { nowIso, Refusal } from '../util.ts';
import { note } from './tasks.ts';

const open = ({ db }: AppContext, job: string): { n: number } => db.prepare("SELECT COUNT(*) AS n FROM job_tasks WHERE job_id = ? AND state IN ('queued', 'running')").get(job) as { n: number };
export function stopJob(context: AppContext, user: number | null, job: string): void {
  if (restClient(context, user, job)) return; // it waits for the AI of a person, not for this machine
  if (!open(context, job).n) throw new Refusal('งานนี้ไม่ได้ทำอยู่ในเครื่องแล้ว', 409);
  context.lane.stop(job, user);
}
export function goOnJob(context: AppContext, user: number | null, job: string): void {
  if (wakeClient(context, job)) return;
  inTransaction(context.db, () => {
    move(context.db, job, ['held'], 'queued', { queued_at: nowIso(), attempts: 0, error: null, told: null });
    note(context.db, job, 'go-on', { user });
  });
  context.queue.kick();
}
/** did whoever sent the job stop it themselves? Then they may let it go on; any other hold is for those who look after it */
export const stoppedByPerson = ({ db }: Pick<AppContext, 'db'>, job: string): boolean => {
  const last = db.prepare("SELECT kind FROM job_events WHERE job_id = ? AND kind IN ('stop', 'hold', 'go-on') ORDER BY id DESC LIMIT 1").get(job) as { kind: string } | undefined;
  return last?.kind === 'stop' || (!last && stoppedBy(db.prepare('SELECT state, error FROM jobs WHERE id = ?').get(job) as { state: string; error: string | null }) === 'sender'); // the second: one that waited for a client, which this machine never saw
};
