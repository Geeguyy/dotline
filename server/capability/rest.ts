// A job that waits for the AI of a person need not wait for ever: whoever sent it, or one who builds the app, sets it to rest, and it can go on later. The step it stands at is asked again then, with what was answered before.
import type { AppContext } from '../context.ts';
import { move, stoppedBy, STOPPED } from '../jobState.ts';
import { openRun } from '../workflow.ts';
import { nowIso } from '../util.ts';

const atClient = ({ db }: Pick<AppContext, 'db'>, job: string): boolean => openRun(db, job)?.wait === 'client';
/** false: it does not wait for a client, so this is not the way to stop it */
export function restClient(context: AppContext, user: number | null, job: string): boolean {
  if (!atClient(context, job)) return false;
  const sender = (context.db.prepare('SELECT created_by AS id FROM jobs WHERE id = ?').get(job) as { id: number }).id;
  move(context.db, job, ['running'], 'held', { error: user === sender ? STOPPED.sender : STOPPED.team });
  return true;
}
export function wakeClient(context: AppContext, job: string): boolean {
  const row = context.db.prepare('SELECT state, error FROM jobs WHERE id = ?').get(job) as { state: string; error: string | null };
  if (!atClient(context, job) || !stoppedBy(row)) return false;
  move(context.db, job, ['held'], 'queued', { queued_at: nowIso(), attempts: 0, error: null });
  context.queue.kick();
  return true;
}
