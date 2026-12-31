// What the Architect sees of a draft it is asked to change holds every part of a step that its form makes it write again, so that what nobody asked to change can be given back as it was. The draft and the order are of a real run
// (tests/fakes/realChange.json, R-NT84H59B): "rename a step, change nothing else" took the way of that step when it fails away, because nothing had shown it.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { layOps, viewOf, type Draft } from '../server/architect/change.ts';
import { shapeOf } from '../server/architect/draft.ts';

const BARE = { name: '', kind: 'ai', where: 'app', orders: '', thai: '', rules: [], asks: [], sorts: [], fails: 'stop', answer: '', tool: '', from: '', with: [], settings: { trim: false, least: 0, most: 0, notEnd: [], how: '=', table: '', key: '' }, put: 'answer', outputs: [] };
const seen = (d: Draft, id: string): any => (viewOf(d) as any).steps.find((s: any) => s.id === id);
/** the step given back as it was shown, under another name */
const renamed = (d: Draft, id: string, more: object = {}) => { const { id: _, ...shown } = seen(d, id), r = layOps(d, [{ op: 'change-step', target: id, after: '', step: { ...BARE, ...shown, name: 'Another name', ...more } }]); assert.deepEqual(r.rows.map((x) => x.refused), [null]); return r.draft; };
const but = (d: Draft, id: string) => JSON.stringify(d.steps.map((s) => (s.id === id ? { ...s, name: '' } : s)));

test('R-NT84H59B: the step that was to be renamed shows its way when it fails and its Thai line; given back, only the name is another', () => {
  const { draft, answer } = JSON.parse(fs.readFileSync(path.join(import.meta.dirname, 'fakes', 'realChange.json'), 'utf8')), s = seen(draft, 's1'); assert.deepEqual([s.fails, s.thai], ['person', draft.steps[0].thai.says]);
  assert.equal(but(renamed(draft, 's1'), 's1'), but(draft, 's1')); const op = answer.ops[1]; assert.equal(op.target, 's1'); const r = layOps(draft, [{ ...op, step: { ...op.step, fails: s.fails, thai: s.thai } }]); assert.equal(but(r.draft, 's1'), but(draft, 's1'));
});
test('every part the form asks for is shown, of a step of each kind, and one that is given back stays byte for byte', () => {
  const steps = [
    { ...BARE, name: 'Ask', kind: 'ask', asks: [{ when: ['order'], has: ['number', 'no.'], ask: 'Which order?' }] }, { ...BARE, name: 'Sort', kind: 'sort', sorts: [{ mark: 'Refund', words: ['refund', 'money back'] }] },
    { ...BARE, name: 'Write', orders: 'Write it.', thai: 'เขียนคำตอบ', fails: 'answer', answer: 'We will write to you.' }, { ...BARE, name: 'Own AI', where: 'client', orders: 'Make it.', thai: 'ทำเอง', fails: 'person', outputs: [{ id: 'post', name: 'Post', kind: 'text' }] },
    { ...BARE, name: 'Look', kind: 'check', from: 'fact:post', rules: [{ rule: 'length', words: [], max: 90, text: '' }], fails: 'person' }, { ...BARE, name: 'Count', kind: 'tool', tool: 'text-rule', with: [{ input: 'text', from: 'field:Note' }], settings: { ...BARE.settings, trim: true, least: 1, most: 30 }, put: 'facts', fails: 'answer', answer: 'Too long.' },
    { ...BARE, name: 'Approve', kind: 'gate', orders: 'Read it.' }];
  const d = shapeOf({ name: 'n', steps, fields: [{ name: 'Note', kind: 'text', must: true, help: '', options: [] }], cases: [{ name: 'c', given: ['x'], must: ['x'], never: [], want: 'pass' }] }) as any as Draft; assert.equal(d.steps.some((s) => s.blocked), false, JSON.stringify(d.steps.map((s) => s.blocked?.why)));
  assert.deepEqual([seen(d, 's1').asks, seen(d, 's2').sorts], [steps[0].asks, steps[1].sorts]); assert.deepEqual([seen(d, 's3').thai, seen(d, 's3').fails, seen(d, 's3').answer], ['เขียนคำตอบ', 'answer', 'We will write to you.']); assert.deepEqual(['s4', 's5', 's6', 's7'].map((id) => seen(d, id).fails), ['person', 'person', 'answer', undefined]);
  for (const s of d.steps) assert.equal(but(renamed(d, s.id), s.id), but(d, s.id), s.name);
});
test('a way that the form does not know is shown as one that only a hand changes, never as another', () => {
  const d = shapeOf({ name: 'n', steps: [{ ...BARE, name: 'Write', orders: 'Write it.' }] }) as any as Draft; d.steps[0].onFail = { do: 'step', step: 's9' }; assert.equal(seen(d, 's1').fails, 'step (by hand only)'); delete d.steps[0].onFail; assert.equal(seen(d, 's1').fails, 'stop');
});
