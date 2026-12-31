// Undo and redo of canvas edits through the store, byte for byte, also after a reload (a fresh import that reads localStorage).
import { test } from 'node:test';
import assert from 'node:assert/strict';

const mem = new Map();
globalThis.localStorage = { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, String(v)), removeItem: (k) => mem.delete(k) };
let n = 0;
const fresh = async () => import(`../../store.js?reload=${n++}`);

test('insert → undo → redo gives the same graph byte for byte, and the names of the changes are kept after a reload', async () => {
  mem.clear();
  const S = await fresh();
  const g0 = JSON.stringify(S.data().graphs['g-video']);
  const e = S.data().graphs['g-video'].edges.find((x) => x.from === 'detect' && x.to === 'cutlist');
  const out = S.dispatch('wfInsert', { project: 'video', edge: e.id, spec: { type: 'code', name: 'Validate protected spans' } });
  assert.ok(out.node);
  const g1 = JSON.stringify(S.data().graphs['g-video']);
  assert.ok(S.data().activity.some((a) => a.text === 'Put Validate protected spans between Detect cut candidates and Build cut list'));
  S.undo();
  assert.equal(JSON.stringify(S.data().graphs['g-video']), g0, 'undo gives the graph before');
  assert.ok(!S.data().activity.some((a) => a.text.startsWith('Put Validate protected spans')), 'and takes its activity line away');
  assert.deepEqual(S.history().future, ['put Validate protected spans on a line']);
  // a reload in between
  const S2 = await fresh();
  assert.equal(JSON.stringify(S2.data().graphs['g-video']), g0);
  assert.ok(S2.canRedo());
  S2.redo();
  assert.equal(JSON.stringify(S2.data().graphs['g-video']), g1, 'redo gives the graph after, exactly');
  assert.ok(S2.data().activity.some((a) => a.text.startsWith('Put Validate protected spans')));
  // edit only that step
  const before = structuredClone(S2.data().graphs['g-video']);
  S2.dispatch('wfEdit', { project: 'video', id: out.node, patch: { purpose: 'Checks the candidates against the protected spans.' } });
  const after = S2.data().graphs['g-video'];
  const strip = (g) => JSON.stringify({ nodes: g.nodes.filter((x) => x.id !== out.node), edges: g.edges, groups: g.groups });
  assert.equal(strip(after), strip(before), 'every other step, line and group is the same');
  const S3 = await fresh();
  assert.deepEqual(S3.history(3).past, ['edited Validate protected spans', 'put Validate protected spans on a line']);
});

test('a refused edit changes nothing and leaves no undo entry', async () => {
  mem.clear();
  const S = await fresh();
  const before = JSON.stringify(S.getState());
  const out = S.dispatch('wfConnect', { project: 'video', from: 'transcript', to: 'render' });
  assert.match(out.error, /Wrong type/);
  assert.equal(JSON.stringify(S.getState()), before);
});

test('demo data saved before the canvas (no inputs, outputs, baseline or runs) loads and works', async () => {
  mem.clear();
  const S = await fresh();
  const st = JSON.parse(mem.get(S.KEY));
  for (const g of Object.values(st.data.graphs)) for (const nd of g.nodes) { delete nd.in; delete nd.out; }
  for (const g of Object.values(st.data.graphs)) for (const gr of g.groups) { delete gr.over; delete gr.onFail; delete gr.collect; delete gr.stop; }
  delete st.data.graphBase; delete st.data.wfRuns; delete st.future;
  for (const t of Object.values(st.data.tools)) delete t.io;
  mem.set(S.KEY, JSON.stringify(st));
  const S2 = await fresh();
  const g = S2.data().graphs['g-video'];
  assert.equal(g.groups.find((x) => x.id === 'each-cut').over, 'cutlist');
  assert.ok(S2.data().graphBase['g-video']);
  assert.deepEqual(S2.data().wfRuns, []);
  const e = g.edges.find((x) => x.from === 'detect' && x.to === 'cutlist');
  assert.ok(S2.dispatch('wfInsert', { project: 'video', edge: e.id, spec: { type: 'code', name: 'Validate protected spans' } }).node);
});

// demo data saved by this preview at two earlier commits (seed of 3746614, before the canvas; of d21054b, the first canvas)
import fs from 'node:fs';
import * as G from '../graph.js';
import { checkWorkflow } from '../validate.js';
for (const at of ['3746614', 'd21054b']) {
  test(`demo data saved at ${at} loads: an untouched draft has no changes, and the verdicts are those of a fresh start`, async () => {
    mem.clear();
    const S0 = await fresh();
    const want = Object.fromEntries(Object.values(S0.data().projects).map((p) => [p.id, (({ designOk, readyOk, designLeft, readyLeft }) => ({ designOk, readyOk, designLeft, readyLeft }))(checkWorkflow(S0.data(), p))]));
    const saved = JSON.parse(fs.readFileSync(new URL(`./saved/at-${at}.json`, import.meta.url), 'utf8'));
    mem.clear();
    mem.set(S0.KEY, JSON.stringify(saved));
    const S = await fresh();
    const d = S.data();
    for (const [gid, g] of Object.entries(d.graphs)) {
      const df = G.diff(d.graphBase[gid]?.graph, g);
      assert.equal(df.count + df.lines, 0, `${gid}: ${JSON.stringify(df.changed.map((x) => [x.name, x.what]))}`);
    }
    for (const p of Object.values(d.projects)) {
      const r = checkWorkflow(d, p);
      assert.deepEqual({ designOk: r.designOk, readyOk: r.readyOk, designLeft: r.designLeft, readyLeft: r.readyLeft }, want[p.id], p.id);
    }
    // a binding taken away stays away after a reload
    const takes = d.graphs['g-video'].nodes.find((x) => x.id === 'takes');
    S.dispatch('wfEdit', { project: 'video', id: 'takes', patch: { brain: [] } });
    const S2 = await fresh();
    assert.deepEqual(S2.data().graphs['g-video'].nodes.find((x) => x.id === 'takes').brain ?? [], []);
    assert.ok(takes);
  });
}
