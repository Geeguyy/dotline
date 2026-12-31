// The one map between the server's draft and the canvas: there and back gives the same bytes.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { changesOf, toDraft, toGraph } from '../map.js';

const DRAFT = {
  steps: [
    { id: 's1', name: 'Write', who: 'ai', kind: 'ai', does: 'Write it.', notes: [], onFail: { do: 'stop' } },
    { id: 's2', name: 'Plan at home', who: 'ai', kind: 'ai', where: 'client', does: 'Plan.', outputs: [{ id: 'plan', name: 'Plan', kind: 'json' }] },
    { id: 's3', name: 'Count', who: 'code', kind: 'tool', tool: 'text-rule', with: { text: 'fact:plan' }, put: 'facts', set: { most: 60 } },
    { id: 's4', name: 'Check', who: 'code', kind: 'check', from: 'field:f2', check: [{ rule: 'length', max: 280 }] },
    { id: 's5', name: 'Wait for a tool', who: 'code', kind: 'tool', tool: 'wanted:cutter', with: { file: 'field:f3' }, blocked: { why: [{ code: 'unknown-tool', words: 'x' }], wrote: {} } },
    { id: 's6', name: 'Approve', who: 'person', kind: 'gate', to: { kind: 'sender' } },
  ],
  fields: [{ id: 'f1', name: 'Note', kind: 'long', must: true, help: 'The note' }, { id: 'f2', name: 'Tone', kind: 'text' }, { id: 'f3', name: 'Clip', kind: 'file', accept: '.mp4' }],
  cases: [{ id: 'C-1', name: 'usual', expect: 'x' }], outputs: [{ id: 'post', name: 'Post', kind: 'text', from: 'answer' }],
};
test('there and back: the same draft, byte for byte', () => {
  assert.equal(JSON.stringify(toDraft(toGraph(DRAFT), DRAFT.cases)), JSON.stringify(DRAFT));
  const bare = { steps: [], fields: [], cases: [] }; assert.deepEqual(toDraft(toGraph(bare)), bare);
});
test('every line joins two nodes that are there, and a source is a line', () => {
  const g = toGraph(DRAFT), ids = new Set(g.nodes.map((n) => n.id)), has = (a, b) => g.edges.some((e) => e.from === a && e.to === b);
  assert.ok(g.edges.every((e) => ids.has(e.from) && ids.has(e.to))); assert.equal(new Set(g.edges.map((e) => e.id)).size, g.edges.length);
  assert.ok(has('f1', 's1') && has('s2', 's3') && has('f2', 's4') && has('f3', 's5') && has('s2', 'post'));
  assert.deepEqual(g.nodes.map((n) => n.type), ['input', 'input', 'file', 'agent', 'agent', 'code', 'check', 'code', 'human', 'output']);
});
test('an id that a step has too gets a mark, so no two nodes share one', () => {
  const g = toGraph({ steps: [{ id: 'a', name: 'A', who: 'ai' }], fields: [{ id: 'a', name: 'F' }, { id: 'b', name: 'G' }], outputs: [{ id: 'a', name: 'O', from: 'answer' }, { id: 'b', name: 'P', from: 'answer' }], cases: [] });
  assert.deepEqual(g.nodes.map((n) => n.id), ['in-a', 'b', 'a', 'out-a', 'out-b']);
});
test('a name or an instruction changed on the node goes into its row, and nothing else moves', () => {
  const g = toGraph(DRAFT); g.nodes.find((n) => n.id === 's1').name = 'Write it short'; g.nodes.find((n) => n.id === 's2').purpose = 'Plan again.';
  const d = toDraft(g, DRAFT.cases); assert.deepEqual(d, { ...DRAFT, steps: DRAFT.steps.map((s) => (s.id === 's1' ? { ...s, name: 'Write it short' } : s.id === 's2' ? { ...s, does: 'Plan again.' } : s)) });
});
test('what differs: steps, lines and cases', () => {
  const after = structuredClone(DRAFT); after.steps.splice(3, 1); after.steps[0].does = 'Write it short.'; after.cases.push({ id: 'C-2', name: 'empty' });
  const c = changesOf(DRAFT, after); assert.deepEqual(c.view.steps.map((s) => [s.op, s.id]), [['change', 's1'], ['remove', 's4']]); assert.deepEqual(c.cases, { add: ['empty'], change: [], remove: [] }); assert.ok(c.view.lines.some((l) => l.op === 'add'));
});
