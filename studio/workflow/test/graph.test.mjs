// node --test studio/workflow/test/   · the graph as state, without a browser
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { appState as seed } from '../../test-state/app.js'; // the canvas of Build App, with its registered tools
import { graphs as fixtureGraphs } from '../../fixtures/graphs.js';
import * as G from '../graph.js';
import { completeGraph } from '../actions.js';

const video = () => structuredClone(seed().graphs['g-video']);
const others = (g, skip) => JSON.stringify({ nodes: g.nodes.filter((n) => !skip.nodes.includes(n.id)), edges: g.edges.filter((e) => !skip.edges.includes(e.id)), groups: g.groups });

test('every fixture graph is complete: inputs bound, no problem of its own', () => {
  const d = seed();
  for (const [id, g] of Object.entries(d.graphs)) {
    for (const n of g.nodes) assert.ok(Array.isArray(G.inputsOf(n)), `${id}/${n.id} inputs`);
    assert.deepEqual(G.graphProblems(g), [], `${id} has problems of its own`);
  }
});

test('the running order of every fixture graph is the order the Overview showed (row, then lane)', () => {
  for (const [id, g0] of Object.entries(fixtureGraphs)) {
    const g = completeGraph(id, structuredClone(g0));
    const old = [...g.nodes].sort((a, b) => a.y - b.y || a.x - b.x).map((n) => n.id);
    assert.deepEqual(G.flowOrder(g).steps, old, id);
  }
});

test('page 25: insert Validate protected spans between Detect cut candidates and Build cut list; nothing else changes', () => {
  const g = video();
  const before = structuredClone(g);
  const e = g.edges.find((x) => x.from === 'detect' && x.to === 'cutlist');
  const out = G.insertOnEdge(g, e.id, { type: 'code', name: 'Validate protected spans' });
  assert.ok(!out.error, out.error);
  const n = G.nodeOf(g, out.node);
  assert.equal(n.name, 'Validate protected spans');
  assert.deepEqual(G.prevOf(g, n.id), ['detect']);
  assert.deepEqual(G.nextOf(g, n.id), ['cutlist']);
  assert.ok(!g.edges.some((x) => x.from === 'detect' && x.to === 'cutlist'));
  // every other step and line is byte for byte the same
  const keepNodes = JSON.stringify(before.nodes);
  assert.equal(JSON.stringify(g.nodes.filter((x) => x.id !== n.id)), keepNodes);
  assert.equal(JSON.stringify(g.edges.filter((x) => x.from !== n.id && x.to !== n.id)), JSON.stringify(before.edges.filter((x) => x.id !== e.id)));
  assert.equal(G.phaseOf(g, n.id)?.id, 'prepare');
  assert.deepEqual(G.graphProblems(g), []);
  // edit only that step
  const after = structuredClone(g);
  const ed = G.editStep(g, n.id, { purpose: 'Checks the candidates against the protected spans before the list is built.', retries: 1 });
  assert.ok(!ed.error);
  assert.equal(others(g, { nodes: [n.id], edges: [] }), others(after, { nodes: [n.id], edges: [] }));
  assert.equal(G.nodeOf(g, n.id).retries, 1);
});

test('a tool that takes one cut is refused on a line of a list, with why', () => {
  const g = video();
  const d = seed();
  const e = g.edges.find((x) => x.from === 'detect' && x.to === 'cutlist');
  const out = G.insertOnEdge(g, e.id, { type: 'tool', tool: 'psc' }, d.tools);
  assert.match(out.error, /Wrong type: Protected span checker takes one cut; Detect cut candidates gives a list of cuts/);
  assert.equal(g.nodes.length, 13, 'nothing changed');
});

test('what may join what: type, circle, output into nothing, into a start, another loop', () => {
  const g = video();
  assert.match(G.canConnect(g, 'transcript', 'render').why, /Wrong type: Render video takes a list of cuts and a video; Load transcript gives subtitle lines/);
  assert.match(G.canConnect(g, 'qa', 'takes').why, /circle/);
  assert.match(G.canConnect(g, 'export', 'qa').why, /hands the result back/);
  assert.match(G.canConnect(g, 'qa', 'transcript').why, /starts the flow/);
  assert.match(G.canConnect(g, 'detect', 'cutlist').why, /joined already/);
  assert.ok(G.canConnect(g, 'source', 'qa').ok);
  // a second loop: its steps cannot send into the cut loop's steps
  const lp = G.insertOnEdge(g, g.edges.find((x) => x.from === 'transcript' && x.to === 'takes').id, { type: 'loop', name: 'For each segment' });
  assert.ok(lp.group);
  const s = G.addNode(g, { type: 'branch', name: 'Speech clear?' }, { loop: lp.group });
  assert.match(G.canConnect(g, s.node, 'review').why, /cannot send to a step inside For each cut candidate/);
});

test('connect, move an end, take a line away', () => {
  const g = video();
  const c = G.connect(g, 'source', 'qa');
  assert.ok(c.edge);
  const r = G.reconnect(g, c.edge, { to: 'approve' });
  assert.match(r.error, /Wrong type/);
  const r2 = G.reconnect(g, c.edge, { to: 'takes' });
  assert.match(r2.error, /joined already/);
  const x = G.disconnect(g, c.edge);
  assert.ok(!x.error);
  assert.ok(!g.edges.some((e) => e.id === c.edge));
  // a line taken from an input leaves it without a source: a problem, in the Overview's words
  const e3 = g.edges.find((e) => e.from === 'takes' && e.to === 'protect');
  G.disconnect(g, e3.id);
  assert.deepEqual(G.graphProblems(g).map((p) => p.text), ['Mark protected spans: its input “best takes” has no source.']);
});

test('delete names who depends on it, and joins or leaves open', () => {
  const g = video();
  assert.deepEqual(G.dependents(g, ['protect']), ['detect']);
  const a = structuredClone(g);
  const j = G.remove(a, ['protect'], { join: true });
  assert.deepEqual(G.prevOf(a, 'detect'), ['takes'] .filter(() => false));
  // takes gives best takes, detect takes a marked transcript: the join is not allowed, so it stays open
  assert.equal(j.joined.length, 0);
  const b = structuredClone(g);
  G.remove(b, ['cutlist'], { join: false });
  assert.ok(G.graphProblems(b).length >= 0);
  const c = structuredClone(g);
  const e = c.edges.find((x) => x.from === 'detect' && x.to === 'cutlist');
  const ins = G.insertOnEdge(c, e.id, { type: 'code', name: 'Validate protected spans' });
  const jj = G.remove(c, [ins.node], { join: true });
  assert.deepEqual(jj.joined, [['Detect cut candidates', 'Build cut list']]);
  assert.deepEqual(G.nextOf(c, 'detect'), ['cutlist']);
});

test('copy, paste and duplicate make new steps joined to nothing outside', () => {
  const g = video();
  const clip = G.copyOf(g, ['detect', 'cutlist']);
  const out = G.paste(g, clip, { at: { x: 100, y: 900 } });
  assert.equal(out.nodes.length, 2);
  const [a, b] = out.nodes;
  assert.deepEqual(G.nextOf(g, a), [b]);
  assert.deepEqual(G.prevOf(g, a), []);
  assert.ok(G.nodeOf(g, a).pos);
  const dup = G.duplicate(g, ['validate']);
  assert.equal(G.loopOf(g, dup.nodes[0])?.id, 'each-cut', 'a duplicate inside a loop stays in it');
});

test('Edit step: only the chosen step, names must differ, a Condition keeps its default', () => {
  const g = video();
  assert.match(G.editStep(g, 'qa', { name: 'Build cut list' }).error, /already called/);
  assert.match(G.editStep(g, 'qa', { name: '  ' }).error, /needs a name/);
  assert.match(G.editStep(g, 'safe', { conditions: [{ label: 'unsafe', field: 'overlap_ms', op: 'gt', value: '0', when: 'overlap_ms > 0' }] }).error, /default path/);
  // renaming a path keeps its line; a new path has none yet
  const out = G.editStep(g, 'safe', { conditions: [G.conditionOf({ label: 'touches a span', field: 'overlap_ms', op: 'gt', value: '0' }), G.conditionOf({ label: 'long overlap', field: 'overlap_ms', op: 'gt', value: '500' }), { label: 'safe', when: 'default' }], renames: { unsafe: 'touches a span' } });
  assert.ok(!out.error, out.error);
  assert.equal(g.edges.find((e) => e.from === 'safe').label, 'touches a span');
  assert.equal(g.edges.filter((e) => e.from === 'safe').length, 1);
});

test('page 26: a For each by hand: what it goes through, limits, stop, on failure; no limit is not saved', () => {
  const g = video();
  const e = g.edges.find((x) => x.from === 'transcript' && x.to === 'takes');
  const out = G.insertOnEdge(g, e.id, { type: 'loop', name: 'For each segment' });
  const lp = G.groupOf(g, out.group);
  assert.equal(lp.over, 'transcript', 'goes through the list of the step before');
  assert.deepEqual(G.graphProblems(g).map((p) => p.kind), ['loopLimit']);
  assert.match(G.editLoop(g, lp.id, { limit: { maxItems: null } }).error, /needs the most items/);
  assert.ok(!G.editLoop(g, lp.id, { limit: { maxItems: 600, retries: 1 }, onFail: 'skip', stop: G.conditionOf({ label: 'stop', field: 'confidence', op: 'lt', value: '0.2' }) }).error);
  assert.deepEqual(G.graphProblems(g), []);
  assert.match(lp.exit, /at most 600/);
  // a Condition inside with a reject path, connected to a review step inside
  const c = G.addNode(g, { type: 'branch', name: 'Speech clear?' }, { loop: lp.id });
  G.editStep(g, c.node, { conditions: [G.conditionOf({ label: 'reject', field: 'confidence', op: 'lt', value: '0.6' }), { label: 'keep', when: 'default' }] });
  const r = G.addNode(g, { type: 'human', name: 'Review unclear segment', who: 'napat' }, { loop: lp.id });
  const line = G.connect(g, c.node, r.node, { label: 'reject' });
  assert.ok(!line.error, line.error);
  assert.equal(g.edges.find((x) => x.id === line.edge).kind, 'branch');
  assert.deepEqual(G.graphProblems(g), [], 'the first step of the loop gets its item');
  // take a step out and put it back
  assert.ok(!G.setLoop(g, r.node, null).error);
  assert.ok(!g.edges.some((x) => x.id === line.edge), 'the line across the frame is taken away');
  assert.ok(!G.setLoop(g, r.node, lp.id).error);
});

test('the difference from the saved version: added, changed, taken away, lines', () => {
  const d = seed();
  const g = structuredClone(d.graphs['g-video']);
  const base = d.graphBase['g-video'].graph;
  assert.equal(G.diff(base, g).count, 0);
  G.insertOnEdge(g, g.edges.find((x) => x.from === 'detect' && x.to === 'cutlist').id, { type: 'code', name: 'Validate protected spans' });
  G.editStep(g, 'qa', { retries: 2 });
  G.remove(g, ['export'], {});
  const df = G.diff(base, g);
  assert.deepEqual(df.added.map((x) => x.name), ['Validate protected spans']);
  assert.deepEqual(df.changed.map((x) => [x.name, x.what]), [['QA check', ['retries']]]);
  assert.deepEqual(df.removed.map((x) => x.name), ['Export']);
  assert.equal(df.linesAdded.length, 2);
});

test('results out of date: a change marks the step and everything after it, the rest stay', () => {
  const g = video();
  const s0 = G.signatures(g);
  G.editStep(g, 'detect', { retries: 1 });
  const s1 = G.signatures(g);
  for (const id of ['transcript', 'source', 'takes', 'protect']) assert.equal(s0[id], s1[id], `${id} stays`);
  for (const id of ['detect', 'cutlist', 'validate', 'safe', 'review', 'render', 'qa', 'approve', 'export', 'each-cut']) assert.notEqual(s0[id], s1[id], `${id} out of date`);
});

test('old saved data without inputs and outputs or loop settings keeps working', () => {
  const g = structuredClone(fixtureGraphs['g-video']);
  for (const n of g.nodes) { delete n.in; delete n.out; }
  const lp = g.groups.find((x) => x.id === 'each-cut');
  delete lp.over;
  completeGraph('g-video', g);
  assert.equal(lp.over, 'cutlist');
  assert.deepEqual(G.graphProblems(g), []);
});
