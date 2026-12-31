// The life of a note, a Skill and a file: a working draft that may be edited, versions that never change, and the approval each version
// carries. One set of functions for the three kinds. Every function gives a new item and leaves the old one, or gives { error }.
//   item: { …, status, versions: [{ v, at, by, change, content, approval: { by, at } | null, revoked?: { by, at, why } }],
//           draft?: { content, at, by, base, change?, proposed?, source?, why? }, rejected?: [...], conflicts?: [id] }
// status: brain draft · proposed · approved · rejected · revoked · archived; skill draft · approved · retired; file approved · archived.
// It always says the state of the item, and a word on screen is made from it.
import { versionsOf, latestOf } from '../resources.js';

export const STATES = { brain: ['draft', 'proposed', 'approved', 'rejected', 'revoked', 'archived'], skill: ['draft', 'approved', 'retired'], file: ['approved', 'archived'] };
const OUT = ['archived', 'retired']; // put aside as a whole: no version may be used, none is lost
export const versionAt = (it, v) => (it?.versions ?? []).find((x) => String(x.v) === String(v)) ?? null;
export const isApproved = (v) => !!v?.approval && !v.revoked;
// what the agents, steps and tests may use: an approved version of an item that is not put aside
export const usable = (it, v) => !!it && !OUT.includes(it.status) && isApproved(typeof v === 'object' ? v : versionAt(it, v));
export const currentOf = (it) => versionsOf(it).findLast((v) => usable(it, v)) ?? null;
// the state of one version, in the words of the item's kind
export function versionState(it, v) {
  const x = versionAt(it, v);
  if (!x) return 'missing';
  if (x.revoked) return 'revoked';
  if (OUT.includes(it.status)) return it.status;
  return x.approval ? 'approved' : 'draft';
}
// what the page shows and edits: the working draft when there is one, else the newest version
export const textOf = (it) => it?.draft?.content ?? latestOf(it)?.content ?? '';
export const updatedOf = (it) => { const v = latestOf(it), x = it?.draft && (!v || it.draft.at > v.at) ? it.draft : v; return x ? { at: x.at, by: x.by } : null; };
const nextV = (it) => String(Math.max(0, ...(it.versions ?? []).map((x) => parseInt(x.v, 10) || 0)) + 1);
const no = (key) => ({ error: key });
const settled = (it) => { const { draft, ...rest } = it; return { ...rest, status: restingStatus(rest) }; };
function restingStatus(it) {
  if (OUT.includes(it.status)) return it.status;
  const vs = it.versions ?? [];
  if (vs.some(isApproved)) return 'approved';
  if (vs.some((v) => v.revoked)) return 'revoked';
  return it.rejected?.length ? 'rejected' : 'draft';
}

export const newItem = ({ id, kind = 'brain', type, name, scope, owner, source, tags = [], content = '', proposed = false, why }, at) => ({
  id, kind, ...(type ? { type } : {}), name, scope, owner, status: proposed ? 'proposed' : 'draft', source, tags, versions: [],
  draft: { content, at, by: owner, base: null, ...(proposed ? { proposed: true } : {}), ...(why ? { why } : {}) },
});

// Editing starts a working draft from the newest version. It never touches that version.
export function edit(it, content, { by, at }) {
  if (OUT.includes(it.status)) return no('br.no.aside');
  const base = it.draft ? it.draft.base : latestOf(it)?.v ?? null;
  if (base != null && content === versionAt(it, base)?.content) return settled(it); // back to what is saved: nothing is being edited
  const draft = { ...(it.draft ?? {}), content, by, at, base };
  return { ...it, draft, status: ['rejected', 'draft'].includes(it.status) ? 'draft' : it.status };
}
export const discard = (it) => (!it.draft ? no('br.no.noDraft') : !it.versions?.length ? no('br.no.onlyDraft') : settled(it));
// asks a person to decide: a new note, or the next version of one
export function propose(it, { content, by, at, source, why }) {
  if (OUT.includes(it.status)) return no('br.no.aside');
  if (it.draft && !it.draft.proposed) return no('br.no.editing');
  const base = latestOf(it)?.v ?? null;
  return { ...it, draft: { content, by, at, base, proposed: true, ...(source ? { source } : {}), ...(why ? { why } : {}) }, status: isApproved(latestOf(it)) ? it.status : 'proposed' };
}
// A person's yes: the draft becomes the next version, frozen with who and when. Without a draft it is the newest version that is
// approved (a Skill as it was imported), and that version gets its approval; one that was approved or revoked stays as it is.
export function approve(it, { by, at, change }) {
  if (OUT.includes(it.status)) return no('br.no.aside');
  const approval = { by, at };
  if (it.draft) {
    if (!it.draft.content.trim()) return no('br.no.empty');
    const { draft, ...rest } = it;
    const v = { v: nextV(it), at, by: draft.by, change: change || draft.change || (it.versions.length ? 'Edited' : 'First version'), content: draft.content, approval, ...(draft.source ? { source: draft.source } : {}) };
    return { ...rest, status: 'approved', versions: [...it.versions, v] };
  }
  const last = latestOf(it);
  if (!last || last.approval) return no('br.no.nothing');
  return { ...it, status: 'approved', versions: it.versions.map((x) => (x === last ? { ...x, approval } : x)) };
}
// A no to a proposal: its words are kept with who and why, and nobody finds them as knowledge.
export function reject(it, { by, at, why }) {
  if (!it.draft?.proposed) return no('br.no.noProposal');
  const { draft, ...rest } = it;
  const out = { ...rest, rejected: [...(it.rejected ?? []), { content: draft.content, by, at, why: why ?? '', ...(draft.source ? { source: draft.source } : {}) }] };
  return { ...out, status: restingStatus(out) };
}
// Takes the approval back from every version. Pins that name them stay, and say so.
export function revoke(it, { by, at, why }) {
  if (!it.versions?.some(isApproved)) return no('br.no.notApproved');
  return { ...it, status: 'revoked', versions: it.versions.map((v) => (isApproved(v) ? { ...v, revoked: { by, at, why: why ?? '' } } : v)) };
}
export const aside = (it, { by, at }) => (OUT.includes(it.status) ? no('br.no.aside') : { ...it, status: it.kind === 'skill' ? 'retired' : 'archived', aside: { by, at, was: it.status } });
export function bringBack(it) {
  if (!OUT.includes(it.status)) return no('br.no.notAside');
  const { aside: a, ...rest } = it;
  const back = { ...rest, status: 'draft' };
  return { ...back, status: it.draft?.proposed && !it.versions.some(isApproved) ? 'proposed' : restingStatus(back) };
}
// Two notes that say different things: a person says so, both carry it until one is changed and the mark is taken off.
export function setConflict(a, b, on = true) {
  if (a.id === b.id) return no('br.no.self');
  const put = (x, id) => { const list = (x.conflicts ?? []).filter((c) => c !== id); return { ...x, conflicts: on ? [...list, id] : list }; };
  return [put(a, b.id), put(b, a.id)];
}

// Items saved before versions carried an approval: a version of an approved item gets the approval it had without saying so. Run once when data is loaded.
export function complete(it) {
  const status = it.status === 'outdated' ? 'archived' : it.status;
  const was = ['approved', 'outdated', 'retired'].includes(it.status);
  return { ...it, status, tags: it.tags ?? [], versions: (it.versions ?? []).map((v) => ('approval' in v ? v : { ...v, approval: was ? { by: it.owner, at: v.at } : null })) };
}
export const latestApproved = (it) => versionsOf(it).findLast(isApproved) ?? null;
