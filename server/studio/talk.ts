// Delete of the thread of a project, and its way back. The talk stands in two places: the words and proposals in draft/talk.json, the questions in studio_asks. A delete takes both away in one write that names
// the revision the page saw; what else talk.json keeps (the brief, the requirements, the tools wanted, the Undo of an applied proposal) and the goal and the draft are not touched. The thread is kept whole in studio_talks.
import crypto from 'node:crypto';
import { answering } from '../atWork.ts';
import { TALK_FILE, written } from '../architect/studio.ts';
import type { User } from '../auth.ts';
import type { Context } from '../context.ts';
import { saveTogether } from '../projectStore.ts';
import { nowIso, Refusal, sha16 } from '../util.ts';

type Item = Record<string, any>;
type Row = { id: string; by_user: number; name: string; at: string; held: string; asks: string };
export type Away = { id: string; by: number; name: string; at: string; held: Item; asks: number[] };
const HELD = ['thread', 'pending'] as const; // pending: a question of the Architect that waits for an answer belongs to the thread it was asked in
const no = (code: string, words: string, status = 409, more: Item = {}): Refusal => new Refusal(words, status, { code, ...more });
const list = (x: unknown): any[] => (Array.isArray(x) ? x : []);

/** the deleted threads of a project, oldest first */
export const awayOf = (context: Pick<Context, 'db'>, project: string): Away[] => (context.db.prepare("SELECT studio_talks.*, users.display_name AS name FROM studio_talks JOIN users ON users.id = by_user WHERE project = ? AND state = 'away' ORDER BY studio_talks.rowid").all(project) as Row[])
  .map((r) => ({ id: r.id, by: r.by_user, name: r.name, at: r.at, held: JSON.parse(r.held), asks: JSON.parse(r.asks) }));
/** the questions that stand in the thread now */
const asksOf = (context: Context): number[] => { const gone = new Set(awayOf(context, context.project.id).flatMap((a) => a.asks)); return (context.db.prepare('SELECT id FROM studio_asks WHERE project = ? ORDER BY id').all(context.project.id) as { id: number }[]).map((r) => r.id).filter((id) => !gone.has(id)); };
/** the revision of the thread as a page shows it: the file, and the questions beside it */
export const talkSeen = (context: Context, talkRev: string | null): string => sha16(JSON.stringify([talkRev, asksOf(context)]));

export function turnTalk(context: Context, user: User, body: Item) {
  const { db, project } = context, now = written(context), asks = asksOf(context), mark = crypto.randomUUID();
  if (!['delete', 'restore'].includes(body.what) || Object.keys(body).some((k) => !['what', 'base', 'id'].includes(k))) throw no('no_such_press', 'There is no such press.', 400);
  if (answering(db, project.id).some((p) => /^\/api\/architect\//.test(p))) throw no('busy', 'The Architect is answering in this thread. Wait for its answer.');
  const has = list(now.talk.thread).length > 0 || asks.length > 0, save = (talk: Item, kept: () => void) => { const same = JSON.stringify(talk) === JSON.stringify(now.talk); saveTogether(context, user, mark, same ? [] : [{ path: TALK_FILE, value: talk }], { [TALK_FILE]: now.talkRev }, kept); return { ok: true, talk: talkSeen(context, written(context).talkRev) }; };
  if (body.what === 'delete') {
    if (body.base !== talkSeen(context, now.talkRev)) throw no('talk_stale', 'This thread changed since this page read it, so it was not deleted. The newest is shown now.', 409, { stale: true });
    if (!has) throw no('talk_empty', 'This project has no thread to delete.');
    const id = `gone-${mark.slice(0, 13)}`, held = Object.fromEntries(HELD.filter((k) => k in now.talk).map((k) => [k, now.talk[k]])), empty = { ...now.talk, ...('thread' in held ? { thread: [] } : {}), ...('pending' in held ? { pending: null } : {}) }; // each key keeps its place in the file, so that Undo makes the same bytes
    return { ...save(empty, () => { db.prepare('INSERT INTO studio_talks (id, mark, project, by_user, at, held, asks) VALUES (?, ?, ?, ?, ?, ?, ?)').run(id, mark, project.id, user.id, nowIso(), JSON.stringify(held), JSON.stringify(asks)); }), id };
  }
  const away = awayOf(context, project.id).find((a) => a.id === body.id);
  if (!away) throw no('talk_gone', 'This thread is not among the deleted ones any more.', 404);
  if (has) throw no('talk_there', 'This project has a thread already, and it can have one for now. Delete that one first, then bring this one back.');
  return save({ ...now.talk, ...away.held }, () => { db.prepare("UPDATE studio_talks SET state = 'back', mark = ?, held = '{}', asks = '[]' WHERE id = ?").run(mark, away.id); });
}
/** Undo or Redo of an applied proposal whose thread was deleted since: its line there says how it stands, for when the thread comes back */
export function turnAway(context: Context, run: string, change: (item: Item) => Item): void {
  for (const a of awayOf(context, context.project.id)) if (list(a.held.thread).some((x) => x.runId === run && x.who !== 'me')) context.db.prepare('UPDATE studio_talks SET held = ? WHERE id = ?').run(JSON.stringify({ ...a.held, thread: a.held.thread.map((x: Item) => (x.runId === run && x.who !== 'me' ? change(x) : x)) }), a.id);
}
