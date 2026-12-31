// The working draft of a note or a Skill: what a person is writing and nobody has approved. It stands in a table of its own, and only the page that writes it reads it: no step, no AI, no version and no list of what is approved.
import type { User } from '../auth.ts';
import type { Context } from '../context.ts';
import { nowIso, Refusal } from '../util.ts';

type Body = Record<string, any>;
type Row = { kind: string; id: string; name: string; content: string; seen: string; begun: string | null; rev: string; by_user: number; at: string };
const no = (code: string, words: string, status = 409, more: Body = {}): Refusal => new Refusal(words, status, { code: `words_${code}`, ...more });
const stale = (now: Row | undefined): Refusal => no('stale', 'Somebody changed this draft after this page read it, so nothing was saved over it. Your words stay on this page.', 409, { stale: true, rev: now?.rev ?? null });
const rowOf = ({ db, project }: Context, kind: unknown, id: unknown): Row | undefined => db.prepare('SELECT * FROM studio_words WHERE project = ? AND kind = ? AND id = ?').get(project.id, String(kind), String(id)) as Row | undefined;
const drop = ({ db, project }: Context, kind: string, id: string): void => { db.prepare('DELETE FROM studio_words WHERE project = ? AND kind = ? AND id = ?').run(project.id, kind, id); };

/** the drafts of this project as they are kept: for the list of what lacks, and for Apply and Undo of a proposal, which write them in the one save of the draft (save.ts) */
export type WordRow = Row & { project: string };
export const wordRows = ({ db, project }: Pick<Context, 'db' | 'project'>): WordRow[] => db.prepare('SELECT * FROM studio_words WHERE project = ? ORDER BY rowid').all(project.id) as WordRow[];
export const putWords = ({ db }: Pick<Context, 'db'>, rows: WordRow[]): void => { for (const r of rows) db.prepare('INSERT INTO studio_words (project, kind, id, name, content, seen, begun, rev, by_user, at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)').run(r.project, r.kind, r.id, r.name, r.content, r.seen, r.begun, r.rev, r.by_user, r.at); };
export const takeWords = (context: Context, rows: WordRow[]): void => { for (const r of rows) drop(context, r.kind, r.id); };

export const wordsPage = ({ db, project }: Context) => ({ words: (db.prepare('SELECT * FROM studio_words WHERE project = ? ORDER BY rowid').all(project.id) as Row[]).map((r) => ({ kind: r.kind, id: r.id, name: r.name, content: r.content, seen: JSON.parse(r.seen), begun: r.begun, rev: r.rev, by: r.by_user, at: r.at })) });

const KEYS: Record<string, string[]> = { save: ['what', 'kind', 'id', 'name', 'content', 'seen', 'begun', 'base', 'mark'], discard: ['what', 'kind', 'id', 'base'] };
const short = (x: unknown, most: number): boolean => typeof x === 'string' && x.trim() !== '' && x.length <= most, orNull = (x: unknown): boolean => x === null || short(x, 80);
export function turnWords(context: Context, user: User, body: Body) {
  const { db, project } = context, keys = Object.hasOwn(KEYS, String(body.what)) ? KEYS[body.what] : null, save = body.what === 'save';
  if (!keys || Object.keys(body).some((k) => !keys.includes(k)) || !['note', 'skill'].includes(body.kind) || !short(body.id, 120) || /[/\\]/.test(body.id) || !orNull(body.base)
    || (save && (!short(body.name, 120) || typeof body.content !== 'string' || body.content.length > 60_000 || !orNull(body.begun) || !(orNull(body.seen) || Number.isInteger(body.seen)) || !/^[\w-]{8,64}$/.test(String(body.mark))))) throw no('invalid', 'These words cannot be kept: a draft has a title and at most 60,000 characters.', 400);
  const now = rowOf(context, body.kind, body.id);
  if (save ? now?.rev === body.mark : !now) return { ok: true, rev: now?.rev ?? null }; // sent twice
  if ((now?.rev ?? null) !== body.base) throw stale(now);
  if (!save) { drop(context, body.kind, body.id); return { ok: true, rev: null }; }
  db.prepare('INSERT OR REPLACE INTO studio_words (project, kind, id, name, content, seen, begun, rev, by_user, at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)').run(project.id, body.kind, body.id, body.name, body.content, JSON.stringify(body.seen), body.begun, body.mark, user.id, nowIso());
  return { ok: true, rev: body.mark as string };
}
/** Approve of words that are kept here: only of those the page read, and then they are a version and no draft any more */
export function approving<T>(context: Context, kind: 'note' | 'skill', body: Body, approve: () => T): T {
  const of = body.words as { id?: unknown; rev?: unknown } | undefined; if (!of) return approve();
  const now = rowOf(context, kind, of.id); if (!now || now.rev !== of.rev) throw stale(now);
  const out = approve(); drop(context, kind, now.id); return out;
}
