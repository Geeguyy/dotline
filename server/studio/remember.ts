// "Remember this": the note an answer offered (meant.ts noteIn) as a card, and the person's press on it. Until that press nothing is written of it anywhere but in the answer itself. The press goes the way of every
// note: the owner's is the approval (quality/notes.ts saveNote), anybody else's words wait in Brain as a draft (words.ts) for the owner, who is named. What was pressed is kept with the run of the answer.
import crypto from 'node:crypto';
import { ownerIdOf } from '../access.ts';
import { keep, keptOf } from '../appAgents/trace.ts';
import type { User } from '../auth.ts';
import { listNotes, noteBody } from '../brain.ts';
import type { Context } from '../context.ts';
import { skillsPage } from '../quality/library.ts';
import { findNote, isRule, saveNote, sourceId } from '../quality/notes.ts';
import { nowIso, Refusal } from '../util.ts';
import { KINDS, noteIn, type Offered } from './meant.ts';
import { turnWords } from './words.ts';

type Item = Record<string, any>;
const no = (code: string, words: string, status = 409, more: Item = {}): Refusal => new Refusal(words, status, { code: `note_${code}`, ...more });
const WHOLE = 1200; // as much of a note as the agent was shown (facts.ts): a longer one is never written anew from what it saw, the words go under it
const ownerName = (context: Context): string => { const id = ownerIdOf(context.db, context.project.id); return (context.db.prepare('SELECT display_name AS name FROM users WHERE id = ?').get(id) as { name: string } | undefined)?.name ?? 'the owner of the project'; };
const under = (old: string, more: string): string => `${old}\n\n${more}`;

/** the card as it stands now: what is offered, the notes there are that speak of the same, and what became of it */
export function offeredNow(context: Context, user: User, run: string, n: Offered) {
  const done = keptOf(context.db, run)?.kept?.note as Item | undefined, base = { name: n.name, kind: n.kind, text: n.text, state: done?.state ?? 'open', ...(done ? { as: done.name, by: done.by, at: done.at, id: done.id ?? null } : {}), approver: ownerIdOf(context.db, context.project.id) === user.id ? null : ownerName(context) };
  if (done) return { ...base, renews: null, near: [], skills: [] };
  const all = listNotes(context.project.brainDir).filter((x) => !isRule(x.text)), low = (x: string) => x.trim().toLowerCase(), named = all.find((x) => low(x.name) === low(n.renews)) ?? all.find((x) => low(x.name) === low(n.name));
  let near: string[] = []; try { const q = findNote(context, { question: `${n.name} ${n.text}` }); near = q.found.filter((f) => f.has.length >= q.words.length * 0.6).map((f) => f.name); } catch { /* nothing to look by: no note is near */ }
  const names = [...new Set([...(named ? [named.name] : []), ...near])].filter((x) => all.some((y) => y.name === x)), words = new Set(low(`${n.name} ${n.text}`).split(/[^\p{L}\p{M}\p{N}]+/u));
  const skills = ((skillsPage(context) as Item).skills as Item[]).filter((s) => { const own = low(s.name).split(/[^\p{L}\p{M}\p{N}]+/u).filter((x) => x.length > 2); return own.length > 0 && own.every((x) => words.has(x)); }).map((s) => ({ id: s.id, name: s.name }));
  return { ...base, renews: named?.name ?? null, skills, near: names.map((name) => { const x = all.find((y) => y.name === name)!, text = noteBody(x.text).trim(); return { name, seen: x.hash, text, to: name === named?.name && text.length <= WHOLE ? n.text : under(text, n.text) }; }) };
}

export function keepNote(context: Context, user: User, body: Item) {
  const { db, project } = context, run = String(body.run ?? ''), what = body.what, keys = what === 'save' ? ['run', 'what', 'name', 'kind', 'text', 'renews', 'seen'] : ['run', 'what'];
  if (!['save', 'cancel'].includes(what) || Object.keys(body).some((k) => !keys.includes(k))) throw no('invalid', 'There is no such press.', 400);
  const row = db.prepare('SELECT answer, at FROM studio_asks WHERE project = ? AND run_id = ?').get(project.id, run) as { answer: string; at: string } | undefined, kept = keptOf(db, run)?.kept as Item | null | undefined;
  if (!row || !noteIn(row.answer).note) throw no('gone', 'This card is not in the thread any more.', 404);
  if (kept?.note) throw no('closed', 'This was decided already.');
  const end = (state: string, name: string, id: string | null = null) => { keep(db, run, { ...(kept ?? {}), note: { state, name, id, by: user.displayName, at: nowIso() } }); return { ok: true, state, name, id }; };
  if (what === 'cancel') return end('cancelled', noteIn(row.answer).note!.name);
  const name = String(body.name ?? '').replace(/\s+/g, ' ').trim().normalize('NFC'), text = String(body.text ?? '').trim(), kind = KINDS.includes(body.kind) ? body.kind : 'note', renews = body.renews ? String(body.renews) : null, all = listNotes(project.brainDir), old = renews ? all.find((n) => n.name === renews) : null;
  if (!text || text.length > 60_000 || (!renews && (!name || [...name].length > 60 || /[/\\]|^\./.test(name)))) throw no('invalid', 'A note has a title of at most 60 characters, without / or \\, and words to keep.', 400);
  if (renews && (!old || old.hash !== body.seen)) throw no('moved', `“${renews}” was changed or taken away since this card was read, so nothing was saved. Look at the note as it is now.`, 409, { stale: true });
  if (!renews && all.some((n) => n.name.toLowerCase() === name.toLowerCase())) throw no('there', `There is a note “${name}” already. Renew it, or give this one another title.`);
  const to = old?.name ?? name, source = `chat · ${kind} · ${user.displayName} · ${row.at.slice(0, 10)} · ${run}`;
  if (ownerIdOf(db, project.id) === user.id) return end('saved', to, saveNote(context, user, { name: to, text, why: 'Saved from the talk', source, seen: old?.hash ?? null, approve: true }).id);
  const id = sourceId(to, old?.text ?? ''); turnWords(context, user, { what: 'save', kind: 'note', id, name: to, content: text, seen: old?.hash ?? null, begun: null, base: null, mark: `chat-${crypto.randomBytes(8).toString('hex')}` });
  return { ...end('proposed', to, id), approver: ownerName(context) };
}
