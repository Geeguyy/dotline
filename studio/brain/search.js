// Finding notes by their words, and "Ask Brain": quoted passages of approved notes, with why each was chosen. Plain word matching,
// the same every time: no model, no similarity, no number that looks like one. Ask reads only what an agent may use.
import { refText } from '../resources.js';
import { passages } from './markdown.js';
import { textOf, currentOf, versionAt } from './versions.js';
import { access, inScope, look, restrictedIn } from './scope.js';
import { toShown } from './links.js';

// words that carry no subject in a question
const STOP = new Set('a an and any are as at be been by can could did do does for from had has have how i if in into is it its may me must my no not of on or our shall should so than that the their them then there these they this those to us was we were what when where which who whom whose why will with would you your'.split(' '));
const thai = typeof Intl !== 'undefined' && Intl.Segmenter ? new Intl.Segmenter('th', { granularity: 'word' }) : null;
// pause and pauses, price and prices meet; nothing cleverer than that
const stem = (w) => (w.length <= 3 || /ss$|[\u0e00-\u0e7f]|\d/.test(w) ? w : w.replace(/ies$/, 'y').replace(/(es|s|e)$/, ''));
export function wordsOf(text) {
  const out = [];
  for (const m of String(text).toLowerCase().matchAll(/[\p{L}\p{M}\p{N}]+(?:[.,'’-][\p{L}\p{M}\p{N}]+)*/gu)) {
    if (/[\u0e00-\u0e7f]/.test(m[0]) && thai) out.push(...[...thai.segment(m[0])].filter((s) => s.isWordLike).map((s) => s.segment));
    else out.push(...m[0].split(/['’-]/));
  }
  return out.filter(Boolean);
}
const stems = (text) => new Set(wordsOf(text).map(stem));
// the words of a question that a note has to meet, each once
export function askedWords(q) {
  const seen = new Set();
  return wordsOf(q).filter((w) => !STOP.has(w) && (w.length > 1 || /\p{N}/u.test(w)) && !seen.has(stem(w)) && seen.add(stem(w)));
}

// ---------- the list at the left ----------
// every state, for the person who keeps the notes: all the words typed must stand in title, tags or text (as beginnings or parts)
export function filterNotes(notes, { q = '', type, tag, state } = {}) {
  const parts = q.trim().toLowerCase().split(/\s+/).filter(Boolean);
  return notes.flatMap((it) => {
    if ((type && it.type !== type) || (tag && !(it.tags ?? []).includes(tag)) || (state && it.status !== state)) return [];
    if (!parts.length) return [{ item: it, at: null }];
    const text = toShown(textOf(it), notes);
    const all = `${it.name}\n${(it.tags ?? []).join(' ')}\n${text}`.toLowerCase();
    if (!parts.every((x) => all.includes(x))) return [];
    const at = passages(text).find((x) => parts.some((y) => x.text.toLowerCase().includes(y)));
    const title = parts.every((x) => it.name.toLowerCase().includes(x));
    return [{ item: it, at: at ? { line: at.line, text: at.text } : null, title }];
  }).sort((a, b) => !a.title - !b.title || a.item.name.localeCompare(b.item.name));
}
// folders are the first tags: a note stands once, however many tags it has; one without stands under null, last
export function folders(notes) {
  const tags = [...new Set(notes.flatMap((n) => n.tags?.[0] ?? []))].sort((a, b) => a.localeCompare(b));
  const none = notes.filter((n) => !n.tags?.length);
  return [...tags.map((tag) => ({ tag, notes: notes.filter((n) => n.tags?.[0] === tag) })), ...(none.length ? [{ tag: null, notes: none }] : [])];
}

// ---------- Ask ----------
// sources: null = every note this project may use, or a list of chosen ones ({ id }). A passage counts when it meets at least half of
// the question's words, with the note's title and tags helping; need sets another number.
// The result keeps references and lines, never the text: a version is frozen, so an old answer reads its old words again (quote).
export function ask(d, p, { q, sources = null, kinds = ['brain'], most = 5, need = null }) {
  const words = askedWords(q);
  const restricted = [];
  let items = inScope(d, p, kinds);
  if (sources) {
    for (const s of sources) if (!items.some((it) => it.id === s.id)) restricted.push({ id: s.id });
    items = items.filter((it) => sources.some((s) => s.id === it.id));
  }
  const pool = items.map((it) => ({ it, v: currentOf(it) })).filter((x) => x.v);
  const least = need ?? Math.max(1, Math.ceil(words.length / 2));
  const hits = !words.length ? [] : pool.flatMap(({ it, v }) => {
    const about = stems(`${it.name} ${(it.tags ?? []).join(' ')}`);
    const best = passages(toShown(v.content, items)).map((x) => {
      const here = stems(`${x.sectionTitle ?? ''} ${x.text}`);
      return { x, met: words.filter((w) => here.has(stem(w))), all: words.filter((w) => here.has(stem(w)) || about.has(stem(w))) };
    }).filter((y) => y.all.length >= least && y.met.length).sort((a, b) => b.met.length - a.met.length || b.all.length - a.all.length || a.x.line - b.x.line)[0];
    return best ? [{ ref: refText({ kind: it.kind, id: it.id, version: v.v, ...(best.x.section ? { section: best.x.section } : {}) }), id: it.id, kind: it.kind, version: v.v, line: best.x.line, section: best.x.section, words: best.all, inText: best.met, name: it.name }] : [];
  }).sort((a, b) => b.words.length - a.words.length || b.inText.length - a.inText.length || a.name.localeCompare(b.name)).slice(0, most).map(({ name, ...h }) => h);
  // a note that a person marked as saying something else is shown beside it, asked for or not
  const conflicts = [];
  for (const h of [...hits]) {
    const it = pool.find((x) => x.it.id === h.id && x.it.kind === h.kind).it;
    for (const id of it.conflicts ?? []) {
      const other = pool.find((x) => x.it.id === id && x.it.kind === h.kind);
      if (!other || conflicts.some((c) => c.includes(id) && c.includes(h.id))) continue;
      conflicts.push([h.id, id]);
      if (!hits.some((y) => y.id === id)) {
        const first = passages(other.v.content)[0];
        hits.push({ ref: refText({ kind: h.kind, id, version: other.v.v }), id, kind: h.kind, version: other.v.v, line: first?.line ?? 1, section: null, words: [], inText: [], because: h.id });
      }
    }
  }
  return { q, words, sources: sources?.map((s) => s.id) ?? null, searched: pool.length, hits, conflicts, restricted, locked: sources ? 0 : restrictedIn(d, p, kinds).length, state: conflicts.length ? 'conflict' : hits.length ? 'found' : restricted.length ? 'restricted' : 'none' };
}
// the words a hit points at, read from the frozen version; null when this person may no longer read the note
export function quote(d, p, hit) {
  const x = look(d, p, { kind: hit.kind, id: hit.id, version: hit.version });
  if (!x.version) return null;
  const at = passages(toShown(x.version.content, inScope(d, p))).find((y) => y.line === hit.line);
  return { name: x.item.name, version: x.version.v, text: at?.text ?? '', sectionTitle: at?.sectionTitle ?? null, line: hit.line, source: x.version.source ?? x.item.source, type: x.item.type, now: x.state, newer: currentOf(x.item) && String(currentOf(x.item).v) !== String(x.version.v) ? currentOf(x.item).v : null };
}
// a question as a record, so it has an ID in Runs; an old one is read, never asked again
export const newAsk = ({ seq, project, result, by, at, thread = null, question = null }) => ({ id: `ASK-${String(seq).padStart(3, '0')}`, project, by, at, ...(thread ? { thread } : {}), ...(question ? { question } : {}), result });

// ---------- test questions ----------
// { id, q, sources, expect: { kind: 'note', ref: { kind, id, version } } | { kind: 'none' } | { kind: 'restricted' } }
// Expected beside found. It changes nothing: a newer version is said, the question goes on expecting the one a person named.
export function checkQuestion(d, p, question) {
  const r = ask(d, p, { q: question.q, sources: question.sources ?? null });
  const e = question.expect;
  if (e.kind !== 'note') return { state: r.state === e.kind ? 'as-expected' : 'different', result: r, found: r.hits[0] ?? null };
  const hit = r.hits.find((h) => h.kind === e.ref.kind && h.id === e.ref.id && h.words.length);
  const state = !hit ? 'different' : String(hit.version) !== String(e.ref.version) ? 'other-version' : hit !== r.hits[0] ? 'not-first' : r.conflicts.length ? 'conflict' : 'as-expected';
  return { state, result: r, found: hit ?? r.hits[0] ?? null };
}
