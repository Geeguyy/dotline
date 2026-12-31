// What a real order asked for and a draft lost on its way: who approves, the tests at the edge of a limit, and cases that could never come out as they say. The answers are those of real orders (tests/fakes/realAnswers.json), as they came; no AI is asked.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { layOps, viewOf } from '../server/architect/change.ts';
import { readAnswer, SCHEMA, shapeOf } from '../server/architect/draft.ts';
import { caseRound } from '../server/evals.ts';

const REAL = JSON.parse(fs.readFileSync(path.join(import.meta.dirname, 'fakes', 'realAnswers.json'), 'utf8')) as Record<string, { first: any }>;
const read = (first: any): any => { const d = readAnswer(structuredClone(first)); assert.equal(d.result, 'draft'); return d; }, codes = (d: any) => d.blockers.map((b: any) => b.code), edges = (d: any) => d.cases.filter((c: any) => c.edge).map((c: any) => [c.edge.step, c.edge.n, c.want]);
const step = (more: object) => ({ name: 'Write', kind: 'ai', where: 'app', orders: 'Write it.', thai: '', rules: [], asks: [], sorts: [], fails: 'stop', answer: '', tool: '', from: '', with: [], put: 'answer', outputs: [], ...more }), length = (max: number) => ({ rule: 'length', words: [], max, text: '' });
const form = (steps: object[], cases: object[], more: object = {}) => ({ result: 'draft', name: 'n', summary: '', left: [], notes: [], fields: [{ name: 'Note', kind: 'text', must: true, help: '', options: [] }], cases, steps, ...more }), kase = (want: string, given = 'x', must: string[] = []) => ({ name: want, given: [given], must, never: [], want });
const op = (o: object) => ({ target: '', after: '', ...o });

test('R-VU8QU7K7: the request named 120 as valid and 121 as invalid; the draft holds both, made by code, and the cases the Architect wrote stay as they were', () => {
  const d = read(REAL['R-VU8QU7K7'].first); assert.deepEqual(edges(d), [['s3', 120, 'pass'], ['s3', 121, 'reject']]);
  assert.deepEqual(d.cases.map((c: any) => c.id), ['C-1', 'C-2', 'C-3', 'C-4', 'C-5']); assert.deepEqual(d.cases.slice(0, 3).map((c: any) => c.want), [undefined, 'ask', 'ask']);
  assert.deepEqual(codes(d), [], 'its “ask” step asks for the price in both, so they can come out as they say'); assert.match(d.cases[3].name, /120/);
});
test('a limit of the tool of the app has its edges too, the lower one where there is one; a workflow without a limit has none', () => {
  const rule = (least: number, most: number) => step({ kind: 'tool', orders: '', tool: 'text-rule', with: [{ input: 'text', from: 'answer' }], settings: { trim: true, least, most, notEnd: [], how: '<=', table: '', key: '' } });
  assert.deepEqual(edges(shapeOf(form([step({}), rule(1, 60)], [kase('pass', 'x', ['x'])]))), [['s2', 60, 'pass'], ['s2', 61, 'reject']]);
  assert.deepEqual(edges(shapeOf(form([step({}), rule(10, 60)], [kase('pass', 'x', ['x'])]))), [['s2', 60, 'pass'], ['s2', 61, 'reject'], ['s2', 10, 'pass'], ['s2', 9, 'reject']]);
  assert.deepEqual(edges(shapeOf(form([step({})], [kase('pass', 'x', ['x'])]))), []); assert.ok(codes(shapeOf(form([step({ rules: [length(9)] })], []))).includes('no-cases'), 'edges are no example of the work');
});
test('a changed limit takes its edges along; a change that comes from a failed case leaves what was expected', () => {
  const d = shapeOf(form([step({ rules: [length(120)] }), step({ name: 'Approve', kind: 'gate' })], [kase('pass', 'x', ['x'])])) as any, to = op({ op: 'change-step', target: 's1-check', step: step({ name: 'Check', kind: 'check', orders: '', rules: [length(100)], from: 'answer' }) });
  assert.deepEqual(edges(d), [['s1-check', 120, 'pass'], ['s1-check', 121, 'reject']]); assert.deepEqual(edges(layOps(d, [to]).draft), [['s1-check', 100, 'pass'], ['s1-check', 101, 'reject']]);
  assert.deepEqual(edges(layOps(d, [to], { fromFailure: true }).draft), edges(d)); assert.deepEqual(edges(layOps(d, []).draft), edges(d)); assert.deepEqual(edges(layOps(d, [op({ op: 'remove-step', target: 's1-check' })]).draft), []);
  assert.deepEqual(edges(layOps(d, [op({ op: 'add-step', after: 's1-check', step: step({ name: 'Shorten', rules: [length(50)] }) })]).draft), [['s1-check', 120, 'pass'], ['s1-check', 121, 'reject'], ['s3-check', 50, 'pass'], ['s3-check', 51, 'reject']]);
  assert.equal((viewOf(d) as any).cases.length, 1, 'the Architect is not shown what code keeps');
});
test('R-NWVYYSKT: a case that waits for a question nobody can ask goes back to the Architect; an empty field that must be filled is asked for by the form', () => {
  const d = read(REAL['R-NWVYYSKT'].first), b = d.blockers.filter((x: any) => x.code === 'case-cannot-be'); assert.equal(b.length, 1); assert.equal(b[0].for, 'agent'); assert.match(b[0].words, /Asks for invented claims/); assert.doesNotMatch(b[0].words, /Note left empty/);
});
test('a case says how the work ends: “reject” is kept, needs no words, and is shown again; each wrong pair is found by code', () => {
  assert.deepEqual((SCHEMA.properties.cases.items.properties.want as any).enum, ['pass', 'ask', 'reject']);
  const d = shapeOf(form([step({})], [kase('pass', 'x', ['x']), kase('reject')])) as any; assert.deepEqual([d.cases[1].want, codes(d)], ['reject', []]); assert.equal((viewOf(d) as any).cases[1].want, 'reject');
  const ask = step({ kind: 'ask', orders: '', asks: [{ when: [], has: ['price'], ask: 'What is the price?' }] }), of = (steps: object[], c: object) => codes(shapeOf(form(steps, [c])));
  assert.deepEqual(of([step({})], kase('ask')), ['case-cannot-be']); assert.deepEqual(of([step({})], kase('ask', '')), []); assert.deepEqual(of([ask, step({})], kase('ask')), []); assert.deepEqual(of([ask, step({})], kase('ask', 'price 3')), ['case-cannot-be']);
  assert.deepEqual(of([ask, step({})], kase('pass', 'x', ['x'])), ['case-cannot-be'], 'it would be asked back'); assert.deepEqual(of([step({})], kase('pass', '', ['x'])), ['case-cannot-be'], 'the form refuses it'); assert.deepEqual(of([step({})], kase('reject', '')), []);
});
test('who approves is kept on the approval, when the request says so, and shown again; it is never a step of another kind', () => {
  const d = shapeOf(form([step({ approver: 'requester' }), step({ name: 'Approve', kind: 'gate', approver: 'requester' }), step({ name: 'Legal', kind: 'gate', approver: 'other' }), step({ name: 'Look', kind: 'gate' })], [kase('pass', 'x', ['x'])])) as any;
  assert.deepEqual(d.steps.map((s: any) => s.approver), [undefined, 'requester', undefined, undefined]); assert.equal((viewOf(d) as any).steps[1].approver, 'requester');
});

const version = (steps: object[]) => ({ id: 'draft', formatVersion: 2, flow: { steps }, form: { fields: [{ id: 'note', name: 'Note', kind: 'text', must: true }] }, notes: {} }) as any, made = (more: object) => ({ id: 'C-1', name: 'c', message: '', input: { note: '' }, must: [], not: [], expect: 'pass', ...more }) as any, judged = async (steps: object[], c: object) => { const r = await caseRound({} as any, version(steps), made(c)) as any; return [r.got, r.right]; };
test('Run test judges an edge by the rule itself, without the rest of the workflow; a limit that moved or went away is found', async () => {
  const check = (max: number) => [{ id: 's3', kind: 'check', rules: [{ rule: 'length', max }, { rule: 'ai-reads', text: 'It is true.' }] }], at = (n: number, expect: string) => ({ expect, edge: { step: 's3', n } });
  assert.deepEqual([await judged(check(120), at(120, 'pass')), await judged(check(120), at(121, 'reject')), await judged(check(100), at(120, 'pass')), await judged(check(200), at(121, 'reject'))], [['pass', true], ['reject', true], ['reject', false], ['pass', false]]);
  assert.deepEqual((await judged([], at(120, 'pass')))[1], false); assert.deepEqual((await judged([], at(121, 'reject')))[1], false, 'nothing refused it');
  const tool = [{ id: 's3', kind: 'tool', tool: 'text-rule', set: { trim: true, least: 1, most: 120 } }]; assert.deepEqual([await judged(tool, at(120, 'pass')), await judged(tool, at(121, 'reject'))], [['pass', true], ['reject', true]]);
});
test('an empty field that must be filled is asked for by the form: “ask” and “reject” come out so, “pass” does not', async () => {
  assert.deepEqual([await judged([], { expect: 'ask' }), await judged([], { expect: 'reject' }), await judged([], { expect: 'pass' })], [['ask', true], ['reject', true], ['reject', false]]);
});
