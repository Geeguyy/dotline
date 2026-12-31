// The checks of a Validation step as a person changes them by hand: a rule of code that is typed over stays a rule of the step, the tick “critical” is kept, and a check in words is drawn back as it was written.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mergeChecks } from '../../workflow/contract.js';
import { backOf } from '../back.js';
import { stepCheckedBy } from '../checkedBy.js';
import { toGraph } from '../map.js';
import '../words.js';

const DRAFT = { fields: [{ id: 'f1', name: 'Message', kind: 'long' }], outputs: [], cases: [], steps: [{ id: 's4', name: 'Check the reply', who: 'code', kind: 'check', from: 'answer', check: [{ rule: 'length', max: 900 }, { rule: 'banned', words: ['guarantee', '1,500'] }, { rule: 'ai-reads', text: 'It follows the policy.' }] }] };
const node = (d, c) => toGraph(d, c).nodes.find((n) => n.id === 's4');
/** one press of Save in the form of the step, on what is kept: → what the server is sent, or why not */
const save = (change, kept = { draft: DRAFT, canvas: null }) => { const was = toGraph(kept.draft, kept.canvas), now = structuredClone(was), n = now.nodes.find((x) => x.id === 's4'), rows = structuredClone(n.checks); change(rows); n.checks = mergeChecks(n, rows); const r = backOf(kept, was, now); assert.equal(r.lost, undefined, `refused: ${r.lost}`); return { draft: r.draft, canvas: r.canvas }; };

test('a limit typed over is the new limit of the same rule, in its place', () => {
  const r = save((rows) => { rows[0].text = 'At most 700 characters'; });
  assert.deepEqual(r.draft.steps[0].check, [{ rule: 'length', max: 700 }, ...DRAFT.steps[0].check.slice(1)]);
  assert.deepEqual(node(r.draft, r.canvas).checks.map((c) => c.text), ['At most 700 characters', 'None of these words: guarantee, 1,500', 'It follows the policy.']);
});
test('words typed into a list of words are words of the rule; what is no rule of code is read by the AI; one taken away is gone', () => {
  const r = save((rows) => { rows[1].text = 'None of these words: guarantee, 1,500, refund'; rows[2].text = 'it names the rule'; rows.splice(0, 1); });
  assert.deepEqual(r.draft.steps[0].check, [{ rule: 'banned', words: ['guarantee', '1,500', 'refund'] }, { rule: 'ai-reads', text: 'it names the rule' }]);
  assert.deepEqual(save((rows) => { rows[0].text = 'Short enough for a phone'; }).draft.steps[0].check[0], { rule: 'ai-reads', text: 'Short enough for a phone' });
});
test('critical is kept on a rule the Architect wrote, comes back into the form, and can be taken off', () => {
  const a = save((rows) => { rows[0].critical = true; rows[2].critical = true; }); assert.deepEqual(a.draft.steps[0].check, DRAFT.steps[0].check, 'the rules are the same');
  assert.deepEqual(node(a.draft, a.canvas).checks.map((c) => c.critical === true), [true, false, true]);
  const b = save((rows) => { rows[0].text = 'At most 700 characters'; }, a); assert.deepEqual(node(b.draft, b.canvas).checks.map((c) => [c.text, c.critical === true])[0], ['At most 700 characters', true], 'both at once');
  const c = save((rows) => { for (const x of rows) x.critical = false; }, b); assert.deepEqual(node(c.draft, c.canvas).checks.map((x) => x.critical === true), [false, false, false]); assert.deepEqual(c.canvas.steps.s4, {}, 'nothing is left beside the step');
});
test('a check in words beside rules of code: all are drawn, and the step says that an AI looks too', () => {
  const only = { ...DRAFT, steps: [{ ...DRAFT.steps[0], check: [{ rule: 'length', max: 900 }] }] }, r = save((rows) => { rows.push({ text: 'the reply is polite', critical: false }); }, { draft: only, canvas: null });
  assert.deepEqual(node(r.draft, r.canvas).checks.map((c) => c.text), ['At most 900 characters', 'the reply is polite']); assert.equal(stepCheckedBy(node(r.draft, r.canvas)), stepCheckedBy(node(DRAFT, null)));
  const bare = { ...DRAFT, steps: [{ ...DRAFT.steps[0], check: [] }] }, alone = { steps: { s4: { checks: [{ id: 's4.c1', v: 1, text: 'It is polite', critical: true }] } } };
  assert.equal(stepCheckedBy(node(bare, alone)), 'Checked by your AI'); assert.equal(stepCheckedBy(node(bare, null)), null);
  assert.deepEqual(node(only, alone).checks.map((c) => c.text), ['At most 900 characters', 'It is polite'], 'a rule that came later hides none of them'); assert.equal(new Set(node(only, alone).checks.map((c) => c.id)).size, 2);
});
