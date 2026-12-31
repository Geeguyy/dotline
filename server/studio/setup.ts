// The creation of a workflow while it is being made: the project is there from the first press, but it is a setup until its first draft stands. Leave without saving takes only such a project away, and an answer that comes later writes nothing.
import { deleteForever, deleteLook } from '../projectDelete.ts';
import { TALK_FILE, writeTalk, written } from '../architect/studio.ts';
import type { User } from '../auth.ts';
import type { AppContext, Context } from '../context.ts';
import { ownerIdOf, visibleProjects } from '../access.ts';
import { answering } from '../atWork.ts';
import { readFile } from '../projectParts.ts';
import { Refusal } from '../util.ts';

type Item = Record<string, any>;
const stateOf = (context: Pick<Context, 'project'>): Item | null => (readFile(context.project, TALK_FILE)?.value as Item | undefined)?.setup ?? null;
/** a person left it: it is shown nowhere, and nothing is written into it any more */
export const wasLeft = (context: Pick<Context, 'project'>): boolean => { try { return stateOf(context)?.left === true; } catch { return false; } };
export const gone = (): Refusal => new Refusal('This setup was left without saving, so nothing was kept.', 409, { code: 'setup_left' });
export function begin(context: Context, user: User): void { const now = written(context); if (!now.draft.steps.length && !now.talk.setup) writeTalk(context, user, now, { ...now.talk, setup: { at: new Date().toISOString() } }); }
/** Leave without saving. going: the Architect still works on it; then the project is taken away when its answer comes */
export async function leave(context: Context, user: User, going: boolean) {
  const now = written(context);
  if (now.draft.steps.length || !now.talk.setup) throw new Refusal('This project has a workflow already, so it is not a setup. Use Delete in its settings.', 409, { code: 'not_setup' });
  if (ownerIdOf(context.db, context.project.id) !== user.id) throw new Refusal('Only the owner of this setup can leave it without saving.', 403, { code: 'not_yours' });
  writeTalk(context, user, now, { ...now.talk, setup: { ...now.talk.setup, left: true } });
  if (!going) void clearLater(context, user); return { ok: true }; // this press is itself being answered in the project, so it goes when it is over
}
async function clear(context: Context, user: User): Promise<void> {
  await deleteForever(context, user, { name: context.project.name, print: deleteLook(context, user, true).print }, true);
}
/** the same, once the request whose answer came late is itself over: a project is not taken away while something of it is being answered (atWork.ts). What is not gone by then is swept later */
export async function clearLater(context: Context, user: User): Promise<void> {
  for (let i = 0; i < 100 && answering(context.db, context.project.id).length; i += 1) await new Promise((r) => { setTimeout(r, 20).unref(); });
  if (ownerIdOf(context.db, context.project.id) === null) return; // gone already, by a sweep
  try { await clear(context, user); } catch (e) { console.error('a setup that was left could not be taken away yet:', (e as Error)?.message); }
}
/** setups that were left while the app was stopped: taken away before a new one begins */
export async function sweep(context: Context, user: User, busy: (id: string) => boolean): Promise<void> {
  for (const p of visibleProjects(context.db, user, (context as unknown as AppContext).projects())) { const c = { ...context, project: p } as Context; if (p.id !== context.project.id && !busy(p.id) && wasLeft(c) && ownerIdOf(context.db, p.id) === user.id) await clearLater(c, user); }
}
