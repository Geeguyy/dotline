// What is drawn beside the draft on the canvas, what a step lacks, and what a station may say without evidence. The live words are read as the app reads them.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { missingOf } from '../../../server/studio/missing.ts';
import { assess } from '../../model.js';
import { lackRows } from '../../workflow/lacks.js';
import { checkWorkflow } from '../../workflow/validate.js';
import { changesOf, toDraft, toGraph } from '../map.js';
import { proposedGraph } from '../../context/propose.js';
import { shape } from '../shape.js';
import '../words.js';

const step = (id, more = {}) => ({ id, name: id.toUpperCase(), who: 'ai', kind: 'ai', where: 'client', does: `Does ${id}.`, notes: [], ...more });
const DRAFT = { steps: [step('a'), step('b'), step('c')], fields: [{ id: 'f', name: 'Note', kind: 'long', help: 'The note.' }], cases: [], outputs: [{ id: 'o', name: 'Post', from: 'answer' }] };
const owed = { evidence: [{ id: '1', name: 'What it gave', type: 'output', required: true }] };
const CANVAS = {
  branches: [{ id: 'q', name: 'Long?', does: 'Long ones are cut.', after: 'a', paths: [{ label: 'long', when: 'length > 9', to: 'b' }, { label: 'other', when: 'default' }] }],
  groups: [{ id: 'each', kind: 'loop', label: 'For each', nodes: ['q', 'b'], over: 'a', limit: { maxItems: 9, retries: 1 }, stop: 'length < 9' }, { id: 'one', kind: 'phase', label: 'First', nodes: ['f', 'a'] }],
  lines: [{ from: 'each', to: 'c', label: 'all' }], loose: ['b', 'c'], steps: { a: owed, b: owed, c: owed, o: { purpose: 'The post.' } },
};
const project = (more = {}) => ({ id: 'p1', name: 'P', about: 'One line.', goal: 'The whole goal, longer than the one line.', kind: 'workflow', role: 'builder', owner: 1, ownerName: 'Test Person', createdAt: '2026-01-01T00:00:00.000Z', version: null, hasDraft: true, draft: DRAFT, canvas: CANVAS, tools: [], print: 'x', found: [], thread: [], asking: false, busy: false, ...more });
// the server makes the rows (server/studio/lacks.ts), the page reads them: here one after the other, as in the app
const world = (x) => shape({ me: { id: 1, name: 'Test Person', operator: true }, company: { id: 'co', name: 'Co' }, pretend: false, projects: [x] }, null);
const see = (more) => { const x = project(more), d0 = world(x), d = world({ ...x, found: undefined, lacks: lackRows(d0, d0.projects.p1).map((r) => missingOf(r, d0.projects.p1.mode === 'workflow')) }), p = d.projects.p1, r = checkWorkflow(d, p); return { d, p, g: d.graphs[p.graph], hard: [...r.design, ...r.ready].flatMap((c) => c.items.filter((i) => i.group !== 'connect').map((i) => i.kind)), of: (kind) => [...r.design, ...r.ready].flatMap((c) => c.items).filter((i) => i.kind === kind).map((i) => i.node), r, at: Object.fromEntries(assess(d, p).checks.map((c) => [c.id, c])) }; };

test('a Condition with its paths, a For each and a phase stand on the canvas as they are kept', () => {
  const g = toGraph(DRAFT, CANVAS), line = (from, to) => g.edges.find((e) => e.from === from && e.to === to), q = g.nodes.find((n) => n.id === 'q');
  assert.deepEqual([q.type, q.purpose, q.group], ['branch', 'Long ones are cut.', 'each']); assert.deepEqual(q.conditions, [{ label: 'long', when: 'length > 9' }, { label: 'other', when: 'default' }]);
  assert.deepEqual([line('q', 'b').label, line('q', 'b').kind, line('each', 'c').label], ['long', 'branch', 'all']); assert.ok(line('a', 'q')); assert.ok(!line('a', 'b') && !line('b', 'c'), 'the order draws no line where a person drew one');
  const each = g.groups.find((x) => x.id === 'each'); assert.deepEqual([each.over, each.limit, each.stop, each.nodes], ['a', { maxItems: 9, retries: 1 }, { label: 'stop', when: 'length < 9' }, ['q', 'b']]); assert.equal(g.groups[1].kind, 'phase');
  assert.deepEqual(toDraft(g, [], CANVAS), { steps: DRAFT.steps, fields: DRAFT.fields, cases: [], outputs: DRAFT.outputs }, 'nothing of the canvas leaks into the draft');
  assert.deepEqual(toGraph(DRAFT).groups, []);
});
test('a proposal is shown with the canvas in place, also when it takes a step from under it', () => {
  const after = { ...DRAFT, steps: [DRAFT.steps[0], DRAFT.steps[2]] }, c = changesOf(DRAFT, after, CANVAS); assert.deepEqual(c.view.steps.map((s) => [s.op, s.id]), [['remove', 'b']]);
  assert.ok(c.graph.nodes.some((n) => n.id === 'q')); const ids = new Set([...c.graph.nodes, ...c.graph.groups].map((n) => n.id)); assert.ok(c.graph.edges.every((e) => ids.has(e.from) && ids.has(e.to))); assert.ok(c.graph.groups.every((g) => g.nodes.every((n) => ids.has(n))));
});
test('the canvas draws a proposal of the live app: a changed step, a new one with its lines, one taken away; the draft itself is not touched', () => {
  const g = toGraph(DRAFT), was = JSON.stringify(g), more = { ...DRAFT, steps: [{ ...DRAFT.steps[0], does: 'Another way' }, { id: 'n', name: 'New one', kind: 'gate' }, DRAFT.steps[2]] }, c = changesOf(DRAFT, more), { graph, marks } = proposedGraph(g, { changes: c.changes, live: c });
  const [a, b, last] = DRAFT.steps.map((s) => s.id); assert.deepEqual([marks[a], marks.n, marks[b]], ['change', 'add', 'remove']); assert.equal(graph.nodes.find((n) => n.id === a).purpose, 'Another way'); assert.ok(graph.nodes.some((n) => n.id === b), 'what goes is still drawn, marked');
  const to = graph.edges.find((e) => e.to === 'n'); assert.ok(to && marks.lines[to.id] === 'add', 'the new step hangs on a line'); assert.ok(graph.edges.some((e) => e.from === 'n')); assert.equal(new Set(graph.edges.map((e) => e.id)).size, graph.edges.length); assert.equal(JSON.stringify(g), was); assert.ok(last);
});
test('a draft with everything has nothing to mend; each thing that is taken away is named', () => {
  assert.deepEqual(see().hard, []);
  const without = (id, key) => ({ ...CANVAS, steps: { ...CANVAS.steps, [id]: { ...CANVAS.steps[id], [key]: undefined } } }), loop = (more) => ({ ...CANVAS, groups: [{ ...CANVAS.groups[0], ...more }, CANVAS.groups[1]] });
  assert.deepEqual(see({ draft: { ...DRAFT, steps: [{ ...DRAFT.steps[0], does: '' }, DRAFT.steps[1], DRAFT.steps[2]] } }).of('noPurpose'), ['a']);
  assert.deepEqual(see({ canvas: without('c', 'evidence') }).of('noEvidence'), ['c']);
  assert.deepEqual(see({ canvas: { ...CANVAS, lines: [] } }).of('unbound'), ['c']);
  assert.deepEqual(see({ canvas: { ...CANVAS, branches: [{ ...CANVAS.branches[0], paths: [{ label: 'long', to: 'b' }, CANVAS.branches[0].paths[1]] }] } }).of('pathRule'), ['q']);
  assert.deepEqual(see({ canvas: loop({ limit: {} }) }).of('loopLimit'), ['each']); assert.ok(see({ canvas: loop({ over: undefined }) }).of('loopOver').includes('each'));
  assert.deepEqual(see({ draft: { ...DRAFT, steps: [...DRAFT.steps, { id: 'h', name: 'Look', who: 'person', kind: 'gate', does: 'Looks.' }] } }).of('noApprover'), ['h']);
  // what kind of step it is never stands for what it is for
  for (const s of [{ who: 'person', kind: 'gate' }, { who: 'code', kind: 'tool', tool: 'text-rule' }, { who: 'code', kind: 'ask' }]) assert.equal(toGraph({ steps: [{ id: 'x', name: 'X', ...s }], fields: [], cases: [] }).nodes[0].purpose, '');
  // a new step with nothing in it
  const bare = see({ draft: { steps: [{ id: 'n', name: 'New agent step', who: 'ai', kind: 'ai', where: 'client' }], fields: [], cases: [], outputs: [] }, canvas: { ...CANVAS, branches: [], groups: [], lines: [], loose: ['n'], steps: {} } }); for (const k of ['noPurpose', 'unbound', 'noEvidence']) assert.deepEqual(bare.of(k), ['n'], k); assert.equal(bare.r.designOk, false);
});
test('the server’s own finding stands beside them, and the same missing source is named once', () => {
  const x = see({ canvas: { ...CANVAS, lines: [] }, found: [{ step: 'c', field: 'input', code: 'unbound', words: 'x' }] }); assert.deepEqual([x.of('unbound'), x.of('live')], [['c'], []], 'the row that can be mended stays'); assert.equal(x.r.designOk, false); assert.deepEqual(see({ found: [{ step: 'c', field: null, code: 'unknown-tool', words: 'x' }] }).of('live'), ['c']);
});
test('a station says no more than its evidence: no client, no file, no test is ever checked', () => {
  const a = see().at; assert.deepEqual(['goal', 'steps', 'files', 'tools', 'tests', 'approval', 'release'].map((k) => [a[k].status, a[k].word]), [['ok', 'Written'], ['ok', 'Checked'], ['ok', 'None needed'], ['todo', 'Not connected'], ['todo', 'Not tested'], ['todo', 'To do'], ['todo', 'To do']]);
  assert.doesNotMatch(a.steps.what + a.steps.why, /Architect/); const f = see({ draft: { ...DRAFT, fields: [{ id: 'f', name: 'Clip', kind: 'file', help: 'The clip.' }] } }).at.files; assert.equal(f.status, 'todo', 'not connected is no fault'); assert.match(f.what, /when you run this/, 'given at the run, and never uploaded before');
  assert.equal(see({ draft: { steps: [], fields: [], cases: [] }, canvas: null }).at.files.status, 'todo');
});
test('the kind of the project is the server’s: in an app a tool step is a tool step, and its tool is one the server has', () => {
  const draft = { ...DRAFT, steps: [{ id: 't', name: 'Count', who: 'code', kind: 'tool', tool: 'text-rule', does: 'Counts.', put: 'answer' }, { id: 'u', name: 'Cut', who: 'code', kind: 'tool', tool: 'wanted:cut', does: 'Cuts.', put: 'answer', wanted: { name: 'Cutter', purpose: 'Cuts.', inputs: [], outputs: [] } }] }, tools = [{ id: 'text-rule', name: 'Text rule', sort: 'built', in: ['text'], outs: ['result'], standing: { kind: 'code' } }], bare = { branches: [], groups: [], lines: [], loose: [], steps: {} };
  const a = see({ kind: 'app', draft, tools, canvas: bare }); assert.equal(a.p.mode, 'app'); assert.deepEqual(a.g.nodes.filter((n) => n.of === 'step').map((n) => [n.type, a.d.tools[n.tool].name, a.d.tools[n.tool].status]), [['tool', 'Check a text by rule', 'here'], ['tool', 'Cutter', 'proposed']]); assert.deepEqual([a.at.tools.status, a.d.projects.p1.live.lacks.some((r) => r.kind === 'tool' && r.group === 'connect')], ['todo', true], 'a tool nobody made is not connected'); assert.equal(see({ kind: 'app', draft: { ...draft, steps: [draft.steps[0]] }, tools, canvas: bare }).at.tools.word, 'On this server');
  const b = see({ draft, tools, canvas: bare }); assert.equal(b.p.mode, 'workflow'); assert.deepEqual(b.g.nodes.filter((n) => n.of === 'step').map((n) => n.type), ['code', 'capability']);
});
test('the goal is whole and the description is its own', () => { const { p } = see(); assert.deepEqual([p.goal, p.description], ['The whole goal, longer than the one line.', 'One line.']); assert.equal(see({ goal: '' }).p.goal, 'One line.', 'a project from before keeps its one line as its goal'); });
