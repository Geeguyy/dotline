// Which Skill and Brain a step holds: choosing one at an exact version, what is wrong with a pinned one and how to mend it, and moving
// chosen steps to a newer version. A pin is never replaced by the latest on its own. Every edit gives new nodes and leaves the old.
// On a reference: optional: true when the step can do without it (required is the rule, so older pins read as required).
import { refText, sectionsOf, cmpV } from '../resources.js';
import { parse, plain, sectionText } from '../brain/markdown.js';
import { currentOf, usable } from '../brain/versions.js';
import { inScope, look } from '../brain/scope.js';
import { ask } from '../brain/search.js';

export const contextOf = (n) => [...(n.skill ? [n.skill] : []), ...(n.brain ?? [])];
export const sectionList = (kind, text) => (kind === 'skill' ? sectionsOf(text).map(({ id, title }) => ({ id, title })) : parse(text).filter((b) => b.t === 'h').map((b) => ({ id: b.id, title: plain(b.kids) })));
export const hasSection = (kind, text, id) => !id || (kind === 'skill' ? sectionList(kind, text).some((s) => s.id === id) : sectionText(text, id) != null);

// what may be chosen for a step: approved items in scope, each with its approved versions, newest first. waiting: how many are not approved
export function offer(d, p, kind, { q = '' } = {}) {
  const all = inScope(d, p, [kind]), parts = q.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const rows = all.filter((it) => currentOf(it)).filter((it) => parts.every((x) => `${it.name} ${(it.tags ?? []).join(' ')} ${currentOf(it).content}`.toLowerCase().includes(x)))
    .map((it) => ({ item: it, versions: it.versions.filter((v) => usable(it, v)).sort((a, b) => cmpV(b.v, a.v)).map((v) => v.v), sections: sectionList(kind, currentOf(it).content) }));
  return { rows, waiting: all.filter((it) => !currentOf(it) && ['draft', 'proposed'].includes(it.status)).length };
}

const same = (a, b) => a.kind === b.kind && a.id === b.id;
export function bind(d, p, n, r, { optional = false } = {}) {
  const x = look(d, p, r);
  if (x.state !== 'approved') return { error: `bd.${x.state}` };
  if (!hasSection(r.kind, x.version.content ?? '', r.section)) return { error: 'bd.noSection' };
  const ref = { kind: r.kind, id: r.id, version: String(r.version), ...(r.section ? { section: r.section } : {}), ...(optional ? { optional: true } : {}) };
  if (r.kind === 'skill') return { ...n, skill: ref };
  const list = n.brain ?? [];
  return { ...n, brain: list.some((b) => same(b, ref)) ? list.map((b) => (same(b, ref) ? ref : b)) : [...list, ref] };
}
export function unbind(n, r) {
  if (r.kind === 'skill') { const { skill, ...rest } = n; return rest; }
  return { ...n, brain: (n.brain ?? []).filter((b) => !same(b, r)) };
}

// A pinned item that may not be used, with the way to mend it. The same rows for the inspector, Validate, the preflight and Overview.
const MEND = { draft: 'approve', revoked: 'choose', archived: 'choose', retired: 'choose', restricted: 'takeOff', missing: 'takeOff' };
export function problemsOf(d, p, n) {
  if (d.live && !p.live?.knows) return []; // the live app reads the notes and Skills of the project that is open: of another one nothing is said
  return contextOf(n).flatMap((r) => {
    const x = look(d, p, r);
    if (x.state === 'approved') return hasSection(r.kind, x.version.content ?? '', r.section) ? [] : [{ step: n.id, stepName: n.name, ref: r, state: 'noSection', mend: 'choose', optional: !!r.optional, name: x.item.name }];
    const now = x.item ? currentOf(x.item) : null; // named as a choice, never taken
    return [{ step: n.id, stepName: n.name, ref: r, state: x.state, mend: x.state === 'draft' && now ? 'choose' : MEND[x.state], optional: !!r.optional, name: x.state === 'restricted' ? null : x.item?.name ?? r.id, ...(now ? { other: now.v } : {}) }];
  });
}
// every pinned version of the draft once, with its steps, its state and the newer approved version if there is one
export function pinned(d, p, g) {
  const out = new Map();
  for (const n of g.nodes) for (const r of contextOf(n)) {
    const key = refText({ kind: r.kind, id: r.id, version: r.version });
    if (!out.has(key)) {
      const x = look(d, p, r), now = x.item && currentOf(x.item);
      out.set(key, { key, ref: { kind: r.kind, id: r.id, version: r.version }, name: x.item?.name ?? null, state: x.state, newer: now && cmpV(now.v, r.version) > 0 ? now.v : null, steps: [] });
    }
    out.get(key).steps.push({ step: n.id, stepName: n.name, section: r.section ?? null, optional: !!r.optional });
  }
  return [...out.values()].sort((a, b) => (a.state === 'approved') - (b.state === 'approved') || !a.newer - !b.newer || (a.key < b.key ? -1 : 1));
}
// Moves the ticked steps, and only them, from one version of an item to another. One result, so one undo takes it back.
export function replaceIn(d, p, g, r, toVersion, stepIds) {
  const to = look(d, p, { kind: r.kind, id: r.id, version: toVersion });
  if (to.state !== 'approved') return { error: `bd.${to.state}` };
  const lost = [];
  let moved = 0;
  const nodes = g.nodes.map((n) => {
    if (!stepIds.includes(n.id)) return n;
    const swap = (x) => {
      if (!same(x, r) || String(x.version) !== String(r.version)) return x;
      if (!hasSection(x.kind, to.version.content ?? '', x.section)) { lost.push({ step: n.id, section: x.section }); return x; }
      moved++;
      return { ...x, version: String(toVersion) };
    };
    return { ...n, ...(n.skill ? { skill: swap(n.skill) } : {}), ...(n.brain ? { brain: n.brain.map(swap) } : {}) };
  });
  return lost.length ? { error: 'bd.noSection', lost } : moved ? { ...g, nodes } : { error: 'bd.nothing' };
}
// Notes that speak of what a step does, by its words: for the Architect to propose. A person accepts each.
export function proposeFor(d, p, n) {
  const has = new Set((n.brain ?? []).map((r) => r.id));
  return ask(d, p, { q: `${n.name} ${n.purpose ?? ''}`, need: 2, most: 3 }).hits.filter((h) => !has.has(h.id) && h.words.length).map((h) => ({ step: n.id, ref: { kind: 'brain', id: h.id, version: h.version }, words: h.words }));
}
