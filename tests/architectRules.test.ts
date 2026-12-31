// A rule that the Architect wrote with an "ai" step is kept, and runs: it becomes a check right after that step. The answers are those of real orders (tests/fakes/realAnswers.json), as they came.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { layOps } from '../server/architect/change.ts';
import { readAnswer, shapeOf } from '../server/architect/draft.ts';

const REAL = JSON.parse(fs.readFileSync(path.join(import.meta.dirname, 'fakes', 'realAnswers.json'), 'utf8')) as Record<string, { first: any; fill: any }>;
const read = (run: string): any => { const d = readAnswer(REAL[run].first); assert.equal(d.result, 'draft'); return d; }, ids = (d: any) => d.steps.map((s: any) => s.id), kinds = (d: any) => d.steps.map((s: any) => s.kind), wrong = (d: any) => d.blockers.map((b: any) => [b.code, b.step]);
const step = (more: object) => ({ name: 'Write', kind: 'ai', where: 'app', orders: 'Write it.', thai: '', rules: [], asks: [], sorts: [], fails: 'stop', answer: '', tool: '', from: '', with: [], put: 'answer', outputs: [], ...more }), rule = (r: string, more: object = {}) => ({ rule: r, words: [], max: 0, text: '', ...more });
const form = (steps: object[], more: object = {}) => ({ result: 'draft', name: 'n', summary: '', left: [], notes: [], fields: [{ name: 'Note', kind: 'text', must: true, help: '', options: [] }], cases: [{ name: 'c', given: ['x'], must: ['x'], never: [], want: 'pass' }], steps, ...more });
const LONG = rule('length', { max: 280 }), BAN = rule('banned', { words: ['promise'] }), READS = rule('ai-reads', { text: 'It is polite.' });

test('R-YD9282YG: the three rules of the Thai step stand in a check right after it, with the same way when it fails, and no source moves', () => {
  const d = read('R-YD9282YG'), [ai, check, gate] = d.steps; assert.deepEqual([ids(d), kinds(d)], [['s1', 's1-check', 's2'], ['ai', 'check', 'gate']]);
  assert.deepEqual(check.check, [{ rule: 'same-numbers' }, { rule: 'length', max: 700 }, { rule: 'ai-reads', text: 'The message promises no refund timeframe, channel, compensation or discount, and does not mention internal approval.' }]);
  assert.deepEqual([check.onFail, check.onFail.do, check.from, check.blocked, 'check' in ai], [ai.onFail, 'person', undefined, undefined, false]); assert.equal(check.name, 'ตรวจ: ร่างข้อความยืนยันการคืนเงิน'); assert.equal(gate.kind, 'gate'); assert.deepEqual(wrong(d), []);
});
test('R-23WQN7ND: three rules, in English', () => {
  const d = read('R-23WQN7ND'); assert.deepEqual([ids(d), d.steps[1].name, d.steps[1].check.map((r: any) => r.rule)], [['s1', 's1-check', 's2'], 'Check: Write five questions', ['contains', 'banned', 'ai-reads']]); assert.deepEqual(wrong(d), []);
});
test('R-P5W3MYVK: four rules, beside a check of its own that reads what was sent, which stays as it was drawn', () => {
  const d = read('R-P5W3MYVK'); assert.deepEqual([ids(d), kinds(d)], [['s1', 's2', 's3', 's3-check', 's4'], ['ask', 'check', 'ai', 'check', 'gate']]); assert.deepEqual([d.steps[1].from, d.steps[1].check.length], ['message', 1]);
  assert.deepEqual(d.steps[3].check.map((r: any) => r.rule), ['contains', 'banned', 'same-numbers', 'ai-reads']); assert.deepEqual(wrong(d), []);
});
test('a check with the same rule that was drawn right after the step is not doubled; one that reads something else is no such check', () => {
  const own = step({ name: 'Look', kind: 'check', orders: '', rules: [LONG], from: 'answer' });
  let d = shapeOf(form([step({ rules: [LONG] }), own])) as any; assert.deepEqual(ids(d), ['s1', 's2']);
  d = shapeOf(form([step({ rules: [LONG, BAN] }), own])) as any; assert.deepEqual([ids(d), d.steps[1].check], [['s1', 's1-check', 's2'], [{ rule: 'banned', words: ['promise'] }]]);
  d = shapeOf(form([step({ rules: [LONG] }), { ...own, from: 'field:Note' }])) as any; assert.deepEqual([ids(d), d.steps[2].from], [['s1', 's1-check', 's2'], 'field:f1']);
});
test('the numbers of the steps that the answer names still point at the steps they meant, by number and by name', () => {
  const tool = { id: 'made:cut@1', name: 'Cut', in: [{ id: 'text', name: 'text' }], outs: [{ id: 'clip', name: 'clip', kind: 'video' }, { id: 'long', name: 'Length', kind: 'number' }], words: '', builtIn: false, sort: 'made' as const }, join = { ...tool, id: 'made:join@1', in: [{ id: 'clip', name: 'clip', kind: 'video' }], outs: [{ id: 'film', name: 'film', kind: 'video' }] };
  const d = shapeOf(form([step({ rules: [LONG] }), step({ name: 'Cut it', kind: 'tool', tool: tool.id, with: [{ input: 'text', from: 'answer' }], put: 'facts' }), step({ name: 'Join by number', kind: 'tool', tool: join.id, with: [{ input: 'clip', from: 'file:s2.clip' }] }), step({ name: 'Join by name', kind: 'tool', tool: join.id, with: [{ input: 'clip', from: 'file:Cut it.clip' }] })],
    { outputs: [{ id: 'film', name: 'Film', kind: 'video', from: 'file:Join by name.film' }, { id: 'long', name: 'Length', kind: 'number', from: 'fact:Length' }] }), [tool, join]) as any;
  assert.deepEqual(ids(d), ['s1', 's1-check', 's2', 's3', 's4']); assert.deepEqual([d.steps[3].with.clip, d.steps[4].with.clip, d.outputs.map((o: any) => o.from)], ['file:s2.clip', 'file:s2.clip', ['file:s4.film', 'fact:long']]); assert.deepEqual(wrong(d), []);
});
test('twelve steps the Architect wrote are read, however many checks come of them; the thirteenth is said', () => {
  const twelve = Array.from({ length: 12 }, (_, i) => step({ name: `Write ${i + 1}`, rules: [LONG] })); let d = shapeOf(form(twelve)) as any; assert.deepEqual([d.steps.length, wrong(d)], [24, []]);
  d = shapeOf(form([...twelve, step({ name: 'Write 13' })])) as any; assert.deepEqual([d.steps.length, wrong(d)], [24, [['too-many', null]]]);
});
test('a rule that cannot stand is said for the check, and the rules beside it are kept', () => {
  const d = shapeOf(form([step({ rules: [rule('length'), BAN] })])) as any; assert.deepEqual([d.steps[1].check, wrong(d), d.state, 'blocked' in d.steps[0]], [[{ rule: 'banned', words: ['promise'] }], [['wrong-rule', 's1-check']], 'blocked', false]);
});
test('a step of the person’s own AI: the check reads its one typed output; of several, a rule of code says which it lacks and one that an AI reads sees them all', () => {
  const out = (id: string, kind = 'text') => ({ id, name: id, kind }), on = (outputs: object[], rules: object[], after: object[] = []) => shapeOf(form([step({ where: 'client', outputs, rules }), ...after])) as any;
  let d = on([out('post')], [LONG, READS]); assert.deepEqual([d.steps[1].from, d.steps[1].check.length, wrong(d)], ['fact:post', 2, []]);
  d = on([], [LONG]); assert.deepEqual([d.steps[1].from, wrong(d)], [undefined, []]);
  d = on([out('post'), out('log')], [READS]); assert.deepEqual([d.steps[1].from, wrong(d)], [undefined, []]);
  d = on([out('post'), out('log')], [LONG]); assert.deepEqual([d.steps[1].check, wrong(d), d.state], [[{ rule: 'length', max: 280 }], [['unbound', 's1-check']], 'blocked']);
  d = on([out('post'), out('log')], [LONG], [step({ name: 'Look', kind: 'check', rules: [LONG], from: 'fact:post' })]); assert.deepEqual([ids(d), wrong(d)], [['s1', 's2'], []], 'drawn as it should be: nothing is said twice');
});
test('a change keeps the rules too: of a step that is added and of one that is changed, each check in a line of its own', () => {
  const d = shapeOf(form([step({}), step({ name: 'Approve', kind: 'gate' })])) as any, op = (o: object) => ({ target: '', after: '', ...o });
  let x = layOps(d, [op({ op: 'add-step', after: 's1', step: step({ name: 'Shorten', rules: [LONG] }) })]); assert.deepEqual(ids(x.draft), ['s1', 's3', 's3-check', 's2']); assert.deepEqual(x.rows.map((r) => [r.n, r.op, r.refused]), [[0, 'add-step', null], [0, 'add-step', null]]); assert.match(x.rows[1].words, /"Check: Shorten"/);
  x = layOps(d, [op({ op: 'change-step', target: 's1', step: step({ rules: [LONG, BAN] }) })]); assert.deepEqual([ids(x.draft), x.draft.steps[1].check.length, x.blockers], [['s1', 's1-check', 's2'], 2, []]);
  const again = layOps(x.draft, [op({ op: 'change-step', target: 's1', step: step({ orders: 'Write it well.', rules: [LONG, BAN] }) })]); assert.deepEqual(ids(again.draft), ['s1', 's1-check', 's2'], 'the rules that are there are not doubled');
  const more = layOps(x.draft, [op({ op: 'change-step', target: 's1', step: step({ rules: [LONG, READS] }) })]); assert.deepEqual([ids(more.draft), more.draft.steps[1].check], [['s1', 's1-check-2', 's1-check', 's2'], [{ rule: 'ai-reads', text: 'It is polite.' }]]);
  x = layOps(d, [op({ op: 'add-step', after: 's1', step: step({ name: 'Shorten', rules: [rule('length')] }) })]); assert.deepEqual(x.blockers.map((b) => [b.code, b.step]), [['wrong-rule', 's3-check'], ['step-incomplete', 's3-check']]);
});
