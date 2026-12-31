// The workflow graph as state, without a browser: what a step takes in and gives out, which line may join what, the edits a
// person makes by hand (each one pure: it changes the graph it is given and returns what to say), problems, order and the
// difference from the last saved version. Store actions (workflow/actions.js) call these on a copy of the data; tests call them
// on plain objects.
//
// Shape (fixtures/graphs.js): node { id, type, name, purpose, in?, out?, tool?, file?, who?, conditions?, retries?, timeoutS?,
// pos? (placed by a person: kept by Tidy until Tidy is pressed), x?, y? (order hints of the fixture) } · edge { id, from, to,
// label? (the path of a Condition), kind? ('data': a file read beside the flow) } · group { id, kind: loop | phase, label,
// nodes (step ids, and loop ids inside a phase), loop: over, limit { maxItems, retries }, stop, onFail, collect }.
// An edge may start at a loop (what it collects) and end at a loop (what it goes through).
import { w } from '../words.js';

// ---------- kinds of data a step takes in and gives out ----------
// list: an item type (a For each over it gives one item each round). fields: what a Condition or a stop rule may test.
export const TYPES = {
  any: { word: 'anything' },
  file: { word: 'a file' },
  lines: { word: 'subtitle lines', list: 'line' },
  line: { word: 'one subtitle line', fields: { confidence: 'number', duration_ms: 'number', speaker: 'text', text: 'text' } },
  video: { word: 'a video' },
  takes: { word: 'best takes', list: 'take' },
  take: { word: 'one take', fields: { score: 'number', line: 'text' } },
  spans: { word: 'transcript with protected spans' },
  cuts: { word: 'a list of cuts', list: 'cut' },
  cut: { word: 'one cut', fields: { start_ms: 'number', end_ms: 'number', reason: 'text' } },
  verdict: { word: 'a check result', fields: { safe: 'yes/no', overlap_ms: 'number', touched: 'text' } },
  report: { word: 'a QA report', fields: { passed: 'yes/no', warnings: 'number' } },
  approval: { word: 'an approval', fields: { approved: 'yes/no' } },
  card: { word: 'a course card', fields: { level: 'text', title: 'text' } },
  rules: { word: 'rule results', fields: { passed: 'yes/no', failed_rules: 'number' } },
  review: { word: 'a title review', fields: { clear: 'yes/no' } },
  message: { word: 'a LINE message', fields: { text: 'text', has_order_no: 'yes/no' } },
  request: { word: 'a sorted request', fields: { category: 'text', order_no: 'text', confidence: 'number' } },
  reply: { word: 'a reply draft' },
  pdf: { word: 'a PDF' },
  text: { word: 'PDF text and cells' },
  fields: { word: 'invoice fields', fields: { total: 'number', vat: 'number', supplier: 'text' } },
  image: { word: 'a photo' },
  alt: { word: 'alt text' },
  booking: { word: 'a booking request' },
  appointment: { word: 'an appointment' },
  sms: { word: 'an SMS text' },
  lab: { word: 'a lab report' },
  summary: { word: 'a summary' },
};
export const typeWord = (t) => TYPES[t]?.word ?? t;
export const isList = (t) => !!TYPES[t]?.list;
export const itemOf = (t) => TYPES[t]?.list ?? 'any';
export const fieldsOf = (t) => Object.entries(TYPES[t]?.fields ?? {}).map(([name, kind]) => ({ name, kind }));

// what a step takes in and gives out when the graph does not say: by kind of step
const IO_DEFAULT = {
  input: { in: [], out: { name: 'input', type: 'any' } },
  file: { in: [], out: { name: 'file', type: 'file' } },
  agent: { in: [{ name: 'input', type: 'any', required: true }], out: { name: 'result', type: 'any' } },
  code: { in: [{ name: 'input', type: 'any', required: true }], out: { name: 'result', type: 'any' } },
  tool: { in: [{ name: 'input', type: 'any', required: true }], out: { name: 'result', type: 'any' } },
  capability: { in: [{ name: 'input', type: 'any', required: true }], out: { name: 'result', type: 'any' } },
  check: { in: [{ name: 'evidence', type: 'any', required: true }], out: { name: 'same item', type: 'any' } },
  branch: { in: [{ name: 'input', type: 'any', required: true }], out: { name: 'same item', type: 'any' } },
  human: { in: [{ name: 'to approve', type: 'any', required: true }], out: { name: 'approval', type: 'approval' } },
  output: { in: [{ name: 'result', type: 'any', required: true }], out: null },
};
export const inputsOf = (n) => n.in ?? IO_DEFAULT[n.type]?.in ?? [];
export function outputOf(n) {
  if ('out' in n) return n.out;
  const def = IO_DEFAULT[n.type]?.out ?? null;
  if (['branch', 'check'].includes(n.type) && def) { const first = inputsOf(n)[0]; return { name: 'same item', type: first?.type ?? 'any' }; }
  return def;
}

// a Condition always has a default path; the paths in the order a person reads them: named paths first, the default last
export const pathsOf = (n) => (n.type === 'branch' ? (n.conditions ?? []) : []);
export const defaultPath = (n) => pathsOf(n).find((c) => c.when === 'default');
export function whenText(c) {
  if (c.when === 'default') return w('wf.path.default');
  if (c.field) return `${c.field} ${OPS[c.op]?.sym ?? c.op} ${c.value}`;
  return c.when;
}
export const OPS = {
  gt: { sym: '>', word: 'is more than' }, lt: { sym: '<', word: 'is less than' }, eq: { sym: '=', word: 'is' }, ne: { sym: '≠', word: 'is not' },
  in: { sym: 'is one of', word: 'is one of' },
};
// the fixture writes conditions as text; a person edits them as field, operator, value
export function parseWhen(when) {
  if (!when || when === 'default') return null;
  let m = /^(\w+)\s*(>|<|==?|!=)\s*(.+)$/.exec(when);
  if (m) return { field: m[1], op: { '>': 'gt', '<': 'lt', '=': 'eq', '==': 'eq', '!=': 'ne' }[m[2]], value: m[3].trim() };
  m = /^(\w+)\s+in\s+\[(.+)\]$/.exec(when);
  if (m) return { field: m[1], op: 'in', value: m[2].replace(/'/g, '').split(',').map((s) => s.trim()).join(', ') };
  return null;
}

// ---------- reading the graph ----------
export const nodeOf = (g, id) => g.nodes.find((n) => n.id === id);
export const groupOf = (g, id) => g.groups.find((x) => x.id === id);
export const loopOf = (g, nodeId) => g.groups.find((x) => x.kind === 'loop' && x.nodes.includes(nodeId)) ?? null;
export const phaseOf = (g, id) => g.groups.find((x) => x.kind === 'phase' && x.nodes.includes(id)) ?? null;
export const flowEdges = (g) => g.edges.filter((e) => e.kind !== 'data');
export const isLoopId = (g, id) => g.groups.some((x) => x.id === id && x.kind === 'loop');
export const nameOf = (g, id) => nodeOf(g, id)?.name ?? groupOf(g, id)?.label ?? id;
// the unit a step stands in at the top level: its loop, or itself
export const unitOf = (g, id) => (isLoopId(g, id) ? id : loopOf(g, id)?.id ?? id);

// what an edge carries: a step's output, or what a loop collects (the list it went through)
export function edgeOut(g, from) {
  const gr = groupOf(g, from);
  if (gr?.kind === 'loop') return { name: gr.collect || w('wf.loop.collectDefault'), type: collectType(g, gr) };
  const n = nodeOf(g, from);
  return n ? outputOf(n) : null;
}
export function collectType(g, gr) {
  const over = gr.over ? edgeOut(g, gr.over) : null;
  return over?.type ?? 'any';
}

export const compatible = (out, inType) => out === inType || out === 'any' || inType === 'any';

// which input of a step a line feeds: the one it names, else the first whose type fits
export function inputFed(g, e) {
  const to = nodeOf(g, e.to);
  if (!to) return null;
  const ins = inputsOf(to);
  if (e.input) return ins.find((i) => i.name === e.input) ?? null;
  const out = edgeOut(g, e.from);
  const lp = loopOf(g, to.id);
  const item = lp && e.from === lp.over ? itemOf(out?.type) : null;
  return ins.find((i) => compatible(item ?? out?.type ?? 'any', i.type)) ?? null;
}

// the inputs of a step and where each one comes from (a step, a loop's item, or nothing)
export function bindings(g, n) {
  const ins = inputsOf(n);
  const into = g.edges.filter((e) => e.to === n.id);
  const lp = loopOf(g, n.id);
  return ins.map((i) => {
    const from = into.filter((e) => inputFed(g, e) === i).map((e) => e.from);
    // the first steps of a loop get its item when nothing else feeds them
    const innerFeed = lp ? g.edges.some((e) => e.to === n.id && lp.nodes.includes(e.from)) : true;
    const byLoop = !from.length && lp && lp.over && !innerFeed && compatible(itemOf(edgeOut(g, lp.over)?.type), i.type);
    return { input: i, from, byLoop: byLoop ? lp.id : null };
  });
}

// ---------- problems a person can see and mend (the same words as the Overview) ----------
export function graphProblems(g) {
  const out = [];
  for (const n of g.nodes) {
    for (const b of bindings(g, n)) {
      if (b.input.required && !b.from.length && !b.byLoop) out.push({ kind: 'unbound', node: n.id, input: b.input.name, text: w('val.unbound', { step: n.name, input: b.input.name }) });
    }
  }
  for (const gr of g.groups.filter((x) => x.kind === 'loop')) {
    if (!gr.over) out.push({ kind: 'loopOver', group: gr.id, node: gr.id, text: w('val.loopOver', { loop: gr.label }) });
    if (!(gr.limit?.maxItems > 0)) out.push({ kind: 'loopLimit', group: gr.id, node: gr.id, text: w('val.loopLimit', { loop: gr.label }) });
  }
  return out;
}

// ---------- order: the steps as they run, groups kept together (the Overview's list and the screen reader read it) ----------
// ranks from the lines (data lines aside), ties by the fixture's hints, then by the order they were made
export function ranks(g, { within = null } = {}) {
  const ids = within ?? g.nodes.map((n) => n.id);
  const set = new Set(ids);
  const rank = Object.fromEntries(ids.map((id) => [id, 0]));
  const es = flowEdges(g).filter((e) => set.has(e.from) && set.has(e.to));
  for (let k = 0; k < ids.length; k++) {
    let moved = false;
    for (const e of es) if (rank[e.to] < rank[e.from] + 1) { rank[e.to] = rank[e.from] + 1; moved = true; }
    if (!moved) break;
  }
  return rank;
}

// the top-level units (steps outside loops, and loops) in running order, each loop followed by its steps in order
export function flowOrder(g) {
  const made = Object.fromEntries(g.nodes.map((n, i) => [n.id, i]));
  const hint = (id) => { const n = nodeOf(g, id); return n ? [n.y ?? 1e3 + made[id], n.x ?? 0, made[id]] : [1e6, 0, 0]; };
  const unitIds = [...new Set(g.nodes.map((n) => unitOf(g, n.id)))].concat(g.groups.filter((x) => x.kind === 'loop' && !x.nodes.length).map((x) => x.id));
  const uniq = [...new Set(unitIds)];
  const unitEdges = [];
  for (const e of flowEdges(g)) {
    const a = unitOf(g, e.from), b = unitOf(g, e.to);
    if (a !== b) unitEdges.push({ from: a, to: b });
  }
  const r = rankOver(uniq, unitEdges);
  const unitHint = (u) => (isLoopId(g, u) ? (groupOf(g, u).nodes.length ? groupOf(g, u).nodes.map(hint).sort(cmp)[0] : [r[u], 0, 1e5]) : hint(u));
  const units = [...uniq].sort((a, b) => r[a] - r[b] || cmp(unitHint(a), unitHint(b)));
  const out = [];
  for (const u of units) {
    if (!isLoopId(g, u)) { out.push(u); continue; }
    const gr = groupOf(g, u);
    const inner = ranks(g, { within: gr.nodes.filter((id) => nodeOf(g, id)) });
    out.push(...gr.nodes.filter((id) => nodeOf(g, id)).sort((a, b) => inner[a] - inner[b] || cmp(hint(a), hint(b))));
  }
  return { units, steps: out, rank: r };
}
function cmp(a, b) { for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i] - b[i]; return 0; }
export function rankOver(ids, edges) {
  const set = new Set(ids);
  const rank = Object.fromEntries(ids.map((id) => [id, 0]));
  const es = edges.filter((e) => set.has(e.from) && set.has(e.to));
  for (let k = 0; k < ids.length; k++) {
    let moved = false;
    for (const e of es) if (rank[e.to] < rank[e.from] + 1) { rank[e.to] = rank[e.from] + 1; moved = true; }
    if (!moved) break;
  }
  return rank;
}

// before and after: the steps a step comes from and goes to (the screen reader says them, the arrow keys follow them)
export const prevOf = (g, id) => flowEdges(g).filter((e) => e.to === id).map((e) => e.from);
export const nextOf = (g, id) => flowEdges(g).filter((e) => e.from === id).map((e) => e.to);
// everything that depends on a step: what its output reaches, along the lines
export function downstream(g, id) {
  const seen = new Set();
  const walk = (x) => {
    const outs = flowEdges(g).filter((e) => e.from === x || (isLoopId(g, x) && false)).map((e) => e.to);
    // a loop's steps lead on to what the loop collects into
    const lp = loopOf(g, x);
    const extra = lp ? flowEdges(g).filter((e) => e.from === lp.id).map((e) => e.to) : [];
    for (const t of [...outs, ...extra]) {
      if (seen.has(t)) continue;
      seen.add(t);
      if (isLoopId(g, t)) for (const m of groupOf(g, t).nodes) { if (!seen.has(m)) { seen.add(m); walk(m); } }
      walk(t);
    }
  };
  walk(id);
  if (isLoopId(g, id)) for (const m of groupOf(g, id).nodes) walk(m);
  seen.delete(id);
  return [...seen];
}

// ---------- what may join what ----------
// { ok: true } or { ok: false, why } — the why is said at the place the person dropped the line
export function canConnect(g, from, to, { replacing = null } = {}) {
  const fromNode = nodeOf(g, from), toNode = nodeOf(g, to);
  const fromLoop = groupOf(g, from)?.kind === 'loop' ? groupOf(g, from) : null;
  const toLoop = groupOf(g, to)?.kind === 'loop' ? groupOf(g, to) : null;
  if (!(fromNode || fromLoop) || !(toNode || toLoop)) return { ok: false, why: w('wf.no.gone') };
  if (from === to) return { ok: false, why: w('wf.no.self') };
  const out = edgeOut(g, from);
  if (!out) return { ok: false, why: w('wf.no.fromOutput', { step: nameOf(g, from) }) };
  if (toNode && !inputsOf(toNode).length) return { ok: false, why: w('wf.no.intoStart', { step: toNode.name }) };
  const es = g.edges.filter((e) => e.id !== replacing);
  if (es.some((e) => e.from === from && e.to === to)) return { ok: false, why: w('wf.no.twice') };
  // a step inside one loop cannot send to a step inside another loop
  const lf = fromNode ? loopOf(g, from) : null, lt = toNode ? loopOf(g, to) : null;
  if (lf && lt && lf.id !== lt.id) return { ok: false, why: w('wf.no.otherLoop', { loop: lt.label }) };
  if (fromLoop && lt?.id === fromLoop.id) return { ok: false, why: w('wf.no.loopIntoItself') };
  if (toLoop && lf?.id === toLoop.id) return { ok: false, why: w('wf.no.loopIntoItself') };
  // a circle is only allowed as the repeat of a For each, never drawn as lines
  const ue = es.filter((e) => e.kind !== 'data').map((e) => ({ from: unitOrSelf(g, e.from, lf ?? lt), to: unitOrSelf(g, e.to, lf ?? lt) }));
  const a = unitOrSelf(g, from, lf ?? lt), b = unitOrSelf(g, to, lf ?? lt);
  if (a === b || reaches(ue, b, a)) return { ok: false, why: w('wf.no.circle') };
  // types: the loop's item counts for the first steps inside it
  if (toLoop) {
    if (!isList(out.type) && out.type !== 'any') return { ok: false, why: w('wf.no.loopNeedsList', { loop: toLoop.label, step: nameOf(g, from), got: typeWord(out.type) }) };
    return { ok: true };
  }
  const ins = inputsOf(toNode);
  const item = lt && !lf && (lt.over === from || !lt.over) && isList(out.type) ? itemOf(out.type) : null;
  const fits = ins.some((i) => compatible(item ?? out.type, i.type));
  if (!fits) return { ok: false, why: w('wf.no.type', { to: toNode.name, takes: ins.map((i) => typeWord(i.type)).join(' and '), from: nameOf(g, from), gives: typeWord(out.type) }) };
  return { ok: true };
}
const unitOrSelf = (g, id, scopeLoop) => (scopeLoop && scopeLoop.nodes.includes(id) ? id : unitOf(g, id));
function reaches(edges, a, b) {
  const seen = new Set([a]);
  const stack = [a];
  while (stack.length) {
    const x = stack.pop();
    if (x === b) return true;
    for (const e of edges) if (e.from === x && !seen.has(e.to)) { seen.add(e.to); stack.push(e.to); }
  }
  return false;
}

// ---------- edits by hand: each returns { label, act } (act: the activity line, or null for a move) ----------
const newId = (g, base) => {
  const slug = (base || 'step').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 24) || 'step';
  let id = slug, k = 2;
  const taken = (x) => g.nodes.some((n) => n.id === x) || g.groups.some((n) => n.id === x) || g.edges.some((e) => e.id === x);
  while (taken(id)) id = `${slug}-${k++}`;
  return id;
};
const edgeId = (g) => { let k = g.edges.length + 1; while (g.edges.some((e) => e.id === `e${k}`)) k++; return `e${k}`; };
const touch = (g) => { if (g.version !== 'draft') { g.baseVersion = g.version; g.version = 'draft'; } };

// a new step of a kind, as the palette makes it. spec: { type, tool?, name? } · tools: the registry (for a tool's input and output)
export function makeNode(g, spec, tools = {}) {
  const t = spec.type;
  const tool = spec.tool ? tools[spec.tool] : null;
  const name = spec.name ?? (tool ? tool.name : w(`wf.new.${t}`));
  const n = { id: newId(g, name), type: t, name, purpose: spec.purpose ?? '' };
  if (tool) { n.tool = tool.id; n.tools = [{ kind: 'tool', id: tool.id, version: tool.version ?? null }]; if (tool.io) { n.in = structuredClone(tool.io.in); n.out = structuredClone(tool.io.out); } }
  if (t === 'branch') n.conditions = [{ label: w('wf.path.yes'), field: null, op: 'eq', value: '', when: '' }, { label: w('wf.path.otherwise'), when: 'default' }];
  if (t === 'human') n.who = spec.who ?? null;
  if (t === 'capability') n.capability = spec.capability ?? '';
  if (t === 'check') n.reads = spec.reads ?? ['output'];
  if (t === 'file') n.file = spec.file ?? null;
  return n;
}

// put a new step on a line, exactly between its two ends; the rest is untouched
export function insertOnEdge(g, edgeIdToSplit, spec, tools) {
  const e = g.edges.find((x) => x.id === edgeIdToSplit);
  if (!e) return { error: w('wf.no.gone') };
  if (spec.type === 'loop') return insertLoopOnEdge(g, e, spec);
  const n = makeNode(g, spec, tools);
  const lp = loopOf(g, e.from) && loopOf(g, e.from)?.id === loopOf(g, e.to)?.id ? loopOf(g, e.from) : null;
  // check both new lines before anything changes
  const trial = structuredClone(g);
  trial.nodes.push(n);
  if (lp) groupOf(trial, lp.id).nodes.push(n.id);
  trial.edges = trial.edges.filter((x) => x.id !== e.id);
  const a = canConnect(trial, e.from, n.id);
  if (!a.ok) return { error: a.why };
  trial.edges.push({ id: '__a', from: e.from, to: n.id });
  const b = canConnect(trial, n.id, e.to);
  if (!b.ok) return { error: b.why };
  touch(g);
  g.nodes.push(n);
  if (lp) { const gr = groupOf(g, lp.id); gr.nodes.splice(gr.nodes.indexOf(e.from) + 1, 0, n.id); }
  else { const ph = phaseOf(g, e.from) ?? phaseOf(g, e.to); if (ph && (phaseOf(g, unitOf(g, e.to))?.id === ph.id || phaseOf(g, unitOf(g, e.from))?.id === ph.id)) ph.nodes.splice(Math.max(0, ph.nodes.indexOf(unitOf(g, e.from)) + 1), 0, n.id); }
  const i = g.edges.indexOf(e);
  const first = { id: edgeId(g), from: e.from, to: n.id, ...(e.label ? { label: e.label, kind: e.kind } : {}) };
  g.edges.splice(i, 1, first);
  // a Condition put on a line sends that line on, on its default path; its named paths wait for their lines
  const def = n.type === 'branch' ? defaultPath(n) : null;
  g.edges.push({ id: edgeId(g), from: n.id, to: e.to, ...(def ? { label: def.label } : {}) });
  return { node: n.id, label: w('undo.wf.insert', { step: n.name }), act: w('act.wf.insert', { step: n.name, a: nameOf(g, e.from), b: nameOf(g, e.to) }) };
}

function insertLoopOnEdge(g, e, spec) {
  if (loopOf(g, e.from) || loopOf(g, e.to) || isLoopId(g, e.from) && false) {
    if (loopOf(g, e.from) && loopOf(g, e.from).id === loopOf(g, e.to)?.id) return { error: w('wf.no.nestedLoop') };
  }
  const id = newId(g, spec.name ?? w('wf.new.loop'));
  const out = edgeOut(g, e.from);
  const gr = { id, kind: 'loop', label: spec.name ?? w('wf.new.loop'), nodes: [], over: isList(out?.type) ? e.from : null, limit: { maxItems: null, retries: 0 }, stop: null, onFail: 'stop', collect: '' };
  touch(g);
  const ph = phaseOf(g, unitOf(g, e.from));
  g.groups.splice(ph ? g.groups.indexOf(ph) + 1 : g.groups.length, 0, gr);
  if (ph && phaseOf(g, unitOf(g, e.to))?.id === ph.id) ph.nodes.splice(ph.nodes.indexOf(unitOf(g, e.from)) + 1, 0, id);
  const i = g.edges.indexOf(e);
  g.edges.splice(i, 1, { id: edgeId(g), from: e.from, to: id, ...(e.label ? { label: e.label, kind: e.kind } : {}) });
  g.edges.push({ id: edgeId(g), from: id, to: e.to });
  gr.exit = exitText(g, gr);
  return { group: id, label: w('undo.wf.insert', { step: gr.label }), act: w('act.wf.insert', { step: gr.label, a: nameOf(g, e.from), b: nameOf(g, e.to) }) };
}

// a new step that stands alone where it was dropped (its input waits for a line), or as the first step of an empty loop
export function addNode(g, spec, { at = null, loop = null } = {}, tools) {
  if (spec.type === 'loop') {
    if (loop) return { error: w('wf.no.nestedLoop') };
    const id = newId(g, spec.name ?? w('wf.new.loop'));
    const gr = { id, kind: 'loop', label: spec.name ?? w('wf.new.loop'), nodes: [], over: null, limit: { maxItems: null, retries: 0 }, stop: null, onFail: 'stop', collect: '', pos: at ?? undefined };
    gr.exit = exitText(g, gr);
    touch(g);
    g.groups.push(gr);
    return { group: id, label: w('undo.wf.add', { step: gr.label }), act: w('act.wf.add', { step: gr.label }) };
  }
  const n = makeNode(g, spec, tools);
  if (at) n.pos = { x: Math.round(at.x), y: Math.round(at.y) };
  touch(g);
  g.nodes.push(n);
  if (loop) groupOf(g, loop)?.nodes.push(n.id);
  return { node: n.id, label: w('undo.wf.add', { step: n.name }), act: w('act.wf.add', { step: n.name }) };
}

export function connect(g, from, to, { label } = {}) {
  const ok = canConnect(g, from, to);
  if (!ok.ok) return { error: ok.why };
  touch(g);
  const fromNode = nodeOf(g, from);
  const e = { id: edgeId(g), from, to };
  if (fromNode?.type === 'branch') {
    // a line from a Condition takes a path: the one named, else the first path that has no line yet
    const used = new Set(g.edges.filter((x) => x.from === from).map((x) => x.label));
    const path = label ?? pathsOf(fromNode).find((c) => !used.has(c.label))?.label ?? pathsOf(fromNode)[0]?.label;
    if (path) { e.label = path; if (path !== defaultPath(fromNode)?.label) e.kind = 'branch'; }
  }
  g.edges.push(e);
  return { edge: e.id, label: w('undo.wf.connect', { a: nameOf(g, from), b: nameOf(g, to) }), act: w('act.wf.connect', { a: nameOf(g, from), b: nameOf(g, to) }) };
}

// move one end of a line to another step
export function reconnect(g, id, { from, to }) {
  const e = g.edges.find((x) => x.id === id);
  if (!e) return { error: w('wf.no.gone') };
  const nf = from ?? e.from, nt = to ?? e.to;
  const ok = canConnect(g, nf, nt, { replacing: id });
  if (!ok.ok) return { error: ok.why };
  touch(g);
  const was = nameOf(g, from ? e.from : e.to);
  Object.assign(e, { from: nf, to: nt });
  if (from && nodeOf(g, nf)?.type !== 'branch') { delete e.label; delete e.kind; }
  return { label: w('undo.wf.reconnect', { a: nameOf(g, nf), b: nameOf(g, nt) }), act: w('act.wf.reconnect', { a: nameOf(g, nf), b: nameOf(g, nt), was }) };
}

export function disconnect(g, id) {
  const e = g.edges.find((x) => x.id === id);
  if (!e) return { error: w('wf.no.gone') };
  touch(g);
  g.edges = g.edges.filter((x) => x.id !== id);
  return { label: w('undo.wf.disconnect', { a: nameOf(g, e.from), b: nameOf(g, e.to) }), act: w('act.wf.disconnect', { a: nameOf(g, e.from), b: nameOf(g, e.to) }) };
}

// steps placed by hand keep their place: pos is written only here and by paste
export function move(g, moves) {
  for (const { id, x, y } of moves) {
    const n = nodeOf(g, id);
    if (n) n.pos = { x: Math.round(x), y: Math.round(y) };
    const gr = groupOf(g, id);
    if (gr) gr.pos = { x: Math.round(x), y: Math.round(y) };
  }
  return { label: moves.length === 1 ? w('undo.wf.moveOne', { step: nameOf(g, moves[0].id) }) : w('undo.wf.move', { n: moves.length }), act: null };
}

// put a step into a loop or take it out (dropped inside or outside a frame)
export function setLoop(g, id, loopId) {
  const was = loopOf(g, id);
  if ((was?.id ?? null) === (loopId ?? null)) return { error: null, same: true };
  const n = nodeOf(g, id);
  if (!n) return { error: w('wf.no.gone') };
  if (loopId && !isLoopId(g, loopId)) return { error: w('wf.no.gone') };
  // lines to steps on the other side of the frame would cross it: they are taken away, and said
  const target = loopId ? groupOf(g, loopId) : null;
  const cut = g.edges.filter((e) => (e.from === id || e.to === id) && e.kind !== 'data').filter((e) => {
    const other = e.from === id ? e.to : e.from;
    const ol = isLoopId(g, other) ? null : loopOf(g, other);
    return (ol?.id ?? null) !== (target?.id ?? null);
  });
  touch(g);
  if (was) was.nodes = was.nodes.filter((x) => x !== id);
  if (target) target.nodes.push(id);
  g.edges = g.edges.filter((e) => !cut.includes(e));
  const act = target ? w('act.wf.intoLoop', { step: n.name, loop: target.label }) : w('act.wf.outOfLoop', { step: n.name, loop: was.label });
  return { cut: cut.map((e) => e.id), label: target ? w('undo.wf.intoLoop', { step: n.name, loop: target.label }) : w('undo.wf.outOfLoop', { step: n.name, loop: was.label }), act: cut.length ? `${act} ${w('act.wf.linesTaken', { n: cut.length })}` : act };
}

// who depends on a step: the steps its output reaches directly (named in the question before it is deleted)
export function dependents(g, ids) {
  const set = new Set(ids);
  return [...new Set(flowEdges(g).filter((e) => set.has(e.from) && !set.has(e.to)).map((e) => e.to))];
}
// delete steps (and loops). join: connect each step before to each step after, where that line is allowed
export function remove(g, ids, { join = false } = {}) {
  const set = new Set(ids);
  for (const id of ids) if (isLoopId(g, id)) for (const m of groupOf(g, id).nodes) set.add(m);
  const names = ids.map((id) => nameOf(g, id));
  const before = [...new Set(flowEdges(g).filter((e) => set.has(e.to) && !set.has(e.from)).map((e) => e.from))];
  const after = [...new Set(flowEdges(g).filter((e) => set.has(e.from) && !set.has(e.to)).map((e) => ({ to: e.to, label: e.label, kind: e.kind, from: e.from })))];
  // labels of a Condition's lines into the deleted steps carry on to the joined line
  const into = flowEdges(g).filter((e) => set.has(e.to) && !set.has(e.from));
  touch(g);
  g.nodes = g.nodes.filter((n) => !set.has(n.id));
  g.edges = g.edges.filter((e) => !set.has(e.from) && !set.has(e.to));
  g.groups = g.groups.filter((x) => !set.has(x.id));
  for (const gr of g.groups) gr.nodes = gr.nodes.filter((x) => !set.has(x));
  for (const gr of g.groups) if (gr.over && set.has(gr.over)) gr.over = null;
  const joined = [];
  if (join) {
    for (const a of before) for (const b of after) {
      if (g.edges.some((e) => e.from === a && e.to === b.to)) continue;
      const lab = into.find((e) => e.from === a)?.label;
      const ok = canConnect(g, a, b.to);
      if (!ok.ok) continue;
      g.edges.push({ id: edgeId(g), from: a, to: b.to, ...(lab ? { label: lab, kind: into.find((e) => e.from === a)?.kind } : {}) });
      joined.push([nameOf(g, a), nameOf(g, b.to)]);
    }
  }
  // a phase left with nothing goes too; an empty loop stays (a person may put steps in again)
  g.groups = g.groups.filter((x) => x.kind !== 'phase' || x.nodes.length);
  const label = names.length === 1 ? w('undo.wf.delete', { step: names[0] }) : w('undo.wf.deleteN', { n: names.length });
  const act = (names.length === 1 ? w('act.wf.delete', { step: names[0] }) : w('act.wf.deleteN', { n: names.length, steps: names.join(', ') }))
    + (joined.length ? ` ${w('act.wf.joined', { pairs: joined.map(([a, b]) => `${a} → ${b}`).join(', ') })}` : '');
  return { label, act, joined };
}

// a copy of steps and the lines among them; placed beside the originals (offset), joined to nothing outside
export function copyOf(g, ids) {
  const set = new Set(ids);
  return {
    nodes: g.nodes.filter((n) => set.has(n.id)).map((n) => structuredClone(n)),
    edges: g.edges.filter((e) => set.has(e.from) && set.has(e.to)).map((e) => structuredClone(e)),
  };
}
export function paste(g, clip, { at = null, places = {}, offset = { x: 40, y: 40 } } = {}) {
  if (!clip?.nodes?.length) return { error: w('wf.no.clip') };
  const map = {};
  touch(g);
  const minX = Math.min(...clip.nodes.map((n) => places[n.id]?.x ?? n.pos?.x ?? 0));
  const minY = Math.min(...clip.nodes.map((n) => places[n.id]?.y ?? n.pos?.y ?? 0));
  const made = [];
  for (const n0 of clip.nodes) {
    const n = structuredClone(n0);
    const p = places[n0.id] ?? n0.pos ?? { x: 0, y: 0 };
    n.id = newId(g, n0.name);
    map[n0.id] = n.id;
    n.name = w('wf.copyName', { name: n0.name });
    n.pos = at ? { x: Math.round(at.x + p.x - minX), y: Math.round(at.y + p.y - minY) } : { x: Math.round(p.x + offset.x), y: Math.round(p.y + offset.y) };
    delete n.x; delete n.y;
    g.nodes.push(n);
    made.push(n.id);
  }
  for (const e0 of clip.edges) g.edges.push({ ...structuredClone(e0), id: edgeId(g), from: map[e0.from], to: map[e0.to] });
  const label = made.length === 1 ? w('undo.wf.paste', { step: nodeOf(g, made[0]).name }) : w('undo.wf.pasteN', { n: made.length });
  return { nodes: made, label, act: made.length === 1 ? w('act.wf.paste', { step: nodeOf(g, made[0]).name }) : w('act.wf.pasteN', { n: made.length }) };
}
export function duplicate(g, ids, places) {
  const out = paste(g, copyOf(g, ids), { places, offset: { x: 32, y: 150 } });
  if (out.error) return out;
  const loop = ids.length === 1 ? loopOf(g, ids[0]) : null;
  if (loop) groupOf(g, loop.id).nodes.push(...out.nodes);
  return { ...out, label: ids.length === 1 ? w('undo.wf.duplicate', { step: nameOf(g, ids[0]) }) : w('undo.wf.duplicateN', { n: ids.length }), act: ids.length === 1 ? w('act.wf.duplicate', { step: nameOf(g, ids[0]) }) : w('act.wf.duplicateN', { n: ids.length }) };
}

// Edit step: only the chosen step changes. patch: name, purpose, retries, timeoutS and the settings of its type
const CONTRACT = ['constraints', 'capability', 'evidence', 'reads', 'onMissing', 'onFail'];
const EDITABLE = ['name', 'purpose', 'retries', 'timeoutS', 'tool', 'who', 'conditions', 'file', 'instructions', 'deliver', 'language', 'executor', 'skill', 'brain', 'tools', 'checks', 'approvalFor', ...CONTRACT];
export function editStep(g, id, patch, tools = {}) {
  const n = nodeOf(g, id);
  if (!n) return { error: w('wf.no.gone') };
  const name = (patch.name ?? n.name).trim();
  if (!name) return { error: w('wf.edit.nameEmpty') };
  if (g.nodes.some((x) => x.id !== id && x.name.toLowerCase() === name.toLowerCase())) return { error: w('wf.edit.nameTaken', { name }) };
  if (patch.conditions) {
    const err = conditionsError(patch.conditions, patch.unfinished);
    if (err) return { error: err };
  }
  for (const k of ['retries', 'timeoutS']) if (k in patch && patch[k] != null && !(Number.isInteger(patch[k]) && patch[k] >= 0 && patch[k] <= (k === 'retries' ? 5 : 3600))) return { error: w(`wf.edit.${k}Bad`) };
  const changed = [];
  const oldName = n.name;
  touch(g);
  for (const k of EDITABLE) {
    if (!(k in patch)) continue;
    const v = k === 'name' ? name : patch[k];
    if (JSON.stringify(n[k] ?? null) === JSON.stringify(v ?? null)) continue;
    changed.push(k);
    if (v == null || v === '') delete n[k]; else n[k] = structuredClone(v);
  }
  if ('tool' in patch && patch.tool && tools[patch.tool]?.io) { n.in = structuredClone(tools[patch.tool].io.in); n.out = structuredClone(tools[patch.tool].io.out); }
  // a tool step's tool is its first tool reference, pinned at the registry's version when it is chosen
  if ('tool' in patch && n.type === 'tool') n.tools = patch.tool ? [{ kind: 'tool', id: patch.tool, version: tools[patch.tool]?.version ?? null }, ...(n.tools ?? []).slice(1).filter((t) => t.id !== patch.tool)] : (n.tools ?? []).slice(1);
  // the lines of a Condition follow the paths: a renamed path keeps its line, a removed path's line goes
  if (patch.conditions) {
    const renames = patch.renames ?? {};
    for (const e of g.edges.filter((x) => x.from === id)) {
      if (renames[e.label]) e.label = renames[e.label];
      const c = n.conditions.find((x) => x.label === e.label);
      if (!c) g.edges = g.edges.filter((x) => x !== e);
      else if (c.when === 'default') delete e.kind; else e.kind = 'branch';
    }
  }
  if (!changed.length) return { same: true, label: '', act: null };
  return { label: w('undo.wf.edit', { step: name }), act: w('act.wf.edit', { step: oldName !== name ? `${oldName} → ${name}` : name, what: changed.map((k) => w(`wf.field.${k}`)).join(', ') }) };
}
// open: the live app keeps a path as it was when nobody wrote in it, with no rule yet or with one in words: what it lacks stands in the list, and stops no other field from being saved
export function conditionsError(cs, open = false) {
  if (!cs.some((c) => c.when === 'default')) return w('wf.edit.noDefault');
  const labels = cs.map((c) => c.label.trim());
  if (labels.some((l) => !l)) return w('wf.edit.pathName');
  if (new Set(labels.map((l) => l.toLowerCase())).size !== labels.length) return w('wf.edit.pathTwice');
  for (const c of cs) if (c.when !== 'default' && !(open && !c.field && !c.op) && (!c.field || !c.op || String(c.value ?? '').trim() === '')) return w('wf.edit.pathRule', { path: c.label });
  return null;
}
// a Condition's path written from its parts, for the line and the inspector
export function conditionOf(parts) {
  const c = { label: parts.label.trim(), field: parts.field, op: parts.op, value: String(parts.value).trim() };
  c.when = `${c.field} ${OPS[c.op]?.sym ?? c.op} ${c.value}`;
  return c;
}

// the settings of a For each. A loop without a limit is not saved.
export function editLoop(g, id, patch) {
  const gr = groupOf(g, id);
  if (!gr || gr.kind !== 'loop') return { error: w('wf.no.gone') };
  const next = { ...gr, ...patch, limit: { ...gr.limit, ...(patch.limit ?? {}) } };
  if (patch.unfinished && gr.limit?.maxItems == null && next.limit.maxItems == null) delete next.limit.maxItems; // the live app: one that had no limit may still lack it when another field is saved
  else if (!(Number.isInteger(next.limit.maxItems) && next.limit.maxItems > 0)) return { error: w('wf.loop.noLimit') };
  if (next.limit.maxItems > 10_000) return { error: w('wf.loop.limitHigh') };
  if (!(Number.isInteger(next.limit.retries) && next.limit.retries >= 0 && next.limit.retries <= 5)) return { error: w('wf.edit.retriesBad') };
  if (!next.label?.trim()) return { error: w('wf.edit.nameEmpty') };
  if (next.over && !isList(edgeOut(g, next.over)?.type) && edgeOut(g, next.over)?.type !== 'any') return { error: w('wf.loop.overNotList', { step: nameOf(g, next.over) }) };
  const changed = ['label', 'over', 'stop', 'onFail', 'collect'].filter((k) => k in patch && JSON.stringify(gr[k] ?? null) !== JSON.stringify(patch[k] ?? null));
  if (patch.limit && JSON.stringify(gr.limit) !== JSON.stringify(next.limit)) changed.push('limit');
  if (!changed.length) return { same: true, label: '', act: null };
  touch(g);
  const oldOver = gr.over;
  Object.assign(gr, { label: next.label.trim(), over: next.over ?? null, limit: next.limit, stop: next.stop ?? null, onFail: next.onFail ?? 'stop', collect: next.collect ?? '' });
  // what it goes through is the line into the frame
  if ('over' in patch && patch.over !== oldOver) {
    g.edges = g.edges.filter((e) => !(e.to === id && e.from === oldOver));
    if (patch.over && !g.edges.some((e) => e.from === patch.over && (e.to === id || gr.nodes.includes(e.to)))) g.edges.push({ id: edgeId(g), from: patch.over, to: id });
  }
  gr.exit = exitText(g, gr);
  return { label: w('undo.wf.loop', { loop: gr.label }), act: w('act.wf.loop', { loop: gr.label, what: changed.map((k) => w(`wf.loopField.${k}`)).join(', ') }) };
}
// the sentence the Overview's step panel reads ("Stops when")
export function exitText(g, gr) {
  const max = gr.limit?.maxItems;
  const parts = [max ? w('wf.exit.max', { max }) : w('wf.exit.noMax')];
  if (gr.stop) parts.push(w('wf.exit.stop', { rule: whenText(gr.stop) }));
  parts.push(w(`wf.exit.fail.${gr.onFail ?? 'stop'}`, { n: gr.limit?.retries ?? 0 }));
  return parts.join('; ') + '.';
}

// Replace version: a step's reference moves to another version of the same item, as one edit of the draft (pinned stays pinned)
export function replaceRef(g, id, from, toVersion, name) {
  const n = nodeOf(g, id);
  if (!n) return { error: w('wf.no.gone') };
  const same = (r) => r && r.kind === from.kind && r.id === from.id && String(r.version) === String(from.version);
  let found = false;
  touch(g);
  if (same(n.skill)) { n.skill = { ...n.skill, version: String(toVersion) }; found = true; }
  for (const k of ['brain', 'tools']) if (Array.isArray(n[k])) n[k] = n[k].map((r) => (same(r) ? (found = true, { ...r, version: String(toVersion) }) : r));
  if (!found) return { error: w('wf.res.notBound') };
  return { label: w('undo.wf.replace', { name, v: toVersion, step: n.name }), act: w('act.wf.replace', { name, from: from.version, to: toVersion, step: n.name }) };
}

// Tidy: everything back in the layout (what a person placed too). Only on the press.
export function tidy(g) {
  const had = g.nodes.filter((n) => n.pos).length + g.groups.filter((x) => x.pos).length;
  for (const n of g.nodes) delete n.pos;
  for (const x of g.groups) delete x.pos;
  return { label: w('undo.wf.tidy'), act: null, had };
}

export function renameGroup(g, id, label) {
  const gr = groupOf(g, id);
  if (!gr || !label.trim()) return { error: w('wf.edit.nameEmpty') };
  const old = gr.label;
  touch(g);
  gr.label = label.trim();
  if (gr.kind === 'loop') gr.exit = exitText(g, gr);
  return { label: w('undo.wf.rename', { name: gr.label }), act: w('act.wf.rename', { old, name: gr.label }) };
}

// ---------- the difference from the last saved version (or the agent's first draft) ----------
const SAME_KEYS = ['type', 'name', 'purpose', 'tool', 'file', 'who', 'conditions', 'in', 'out', 'retries', 'timeoutS', 'instructions', 'deliver', 'executor', 'skill', 'brain', 'tools', 'checks', 'approvalFor', ...CONTRACT];
export function diff(base, g) {
  const b = Object.fromEntries((base?.nodes ?? []).map((n) => [n.id, n]));
  const c = Object.fromEntries(g.nodes.map((n) => [n.id, n]));
  const loopIdOf = (gr, id) => gr.groups?.find((x) => x.kind === 'loop' && x.nodes.includes(id))?.id ?? null;
  const added = g.nodes.filter((n) => !b[n.id]).map((n) => ({ id: n.id, name: n.name }));
  const removed = (base?.nodes ?? []).filter((n) => !c[n.id]).map((n) => ({ id: n.id, name: n.name }));
  const changed = [];
  for (const n of g.nodes) {
    const o = b[n.id];
    if (!o) continue;
    const what = SAME_KEYS.filter((k) => JSON.stringify(o[k] ?? null) !== JSON.stringify(n[k] ?? null));
    if (loopIdOf(base, n.id) !== loopIdOf(g, n.id)) what.push('loop');
    if (what.length) changed.push({ id: n.id, name: n.name, was: o.name, what });
  }
  const bg = Object.fromEntries((base?.groups ?? []).filter((x) => x.kind === 'loop').map((x) => [x.id, x]));
  for (const gr of g.groups.filter((x) => x.kind === 'loop')) {
    const o = bg[gr.id];
    if (!o) added.push({ id: gr.id, name: gr.label, loop: true });
    else {
      const what = ['label', 'over', 'limit', 'stop', 'onFail', 'collect'].filter((k) => JSON.stringify(o[k] ?? null) !== JSON.stringify(gr[k] ?? null));
      if (what.length) changed.push({ id: gr.id, name: gr.label, was: o.label, what, loop: true });
    }
  }
  for (const o of Object.values(bg)) if (!g.groups.some((x) => x.id === o.id)) removed.push({ id: o.id, name: o.label, loop: true });
  const key = (e) => `${e.from}→${e.to}:${e.label ?? ''}`;
  const be = new Set((base?.edges ?? []).map(key)), ce = new Set(g.edges.map(key));
  const linesAdded = g.edges.filter((e) => !be.has(key(e))).map((e) => ({ from: e.from, to: e.to, label: e.label }));
  const linesRemoved = (base?.edges ?? []).filter((e) => !ce.has(key(e))).map((e) => ({ from: e.from, to: e.to, label: e.label, fromName: nameOf(base, e.from), toName: nameOf(base, e.to) }));
  // the count is of steps (and loops) added, changed and taken away; lines are listed beside them
  return { added, removed, changed, linesAdded, linesRemoved, count: added.length + removed.length + changed.length, lines: linesAdded.length + linesRemoved.length };
}

// a short stable signature of what a step is and of everything before it: a result made under another signature is out of date
export function signatures(g) {
  const own = (id) => {
    const n = nodeOf(g, id);
    if (n) return JSON.stringify(SAME_KEYS.map((k) => n[k] ?? null));
    const gr = groupOf(g, id);
    return gr ? JSON.stringify([gr.over, gr.limit, gr.stop, gr.onFail]) : '';
  };
  const memo = {};
  const sig = (id, depth = 0) => {
    if (memo[id]) return memo[id];
    if (depth > 200) return 'deep';
    const ins = g.edges.filter((e) => e.to === id).map((e) => e.from);
    const lp = loopOf(g, id);
    const parts = [own(id), ...ins.map((x) => sig(x, depth + 1)).sort()];
    if (lp) parts.push(own(lp.id), ...g.edges.filter((e) => e.to === lp.id).map((e) => sig(e.from, depth + 1)));
    if (isLoopId(g, id)) {
      const ms = groupOf(g, id).nodes;
      parts.push(...ms.map((m) => own(m)));
      // what comes into the loop's steps from outside counts for what the loop collects
      parts.push(...g.edges.filter((e) => ms.includes(e.to) && !ms.includes(e.from)).map((e) => sig(e.from, depth + 1)));
    }
    memo[id] = hash(parts.join('|'));
    return memo[id];
  };
  return Object.fromEntries([...g.nodes.map((n) => n.id), ...g.groups.filter((x) => x.kind === 'loop').map((x) => x.id)].map((id) => [id, sig(id)]));
}
export function hash(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return (h >>> 0).toString(36);
}

// ---------- old saved demo data: graphs without inputs and outputs, loops without settings, keep working ----------
export function upgradeGraph(g, io = {}) {
  if (!g) return g;
  g.nodes ??= []; g.edges ??= []; g.groups ??= [];
  for (const n of g.nodes) {
    const f = io[n.id];
    if (f && !('in' in n) && f.in) n.in = structuredClone(f.in);
    if (f && !('out' in n) && 'out' in f) n.out = structuredClone(f.out);
  }
  for (const gr of g.groups) {
    gr.nodes ??= [];
    if (gr.kind !== 'loop') continue;
    gr.limit ??= { maxItems: null, retries: 0 };
    if (!('over' in gr)) {
      const into = g.edges.find((e) => gr.nodes.includes(e.to) && !gr.nodes.includes(e.from) && e.kind !== 'data');
      gr.over = into?.from ?? null;
    }
    gr.onFail ??= 'stop';
    gr.stop ??= null;
    gr.collect ??= '';
  }
  return g;
}
