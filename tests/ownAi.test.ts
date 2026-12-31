// A person's own install (begun with setup, started with nothing but npm start): their own Claude Code or Codex is connected on AI Connection and answers in Engineering, and nothing simulated ever answers in its place. The programs here are pretend ones.
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { loadLatestConfig } from '../server/config.ts';
import { secretFile } from '../server/setup.ts';
import { CHANGE, FIRST } from './fakes/workflowAnswers.ts';
import { startTestApp } from './helpers.ts';

const FAKES = path.join(import.meta.dirname, 'fakes'), AT = '/api/owner/ai-connection';
const startedWith = (env: Record<string, string>) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'touchstone-own-')), was = { ...process.env };
  try { for (const k of ['DOTLINE_AI_OPERATOR', 'DOTLINE_SAMPLES', 'DOTLINE_SETUP', 'DOTLINE_REAL_CALL_SHARE', 'DOTLINE_LOCAL_DIR']) delete process.env[k]; Object.assign(process.env, { DOTLINE_DATA_DIR: dir, DOTLINE_LOCAL_DIR: dir, ...env }); const { aiOperator, setup } = loadLatestConfig(); return { aiOperator, setup }; } finally { process.env = was; fs.rmSync(dir, { recursive: true, force: true }); }
};
const own = async () => {
  const app = await startTestApp({ latest: true, setup: true, samples: false, aiOperator: 'own', realCallShare: null, claudeTokenFile: null, codexHome: null, claudeBin: path.join(FAKES, 'claude.mjs'), codexBin: path.join(FAKES, 'codex.mjs') }), me = app.anonymous(), password = crypto.randomBytes(9).toString('hex');
  assert.equal((await me.post('/api/setup', { secret: fs.readFileSync(secretFile(app.context.config), 'utf8').trim(), name: 'First Person', username: 'first.person', password, company: 'Small Workshop' })).status, 200);
  assert.equal((await me.post('/api/login', { username: 'first.person', password })).status, 200);
  return { app, me };
};

test('a plain start of an own install may use its owner’s AI; the samples, and an install that says off, may not', () => {
  assert.deepEqual(startedWith({}), { aiOperator: 'own', setup: true });
  assert.deepEqual(startedWith({ DOTLINE_AI_OPERATOR: 'off' }), { aiOperator: null, setup: true });
  assert.deepEqual(startedWith({ DOTLINE_SAMPLES: '1' }), { aiOperator: null, setup: false });
  assert.equal(startedWith({ DOTLINE_AI_OPERATOR: 'test' }).aiOperator, 'test');
});

for (const provider of ['claude', 'codex'] as const) test(`${provider}: connect, a real question without a number of calls, disconnect; closed again at once`, async () => {
  const { app, me } = await own();
  try {
    const card = async () => { const r = await me.get(AT); assert.equal(r.status, 200); return r.data.providers.find((p: any) => p.id === provider); };
    const until = async (state: string) => { for (let i = 0; i < 150 && (await card()).state !== state; i += 1) await new Promise((r) => { setTimeout(r, 40); }); assert.equal((await card()).state, state); };
    await until('signed_out');
    const at = path.join(app.context.config.localDir, 'ai', provider, 'config'); fs.mkdirSync(at, { recursive: true, mode: 0o700 }); fs.writeFileSync(path.join(at, 'signed-in'), 'subscription');
    await me.post(`${AT}/refresh`, {}); await until('disconnected');
    assert.equal((await me.post(`${AT}/connect`, { provider })).status, 200); await until('connected');
    const now = await card(); assert.deepEqual([now.calls.code, now.calls.given, now.calls.left], [null, null, null]); assert.ok(now.test, 'Test AI is open');
    assert.equal((await me.get('/api/owner/runtime-health')).data.ai.callsLeft, null);
    fs.writeFileSync(path.join(provider === 'codex' ? at : path.join(path.dirname(at), 'home'), 'answer.json'), '{"word":"ready"}'); const t = await me.post(`${AT}/test`, { provider, model: now.test.model }); assert.deepEqual([t.status, t.data.answered], [200, true]); assert.ok((await card()).verified);
    assert.equal((await me.post(`${AT}/disconnect`, { provider })).status, 200); assert.equal((await card()).state, 'disconnected');
    assert.equal((await me.post(`${AT}/test`, { provider, model: now.test.model })).data.code, 'provider_not_connected');
  } finally { await app.stop(); }
});

test('not connected: Engineering says so, and no simulated or recorded answer comes, also after the join is ended', async () => {
  const { app, me } = await own();
  try {
    const { llm } = app.context;
    for (const way of ['stand-in', 'recorded'] as const) { const s = await llm.status({ brand: 'claude', way }); assert.equal(s.ok, false); await assert.rejects(llm.ask({ purpose: 'bare', system: 'x', prompt: 'x', schema: {}, model: 'x', effort: 'low', recordKey: '', recordedDir: '', route: { brand: 'claude', way } } as never), /AI Connection/); }
    await me.post('/api/session/role', { role: 'engineer' }); const { data: p } = await me.post('/api/projects', { name: 'First one', about: '', from: 'draft' }), head = { 'x-touchstone-project': p.id ?? p.project ?? p.project?.id };
    const ask = async () => { const r = await me.call('POST', '/api/architect/ask', { words: 'What is here?' }, head); assert.notEqual(r.status, 200); return r.data; };
    assert.match((await ask()).code, /^provider_(not_connected|checking)$/);
    await me.post('/api/session/role', { role: 'owner' }); assert.equal((await me.post(`${AT}/end`, {})).status, 200); await me.post('/api/session/role', { role: 'engineer' });
    await ask(); assert.equal((await me.get('/api/ai/runtime')).data.code, 'operator_ended');
  } finally { await app.stop(); }
});

test('the whole way of a new owner: sign-in through the program, a workflow proposed, nothing changed until Apply, Ask changes nothing, a kept run, Disconnect', async () => {
  const { app, me } = await own();
  try {
    const say = async (p: Promise<{ status: number; data: any }>) => { const r = await p; assert.equal(r.status, 200, JSON.stringify(r.data).slice(0, 400)); return r.data; }, role = (r: string) => say(me.post('/api/session/role', { role: r })), claude = path.join(app.context.config.localDir, 'ai', 'claude');
    await say(me.post(`${AT}/connect`, { provider: 'claude' })); fs.writeFileSync(path.join(claude, 'config', 'finish'), 'ok');
    let state = ''; for (let i = 0; i < 150 && state !== 'connected'; i += 1) { await new Promise((r) => { setTimeout(r, 40); }); state = (await say(me.get(AT))).providers.find((p: any) => p.id === 'claude').state; } assert.equal(state, 'connected');
    for (const [f, x] of [['answer', FIRST], ['answer-change', CHANGE], ['answer-ask', { answer: 'It counts the characters.', ops: [] }]] as const) fs.writeFileSync(path.join(claude, 'home', `${f}.json`), JSON.stringify(x));
    await role('engineer'); const { id } = await say(me.post('/api/projects', { name: 'Product post', about: 'x', from: 'draft' })), at = me.in(id), project = async () => (await say(me.get('/api/studio/world'))).projects.find((p: any) => p.id === id);
    await say(at.post('/api/architect/propose', { words: 'Turn a product note into a short post.' })); let p = await project(); assert.equal(p.draft.steps.length, 0, 'a proposal changes nothing'); const item = p.thread.at(-1);
    await say(at.post('/api/architect/decide', { run: item.run, what: 'apply', print: item.base })); p = await project(); assert.equal(p.draft.steps.length, 3); const kept = JSON.stringify(p.draft);
    await say(at.post('/api/architect/ask', { words: 'What does step 2 do?' })); assert.equal(JSON.stringify((await project()).draft), kept, 'Ask changes nothing');
    const runs = app.context.db.prepare('SELECT * FROM agent_runs').all(); assert.ok(runs.length >= 2); assert.doesNotMatch(JSON.stringify(runs), /stand-in|ตัวแทนในเครื่อง/);
    await role('owner'); await say(me.post(`${AT}/disconnect`, { provider: 'claude' })); await role('engineer'); assert.equal((await at.post('/api/architect/ask', { words: 'And now?' })).data.code, 'provider_not_connected'); assert.equal(JSON.stringify((await project()).draft), kept);
  } finally { await app.stop(); }
});
