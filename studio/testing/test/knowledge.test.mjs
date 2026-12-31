import { test } from 'node:test';
import assert from 'node:assert/strict';
import { seed } from '../../fixtures/index.js';
import { completeBrain } from '../../brain/upgrade.js';
import * as V from '../../brain/versions.js';
import { testActions as T } from '../actions.js';
import { brainActions as B } from '../../brain/actions.js';
import { judge, questionsOf, runsOfQuestion, changedSince } from '../knowledgeRun.js';
import { runRows } from '../../runs/adapter.js';

const world = () => completeBrain(seed(Date.now())), P = { project: 'video' };
const last = (d, id) => runsOfQuestion(d, d.projects.video, id)[0].test;

test('the three questions keep their ids; a run is a record with an id in Runs', () => {
  const d = world(), p = d.projects.video, ids = T.ktRun(d, { ...P, ids: ['Q-01', 'Q-02', 'Q-03'] }).ids;
  assert.deepEqual(ids, ['ASK-001', 'ASK-002', 'ASK-003']);
  assert.deepEqual(['Q-01', 'Q-02', 'Q-03'].map((q) => last(d, q).verdict), ['pass', 'pass', 'pass']);
  const row = runRows(d, p).find((r) => r.id === 'ASK-001');
  assert.deepEqual([row.kind, row.execution, row.verdict, row.question, row.open], ['knowledge', 'complete', 'pass', 'Q-01', { page: 'runs', sub: 'ASK-001' }]);
});
test('fail, blocked and a kept record: a newer version, other words, a contradiction, a revoked note', () => {
  const d = world(), p = d.projects.video, who = { by: 'arisa', at: new Date(Date.now() + 5000).toISOString() }, q = questionsOf(d, p)[0];
  T.ktRun(d, { ...P, ids: ['Q-01'] });
  const kept = JSON.stringify(d.asks[0]), at = d.asks[0].at, say = () => { const { verdict, why } = judge(d, p, q); return [verdict, why]; };
  assert.equal(changedSince(d, p, at), false);
  assert.deepEqual([judge(d, p, { ...q, answer: 'two hours' }).why, judge(d, p, { ...q, expect: { kind: 'none' } }).verdict], ['answer', 'fail']);
  const two = V.setConflict(d.brain['protected-pauses'], d.brain['editing-decisions']); d.brain['protected-pauses'] = two[0]; d.brain['editing-decisions'] = two[1];
  assert.deepEqual(say(), ['blocked', 'conflict']);
  B.brConflict(d, { ...P, a: 'protected-pauses', b: 'editing-decisions', on: false });
  d.brain['protected-pauses'] = V.approve(V.edit(d.brain['protected-pauses'], 'Pauses longer than 1.2 s stay.', who), who);
  assert.deepEqual(say(), ['fail', 'other-version']); assert.equal(changedSince(d, p, at), true);
  d.brain['protected-pauses'] = V.revoke(d.brain['protected-pauses'], { ...who, why: '' });
  assert.deepEqual(say(), ['blocked', 'notApproved']);
  assert.equal(JSON.stringify(d.asks[0]), kept);
});
test('a question never run is deleted, one with a run is retired and comes back; a number is not used twice; a viewer may do none', () => {
  const d = world(), expect = { kind: 'none' }, { id } = T.ktSave(d, { ...P, q: 'New?', expect });
  assert.equal(id, 'Q-04');
  assert.equal(B.rmDo(d, { ...P, kind: 'question', id }).does, 'delete');
  assert.equal(T.ktSave(d, { ...P, q: 'Newer?', expect }).id, 'Q-05');
  T.ktRun(d, { ...P, ids: ['Q-01'] });
  assert.equal(B.rmDo(d, { ...P, kind: 'question', id: 'Q-01' }).does, 'retire');
  assert.ok(T.ktRun(d, { ...P, ids: ['Q-01'] }).error);
  B.rmBack(d, { ...P, kind: 'question', id: 'Q-01' });
  assert.ok(!T.ktRun(d, { ...P, ids: ['Q-01'] }).error);
  d.me = 'kanya';
  assert.ok(T.ktRun(d, { ...P, ids: ['Q-01'] }).error && T.ktSave(d, { ...P, q: 'x', expect }).error);
});
