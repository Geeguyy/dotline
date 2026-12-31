// The steps of a workflow ask a real AI only on a try or a test that its owner, the operator, pressed. Everything else is refused or goes the way it went. The programs are the pretend ones of tests/fakes, but this start says nothing of that, so their answers count as real ones here.
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { withOperatorAi } from '../server/ai/operator.ts';
import { claudeCatalog } from '../server/ai/catalog.ts';
import { agentForRole } from '../server/appAgents/door.ts';
import { inCompany } from '../server/companyScope.ts';
import { makeOperator } from '../server/operator.ts';
import { layFiles, startTestApp, type Client } from './helpers.ts';

const FAKES = path.join(import.meta.dirname, 'fakes'), PASS = crypto.randomBytes(12).toString('hex'), AI = '/api/owner/ai-connection';
const OVER = { latest: true, claudeBin: path.join(FAKES, 'claude.mjs'), codexBin: path.join(FAKES, 'codex.mjs'), claudeTokenFile: null, codexHome: null, aiOperator: 'test', realCallShare: 60 };
let app: Awaited<ReturnType<typeof startTestApp>>, me: Client, mine: string;
const ok = (r: { status: number; data: any }) => { assert.equal(r.status, 200, JSON.stringify(r.data).slice(0, 400)); return r.data; };
const as = async (role: string) => ok(await me.post('/api/session/role', { role }));
const root = (p: string) => path.join(app.context.config.localDir, 'ai', p), lines = (f: string) => (fs.existsSync(f) ? fs.readFileSync(f, 'utf8').trim().split('\n').map((x) => JSON.parse(x)) : []);
const claudes = () => lines(path.join(root('claude'), 'home', 'asked.jsonl')).map((x) => x.args as string[]), codexes = () => lines(path.join(root('codex'), 'config', 'calls.jsonl')).filter((a: string[]) => a[0] === 'exec') as string[][];
const asked = () => claudes().length + codexes().length, made = () => (fs.existsSync(path.join(app.context.config.dataDir, 'real-calls.json')) ? JSON.parse(fs.readFileSync(path.join(app.context.config.dataDir, 'real-calls.json'), 'utf8')).calls.length : 0);
const still = async (press: () => Promise<unknown>) => { const was = asked(); await press(); assert.equal(asked(), was, 'nothing was sent'); };
const tryIt = (id: string, who = me) => who.in(id).post('/api/draft/try', { input: { note: 'A blue cup' } }), modes = (d: any) => d.steps.map((s: any) => s.llmMode);
async function signIn(provider: string) {
  await as('owner'); ok(await me.post(`${AI}/connect`, { provider })); fs.writeFileSync(path.join(root(provider), 'config', 'finish'), 'ok');
  for (let i = 0; i < 100; i += 1) { if (ok(await me.get(AI)).providers.find((p: any) => p.id === provider).state === 'connected') break; await new Promise((r) => { setTimeout(r, 40); }); }
  await as('engineer');
}
const FILES = { 'draft/flow.json': { steps: [{ id: 'write', name: 'Write', who: 'ai', kind: 'ai', does: 'Write a caption.' }, { id: 'again', name: 'Shorten', who: 'ai', kind: 'ai', does: 'Make it short.', onFail: { do: 'answer', text: 'Sorry.' } }] }, 'draft/form.json': { fields: [{ id: 'note', name: 'Note', kind: 'long', must: true }] }, 'draft/cases.json': { cases: [{ id: 'C-1', name: 'Cup', input: { note: 'A blue cup' }, expect: 'cup' }] } };
const fresh = async (who = me) => { const id = ok(await who.post('/api/projects', { name: 'Steps', about: '', from: 'draft' })).id as string; await layFiles(who, id, FILES); return id; };
before(async () => {
  app = await startTestApp(OVER as any); makeOperator(app.context.db, { username: 'test.operator', password: PASS, owner: 'owner', engineer: 'builder' });
  me = app.anonymous(); ok(await me.post('/api/login', { username: 'test.operator', password: PASS })); await signIn('claude'); await signIn('codex');
  fs.writeFileSync(path.join(root('claude'), 'home', 'answer.json'), JSON.stringify({ answer: 'A blue cup.' })); fs.writeFileSync(path.join(root('codex'), 'config', 'answer.json'), JSON.stringify({ answer: 'A cup, blue.' }));
  mine = await fresh();
});
after(() => app.stop());

test('a try and a test the owner pressed: each step asks what the project chose, else what the Architect names, and each call is counted first', async () => {
  const a = agentForRole(app.context.db, 'architect')!, was = made(), d = ok(await tryIt(mine));
  assert.deepEqual([modes(d), d.steps.map((s: any) => s.model), d.stopped], [['claude-local', 'claude-local'], [a.model, a.model], null]); assert.equal(made(), was + 2);
  ok(await me.post(`/api/studio/projects/${mine}/choice`, { provider: 'codex', model: 'gpt-test-small', effort: 'low' }));
  const c = ok(await me.in(mine).post('/api/draft/test')); assert.equal(c.passed, true, JSON.stringify(c)); assert.equal(c.llmMode, 'codex-local'); assert.equal(made(), was + 4);
  const args = codexes().at(-1)!; assert.ok(args.includes('model="gpt-test-small"') && args.includes('model_reasoning_effort=low'));
});
test('refused 1: another person. A colleague gets the stand-in, and no call goes out', async () => {
  const other = await app.login('builder2'), id = await fresh(other); await still(async () => assert.ok(modes(ok(await tryIt(id, other))).every((m: string) => m === 'stand-in')));
});
test('refused 2: another project. The operator is only a member there, so the account does not answer there', async () => {
  const other = await app.login('builder2'), id = await fresh(other), mineId = (app.context.db.prepare("SELECT id FROM users WHERE username = 'builder'").get() as any).id;
  app.context.db.prepare("INSERT INTO project_members (project_id, user_id, role) VALUES (?, ?, 'builder')").run(id, mineId);
  await still(async () => assert.ok(modes(ok(await tryIt(id))).every((m: string) => m === 'stand-in')));
});
const user = (name = 'builder', more = {}) => { const u = app.context.db.prepare('SELECT id, company_id AS companyId, role FROM users WHERE username = ?').get(name) as any; return { ...u, ...more }; };
const q = () => ({ purpose: 'step', system: 's', prompt: 'p', schema: {}, model: claudeCatalog().models[0].id, effort: 'low', recordKey: '', route: { brand: 'claude', way: 'account' } }) as any;
const way = (at: string, more = {}) => withOperatorAi(app.context as any, app.context.llm, user('builder', more), at, mine).made.way;
test('refused 3: the API. No address of jobs or of capabilities has this way, and the account refuses a question without the key of a press', async () => {
  for (const at of ['/api/jobs', '/api/v1/capabilities/:id/runs', '/api/jobs/:id/again', '/api/architect/test', '/api/draft/publish', '/api/draft/try/../../jobs']) assert.equal(way(at), 'stand-in', at);
  await still(() => inCompany(user().companyId, async () => { await assert.rejects(app.context.llm.ask(q())); await assert.rejects(app.context.llm.ask({ ...q(), operator: {} })); })); // a key somebody made up
});
test('refused 4: background work. The worker of jobs has the AI of the app itself, and a person in the place of another has no press', async () => {
  assert.equal(app.context.llm.made.way, 'stand-in'); for (const more of [{ walker: { id: 1, name: 'x' } }, { journey: true }]) assert.equal(way('/api/draft/try', more), 'stand-in');
});
test('refused 6: used up in the middle. The round stops there with the reason, also at a step that has an answer set beforehand', async () => {
  const share = app.context.config.realCallShares; (app.context.config as any).realCallShares = { ...share, codex: codexes().length + 1 };
  const r = await tryIt(mine); (app.context.config as any).realCallShares = share; assert.deepEqual([r.status, r.data.code], [503, 'calls_used'], JSON.stringify(r.data));
});
test('refused 7: signed out, before and in the middle; the other provider is not taken', async () => {
  await as('owner'); ok(await me.post(`${AI}/disconnect`, { provider: 'codex' })); await as('engineer');
  await still(async () => { const r = await tryIt(mine); assert.deepEqual([r.status, r.data.code], [503, 'provider_not_connected']); });
  await as('owner'); ok(await me.post(`${AI}/connect`, { provider: 'codex' })); await as('engineer');
  const id = await fresh(), refuse = path.join(root('claude'), 'home', 'refuse'); fs.writeFileSync(refuse, ''); const r = await tryIt(id); fs.rmSync(refuse); assert.deepEqual([r.status, r.data.code], [503, 'signin_refused'], JSON.stringify(r.data));
  assert.equal(JSON.stringify(r.data).includes('zorblatt'), false);
});
test('refused 8: the chosen model is gone, and no other is taken', async () => {
  const set = (v: string) => app.context.db.prepare('UPDATE studio_choices SET model = ? WHERE project = ?').run(v, mine); set('gpt-gone');
  await still(async () => { const g = await tryIt(mine); assert.deepEqual([g.status, g.data.code], [503, 'chosen_model_gone']); }); set('gpt-test-small');
});
test('refused 9: a stand-in or a pretend program makes no PASS in what the pages count', async () => {
  const other = await app.login('builder2'), id = await fresh(other); ok(await other.in(id).post('/api/draft/test'));
  const row = ok(await other.get('/api/studio/world')).projects.find((p: any) => p.id === id).ran.rows.at(-1); assert.deepEqual([row.kind, row.ok, row.by], ['test', false, 'recorded'], JSON.stringify(row));
  app.context.db.prepare("INSERT INTO eval_runs (id, project, workflow, version, fingerprint, llm_mode, passed, results, run_by, run_at, ms) SELECT 'E-real', project, workflow, version, fingerprint, 'claude-local', 1, results, run_by, '2099-01-01T00:00:00.000Z', ms FROM eval_runs WHERE project = ? LIMIT 1").run(id);
  const real = ok(await other.get('/api/studio/world')).projects.find((p: any) => p.id === id).ran.rows.at(-1); assert.deepEqual([real.ok, real.by], [true, 'ai']);
});
