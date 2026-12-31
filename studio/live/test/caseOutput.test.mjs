// A word of a case can be held against one output of the workflow. The person chooses it in the form; the case keeps it as output:<id>:<word>, which the check of the case (server/evals.ts) reads.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { expectedOf } from '../caseWords.js';
import { formOf, partOf, saveCase, wrongIn, wordIn } from '../cases.js';
import '../words.js';

const OUTS = [{ id: 'reply', name: 'Reply to customer' }, { id: 'decision', name: 'Decision' }, { id: 'reason', name: 'Reason and policy rule' }], FIELDS = [{ id: 'request', name: 'Request', kind: 'long' }];
const filled = (more) => ({ ...formOf(null, FIELDS), name: 'Day 15', given: { request: 'I want a refund' }, ...more });

test('a line of the form is a word and the output it has to be in; without one it is looked for in all of them', () => {
  assert.deepEqual(partOf('Decline', OUTS), { at: '', word: 'Decline' }); assert.deepEqual(partOf('output:Decision:Decline', OUTS), { at: 'decision', word: 'Decline' }); assert.deepEqual(partOf('output:reason:R2: day 14', OUTS), { at: 'reason', word: 'R2: day 14' });
  assert.deepEqual(partOf('output:Gone:Decline', OUTS), { at: '', word: 'output:Gone:Decline' }, 'one that names no output of today stands as it was written');
  assert.equal(wordIn('decision', 'Decline'), 'output:decision:Decline'); assert.equal(wordIn('', 'Decline'), 'Decline');
});
test('a case with chosen outputs is saved, and says in words where each has to be', () => {
  const r = saveCase([], FIELDS, null, filled({ expect: wordIn('decision', 'Decline'), must: [wordIn('reason', 'R2'), wordIn('reply', ''), ''].join('\n'), not: wordIn('decision', 'Approve') }), 'now'), c = r.rows[0];
  assert.deepEqual([c.expect, c.must, c.not], ['output:decision:Decline', ['output:reason:R2'], ['output:decision:Approve']], 'a row with an output and no word is none');
  assert.equal(expectedOf(c, OUTS), 'The result has “Decline” in Decision and “R2” in Reason and policy rule. It does not have “Approve” in Decision.');
  assert.ok(wrongIn(filled({ expect: wordIn('decision', ' ') })).expect, 'an output alone is no expected word');
});
