// The pin of an external test: the content of the draft, the case and the files at the moment of pinning, never their names only.
// An edit on the canvas afterwards changes no pin. Also: what evidence a pinned draft asks for, and who hands it back.
// Pure functions, no DOM; reasons are word keys with their values, so words.js stays the one place of words.
import * as G from '../workflow/graph.js';
import { checkWorkflow } from '../workflow/validate.js';
import { refsOf, refText, executorOf, toolsOf, toolOk } from '../resources.js';
import { fileSetsOf, slotsOf } from './files.js';
import { modeId, modeOf } from '../mode.js';
import { evidenceOf, checksOf, isWork, stepRevision } from '../workflow/contract.js';
import { setCases, setVersion } from './sets.js';
import { contextOf, problemsOf } from '../skills/bind.js';
import { look } from '../brain/scope.js';
import { w } from '../words.js';
import { makeManifest } from '../runs/manifest.js';

const graphOf = (d, p) => d.graphs[p.graph] ?? { nodes: [], edges: [], groups: [] };
const copy = (x) => structuredClone(x);
export const sampleHash = (x) => `sample-${G.hash(typeof x === 'string' ? x : JSON.stringify(x))}`;

// the cases of this project, at the newest version of its set
export const casesOf = (d, p) => setCases(d, p);
// the evaluators a case is checked with, each with its settings of now: copied into the pin
export function evaluatorsFor(d, p, caseId) {
  return (d.evaluators?.[p.id] ?? []).filter((e) => !e.versions.at(-1).off).map((e) => { const v = e.versions.at(-1); return { id: e.id, kind: e.kind, name: e.name, critical: e.critical, v: v.v, params: v.params, map: v.map, cases: v.cases }; }).filter((e) => !e.cases || e.cases.includes(caseId)).map(({ cases, ...e }) => copy(e));
}

export { fileSetsOf, slotsOf };

// the revision of a draft: its steps, lines and loops, without the places on the canvas
export function revisionOf(g) {
  const sigs = Object.entries(G.signatures(g)).sort(([a], [b]) => (a < b ? -1 : 1));
  const lines = g.edges.map((e) => `${e.from}>${e.to}:${e.label ?? ''}`).sort();
  const loops = g.groups.filter((x) => x.kind === 'loop').map((x) => [x.id, x.label, x.collect ?? null, [...x.nodes].sort()]);
  return G.hash(JSON.stringify([sigs, lines, loops])).padStart(6, '0').slice(0, 6);
}

// what a draft lacks to run today, each named once
export function draftVerdict(d, p) {
  const r = checkWorkflow(d, p);
  return { designOk: r.designOk, items: r.design.flatMap((c) => c.items).filter((i) => !i.soft), design: r.design.flatMap((c) => c.items).filter((i) => !i.soft).map((i) => i.text), lacks: r.ready.flatMap((c) => c.items).map((i) => ({ kind: i.kind, node: i.node, text: i.text, ...(i.soft ? { soft: true } : {}) })) };
}

// may this draft, case and file set be pinned? every reason why not
const contextFor = (d, p, graph, revision, at) => makeManifest(d, p, { run: null, revision, graph }, at);
export function canPin(d, p, { caseId, filesId } = {}) {
  const g = graphOf(d, p);
  const why = [];
  if (p.archived || !['owner', 'editor'].includes(p.roles?.[d.me])) why.push({ key: 'xt.no.role' });
  if (!g.nodes.length) why.push({ key: 'xt.no.empty' });
  else {
    const v = draftVerdict(d, p);
    if (!v.designOk) why.push({ key: v.design.length === 1 ? 'xt.no.designOne' : 'xt.no.design', vars: { n: v.design.length }, items: v.design });
  }
  const pins = modeOf(p).contract ? g.nodes.flatMap((n) => problemsOf(d, p, n)).filter((x) => !x.optional) : [];
  if (pins.length) why.push({ key: 'xt.no.context', pins });
  if (!casesOf(d, p).length) why.push({ key: 'xt.no.cases' });
  else if (!casesOf(d, p).some((c) => c.id === caseId)) why.push({ key: 'xt.no.case' });
  if (!fileSetsOf(d, p).length) why.push({ key: 'xt.no.files' });
  else if (!fileSetsOf(d, p).some((s) => s.id === filesId)) why.push({ key: 'xt.no.fileSet' });
  return { ok: !why.length, why };
}

// from: the pin of an earlier run. Its draft, with the versions it had, is tested again; case, files and evaluators are of now
export function makePin(d, p, { caseId, filesId, from = null }, at) {
  const ok = canPin(d, p, { caseId, filesId });
  if (!ok.ok && !(from && ok.why.every((x) => /^xt\.no\.(design|context)/.test(x.key)))) return { error: ok.why };
  if (from) return { ...copy(from), at, by: d.me, ...caseAndFiles(d, p, { caseId, filesId }) };
  const src = graphOf(d, p);
  const g = { id: src.id, nodes: src.nodes.map(({ pos, x, y, ...n }) => copy(n)), edges: copy(src.edges), groups: src.groups.map(({ pos, ...x }) => copy(x)) };
  const pin = {
    project: p.id, name: p.name, mode: modeId(p), revision: revisionOf(src), graph: g, at, by: d.me,
    ...caseAndFiles(d, p, { caseId, filesId }),
    lacks: draftVerdict(d, p).lacks,
    // what every step used, with its version: a run never reads today's version of anything
    refs: src.nodes.flatMap((n) => refsOf(d, n).map((r) => ({ step: n.id, ref: refText(r) }))),
    executors: Object.fromEntries(src.nodes.map((n) => [n.id, executorOf(n)])),
    steps: Object.fromEntries(src.nodes.map((n) => [n.id, stepRevision(n)])), // the revision of every step
    // the Skills and notes of the steps, held at their version with who approved them
    context: modeOf(p).contract ? contextFor(d, p, g, revisionOf(src), at) : null,
    capabilities: modeOf(p).contract ? src.nodes.filter((n) => isWork(n) && n.capability).map((n) => ({ step: n.id, stepName: n.name, name: n.capability, onMissing: n.onMissing ?? 'stop' })) : [],
  };
  if (pin.context?.error) return { error: canPin(d, p, { caseId, filesId }).why };
  pin.asks = asksOf(d, g, p);
  return pin;
}

function caseAndFiles(d, p, { caseId, filesId }) {
  const set = fileSetsOf(d, p).find((s) => s.id === filesId);
  return {
    case: copy(casesOf(d, p).find((x) => x.id === caseId)), setV: setVersion(d, p), evaluators: evaluatorsFor(d, p, caseId),
    files: { id: set.id, kind: set.kind, ...(set.name ? { name: set.name } : {}), files: set.files.map((f) => ({ ...f, hash: sampleHash([f.name, f.size]) })) },
  };
}

// how far the draft of today is from the pin
export function drift(d, pin) {
  const p = d.projects[pin.project];
  if (!p) return { moved: false, count: 0 };
  const now = graphOf(d, p);
  const revision = revisionOf(now);
  const x = G.diff(pin.graph, now);
  return { moved: revision !== pin.revision, count: x.count + x.lines, revision };
}

// ---------- what evidence a draft asks for ----------
const VIDEO = 'video';
function kindOf(n, text) {
  if (executorOf(n) === 'person') return 'review';
  if (/\b(length|duration|frames?|audio|overlap)\b/i.test(text)) return 'technical';
  if (/\bcut[ -]?list\b/i.test(text)) return 'cutlist';
  if (/\b(clip|video)\b/i.test(text)) return 'clip';
  return 'output';
}
// Touchstone does its own code and registered tools; the client does agent steps, whatever touches the video itself, and a step
// whose tool is not registered yet (then the result is the client's own claim); a person does a person's step.
function doerOf(d, n, kind) {
  if (kind === 'review') return 'person';
  if (['external', 'runtime-ai'].includes(executorOf(n))) return 'client';
  if (kind !== 'cutlist' && (kind === 'clip' || G.inputsOf(n).some((i) => i.type === VIDEO))) return 'client';
  if (toolsOf(d, n).some((r) => !toolOk(d.tools?.[r.id]))) return 'client';
  return 'touchstone';
}
// one row per piece: the checks written on the step; a step that does work and names no check owes its result
// with a contract the list is the contract's: the evidence a client step owes, the checks Touchstone makes of it, a person's review
export function asksOf(d, g, p) {
  const contract = p && modeOf(p).contract;
  const order = G.flowOrder(g).units.flatMap((u) => (G.isLoopId(g, u) ? G.groupOf(g, u).nodes : [u]));
  const at = (id) => { const i = order.indexOf(id); return i < 0 ? order.length : i; };
  const out = [];
  for (const n of [...g.nodes].sort((a, b) => at(a.id) - at(b.id))) {
    if (contract) {
      // a source the step needs is owed like any evidence: opened by the client, or missing
      for (const r of contextOf(n)) { const x = look(d, p, r); if (!r.optional && x.state === 'approved') { const ref = refText({ kind: r.kind, id: r.id, version: r.version, ...(r.section ? { section: r.section } : {}) }); out.push({ step: n.id, stepName: n.name, id: `read:${n.id}:${ref}`, text: w('cx.source', { name: x.item.name, v: r.version }), kind: 'source', by: 'client', source: ref }); } }
      const base = { step: n.id, stepName: n.name };
      if (n.type === 'check') out.push(...checksOf(n).map((c) => ({ ...base, id: c.id, text: c.text, kind: 'check', by: 'touchstone', check: c.id, v: c.v, reads: n.reads ?? [] })));
      else out.push(...evidenceOf(n).map((e) => ({ ...base, id: `${n.id}.${e.id}`, text: e.name, kind: e.type, by: e.type === 'review' ? 'person' : 'client', ...(e.required === false ? { optional: true } : {}) })));
      continue;
    }
    const texts = (n.checks ?? []).map((t) => t.trim()).filter(Boolean);
    const plain = !texts.length && !['input', 'file', 'branch'].includes(n.type);
    for (const [i, text] of (plain ? [null] : texts).entries()) {
      const kind = kindOf(n, text ?? '');
      const by = doerOf(d, n, kind);
      out.push({ id: `${n.id}.${i + 1}`, step: n.id, stepName: n.name, text, kind, by, ...(by === 'client' && toolsOf(d, n).some((r) => !toolOk(d.tools?.[r.id])) ? { claim: true } : {}) });
    }
  }
  return out;
}
export const wantsClip = (pin) => pin.asks.some((a) => a.kind === 'clip');
