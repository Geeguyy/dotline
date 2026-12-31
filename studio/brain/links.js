// Links between notes. In the kept text a link holds the note's id, [[@protected-pauses]]; a person writes and reads [[Protected
// training pauses]]. So a rename breaks nothing, and an approved version is not touched by it. A title nobody has stays as it was
// written, and can be made into a note. `notes` is always the list this person may see (scope.js inScope).
import { mapLinks } from './markdown.js';
import { textOf } from './versions.js';

const fold = (s) => String(s).trim().toLowerCase().replace(/\s+/g, ' ');
const near = (notes) => [...notes].sort((a, b) => rank(a) - rank(b)); // a title both have: the project's own note first
const rank = (n) => ({ project: 0, company: 1 })[n.scope?.level] ?? 2;
// by title, then by a title it had before (rename keeps them), so words written before the note was renamed still arrive
export function byTitle(notes, title) {
  const t = fold(title), list = near(notes);
  return list.find((n) => fold(n.name) === t) ?? list.find((n) => (n.titles ?? []).some((x) => fold(x) === t)) ?? null;
}
export function target(notes, words) {
  if (!words.startsWith('@')) { const note = byTitle(notes, words); return note ? { note } : { missing: words }; }
  const note = notes.find((n) => n.id === words.slice(1));
  return note ? { note } : { restricted: true }; // gone or out of reach: said the same, without a name
}
export const toKept = (text, notes) => mapLinks(text, (w) => { const n = w.startsWith('@') ? null : byTitle(notes, w); return n ? `[[@${n.id}]]` : null; });
// for reading and editing; what cannot be named keeps its id, so saving again loses nothing
export const toShown = (text, notes) => mapLinks(text, (w) => { const x = target(notes, w); return x.note && byTitle(notes, x.note.name) === x.note ? `[[${x.note.name}]]` : null; });

// takes the tie away and leaves the words: [[Title]] becomes Title
export const unlink = (text, id, name) => mapLinks(text, (w) => (w === `@${id}` || (!w.startsWith('@') && fold(w) === fold(name)) ? name : null));

export function rename(it, name) {
  const next = name.trim();
  if (!next) return { error: 'br.no.title' };
  if (/[[\]\n]/.test(next) || next.startsWith('@')) return { error: 'br.no.titleSigns' };
  return next === it.name ? it : { ...it, name: next, titles: [...(it.titles ?? []).filter((x) => x !== next), it.name] };
}
export const titleTaken = (notes, name, except) => notes.some((n) => n.id !== except && fold(n.name) === fold(name));
export function freeId(taken, name) {
  const base = name.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 48) || 'note';
  let id = base;
  for (let n = 2; taken.includes(id); n++) id = `${base}-${n}`;
  return id;
}

// every link of a text, once per target: { id | missing | restricted, line }
export function linksIn(text, notes) {
  const out = [];
  mapLinks(text, (w, line) => {
    const x = target(notes, w), id = x.note?.id ?? null;
    if (!out.some((o) => (id ? o.id === id : o.words === w))) out.push({ id, words: w, line, ...(x.missing ? { missing: x.missing } : {}), ...(x.restricted ? { restricted: true } : {}) });
    return null;
  });
  return out;
}
export const linksOf = (it, notes) => linksIn(textOf(it), notes).filter((l) => l.id !== it.id);
export const backlinks = (it, notes) => notes.filter((n) => n.id !== it.id && linksOf(n, notes).some((l) => l.id === it.id));

// While typing: what stands after the last open [[ before the caret, and the notes it may mean (those that begin so come first)
export function suggest(text, caret, notes, { except, most = 6 } = {}) {
  const m = /\[\[([^[\]\n]*)$/.exec(text.slice(0, caret));
  if (!m) return null;
  const q = fold(m[1]);
  const hits = notes.filter((n) => n.id !== except && !['rejected', 'archived'].includes(n.status) && fold(n.name).includes(q))
    .sort((a, b) => !fold(a.name).startsWith(q) - !fold(b.name).startsWith(q) || a.name.localeCompare(b.name)).slice(0, most);
  return { from: m.index, q: m[1], hits, make: m[1].trim() && !byTitle(notes, m[1]) ? m[1].trim() : null };
}
export function take(text, caret, s, name) {
  const rest = text.slice(caret).replace(/^[^[\]\n]*\]\]/, '');
  const put = `[[${name}]]`;
  return { text: text.slice(0, s.from) + put + rest, caret: s.from + put.length };
}
