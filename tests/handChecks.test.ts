// A check a person wrote by hand on a Validation step is a check: it is run, seen in the trace and in Evaluation, and what nobody could judge is never called passed. Every page and the test itself say the same of whether it can run.
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { judgeCase } from '../server/evals.ts';
import { makeOperator } from '../server/operator.ts';
import { draftFrom, draftOf } from '../server/publish.ts';
import { builtIn } from '../server/steps/builtIn.ts';
import { layFiles, startTestApp, type Client } from './helpers.ts';

const PASS = crypto.randomBytes(12).toString('hex');
let app: Awaited<ReturnType<typeof startTestApp>>, me: Client, judge: (rule: string) => object, asked: string[] = [], id: string, answer: object = { answer: 'A blue cup.' };
const ok = (r: { status: number; data: any }) => { assert.equal(r.status, 200, JSON.stringify(r.data).slice(0, 400)); return r.data; };
const at = (p: string, more = '') => `/api/studio/projects/${p}/tests${more}`, see = async (p: string) => ok(await me.get('/api/studio/world')).projects.find((x: any) => x.id === p);
const WRITE = { id: 's1', name: 'Write', who: 'ai', kind: 'ai', does: 'Write a caption.' }, CHECK = (check: object[]) => ({ id: 's2', name: 'Validation', who: 'code', kind: 'check', from: 'answer', check });
const POLITE = 'The reply is polite and has no blame words.', BANANA = 'The sentence contains the word BANANA in capital letters.', SHORT = { rule: 'length', max: 900 };
const fresh = async (check: object[], beside: object | null, more: object = {}) => { const p = ok(await me.post('/api/projects', { name: 'By hand', about: '', from: 'draft' })).id as string;
  await layFiles(me, p, { 'draft/flow.json': { steps: [WRITE, CHECK(check)] }, 'draft/form.json': { fields: [{ id: 'note', name: 'Note', kind: 'long', must: true }] }, 'draft/cases.json': { cases: [{ id: 'C-1', name: 'One', input: { note: 'A blue cup' }, expect: 'cup' }] }, ...more }); if (beside) fs.writeFileSync(path.join(app.context.projects().find((x) => x.id === p)!.dir, 'draft', 'canvas.json'), JSON.stringify({ branches: [], groups: [], lines: [], loose: [], steps: { s2: beside } })); return p; };
const run = async (p: string) => { asked = []; const r = ok(await me.post(at(p))); for (let i = 0; i < 400; i += 1) { const x = ok(await me.get(at(p, `/${r.id}`))); if (x.state !== 'running') return x; await new Promise((y) => { setTimeout(y, 20); }); } return assert.fail('it never ended'); };
const rows = async (p: string, r: any) => ok(await me.get(at(p, `/${r.id}/evaluation`))).cases[0];

before(async () => {
  app = await startTestApp({ latest: true, claudeBin: path.join(import.meta.dirname, 'fakes', 'claude.mjs'), codexBin: path.join(import.meta.dirname, 'fakes', 'codex.mjs'), claudeTokenFile: null, codexHome: null, aiOperator: 'test', realCallShare: 200 } as any); makeOperator(app.context.db, { username: 'test.operator', password: PASS, owner: 'owner', engineer: 'builder' });
  me = app.anonymous(); ok(await me.post('/api/login', { username: 'test.operator', password: PASS })); 
  // the pretend program of tests/fakes is signed in; what it answers is said below
  ok(await me.post('/api/session/role', { role: 'owner' })); ok(await me.post('/api/owner/ai-connection/connect', { provider: 'claude' })); fs.writeFileSync(path.join(app.context.config.localDir, 'ai', 'claude', 'config', 'finish'), 'ok');
  for (let i = 0; i < 100 && ok(await me.get('/api/owner/ai-connection')).providers.find((p: any) => p.id === 'claude').state !== 'connected'; i += 1) await new Promise((r) => { setTimeout(r, 40); });
  ok(await me.post('/api/session/role', { role: 'engineer' }));
  app.context.llm.ask = async (r: any) => { const rule = /<rule>\n([\s\S]*?)\n<\/rule>/.exec(r.prompt)?.[1] ?? ''; if (r.purpose === 'judge') asked.push(rule); return { answer: r.purpose === 'judge' ? judge(rule) : answer, tokensIn: 1, tokensOut: 1, ms: 1, mode: 'claude-account', brand: 'claude', model: 'x', effort: '', note: '', command: '', sent: { system: r.system, prompt: r.prompt } } as any; };
});
after(() => app.stop());

test('a check written by hand beside a rule of code is run, counted, and stands in the trace and in Evaluation with its words', async () => {
  judge = () => ({ result: 'pass', reason: 'It is polite.' }); id = await fresh([SHORT], { checksMore: [{ id: 's2.c2', v: 1, text: POLITE, critical: true }] });
  const { plan } = ok(await me.get(at(id))); assert.deepEqual([plan.ok, plan.most], [true, 2], JSON.stringify(plan));
  const r = await run(id); assert.deepEqual([r.cases[0].ok, r.calls, asked], [true, 2, [POLITE]], r.cases[0].why); assert.match(r.done.find((s: any) => s.step === 's2').output, /It is polite\./);
  const c = (await rows(id, r)).criteria.filter((x: any) => x.name.startsWith('Validation')); assert.deepEqual(c.map((x: any) => [x.expected, x.result, x.judge]), [['At most 900 characters', 'pass', 'code'], [`${POLITE} (critical)`, 'pass', 'ai']]);
});
test('it fails the case when it does not hold', async () => {
  judge = () => ({ result: 'flagged', reason: 'It blames the customer.' }); const r = await run(id); assert.deepEqual([r.cases[0].ok, r.cases[0].step], [false, 's2']); assert.match(r.cases[0].why, /blames/);
  assert.deepEqual((await rows(id, r)).criteria.filter((x: any) => x.name.startsWith('Validation')).map((x: any) => x.result), ['pass', 'fail']);
});
test('what the AI could not judge is never passed: the case is blocked and says so', async () => {
  judge = () => ({ result: 'unsure', reason: 'I cannot tell.' }); const r = await run(id); assert.deepEqual([r.cases[0].ok, r.cases[0].got, r.cases[0].step, r.verdict], [false, 'error', 's2', 'fail']); assert.match(r.cases[0].why, /I cannot tell/);
  assert.deepEqual((await rows(id, r)).criteria.filter((x: any) => x.name.startsWith('Validation')).map((x: any) => x.result), ['pass', 'not_evaluated']);
});
test('a Validation step from the empty canvas has only the check of the person: it can run, and the check is held', async () => {
  judge = (rule) => (rule === BANANA ? { result: 'flagged', reason: 'BANANA is not there.' } : { result: 'pass', reason: '' }); const p = await fresh([], { checks: [{ id: 's2.c1', v: 1, text: BANANA, critical: true }] });
  const { plan } = ok(await me.get(at(p))); assert.equal(plan.ok, true, JSON.stringify(plan)); assert.deepEqual((await see(p)).lacks.filter((l: any) => l.step === 's2' && l.blocks), []);
  const r = await run(p); assert.equal(r.cases[0].ok, false); assert.match(r.cases[0].why, /BANANA/);
});
test('what stops the test stands in the one list every page reads, and its words name the step', async () => {
  const none = await fresh([], null), w = await see(none), stop = ok(await me.get(at(none))).plan; assert.equal(stop.ok, false); assert.ok(w.lacks.some((l: any) => l.step === 's2' && l.blocks), 'the page names it too');
  const gone = await fresh([{ rule: 'only-listed', note: 'Prices' }], null), g = await see(gone), plan = ok(await me.get(at(gone))).plan; assert.equal(plan.ok, false);
  const row = g.lacks.find((l: any) => l.step === 's2' && l.blocks); assert.ok(row, 'a rule that cannot run was only known to the test'); assert.match(row.text, /Validation/); assert.doesNotMatch(row.text, /[฀-๿]|undefined/);
});
// Real run T-J6Z6VRTX, 31 Dec 2026: the check said no, the step gave the work to a person, and after their Approve the case failed without a word of why
test('a check that said no is not made passed by the person who approves the answer', async () => {
  judge = (rule) => (rule === BANANA ? { result: 'flagged', reason: 'BANANA is not there.' } : { result: 'pass', reason: 'Fine.' });
  const p = await fresh([SHORT], null), dir = app.context.projects().find((x) => x.id === p)!.dir; fs.writeFileSync(path.join(dir, 'draft', 'canvas.json'), JSON.stringify({ branches: [], groups: [], lines: [], loose: [], steps: { s2: { checksMore: [{ id: 's2.c2', v: 1, text: BANANA }] } } }));
  const f = path.join(dir, 'draft', 'flow.json'), flow = JSON.parse(fs.readFileSync(f, 'utf8')); flow.steps[1].onFail = { do: 'person', to: { who: 'sender' } }; flow.steps.push({ id: 's3', name: 'Approve', who: 'person', kind: 'gate', does: 'Read it', to: { who: 'sender' } }); fs.writeFileSync(f, JSON.stringify(flow));
  let x = await run(p); for (const step of ['s2', 's3']) { assert.deepEqual([x.state, x.waits?.step], ['waiting', step]); ok(await me.post(at(p, `/${x.id}`), { what: 'approve', n: x.waits.n, step })); for (let i = 0; i < 200; i += 1) { x = ok(await me.get(at(p, `/${x.id}`))); if (x.state !== 'running') break; await new Promise((y) => { setTimeout(y, 20); }); } }
  assert.deepEqual([x.state, x.cases[0].ok, x.cases[0].got, x.cases[0].step, x.verdict], ['done', false, 'reject', 's2', 'fail'], x.cases[0].why); assert.match(x.cases[0].why, /BANANA is not there/);
  const c = (await rows(p, x)).criteria; assert.deepEqual(c.map((y: any) => [y.name, y.result]), [['How it ends', 'pass'], ['Must contain', 'pass'], ['Validation', 'pass'], ['Validation', 'fail']]);
});
test('a rule of code that a person ticked as critical is one in the next round, and goes back to the draft as it was written', async () => {
  judge = () => ({ result: 'pass', reason: 'Fine.' }); const p = await fresh([SHORT], { marks: [{ text: 'At most 900 characters', critical: true }] }), r = await run(p);
  assert.deepEqual((await rows(p, r)).criteria.filter((x: any) => x.name === 'Validation').map((x: any) => [x.expected, x.result]), [['At most 900 characters (critical)', 'pass']]);
});
test('Evaluation says of each word in which output it was looked for, and blames only the one that is not there', async () => {
  const p = await fresh([SHORT], null, { 'draft/flow.json': { steps: [{ ...WRITE, outputs: [{ id: 'decision', name: 'Decision', kind: 'text' }, { id: 'reason', name: 'Reason', kind: 'text' }], where: 'client' }, CHECK([SHORT])], outputs: [{ id: 'decision', name: 'Decision', kind: 'text', from: 'fact:decision' }, { id: 'reason', name: 'Reason', kind: 'text', from: 'fact:reason' }] }, 'draft/cases.json': { cases: [{ id: 'C-9', name: 'Day 15', input: { note: 'A lamp' }, expect: 'output:decision:Decline', must: ['output:reason:R2'] }] } });
  answer = { answer: 'x', outputs: { decision: 'Approve', reason: 'Outside the R2 limit, so decline.' } }; const r = await run(p); answer = { answer: 'A blue cup.' }; assert.equal(r.cases[0].ok, false, JSON.stringify(r.cases[0]));
  assert.deepEqual((await rows(p, r)).criteria.filter((x: any) => x.name === 'Must contain').map((x: any) => [x.expected, x.result]), [['output:decision:Decline', 'fail'], ['output:reason:R2', 'pass']]);
});
test('a version taken back as the draft holds a check of a person once', async () => {
  const context = { ...app.context, project: { ...app.context.projects().find((x) => x.id === id)!, made: true } }, { version } = draftOf(context as any); assert.equal((version.flow!.steps[1] as any).rules.length, 2);
  const dir = context.project.workflowDir; fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(path.join(dir, 'v1.json'), JSON.stringify({ ...version, id: 'v1' }));
  assert.deepEqual((draftFrom(context as any, null as any, 'v1').files['draft/flow.json'] as any).steps[1].check, [SHORT]);
});
// Real run T-PWQ2T9TK, 31 Dec 2026: the decision was Approve, and “decline” stood only in the reason. The same draft, judged twice
test('a word that has to be in one output is not found in another one', () => {
  const outs = [{ id: 'reply', name: 'Reply to customer', value: 'We cannot refund it.' }, { id: 'decision', name: 'Decision', value: 'Approve' }, { id: 'reason', name: 'Reason and policy rule', value: 'Outside the R2 limit, so decline.' }], end = { draft: outs.map((o) => `${o.name}:\n${o.value}`).join('\n\n'), asking: [], steps: [], state: { marks: [], failed: 0, outs } };
  const held = (must: string[]) => judgeCase({ id: 'C-9', name: 'Day 15', expect: 'pass', must, not: [] } as any, end as any);
  assert.equal(held(['Decline', 'R2']).right, true, 'any output: as before'); const r = held(['output:decision:Decline', 'output:reason:R2']); assert.equal(r.right, false); assert.match(r.why, /^ไม่มีคำว่า “Decline” \(Decision\) ·/, 'only that one is missing');
});
test('the date of today is in English in a round that is in English, under the names a workflow reads it by', () => {
  const r = builtIn('today')!.run({}, {}, new Date('2026-12-31T12:45:00Z'), 'en'); assert.deepEqual(r.lines, [['วันที่', '31 December 2026'], ['วัน', 'Thursday'], ['เวลา', '19:45']]);
});
