// From work to knowledge: a message, a run or a verdict becomes a proposal, a proposal becomes a note only when a person says yes.
// A proposal is an item of the same catalogue in state "proposed", or the proposed next version of one; there is no second list.
import { newItem, propose, approve, reject, setConflict, edit, textOf, latestApproved } from './versions.js';
import { ask } from './search.js';
import { toKept } from './links.js';

export const sourceOfMessage = ({ thread, msg, by, at }) => ({ kind: 'message', thread, msg, by, at });
// what the run says about itself is kept with the source for good: 'passed' only when it was decided so
export function sourceOfRun({ run, step = null, check = null, verdict, by, at }) {
  const standing = verdict === 'pass' ? 'passed' : verdict === 'fail' ? 'failed' : 'unreviewed';
  return { kind: 'run', run, ...(step ? { step } : {}), ...(check ? { check } : {}), standing, by, at };
}
export const unproven = (source) => source?.kind === 'run' && source.standing !== 'passed';
// types that say "this is so": they need more than a run that did not pass
const FIRM = ['fact', 'decision', 'constraint'];

// the first line or sentence, short enough for a title
export function titleFrom(text) {
  const s = String(text).replace(/^[#>\s*-]+/, '').split(/\n|(?<=[.!?])\s/)[0].replace(/[[\]]/g, '').trim();
  return s.length <= 60 ? s.replace(/[.:;,]$/, '') : `${s.slice(0, 60).replace(/\s+\S*$/, '')}…`;
}
// notes that speak of the same thing: shown to the person, who says whether a rule changes. Nothing is decided here.
export const mayTouch = (d, p, text) => ask(d, p, { q: text, most: 3, need: 2 }).hits.map((h) => ({ kind: h.kind, id: h.id, version: h.version, words: h.words }));

// changes: null for a note of its own · { id, how: 'version' } to put it into that note's next version · { id, how: 'beside' } for a
// note of its own that says something else than that one. Gives { item } (the new or changed item).
export function makeProposal({ id, name = '', type = 'lesson', content, why = '', source, project, notes, changes = null, tags = [] }, { by, at }) {
  const text = toKept(content.trim(), notes);
  if (!text) return { error: 'br.no.empty' };
  const old = changes ? notes.find((n) => n.id === changes.id) : null;
  if (changes && !old) return { error: 'br.no.rule' };
  if (changes?.how === 'version') { const item = propose(old, { content: text, by, at, source, why }); return item.error ? item : { item }; }
  if (unproven(source) && FIRM.includes(type)) return { error: 'br.no.unproven' };
  const item = newItem({ id, type, name: name.trim() || titleFrom(text), scope: { level: 'project', id: project }, owner: by, source, tags, content: text, proposed: true, why }, at);
  return { item: changes ? { ...item, against: old.id } : item };
}
// The person's words may be changed first (text). A note that goes against another marks both, and neither wins.
export function accept(item, { by, at, text = null, notes = [], change }) {
  let it = item;
  if (!it.draft?.proposed) return { error: 'br.no.noProposal' };
  if (text != null) { it = edit(it, toKept(text, notes), { by, at }); if (it.error) return it; }
  if (!it.draft) return { error: 'br.no.same' };
  const { against, ...done } = approve(it, { by, at, change: change || (item.versions.length ? 'From a proposal' : undefined) });
  if (done.error) return done;
  const other = against ? notes.find((n) => n.id === against) : null;
  if (!other) return { items: [done] };
  const pair = setConflict(done, other);
  return { items: pair, conflict: other.id };
}
export const refuse = (item, how) => { const it = reject(item, how); return it.error ? it : { items: [it] }; };
// what a decision would change, for the page: the words of now and the words proposed
export const change = (item) => ({ from: latestApproved(item)?.content ?? '', to: textOf(item) });
