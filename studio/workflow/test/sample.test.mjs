// The sample run, without a browser: what blocks it, the path a Condition takes, every round of a loop, a failure, the limit.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { appState as seed } from '../../test-state/app.js'; // the canvas of Build App, with its registered tools
import * as G from '../graph.js';
import { simulate, runBlockers, stateAt } from '../sample.js';
import { validate } from '../../model.js';

function ready() {
  const d = seed();
  const p = d.projects.video;
  p.files['source-video'] = { name: 'sofa-lamai-ep12-raw.mp4', size: 412_880_311 };
  // the agent's change: the span check as a code step, no tool
  const v = d.graphs['g-video'].nodes.find((n) => n.id === 'validate');
  Object.assign(v, { type: 'code' }); delete v.tool; v.tools = [];
  return { d, p, g: d.graphs['g-video'] };
}

test('the video run is blocked by what the Overview says, in its words', () => {
  const d = seed();
  const p = d.projects.video;
  const out = simulate(d, p, d.graphs['g-video'], { problems: runBlockers(validate(d, p)) });
  assert.deepEqual(out.blocked.map((i) => i.kind).sort(), ['file', 'file', 'tool']);
  assert.ok(out.blocked.some((i) => i.text === 'Identify takes needs the file “Source video”, which is not attached.'));
});

test('unblocked, the cut loop fails at round 23 after its retries (On failure: stop), and nothing after it runs', () => {
  const { d, p, g } = ready();
  assert.deepEqual(runBlockers(validate(d, p)), []);
  const out = simulate(d, p, g);
  assert.equal(out.state, 'failed');
  assert.deepEqual([out.failed.node, out.failed.round, out.failed.tries], ['validate', 23, 3]);
  const st = stateAt(out.frames, out.frames.length);
  assert.equal(st.render.state, 'notrun');
  assert.equal(st.export.state, 'notrun');
  assert.equal(st.detect.state, 'done');
  assert.equal(st.detect.result.count, 37);
  // the rounds before: three unsafe go to review
  assert.equal(out.results['each-cut'].rounds.length, 23);
  assert.equal(out.results['each-cut'].rounds.filter((r) => r.path === 'unsafe').length, 2, 'rounds 4 and 17 come before 23');
});

test('with On failure: skip the loop goes through all 37 cuts; 3 take the unsafe path to review; the run ends', () => {
  const { d, p, g } = ready();
  G.editLoop(g, 'each-cut', { onFail: 'skip' });
  const out = simulate(d, p, g);
  assert.equal(out.state, 'done');
  const res = out.results['each-cut'];
  assert.equal(res.rounds.length, 37);
  assert.equal(res.rounds.filter((r) => r.path === 'unsafe').length, 3);
  assert.equal(res.rounds.filter((r) => r.failed).length, 1);
  assert.equal(out.results.review.count, 3);
  const st = stateAt(out.frames, out.frames.length);
  assert.equal(st.export.state, 'done');
});

test('a loop stops at its limit and says so', () => {
  const { d, p, g } = ready();
  G.editLoop(g, 'each-cut', { limit: { maxItems: 20, retries: 2 } });
  const out = simulate(d, p, g);
  assert.equal(out.state, 'failed');
  assert.ok(out.failed.limit);
  assert.equal(out.results['each-cut'].rounds.length, 20);
  assert.match(out.failed.why, /limit of 20 items; there were 37/);
});

test('Support Reply Triage takes the order path; a step a person added passes the count on', () => {
  const d = seed();
  const p = d.projects.support;
  const g = d.graphs['g-support'];
  let out = simulate(d, p, g);
  assert.equal(out.state, 'done');
  assert.equal(out.taken.isorder, 'order');
  G.insertOnEdge(g, g.edges.find((e) => e.from === 'draft').id, { type: 'code', name: 'Check reply length' });
  out = simulate(d, p, g);
  const added = g.nodes.find((n) => n.name === 'Check reply length');
  assert.equal(out.results[added.id].count, 1);
  assert.ok(out.results[added.id].generic);
});
