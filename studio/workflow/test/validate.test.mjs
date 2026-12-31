// Validate workflow: two verdicts by code, the same facts as the Overview.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { appState as seed } from '../../test-state/app.js'; // the canvas of Build App, with its registered tools
import * as G from '../graph.js';
import { checkWorkflow, signatureOf, issuesOf } from '../validate.js';
import { validate, assess } from '../../model.js';

test('the video as it opens: design valid, not ready to run, 2 left (the source video and the span checker)', () => {
  const d = seed();
  const r = checkWorkflow(d, d.projects.video);
  assert.equal(r.designOk, true);
  assert.equal(r.readyOk, false);
  assert.equal(r.readyLeft, 2);
  assert.deepEqual(r.ready.filter((c) => !c.ok).map((c) => c.id), ['files', 'tools']);
  assert.equal(r.design.length, 9); // the purpose check came with the director's round of 29 Dec
});

test('a new step that does not say what it does is a design problem: on the step, in Validate and in the Overview', () => {
  const d = seed();
  const g = d.graphs['g-video'];
  const n = G.insertOnEdge(g, g.edges.find((e) => e.from === 'detect' && e.to === 'cutlist').id, { type: 'code', name: 'Code step' });
  const id = n?.id ?? n?.node ?? g.nodes.at(-1).id;
  const r = checkWorkflow(d, d.projects.video);
  assert.equal(r.designOk, false);
  assert.deepEqual(r.design.find((c) => c.id === 'purpose').items.map((i) => i.node), [id]);
  assert.ok(issuesOf(d, d.projects.video).some((i) => i.kind === 'noPurpose' && i.node === id));
  assert.equal(assess(d, d.projects.video).checks.find((c) => c.id === 'steps').status, 'block');
});

test('a tool step without any spec is a design problem; a proposed tool with a spec is a matter of running', () => {
  const d = seed();
  delete d.tools.psc.io;
  const r = checkWorkflow(d, d.projects.video);
  assert.equal(r.designOk, false);
  assert.match(r.design.find((c) => c.id === 'toolspec').items[0].text, /Protected span checker, which has no spec/);
});

test('design problems by hand: a line taken away, a loop without a limit, a path on a field that does not exist, no output', () => {
  const d = seed();
  const g = d.graphs['g-video'];
  G.disconnect(g, g.edges.find((e) => e.from === 'takes' && e.to === 'protect').id);
  G.insertOnEdge(g, g.edges.find((e) => e.from === 'detect' && e.to === 'cutlist').id, { type: 'loop', name: 'For each cut' });
  const safe = g.nodes.find((n) => n.id === 'safe');
  safe.conditions[0] = G.conditionOf({ label: 'unsafe', field: 'colour', op: 'eq', value: 'red' });
  const r = checkWorkflow(d, d.projects.video);
  const failed = Object.fromEntries(r.design.filter((c) => !c.ok).map((c) => [c.id, c.items.length]));
  assert.ok(failed.inputs === 1 && failed.loops >= 1 && failed.conditions === 1 && !failed.reach, JSON.stringify(failed)); // the line taken away is one problem, said by the inputs check
  // the Overview reads the same facts from the same function, and its Design station says blocked
  const ov = validate(d, d.projects.video);
  for (const c of r.design) for (const i of c.items) assert.ok(ov.some((x) => x.text === i.text), i.text);
  assert.equal(assess(d, d.projects.video).checks.find((c) => c.id === 'steps').status, 'block');
  // a draft without an Output step (Lab Result Summary got one on 29 Dec; here it is taken away again)
  const lab = seed();
  G.remove(lab.graphs['g-labsum'], ['note']);
  assert.equal(checkWorkflow(lab, lab.projects.labsum).design.find((c) => c.id === 'output').ok, false);
});

test('the report belongs to the draft it checked: a change of the draft or its files changes the signature, a move does not', () => {
  const d = seed();
  const p = d.projects.video;
  const s0 = signatureOf(d, p);
  G.move(d.graphs['g-video'], [{ id: 'qa', x: 10, y: 10 }]);
  assert.equal(signatureOf(d, p), s0);
  G.editStep(d.graphs['g-video'], 'qa', { retries: 1 });
  assert.notEqual(signatureOf(d, p), s0);
  const s1 = signatureOf(d, p);
  p.files['source-video'] = { name: 'x.mp4', size: 1 };
  assert.notEqual(signatureOf(d, p), s1);
  assert.equal(checkWorkflow(d, p).readyLeft, 1);
});

test('every fixture project: the issues of the Overview are exactly those of Validate workflow', () => {
  const d = seed();
  for (const p of Object.values(d.projects)) assert.deepEqual(validate(d, p).filter((i) => i.kind !== 'empty'), issuesOf(d, p));
});

test('one line taken away is one design problem: the input with no source, with the step that now leads nowhere, not every step after it', () => {
  const d = seed();
  const g = d.graphs['g-video'];
  G.disconnect(g, g.edges.find((e) => e.from === 'takes' && e.to === 'protect').id);
  const r = checkWorkflow(d, d.projects.video);
  const said = r.design.filter((c) => !c.ok).flatMap((c) => c.items.map((i) => `${c.id}:${i.kind}:${i.node}`));
  assert.deepEqual(said, ['inputs:unbound:protect']);
  assert.equal(r.design.find((c) => c.id === 'inputs').items[0].text, 'Mark protected spans: its input “best takes” has no source. Identify takes gives that and leads nowhere: a line from it would mend both.');
  // a step that leads nowhere and gives what no input lacks is named as such, once, at the end of its way
  const d3 = seed();
  const g3 = d3.graphs['g-video'];
  G.disconnect(g3, g3.edges.find((e) => e.from === 'qa').id);
  const r3 = checkWorkflow(d3, d3.projects.video);
  const said3 = r3.design.filter((c) => !c.ok).flatMap((c) => c.items.map((i) => `${c.id}:${i.kind}:${i.node}`));
  assert.ok(said3.includes('reach:deadEnd:qa') || said3.some((x) => /unbound/.test(x)), JSON.stringify(said3));
  // a circle of steps that nothing leads into is still named
  const d2 = seed();
  const g2 = d2.graphs['g-video'];
  G.disconnect(g2, g2.edges.find((e) => e.from === 'takes' && e.to === 'protect').id);
  g2.edges.push({ id: 'ex', from: 'cutlist', to: 'protect', kind: 'flow' });
  const r2 = checkWorkflow(d2, d2.projects.video);
  assert.equal(r2.designOk, false);
});
