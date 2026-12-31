// P0, 30 Dec 2026: what the recorded course workflow could not be done without. A check that a text holds, letter for letter, what a field of the form says; and one question that is answered or becomes a change.
import test from 'node:test';
import assert from 'node:assert/strict';
import { checkRule, type Seen } from '../server/steps/rules.ts';
import { judgeCase } from '../server/evals.ts';
import { newState } from '../server/steps/kinds.ts';
import { SCHEMA } from '../server/architect/draft.ts';
import { changeAsk, layOps, readChange, viewOf, type ChangeOn, type Draft } from '../server/architect/change.ts';

const seen = (answer: string, input: Record<string, string>): Seen => ({ answer, input, message: '', notes: {}, named: [], names: { f3: 'Approved schedule', f4: 'Approved fee' } });
const rule = { rule: 'contains', words: ['field:f3', 'field:f4'] } as const;
const DRAFT: Draft = {
  steps: [{ id: 's1', name: 'Rewrite', who: 'ai', kind: 'ai', does: 'Rewrite it.', notes: ['*'], onFail: { do: 'stop' } },
    { id: 's2', name: 'Verify exact schedule and fee', who: 'code', kind: 'tool', tool: 'wanted:exact', with: { text: 'answer' }, put: 'facts', onFail: { do: 'stop' }, wanted: { id: 'exact', name: 'Check exact text is contained', purpose: 'x', inputs: [], outputs: [] } }],
  fields: [{ id: 'f3', name: 'Approved schedule', kind: 'text', must: true }, { id: 'f4', name: 'Approved fee', kind: 'text', must: true }], cases: [],
};
const on = (more: Partial<ChangeOn> = {}): ChangeOn => ({ draft: DRAFT, words: 'fix it', said: [], step: null, failures: [], fromFailure: false, requirements: null, ...more });
const step = (words: string[]) => ({ id: 's2', name: 'Verify exact schedule and fee', kind: 'check', rules: [{ rule: 'contains', words, max: 0, text: '' }], from: 'answer', fails: 'stop' });

test('contains reads a field of the form: the exact words pass, a changed one fails by its name, an empty one never passes', () => {
  assert.equal(checkRule(rule, seen('เรียน 15 ม.ค. 2570 ค่าเรียน 4,500 บาท', { f3: '15 ม.ค. 2570', f4: '4,500 บาท' })).ok, true);
  const bad = checkRule(rule, seen('เรียน 15 ม.ค. 2570 ค่าเรียน 4,900 บาท', { f3: '15 ม.ค. 2570', f4: '4,500 บาท' }));
  assert.equal(bad.ok, false); assert.match(bad.detail, /Approved fee.*4,500 บาท/); assert.doesNotMatch(bad.detail, /Approved schedule/);
  assert.equal(checkRule(rule, seen('anything', { f3: '15', f4: ' ' })).ok, false);
  // a value inside a longer number is another value
  for (const [fee, said, ok] of [['500 บาท', 'ค่าเรียน 1,500 บาท', false], ['500', '5000', false], ['1.5', '1.55', false], ['500 บาท', 'ค่าเรียน 500 บาท', true], ['1,500', 'fee 1,500.', true], ['500', '1,500 or 500, today', true]] as const) assert.equal(checkRule({ rule: 'contains', words: ['field:f4'] }, seen(said, { f4: fee })).ok, ok, `${fee} in ${said}`);
  assert.equal(checkRule({ rule: 'contains', words: ['PASS'] }, seen('pass', {})).ok, true);
});
test('the Architect names the field by its name, the draft keeps its id, and the Architect is shown the name again', () => {
  const laid = layOps(DRAFT, [{ op: 'change-step', target: 's2', after: '', step: step(['field:Approved schedule', 'field:Approved fee']) }]);
  assert.deepEqual(laid.draft.steps[1].check, [{ rule: 'contains', words: ['field:f3', 'field:f4'] }]);
  assert.equal(laid.blockers.some((b) => /tool/.test(b.code)), false, JSON.stringify(laid.blockers));
  assert.match(JSON.stringify(viewOf(laid.draft)), /field:Approved schedule/);
  const lost = layOps(DRAFT, [{ op: 'change-step', target: 's2', after: '', step: step(['field:No such field']) }]);
  assert.ok(lost.rows[0].refused || lost.blockers.length, 'a field that is not there is no check');
});
test('one question may be answered: no operation of an answer is ever laid, and only a door that asks for it offers it', () => {
  const agent = { id: 'architect', version: 2, parts: { system: 'S' } } as never, plain = changeAsk(agent, on()), auto = changeAsk(agent, on({ auto: true, facts: 'LACKS: the approver of s3' }));
  assert.deepEqual((plain.schema as any).properties.result.enum, ['change', 'ask', 'cannot']); assert.doesNotMatch(plain.prompt, /<now>/);
  assert.deepEqual((auto.schema as any).properties.result.enum, ['answer', 'change', 'ask', 'cannot']); assert.match(auto.prompt, /LACKS: the approver of s3/);
  const got = readChange({ result: 'answer', say: 'Because it has no approver.', ops: [{ op: 'remove-step', target: 's1' }] }, on({ auto: true }));
  assert.deepEqual([got.result, got.say, got.ops, got.draft.steps.length], ['answer', 'Because it has no approver.', [], 2]);
  assert.equal(readChange({ result: 'answer', say: 'x' }, on()).result, 'cannot');
});
test('a word of a case may be about one of the things a workflow gives: a report that quotes a wrong word fails no announcement, and a word nobody can find passes nothing', () => {
  const outs = [{ id: 'announcement', name: 'Revised announcement', value: 'ค่าอบรม 1,800 บาท' }, { id: 'change_report', name: 'Change report', value: 'ร่างระบุ 1,500 แก้เป็น 1,800 บาท' }], draft = outs.map((o) => `${o.name}:\n${o.value}`).join('\n\n');
  const judge = (not: string[], must: string[] = [], text = draft, given: typeof outs | undefined = outs) => judgeCase({ id: 'C-3', name: 'Wrong fee', message: '', input: {}, expect: 'pass', must, not, mark: '' } as never, { draft: text, state: { ...newState(), ...(given ? { outs: given } : {}) }, asking: [], steps: [] });
  assert.equal(judge(['output:Revised announcement:1,500']).right, true); assert.equal(judge(['output:announcement:1,500']).right, true, 'by its id too');
  assert.equal(judge(['output:Change report:1,500']).right, false); assert.equal(judge(['output:Revised announcement:1,800']).right, false);
  assert.equal(judge(['1,500']).right, false, 'a word that names no output is held against all that comes out, as ever'); assert.match(judge(['1,500']).why, /“1,500” \(Change report\)/, 'and it is said where it stands');
  assert.equal(judge([], ['output:Revised announcement:1,800']).right, true); assert.equal(judge([], ['output:Revised announcement:1,500']).right, false);
  for (const lost of ['output:No such thing:1,500', 'output:announcement:']) assert.equal(judge([lost]).right, false, lost);
  assert.equal(judge(['output:Revised announcement:1,500'], [], 'ค่าอบรม 1,500 บาท').right, false, 'what a person changed since is not judged by the older parts');
});
test('the Architect is told what really stops a workflow, and how a word is held against one output', () => {
  const c = (SCHEMA as any).properties.cases.items.properties; assert.match(c.never.description, /output:<name/); assert.match(c.want.description, /does not stop the workflow/);
});
