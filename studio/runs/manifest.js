// The context of a test, pinned at its start, and what became of it. Five words that are never mixed: available (it may be used),
// pinned (chosen for a step of this test), retrieved (found and handed over; the preview saw it), read (opened by its reference; the
// preview saw the call), claimed (the client says it used it). None of them says that it was followed: only a check shows that.
import { refText, itemOf } from '../resources.js';
import { sampleHash } from '../testing/pins.js';
import { sectionText, passages } from '../brain/markdown.js';
import { currentOf, versionAt } from '../brain/versions.js';
import { look, access } from '../brain/scope.js';
import { ask } from '../brain/search.js';
import { contextOf, problemsOf } from '../skills/bind.js';

const bare = (r) => ({ kind: r.kind, id: r.id, version: String(r.version), ...(r.section ? { section: r.section } : {}) });
const textAt = (v, section) => (section ? sectionText(v.content ?? '', section) : v.content ?? '');

// A required item that may not be used stops the start, named with its mend; an optional one is left out and said. Nothing is swapped.
export function makeManifest(d, p, { run, revision, graph }, at) {
  const problems = graph.nodes.flatMap((n) => problemsOf(d, p, n));
  if (problems.some((x) => !x.optional)) return { error: problems.filter((x) => !x.optional) };
  const bad = (n, r) => problems.some((x) => x.step === n.id && refText(x.ref) === refText(r));
  const items = graph.nodes.flatMap((n) => contextOf(n).filter((r) => !bad(n, r)).map((r) => {
    const x = look(d, p, r);
    return { step: n.id, stepName: n.name, ref: refText(bare(r)), ...bare(r), section: r.section ?? null, required: !r.optional, name: x.item.name, approval: x.version.approval, hash: sampleHash(textAt(x.version, r.section)) };
  }));
  return { run, project: p.id, revision, at, items, left: problems.map((x) => ({ step: x.step, ref: refText(x.ref), state: x.state })), expects: items.filter((x) => x.required).map((x) => ({ id: `read:${x.step}:${x.ref}`, step: x.step, ref: x.ref })) };
}
// The same pins for another run (a repeat of an old one): copied, so it still holds the versions of before.
export const again = (man, { run, at }) => ({ ...structuredClone(man), run, at });

// ---------- the scoped calls a client may make ----------
// call: { tool: 'list_context' | 'search_context' | 'read_context' | 'finish', step, ref, section, q, used } → { ok, result, event }
// Only what is pinned for that step is answered. Anything else, another version too, is refused in the same words, with no hint of it.
export function serve(d, man, call, { at, by }) {
  const p = d.projects[man.project], mine = man.items.filter((x) => x.step === call.step);
  const ev = (kind, more) => ({ at, by, step: call.step ?? null, kind, ...more });
  const refuse = (why, ref = call.ref) => ({ ok: false, result: { error: why }, event: ev('refused', { ref, why }) });
  // an approval taken back after the start: the client is told to stop and ask, and gets no newer version instead
  const gone = (x) => { const s = look(d, p, x).state; return s === 'approved' ? null : s; };
  if (call.tool === 'finish') return { ok: true, result: { claimed: call.used ?? [] }, event: ev('claimed', { refs: (call.used ?? []).filter((r) => man.items.some((x) => x.ref === r)), other: (call.used ?? []).filter((r) => !man.items.some((x) => x.ref === r)) }) };
  if (call.tool === 'list_context') return { ok: true, result: { items: mine.map((x) => ({ ref: x.ref, name: x.name, required: x.required })) }, event: ev('listed', { refs: mine.map((x) => x.ref) }) };
  if (call.tool === 'search_context') {
    const live = mine.filter((x) => !gone(x)), hits = [];
    for (const x of live) {
      const v = versionAt(itemOf(d, x.kind, x.id), x.version), words = ask(probe(x, v), p, { q: call.q, kinds: [x.kind], need: 1 }).hits[0];
      if (words) hits.push({ ref: x.ref, line: words.line, words: words.words, text: passages(v.content).find((y) => y.line === words.line)?.text ?? '' });
    }
    return { ok: true, result: { hits }, event: ev('retrieved', { q: call.q, hits: hits.map(({ ref, line, words }) => ({ ref, line, words })) }) };
  }
  if (call.tool === 'read_context') {
    const x = mine.find((y) => y.ref === call.ref) ?? mine.find((y) => call.section && !y.section && `${y.ref}#${call.section}` === call.ref);
    if (!x) return refuse('notPinned');
    const s = gone(x);
    if (s) return refuse(s);
    const section = x.section ?? call.section ?? null, text = textAt(versionAt(itemOf(d, x.kind, x.id), x.version), section);
    if (text == null) return refuse('noSection');
    return { ok: true, result: { ref: x.ref, version: x.version, ...(section ? { section } : {}), text }, event: ev('read', { ref: x.ref, version: x.version, section, hash: sampleHash(text) }) };
  }
  return refuse('noTool');
}
// a world of one item at one version, so the search of a pinned text is the one search there is
const probe = (x, v) => ({ me: 'client', people: {}, projects: {}, [x.kind === 'skill' ? 'skills' : 'brain']: { [x.id]: { id: x.id, kind: x.kind, name: x.name, scope: { level: 'platform' }, status: 'approved', versions: [v] } } });

// What the made-up client does with the context, by the preview's control: reads all of it, leaves a required one out, asks for the
// newest version, or only says that it used it. The rows are calls; serve answers each.
export const READINGS = ['reads', 'skips', 'asksLatest', 'onlySays'];
export function clientCalls(d, man, reading = 'reads') {
  const steps = [...new Set(man.items.map((x) => x.step))], req = man.items.filter((x) => x.required);
  const left = reading === 'skips' ? (req.findLast((x) => x.kind === 'brain') ?? req.at(-1)) : null;
  const calls = [];
  for (const step of steps) {
    calls.push({ tool: 'list_context', step });
    for (const x of man.items.filter((y) => y.step === step)) {
      if (reading === 'onlySays' || (left && x.ref === left.ref)) continue; // the piece it leaves out, it leaves out at every step
      const now = currentOf(itemOf(d, x.kind, x.id));
      if (reading === 'asksLatest' && now && now.v !== x.version) calls.push({ tool: 'read_context', step, ref: refText({ ...bare(x), version: now.v }) });
      else calls.push({ tool: 'read_context', step, ref: x.ref });
    }
  }
  return [...calls, { tool: 'finish', used: [...new Set(man.items.map((x) => x.ref))] }];
}

// the calls of one test with their answers, ready for the preview's client to play. Nothing for a test from before context was pinned
export const readContext = (d, pin, reading) => (pin.context?.items?.length ? clientCalls(d, pin.context, reading).map((call) => ({ call, ...serve(d, pin.context, call, { at: null, by: 'preview' }) })) : []);

// ---------- what the trace shows ----------
export function usageOf(man, events) {
  return man.items.map((x) => {
    const mine = events.filter((e) => e.step === x.step);
    const got = mine.find((e) => e.kind === 'retrieved' && e.hits.some((h) => h.ref === x.ref)), read = mine.find((e) => e.kind === 'read' && e.ref === x.ref);
    const said = events.find((e) => e.kind === 'claimed' && e.refs.includes(x.ref)), no = mine.find((e) => e.kind === 'refused' && e.ref === x.ref);
    return { ...x, retrieved: got ? { at: got.at, by: got.by, line: got.hits.find((h) => h.ref === x.ref).line } : null, read: read ? { at: read.at, by: read.by, section: read.section } : null, claimed: said ? { at: said.at, by: said.by } : null, refused: no ? { at: no.at, why: no.why } : null };
  });
}
// The reads a test owes, as evidence rows like the others: seen by the preview, or missing. A claim does not fill one.
export const readEvidence = (man, events) => usageOf(man, events).filter((x) => x.required).map((x) => ({ id: `read:${x.step}:${x.ref}`, step: x.step, stepName: x.stepName, kind: 'source', by: 'client', ref: x.ref, name: x.name, status: x.read ? 'received' : x.refused ? 'refused' : 'missing', ...(x.read ? { at: x.read.at } : x.refused ? { at: x.refused.at, why: x.refused.why } : x.claimed ? { claimed: true } : {}) }));
// The words that were handed over: the pinned version is frozen, so an old run shows what it had. Null when this person may not read it.
export function handedOver(d, p, x) {
  const it = itemOf(d, x.kind, x.id);
  if (!it || access(d, it, p) !== 'ok') return null;
  const v = versionAt(it, x.version);
  return v ? textAt(v, x.section ?? x.read?.section ?? null) : null;
}
// What has changed since, said beside the old pin and changing nothing in it: revoked since, put aside since, a newer version.
export function sinceOf(d, p, x, man) {
  const s = look(d, p, x), now = s.item ? currentOf(s.item) : null;
  const revoked = s.version?.revoked && s.version.revoked.at >= man.at ? s.version.revoked : null;
  return { state: s.state, revoked, newer: now && String(now.v) !== String(x.version) ? now.v : null };
}
