// The draft as the server keeps it (steps, fields, outputs) ↔ the graph the canvas draws. Every node keeps the row it was made from (raw), so the way back gives exactly what was there;
// only a name or an instruction changed on the node is written into the row. No DOM and no store here: tested without a browser.
import { checkedBy } from './checkedBy.js';
export const list = (x) => (Array.isArray(x) ? x : []);
/** the id a row of the draft has on the canvas: its own. Fields, steps and outputs are three lists on the server, so an id that an earlier list has too gets a mark before it */
export function idsOf(draft) {
  const taken = new Set(list(draft.steps).map(stepId)), give = (rows, mark) => new Map(rows.map((r) => { let id = String(r.id); while (taken.has(id)) id = `${mark}-${id}`; taken.add(id); return [r.id, id]; }));
  return { fields: give(list(draft.fields), 'in'), outputs: give(list(draft.outputs), 'out') };
}
/** a Skill as the row of a step names it: my-skill@2 */
export const skillRef = (x) => { const m = /^(?:skill:)?([a-z0-9-]+)@(\d+)$/.exec(String(x)); return m && { id: m[1], version: m[2] }; };
export const stepId = (s, i) => s.id ?? `s${i + 1}`;
export const kindOf = (s) => (s.who === 'code' ? s.kind ?? 'check' : s.who === 'person' ? s.kind ?? 'gate' : s.who === 'machine' ? 'script' : s.who === 'page' ? 'drawn' : s.kind ?? 'ai');
export const givesAnswer = (s) => { const k = kindOf(s); return k === 'ai' || (k === 'tool' && s.put === 'answer') || ['script', 'drawn', 'person'].includes(k); };

/** the fields of a form by id → their names: what a rule or a purpose calls them */
export const namesOf = (draft) => Object.fromEntries(list(draft?.fields).map((f) => [f.id, f.name]));
/** a word of "contains": "field:<id>" is what the person put in that field. It is said by the name of the field, never by its id */
const wordOf = (x, names) => { const id = /^field:(.+)$/.exec(String(x))?.[1]; return id === undefined ? x : `the exact text of ${names[id] ? `“${names[id]}”` : 'a field of the form'}`; };
const isExact = (r) => r.rule === 'contains' && list(r.words).some((x) => /^field:/.test(String(x)));
const rule = (r, names = {}) => ({ length: `at most ${r.max} characters`, banned: `none of these words: ${list(r.words).join(', ')}`, contains: `${isExact(r) ? 'has' : 'has these words:'} ${list(r.words).map((x) => wordOf(x, names)).join(', ')}`, 'names-a-note': 'names a note', 'same-numbers': 'the same numbers as its source', 'only-listed': 'only what is listed', 'ai-reads': r.text })[r.rule] ?? r.rule;
/** a rule in words, as a line of the check: what a person wrote stands as it was written */
export const ruleWords = (r, names) => { const t = rule(r, names); return r.rule === 'ai-reads' ? t : t[0].toUpperCase() + t.slice(1); };
/** the words of a rule that a person typed over → the rule they say now, of the same kinds the page writes; words that are no rule of code are read by the AI that judges */
export function ruleFrom(text, old) {
  const words = (t) => t.split(/,\s+|,(?!\d)/).map((x) => x.trim()).filter(Boolean), as = (re) => re.exec(text)?.[1], max = as(/^At most (\d+) characters$/), no = as(/^None of these words: ([^]+)$/), has = as(/^Has these words: ([^]+)$/);
  const now = max ? { ...(old?.rule === 'length' && !(old.min > Number(max)) ? old : { rule: 'length' }), max: Number(max) } : no ? { rule: 'banned', words: words(no) } : has ? { rule: 'contains', words: words(has) } : null;
  return now && ruleWords(now) === text && !list(old?.words).some((x) => /,\s/.test(x)) ? now : { rule: 'ai-reads', text };
}
/** what kind of step it is on the canvas, and who does it */
export function shapeOf(s, app) {
  const k = kindOf(s), tool = String(s.tool ?? '');
  if (s.blocked && !(app && k === 'tool')) return { type: k === 'gate' || k === 'person' ? 'human' : k === 'check' ? 'check' : k === 'ai' ? 'agent' : 'code', executor: k === 'gate' || k === 'person' ? 'person' : 'touchstone' };
  if (k === 'gate' || k === 'person') return { type: 'human', executor: 'person' };
  if (k === 'check') return { type: 'check', executor: 'touchstone' };
  if (k === 'tool' && app) return { type: 'tool', executor: 'touchstone' }; // in an app a tool step is a tool step
  if (k === 'tool') return tool.startsWith('wanted:') || s.where === 'client' ? { type: 'capability', executor: 'external' } : { type: 'code', executor: 'touchstone' };
  if (k === 'ai') return { type: 'agent', executor: s.where === 'client' ? 'external' : 'runtime-ai' };
  return { type: 'code', executor: s.who === 'ai' || !s.who ? 'runtime-ai' : 'touchstone' };
}
/** what a step does, in one or two sentences: its own instruction, else what code reads off its row */
export function purposeOf(s, names = {}) {
  if (s.does) return s.does;
  const k = kindOf(s);
  if (k === 'check') return list(s.check).length ? `Checks: ${list(s.check).map((r) => rule(r, names)).join('; ')}.` : '';
  if (k === 'sort') return `Sorts into: ${list(s.sorts).map((x) => x.mark).join(', ')}.`;
  return ''; // what kind of step it is says nothing of what it is for: the step then has no purpose, and the check says so
}
const sources = (s) => [...Object.entries(s.with ?? {}).map(([input, from]) => [input, from]), ...(s.from ? [['reads', s.from]] : [])];

/** the steps whose one answer a row reads by name (“answer:<step>”): the page says them as the answer of that step */
export const answersRead = (raw) => sources(raw ?? {}).map(([, from]) => /^answer:(.+)$/.exec(String(from))?.[1]).filter(Boolean);

const KIND = { text: 'Short text', long: 'Long text', number: 'A number', choice: 'One of a list', file: 'A file' }, DONE = { ai: 'An AI of dotline', client: 'The person’s own AI', check: 'Checked by code', sort: 'Sorted by an AI', ask: 'Asks for what is missing', gate: 'A person approves', person: 'A person', tool: 'A tool, by code' };
/** the one line on a node: who does it, or what kind of value it is */
const detailOf = (s) => (kindOf(s) === 'check' && checkedBy(s.check) ? checkedBy(s.check) : s.tool?.startsWith('wanted:') ? 'Needs a tool that is not here yet' : s.where === 'client' ? DONE.client : DONE[kindOf(s)] ?? 'Done by code');

/** what a source of a row (“field:x”, “answer”, “file:s.o”, “fact:n”) points at, for the row at this place in the order: an id of the canvas, or null */
export function giverIn(draft) {
  const steps = list(draft.steps), ids = steps.map(stepId), own = idsOf(draft), giver = (test, before) => { for (let i = before - 1; i >= 0; i--) if (test(steps[i])) return ids[i]; return null; };
  return (from, before) => {
    const f = String(from ?? '');
    if (f.startsWith('field:')) return own.fields.get(f.slice(6)) ?? null;
    if (f === 'answer') return giver(givesAnswer, before);
    if (f.startsWith('answer:')) return ids.includes(f.slice(7)) ? f.slice(7) : null;
    if (f.startsWith('file:')) { const id = f.slice(5).split('.')[0]; return ids.includes(id) ? id : null; }
    if (f.startsWith('fact:')) return giver((s) => list(s.outputs).some((o) => o.id === f.slice(5)), before) ?? giver((s) => kindOf(s) === 'tool' && s.put !== 'answer', before);
    return null;
  };
}

/** the draft → { nodes, edges, groups }. where: the id a source points at, or null when nothing gives it (the canvas then draws no line, and the server says why) */
export function toGraph(draft, canvas = null, { app = false, toolId = (t) => t, names = namesOf(draft) } = {}) {
  const drawn = { branches: list(canvas?.branches), groups: list(canvas?.groups), lines: list(canvas?.lines), loose: new Set(list(canvas?.loose)), hand: new Set(list(canvas?.hand)), places: canvas?.places ?? {}, steps: canvas?.steps ?? {} };
  const steps = list(draft.steps), fields = list(draft.fields), outputs = list(draft.outputs), nodes = [], edges = [], ids = steps.map(stepId), seen = new Set(), own = idsOf(draft), inId = (f) => own.fields.get(f.id), outId = (o) => own.outputs.get(o.id);
  // an id as it is written on the canvas → the id it has there; null when the draft has it no more
  const pages = new Set([...own.fields.values(), ...own.outputs.values()]), byHand = (id, raw) => drawn.hand.has(id) || (id !== raw && drawn.hand.has(raw)), loose = (id, raw) => drawn.loose.has(id) || drawn.loose.has(raw);
  const real = (id) => (ids.includes(id) || pages.has(id) || drawn.branches.some((b) => b.id === id) || drawn.groups.some((g) => g.id === id) ? id : own.fields.get(id) ?? own.outputs.get(id) ?? null);
  // what a step owes, and its own names of what goes in and out, stand beside the draft
  const owes = (id, node) => {
    const { purpose, type, checksMore, marks, checks, ...more } = drawn.steps[node.id] ?? drawn.steps[id] ?? {}, own = { ...node };
    if (type && type !== 'tool') { delete own.tool; delete own.tools; }
    // the rules of code with what a person said of them (critical, the rule of a Skill), then the checks a person wrote
    const ruled = list(node.checks).map((c) => { const m = list(marks).find((x) => x.text === c.text); return m ? { ...c, ...(m.critical ? { critical: true } : {}), ...(m.rule ? { rule: m.rule } : {}) } : c; }), hand = [...list(checks), ...list(checksMore)].map((c) => (ruled.some((x) => x.id === c.id) ? { ...c, id: `${c.id}b` } : c));
    return { ...own, ...more, ...(type ? { type } : {}), purpose: node.purpose || purpose || (node.type === 'check' && hand.length ? `Checks: ${hand.map((c) => c.text).join('; ')}` : ''), ...(checks || checksMore || marks ? { checks: [...ruled, ...hand] } : {}) };
  };
  // which Skill and which notes an AI step is given stands in its row; the canvas keeps beside it which part of one, and at which version it was read
  const held = (s, node) => {
    if (kindOf(s) !== 'ai') return node; const out = { ...node }, at = (id) => list(s.skills).map(skillRef).find((r) => r?.id === id);
    if (out.skill && Array.isArray(s.skills)) { const r = at(out.skill.id); if (!r) delete out.skill; else if (r.version !== String(out.skill.version)) out.skill = { ...out.skill, version: r.version }; }
    return out;
  };
  const line = (from, to, more = {}) => { const id = `${from}>${to}`; if (from && !seen.has(id)) { seen.add(id); edges.push({ id, from, to, ...more }); } };
  const at = giverIn(draft);
  for (const f of fields) nodes.push(owes(f.id, { id: inId(f), type: f.kind === 'file' ? 'file' : 'input', name: f.name, purpose: f.help ?? '', in: [], out: { name: f.name, type: f.kind === 'file' ? 'file' : 'any' }, executor: 'touchstone', detail: `${KIND[f.kind] ?? 'Text'}${f.must ? ', needed' : ', if there is one'}`, of: 'field', raw: f, ...(f.kind === 'file' ? { file: null } : {}) }));
  steps.forEach((s, i) => {
    const id = ids[i], given = list(s.outputs);
    nodes.push(held(s, owes(id, { id, type: shapeOf(s, app).type, name: s.name ?? '', purpose: purposeOf(s, names), in: [{ name: 'input', type: 'any', required: true }], out: { name: given.map((o) => o.name ?? o.id).join(', ') || 'result', type: 'any' }, executor: shapeOf(s, app).executor, detail: detailOf(s), of: 'step', raw: s, ...(app && kindOf(s) === 'tool' && s.tool ? { tool: toolId(s.tool), tools: [{ kind: 'tool', id: toolId(s.tool), version: null }] } : {}), ...(kindOf(s) === 'check' && list(s.check).length ? { checks: list(s.check).map((r, k) => ({ id: `${id}.c${k + 1}`, text: ruleWords(r, names), byCode: true, ...(isExact(r) ? { exact: true } : {}) })) } : {}) })));
    if (drawn.hand.has(id)) return; // what comes into it is only what is drawn by hand
    const alone = drawn.loose.has(id); // a step nobody joined yet, or whose lines are drawn by hand
    // where the lines into a step are drawn by hand, they say whose answer it goes on from
    const handed = alone && (drawn.lines.some((l) => l.to === id) || drawn.branches.some((b) => list(b.paths).some((p) => p.to === id))), from = sources(s).filter(([, x]) => !(handed && x === 'answer')).map(([, x]) => at(x, i)).filter(Boolean);
    // an AI step reads the whole form: the first one says so with its lines, and the steps after it go on from the step before them
    if (i === 0 && !from.length && !alone) for (const f of fields) line(inId(f), id);
    if (i > 0 && !alone) line(ids[i - 1], id);
    for (const x of from) line(x, id, i === 0 || x === ids[i - 1] ? {} : { kind: 'data' }); // what the first step is given is the main line
  });
  // a field no step names is read by the first step that an AI does
  const reader = ids[steps.findIndex((s) => kindOf(s) === 'ai')];
  if (reader && !drawn.loose.has(reader) && !drawn.hand.has(reader)) for (const f of fields) if (!loose(inId(f), f.id) && !edges.some((e) => e.from === inId(f))) line(inId(f), reader, reader === ids[0] ? {} : { kind: 'data' });
  for (const o of outputs) { nodes.push(owes(o.id, { id: outId(o), type: 'output', name: o.name ?? o.id, purpose: '', in: [{ name: 'result', type: 'any', required: true }], out: null, executor: 'touchstone', detail: 'What comes out', of: 'output', raw: o })); if (byHand(outId(o), o.id)) continue; if (steps.length && !loose(outId(o), o.id)) line(ids.at(-1), outId(o)); const x = at(o.from, steps.length); if (x) line(x, outId(o), { kind: 'data', input: nodes.at(-1).in[0]?.name }); }
  for (const b of drawn.branches) {
    const paths = list(b.paths);
    nodes.push(owes(b.id, { id: b.id, type: 'branch', name: b.name ?? '', purpose: b.does ?? '', conditions: paths.map((p) => ({ label: p.label, ...(p.when ? { when: p.when } : {}), ...(p.field ? { field: p.field, op: p.op, value: p.value } : {}) })), in: b.in ?? [{ name: 'input', type: 'any', required: true }], out: b.out ?? { name: 'same item', type: b.in?.[0]?.type ?? 'any' }, executor: 'touchstone', detail: 'Not connected', of: 'branch', raw: b }));
    if (b.after) line(real(b.after), b.id);
    for (const p of paths) if (p.to && real(p.to)) line(b.id, real(p.to), { label: p.label, ...(p.when === 'default' ? {} : { kind: 'branch' }) });
  }
  for (const l of drawn.lines) if (real(l.to)) line(real(l.from), real(l.to), { ...(l.label ? { label: l.label } : {}), ...(l.kind ? { kind: l.kind } : {}), ...(l.input ? { input: l.input } : {}) });
  for (const n of nodes) if (n.type === 'file' && edges.some((e) => e.from === n.id)) n.file = n.id; // a file that a step reads has a place in the project
  const loopOf = (id) => drawn.groups.find((g) => g.kind === 'loop' && g.nodes.includes(id))?.id;
  for (const n of nodes) { const at = loopOf(n.raw?.id ?? n.id) ?? loopOf(n.id); if (at) n.group = at; const pos = drawn.places[n.id]; if (pos) n.pos = { x: pos.x, y: pos.y }; }
  const groups = drawn.groups.map((g) => ({ ...g, nodes: list(g.nodes).map(real).filter(Boolean), ...(g.kind === 'loop' ? { limit: g.limit ?? {}, onFail: g.onFail || 'stop', stop: typeof g.stop === 'string' && g.stop ? { label: 'stop', when: g.stop } : g.stop || null, ...(g.over ? { over: real(g.over) } : {}) } : {}), ...(drawn.places[g.id] ? { pos: { x: drawn.places[g.id].x, y: drawn.places[g.id].y } } : {}) }));
  return { nodes, edges, groups };
}
/** back to the draft: the rows as they were, with a name or an instruction that was changed on the node. cases are no part of the graph and pass through */
export function toDraft(graph, cases = [], canvas = null) {
  const of = (k) => graph.nodes.filter((n) => n.of === k), names = Object.fromEntries(of('field').map((n) => [n.raw.id, n.raw.name])), named = (n) => (n.raw.name === undefined && !n.name || n.raw.name === n.name ? n.raw : { ...n.raw, name: n.name });
  const steps = of('step').map((n) => (n.purpose === (purposeOf(n.raw, names) || canvas?.steps?.[n.id]?.purpose || '') ? named(n) : { ...named(n), does: n.purpose })), outputs = of('output').map((n) => (n.name === (n.raw.name ?? n.raw.id) ? n.raw : { ...n.raw, name: n.name }));
  return { steps, fields: of('field').map((n) => ((n.raw.help ?? '') === n.purpose ? named(n) : { ...named(n), help: n.purpose })), cases, ...(outputs.length ? { outputs } : {}) };
}

/** two drafts, each with the canvas beside it → what differs, as the pages draw it: whole nodes to add, change or take away, lines, and the cases, which are not on the canvas */
export function changesOf(before, after, canvas = null, as = {}, next = canvas, nameOf = (id) => id) {
  const a = toGraph(before, canvas, as), b = toGraph(after, next, as), was = new Map(a.nodes.map((n) => [n.id, n])), now = new Map(b.nodes.map((n) => [n.id, n])), changes = [], steps = [], same = (x, y) => JSON.stringify(x) === JSON.stringify(y);
  const words = (n) => ({ name: [n.name], purpose: n.purpose ? [n.purpose] : [], capability: n.capability ? [n.capability] : [], evidence: list(n.evidence).map((e) => e.name).filter(Boolean), rules: list(n.checks).filter((c) => !c.byCode).map((c) => c.text), skill: n.skill ? [nameOf(n.skill.id)] : [], brain: list(n.brain).map((r) => nameOf(r.id)) }), KEYS = ['purpose', 'capability', 'evidence', 'rules', 'skill', 'brain'];
  for (const n of b.nodes) {
    const old = was.get(n.id);
    if (!old) { changes.push({ op: 'add', node: n }); steps.push({ op: 'add', id: n.id, name: n.name, fields: KEYS.filter((k) => words(n)[k].length).map((k) => ({ k, was: [], now: words(n)[k] })) }); } else if (!same(old.raw, n.raw) || !same(words(old), words(n))) {
      const o = words(old), w = words(n), fields = ['name', ...KEYS].filter((k) => !same(o[k], w[k])).map((k) => ({ k, was: o[k], now: w[k] }));
      changes.push({ op: 'change', id: n.id, node: n }); steps.push({ op: 'change', id: n.id, name: old.name, fields });
    }
  }
  for (const n of a.nodes) if (!now.has(n.id)) { changes.push({ op: 'remove', id: n.id, node: n }); steps.push({ op: 'remove', id: n.id, name: n.name, fields: [] }); }
  const key = (g) => new Map(g.edges.map((e) => [e.id, e])), ea = key(a), eb = key(b), name = (g, id) => g.nodes.find((n) => n.id === id)?.name ?? g.groups.find((x) => x.id === id)?.label ?? id;
  const lines = [...[...eb.values()].filter((e) => !ea.has(e.id)).map((e) => ({ op: 'add', id: e.id, from: name(b, e.from), to: name(b, e.to) })), ...[...ea.values()].filter((e) => !eb.has(e.id)).map((e) => ({ op: 'remove', id: e.id, from: name(a, e.from), to: name(a, e.to) }))];
  const ca = new Map(list(before.cases).map((c) => [c.id, c])), cb = new Map(list(after.cases).map((c) => [c.id, c])), bare = ({ at, ...c }) => c;
  const cases = { add: [...cb.values()].filter((c) => !ca.has(c.id)).map((c) => c.name), change: [...cb.values()].filter((c) => ca.has(c.id) && !same(bare(ca.get(c.id)), bare(c))).map((c) => c.name), remove: [...ca.values()].filter((c) => !cb.has(c.id)).map((c) => c.name) };
  return { changes, view: { steps, lines }, cases, graph: b };
}
