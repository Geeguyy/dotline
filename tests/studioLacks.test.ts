// The one list of what a project lacks: the server makes it, and it comes with GET /api/studio/world. Every page counts from it.
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { after, before, test } from 'node:test';
import { makeOperator } from '../server/operator.ts';
import { startTestApp, type Client } from './helpers.ts';

const PASS = crypto.randomBytes(12).toString('hex');
let app: Awaited<ReturnType<typeof startTestApp>>, me: Client;
const ok = (r: { status: number; data: any }) => { assert.equal(r.status, 200, JSON.stringify(r.data).slice(0, 400)); return r.data; };
const see = async (id: string) => ok(await me.get('/api/studio/world')).projects.find((p: any) => p.id === id);
const fresh = async (name: string, more = {}) => ok(await me.post('/api/projects', { name, about: '', from: 'draft', ...more })).id as string;
const lay = async (id: string, change: any) => { const p = await see(id), { cases, ...draft } = { outputs: [], ...(change.draft ?? p.draft) }; ok(await me.in(id).post('/api/studio/draft', { base: p.seen, label: 'by hand', draft, canvas: change.canvas ?? p.canvas })); return see(id); };
const ids = (p: any) => p.lacks.map((r: any) => r.id), fill = (p: any) => p.lacks.filter((r: any) => r.group !== 'connect');
const ai = (id: string, more = {}) => ({ id, name: id.toUpperCase(), does: '', who: 'ai', kind: 'ai', where: 'client', skills: [], tools: [], notes: [], agent: null, onFail: { do: 'stop' }, ...more });

before(async () => {
  app = await startTestApp({ latest: true }); makeOperator(app.context.db, { username: 'test.operator', password: PASS, owner: 'owner', engineer: 'builder' });
  me = app.anonymous(); ok(await me.post('/api/login', { username: 'test.operator', password: PASS })); if (ok(await me.get('/api/me')).role !== 'builder') ok(await me.post('/api/session/role', { role: 'engineer' }));
});
after(() => app.stop());

test('a blank project lacks a goal, a first step and a test case, and nothing that is Coming Soon', async () => {
  const p = await see(await fresh('Blank')); assert.deepEqual(ids(p), ['goal', 'empty', 'cases']);
  for (const r of p.lacks) assert.deepEqual([r.group, typeof r.text, typeof r.open.page], ['agent', 'string', 'string']);
  assert.doesNotMatch(JSON.stringify(p.lacks), /release|approval|reviewer|version is saved/i);
});

test('each row has a stable id, its step, its field, its words, its group and the place it opens; filling one field takes exactly its row away', async () => {
  const id = await fresh('Half'); let p = await lay(id, { draft: { steps: [ai('s1'), { id: 's2', name: 'Look', does: 'Looks.', who: 'person', kind: 'gate' }], fields: [{ id: 'brief', name: 'Brief', kind: 'long', must: true, help: 'The brief.' }], cases: [], outputs: [{ id: 'out', name: 'Post', from: 'answer' }] } });
  const has = (kind: string) => p.lacks.find((r: any) => r.kind === kind);
  assert.deepEqual([has('noPurpose').id, has('noPurpose').step, has('noPurpose').field, has('noPurpose').group, has('noPurpose').blocks, has('noPurpose').open], ['noPurpose:s1', 's1', 'purpose', 'agent', true, { page: 'canvas', step: 's1', field: 'purpose' }]);
  assert.deepEqual([has('noEvidence').step, has('noEvidence').field], ['s1', 'evidence']); assert.deepEqual([has('noApprover').step, has('noApprover').group], ['s2', 'person']);
  assert.equal(has('cases').blocks, false); assert.equal(has('client').group, 'connect'); assert.equal(new Set(ids(p)).size, p.lacks.length); assert.doesNotMatch(p.lacks.map((r: any) => r.text).join(), /[\u0E00-\u0E7F]/);
  const drop = async (row: string, change: () => object) => { const was = ids(p); p = await lay(id, change()); assert.deepEqual(ids(p), was.filter((x: string) => x !== row), row); };
  await drop('noPurpose:s1', () => ({ draft: { ...p.draft, steps: p.draft.steps.map((s: any) => (s.id === 's1' ? { ...s, does: 'Writes it.' } : s)) } }));
  await drop('noEvidence:s1', () => ({ canvas: { ...p.canvas, steps: { ...p.canvas.steps, s1: { evidence: [{ id: '1', name: 'The post', type: 'output', required: true }] } } } }));
  await drop('noApprover:s2', () => ({ canvas: { ...p.canvas, steps: { ...p.canvas.steps, s2: { who: p.owner } } } }));
  await drop('noPurpose:out', () => ({ canvas: { ...p.canvas, steps: { ...p.canvas.steps, out: { purpose: 'The post.' } } } }));
  const was = ids(p); ok(await me.in(id).post('/api/studio/about', { base: p.words, goal: 'A post that says what is new.', label: 'the goal' })); p = await see(id); assert.deepEqual(ids(p), was.filter((x: string) => x !== 'goal'));
  const q = await see(id); ok(await me.in(id).post('/api/studio/draft', { base: q.seen, cases: [{ id: 'C-1', name: 'One', given: 'x', expect: 'post', must: [], not: [], off: null }], label: 'a case', ref: { kind: 'case', id: 'C-1' } })); p = await see(id);
  assert.deepEqual(fill(p), [], 'full: only what is not connected is left'); assert.ok(p.lacks.length); assert.ok(p.lacks.every((r: any) => r.group === 'connect' && r.blocks === false));
});

test('what the server finds itself stands in the same list, once; a tool nobody made is not connected, not to be filled', async () => {
  const wanted = { id: 'cut', name: 'Cutter', purpose: 'Cuts.', inputs: [{ id: 'plan', name: 'Plan', about: '', kind: 'text', must: true }], outputs: [{ id: 'clip', name: 'Clip', about: '', kind: 'text' }] };
  const p = await lay(await fresh('Tool'), { draft: { steps: [{ ...ai('t'), does: 'Cuts.', who: 'code', kind: 'tool', tool: 'wanted:cut', with: {}, put: 'answer', wanted, where: undefined }], fields: [], cases: [], outputs: [] } });
  assert.equal(p.lacks.find((r: any) => r.code === 'tool-wanted')?.group, 'connect'); assert.equal(p.lacks.filter((r: any) => r.step === 't' && (r.kind === 'unbound' || r.code === 'unbound')).length, 1, 'the missing source is said once');
  assert.deepEqual(p.lacks.filter((r: any) => r.kind === 'noOutput' || ['outputs-undeclared', 'incomplete-workflow'].includes(r.code)).length, 1);
});

test('what only another step in its place can mend says so, and is said once', async () => {
  const p = await lay(await fresh('Left'), { draft: { steps: [ai('c', { does: 'Waits.', onlyWhen: 'nobody' }), { ...ai('a', { does: 'Writes.' }), blocked: { why: [{ code: 'wrong-port', words: 'x' }], was: {} } }], fields: [], outputs: [] } });
  assert.deepEqual(p.lacks.filter((r: any) => r.hand === false).map((r: any) => [r.id, r.group, r.open.step]), [['condition-unknown:c', 'agent', 'c'], ['wrong-port:a', 'agent', 'a']]); assert.equal(p.lacks.filter((r: any) => /test case/i.test(r.text)).length, 1);
});

test('a Skill whose approval was taken back is a decision for a person, and something that worked and is broken', async () => {
  const id = await fresh('Skill'), sk = ok(await me.in(id).post('/api/project-skills', { name: 'Tone', text: 'Speak plainly.', approve: true })).id; let p = await lay(id, { draft: { steps: [ai('s1', { skills: [`${sk}@1`] })], fields: [], cases: [], outputs: [] }, canvas: { ...(await see(id)).canvas, steps: { s1: { skill: { kind: 'skill', id: sk, version: '1' } } } } });
  assert.equal(p.lacks.some((r: any) => ['context', 'ref'].includes(r.kind)), false, JSON.stringify(p.lacks));
  ok(await me.in(id).post('/api/project-skills/stand', { id: sk, what: 'revoke', seen: 1, why: 'Too stiff' })); p = await see(id); const r = p.lacks.find((x: any) => x.kind === 'context'); assert.deepEqual([r?.step, r?.group, r?.broken], ['s1', 'person', true], JSON.stringify(p.lacks));
});
