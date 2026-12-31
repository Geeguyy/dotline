// The common contract of what a workflow still lacks (docs/missing/CONTRACT.md). No AI.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cardOf, isWhole, missingOf, passed, sortOf, type Proof } from '../server/studio/missing.ts';

const row = (kind: string, group: 'agent' | 'person' | 'connect', more = {}) => ({ id: kind, kind, group, blocks: group !== 'connect', ...more });
test('each row is one of five sorts and says what it stops; a file that is not there yet and a client that is not connected never stop the design', () => {
  assert.deepEqual(sortOf(row('file', 'connect'), true), { sort: 'input', stops: 'run' });
  assert.deepEqual(sortOf(row('client', 'connect'), true), { sort: 'connect', stops: 'run' });
  assert.deepEqual(sortOf(row('noApprover', 'person'), true), { sort: 'decide', stops: 'design' });
  assert.deepEqual(sortOf(row('noPurpose', 'agent'), true), { sort: 'agent', stops: 'design' });
  assert.deepEqual(sortOf(row('cases', 'agent', { blocks: false }), true), { sort: 'agent', stops: null });
});
test('a tool this app has not: an ability of the outside AI where that AI does the work, something to connect where the app runs it', () => {
  for (const r of [row('tool', 'connect'), row('live', 'connect', { code: 'tool-wanted' })]) { assert.equal(sortOf(r, true).sort, 'ability'); assert.equal(sortOf(r, false).sort, 'connect'); }
});
test('advice stands only when it is one of the choices; the card holds every question at once, what stops the design first', () => {
  const choices = [{ value: 'a', label: 'A', effect: 'x' }, { value: 'b', label: 'B', effect: 'y' }], good = missingOf(row('ask', 'person', { choices, advice: 'b', blocks: false }), true), bad = missingOf(row('ask', 'person', { choices, advice: 'c' }), true), other = missingOf(row('file', 'connect'), true);
  assert.deepEqual([good.advice, bad.advice, other.choices], ['b', null, []]); assert.deepEqual(cardOf([good, other, bad]), [bad, good]); assert.deepEqual([isWhole([good, other]), isWhole([bad])], [true, false]);
});
test('a run passes only when every rule was seen to hold by dotline or a person: the word of the outside AI is not enough, and no proof is no pass', () => {
  const p = (more: Partial<Proof>): Proof => ({ step: 's1', rule: 'r', said: 'PASS', checked: 'dotline', verdict: 'pass', why: '', ...more });
  assert.deepEqual([passed([]), passed([p({})]), passed([p({}), p({ checked: 'nobody' })]), passed([p({ verdict: 'missing' })]), passed([p({ verdict: 'unproved', checked: 'nobody' })])], [false, true, false, false, false]);
});
