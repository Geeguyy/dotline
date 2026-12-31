// AI Connection (server/ai/connection.ts, server/ai/operator.ts): every state of a sign-in with the two pretend programs, one resolver for the owner and the engineer, one engineer and nobody else, no other provider in place of one that is missing. No AI is asked, no page of a provider is opened.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { connectionOf, REASONS } from '../server/ai/connection.ts';
import { startTestApp } from './helpers.ts';

const FAKES = path.join(import.meta.dirname, 'fakes'), AT = '/api/owner/ai-connection', SECRET = /zorblatt/i, start = (more = {}) => startTestApp({ latest: true, claudeBin: path.join(FAKES, 'claude.mjs'), codexBin: path.join(FAKES, 'codex.mjs'), claudeTokenFile: null, codexHome: null, aiOperator: 'test', realCallShare: 6, ...more });
type App = Awaited<ReturnType<typeof start>>;
let app: App, owner: Awaited<ReturnType<App['login']>>, engineer: typeof owner;
const ok = (r: { status: number; data: any }) => { assert.equal(r.status, 200, JSON.stringify(r.data).slice(0, 300)); assert.doesNotMatch(JSON.stringify(r.data), SECRET); return r.data; };
const page = async (who = owner) => ok(await who.get(AT)), of = (d: any, id: string) => d.providers.find((p: any) => p.id === id);
const post = (what: string, body: object = {}, who = owner) => who.post(`${AT}/${what}`, body);
const until = async (id: string, state: string) => { for (let i = 0; i < 100; i += 1) { const p = of(await page(), id); if (p.state === state) return p; await new Promise((r) => { setTimeout(r, 40); }); } throw new Error(`${id} never became ${state}: ${of(await page(), id).state}`); };
const dir = (id: string, a = app) => path.join(a.context.config.localDir, 'ai', id), finish = (id: string, how = 'ok') => fs.writeFileSync(path.join(dir(id), 'config', 'finish'), how);
const signIn = async (id: string, more = {}) => { ok(await post('connect', { provider: id, ...more })); finish(id); return until(id, 'connected'); };
const made = () => { try { return JSON.parse(fs.readFileSync(path.join(app.context.config.dataDir, 'real-calls.json'), 'utf8')).calls.length; } catch { return 0; } };
const argsOf = (id: string): string[][] => fs.readFileSync(id === 'claude' ? path.join(dir(id), 'home', 'calls.jsonl') : path.join(dir(id), 'config', 'calls.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
const code = async (who = owner) => ok(await post('code', {}, who)).code;
before(async () => { app = await start(); owner = await app.login('owner'); engineer = await app.login('builder'); });
after(() => app.stop());

test('a clean install: nothing is there, nothing is connected, and both cards say so', async () => {
  const first = await page(); assert.ok(first.providers.every((p: any) => ['checking', 'signed_out'].includes(p.state)));
  for (const id of ['claude', 'codex']) { const p = await until(id, 'signed_out'); assert.deepEqual([p.installed, p.bound, p.verified, p.test, p.ready.code], [true, false, null, null, 'provider_not_connected']); }
  assert.equal(fs.existsSync(path.join(app.context.config.localDir, 'ai')), false, 'no folder before Connect'); assert.equal((await page()).operator.joined, null);
  const h = ok(await owner.get('/api/owner/runtime-health')).ai; assert.deepEqual([h.why, h.providers], ['none', []]);
  for (const who of ['admin', 'builder', 'staff'] as const) assert.equal((await (await app.login(who)).get(AT)).status, 403); assert.equal((await app.anonymous().get(AT)).status, 401);
});
test('Connect: one sign-in by the program, in a folder of the app that only this person reads; cancelled, failed, then done', async () => {
  const d = ok(await post('connect', { provider: 'claude' })); assert.equal(of(d, 'claude').state, 'signing_in');
  assert.equal((await post('connect', { provider: 'claude' })).status, 409, 'not a second one'); assert.equal((await post('disconnect', { provider: 'claude' })).status, 409);
  for (const x of ['', 'home', 'config']) assert.equal(fs.statSync(path.join(dir('claude'), x)).mode & 0o777, 0o700);
  // Claude Code keeps its sign-in in the Keychain of the Mac, which is looked for in the home: an empty home has none, and the sign-in fails
  assert.equal(fs.readFileSync(path.join(dir('claude'), 'home', 'home-was'), 'utf8'), os.homedir());
  const pidFile = path.join(dir('claude'), 'config', 'login-pid'); while (!fs.existsSync(pidFile)) await new Promise((r) => { setTimeout(r, 20); });
  const pid = Number(fs.readFileSync(pidFile, 'utf8')); process.kill(pid, 0); const off = of(ok(await post('cancel', { provider: 'claude' })), 'claude'); assert.deepEqual([off.state, off.ended], ['signed_out', 'login_cancelled']); assert.throws(() => process.kill(pid, 0), 'the program this app started is gone');
  ok(await post('connect', { provider: 'claude' })); finish('claude', 'no'); assert.equal((await until('claude', 'signed_out')).ended, 'login_failed');
  const p = await signIn('claude'); assert.deepEqual([p.bound, p.ended, p.verified, p.ready.code], [true, null, null, null]); assert.ok(p.boundAt && p.checkedAt);
  assert.deepEqual(argsOf('claude').filter((a) => a[1] === 'login'), Array(3).fill(['auth', 'login', '--claudeai'])); assert.equal(made(), 0);
});
test('a sign-in nobody finishes is closed after ten minutes', async (t) => {
  const late = await start(); const me = await late.login('owner');
  try {
    t.mock.timers.enable({ apis: ['setTimeout'] }); const c = connectionOf(late.context); let done = false; const p = c.connect('codex', 1, false).then(() => { done = true; });
    while (!done) await new Promise((r) => { setImmediate(r); }); await p; assert.equal(c.stateOf('codex'), 'signing_in'); t.mock.timers.tick(10 * 60_000 + 1); t.mock.timers.reset();
    for (let i = 0; i < 100 && c.stateOf('codex') !== 'signed_out'; i += 1) await new Promise((r) => { setTimeout(r, 40); });
    assert.equal(of(ok(await me.get(AT)), 'codex').ended, 'login_timeout');
  } finally { await late.stop(); }
});
test('connected is not verified: Test AI is one counted call of the model that was named, and a page or a refresh is none', async () => {
  let p = of(await page(), 'claude'); assert.equal(p.verified, null); assert.ok(p.models.some((m: any) => m.inSet)); const model = p.test.model;
  ok(await post('refresh')); await page(); ok(await owner.get('/api/owner/runtime-health')); assert.equal(made(), 0);
  let ai = ok(await owner.get('/api/owner/runtime-health')).ai; assert.deepEqual([ai.state, ai.why, ai.providers.map((x: any) => [x.id, x.state, x.verifiedAt])], ['unknown', 'never', [['claude', 'connected', null]]]);
  assert.equal((await post('test', { provider: 'claude', model: 'claude-haiku-0' })).status, 409); assert.equal((await post('test', { provider: 'codex', model })).status, 409); assert.equal(made(), 0);
  fs.writeFileSync(path.join(dir('claude'), 'home', 'answer.json'), '{"word":"ready"}');
  const d = ok(await post('test', { provider: 'claude', model })); assert.equal(d.answered, true); p = of(d, 'claude'); assert.equal(p.verified.model, model); assert.equal(made(), 1); assert.deepEqual([p.calls.left, of(d, 'codex').calls.left], [5, 6]);
  const asked = argsOf('claude').filter((a) => a[0] === '-p'); assert.equal(asked.length, 1); assert.equal(asked[0][asked[0].indexOf('--model') + 1], model);
  ai = ok(await owner.get('/api/owner/runtime-health')).ai; assert.deepEqual([ai.state, ai.providers[0].verifiedAt], ['healthy', p.verified.at]);
  // each provider closes at its own number
  const { config } = app.context, code = async (id: string) => { const x = of(await page(), id); return [x.calls.left, x.calls.code]; };
  config.realCallShares = { claude: 1 }; assert.deepEqual([await code('claude'), await code('codex')], [[0, 'calls_used'], [6, null]]); const no = await post('test', { provider: 'claude', model }); assert.deepEqual([no.status, no.data.code], [409, 'calls_used']); assert.equal(ok(await owner.get('/api/owner/runtime-health')).ai.why, 'calls');
  config.realCallShares = { codex: 0 }; assert.deepEqual([await code('claude'), await code('codex')], [[5, null], [0, 'calls_used']]); assert.equal(ok(await owner.get('/api/owner/runtime-health')).ai.state, 'healthy'); config.realCallShares = {}; assert.equal(made(), 1);
});
test('a refused answer counts, is said as a kind, and nothing of the program comes out', async () => {
  const flag = path.join(dir('claude'), 'home', 'refuse'), { model } = of(await page(), 'claude').test; fs.writeFileSync(flag, '');
  const d = ok(await post('test', { provider: 'claude', model })), p = of(d, 'claude'); assert.deepEqual([d.answered, p.failed.kind, p.ready.code, p.state], [false, 'signin', 'signin_refused', 'connected']); assert.equal(made(), 2);
  assert.equal(ok(await owner.get('/api/owner/runtime-health')).ai.why, 'signin'); fs.rmSync(flag);
  // another model of the list can be chosen for the test; what the agents use stays
  const list = await page(), other = of(list, 'claude').models.find((m: any) => m.canTest && m.id !== model).id, again = ok(await post('test', { provider: 'claude', model: other }));
  assert.deepEqual([of(again, 'claude').failed, of(again, 'claude').verified.model], [null, other]); assert.deepEqual(again.positions.map((p: any) => p.model), list.positions.map((p: any) => p.model)); assert.equal(made(), 3);
});
test('the sign-in ends by itself; the status cannot be read; a way that is paid by use is not used', async () => {
  const file = (n: string) => path.join(dir('claude'), 'config', n), was = fs.readFileSync(file('signed-in')); fs.rmSync(file('signed-in'));
  const p = of(ok(await post('refresh')), 'claude'); assert.deepEqual([p.state, p.ready.code], ['ended', 'signin_ended']); assert.deepEqual(ok(await owner.get('/api/owner/runtime-health')).ai.providers, []);
  fs.writeFileSync(file('broken'), ''); assert.equal(of(ok(await post('refresh')), 'claude').state, 'check_failed'); fs.rmSync(file('broken'));
  fs.writeFileSync(file('signed-in'), 'api'); assert.deepEqual([of(ok(await post('refresh')), 'claude').state, of(await page(), 'claude').ready.code], ['other_method', 'provider_unsupported']);
  fs.writeFileSync(file('signed-in'), was); assert.equal(of(ok(await post('refresh')), 'claude').state, 'connected');
});

test('the folder is there and the place of the sign-in in it is gone: signed out, and nothing is asked of the program; every card has a way on', async () => {
  const late = await start(); const me = await late.login('owner'), at = (await import('../server/ai/connection.ts')).connectionOf(late.context), root = path.join(late.context.config.aiDir ?? path.join(late.context.config.localDir, 'ai'), 'codex');
  try {
    for (const there of [['home'], ['config'], []]) {
      fs.rmSync(root, { recursive: true, force: true }); fs.mkdirSync(root, { recursive: true }); for (const x of there) fs.mkdirSync(path.join(root, x));
      assert.equal(of(ok(await me.post(`${AT}/refresh`, {})), 'codex').state, 'signed_out', JSON.stringify(there)); assert.equal(at.stateOf('codex'), 'signed_out'); assert.deepEqual(fs.readdirSync(root).sort(), [...there].sort(), 'a look makes nothing');
    }
  } finally { await late.stop(); }
  const { waysOn } = await import('../web/platform-admin/model.js');
  assert.deepEqual(waysOn('check_failed', false), ['connect']); assert.deepEqual(waysOn('check_failed', true), ['reconnect', 'disconnect']);
  for (const s of ['connected', 'by_hand', 'signed_out', 'disconnected', 'ended', 'other_method', 'signing_in', 'check_failed']) for (const b of [true, false]) assert.ok(waysOn(s, b).length, s);
});

// ---------- the one operator ----------
const RUN = '/api/ai/runtime', refused = async (r: Promise<{ status: number; data: any }>, code: string, status = 403) => { const x = await r; assert.deepEqual([x.status, x.data.code], [status, code]); assert.equal(x.data.error, REASONS[code as keyof typeof REASONS]); };
test('the code: one use, five minutes, an engineer only; then the engineer reads what the owner reads', async () => {
  await refused(engineer.get(RUN), 'not_operator'); const wrong = await app.login('builder2'); await refused(wrong.post('/api/ai/operator', { code: 'AAAA-AAAA' }), 'code_wrong');
  const old = await code(); app.context.db.prepare('UPDATE ai_operator_codes SET until = ?').run(new Date(Date.now() - 1000).toISOString()); await refused(engineer.post('/api/ai/operator', { code: old }), 'code_old');
  const replaced = await code(), now = await code(); await refused(engineer.post('/api/ai/operator', { code: replaced }), 'code_old');
  for (const who of ['admin', 'staff'] as const) { const r = await (await app.login(who)).post('/api/ai/operator', { code: now }); assert.equal(r.status, 403); }
  assert.doesNotMatch(JSON.stringify(app.context.db.prepare('SELECT * FROM ai_operator_codes').all()), new RegExp(now.replace('-', '-?')), 'only its hash is kept');
  const mine = ok(await engineer.post('/api/ai/operator', { code: now.toLowerCase() })), his = await page(); assert.deepEqual(mine.positions, his.positions); assert.equal(mine.set, his.set);
  assert.ok(mine.positions.find((p: any) => p.position === 'architect').ready); assert.equal(mine.positions.find((p: any) => p.position === 'judge').code, 'model_open');
  await refused(wrong.post('/api/ai/operator', { code: now }), 'code_old'); assert.equal((await post('code')).status, 409, 'one at a time');
  assert.equal(his.operator.joined.username, 'builder');
});
test('everybody else is refused, and so is a choice of model', async () => {
  for (const who of ['builder2', 'clinic-builder'] as const) await refused((await app.login(who)).get(RUN), 'not_operator');
  for (const who of ['staff', 'clinic-staff'] as const) assert.equal((await (await app.login(who)).get(RUN)).status, 403); assert.equal((await app.anonymous().get(RUN)).status, 401); assert.equal((await owner.get(RUN)).status, 404);
  assert.equal(ok(await engineer.post(`${RUN}/check`, { position: 'architect' })).provider, 'claude'); await refused(engineer.post(`${RUN}/check`, { position: 'nobody' }), 'position_unknown', 404);
  for (const k of ['model', 'provider', 'route', 'effort']) await refused(engineer.post(`${RUN}/check`, { position: 'architect', [k]: 'x' }), 'choice_not_allowed', 400);
});
test('a question of the engineer goes out by the owner’s sign-in, counted; a job, another engineer and a made-up key do not', async () => {
  const before = made(), n = argsOf('claude').filter((a) => a[0] === '-p').length; (engineer as any).project = 'staff-leave';
  const r = await engineer.post('/api/architect/draft', { brief: 'A person pastes a headline. The app says whether it has at most 60 characters.' }); assert.doesNotMatch(JSON.stringify(r.data), SECRET);
  const asked = argsOf('claude').filter((a) => a[0] === '-p').slice(n); assert.ok(asked.length >= 1, JSON.stringify(r.data).slice(0, 300)); assert.ok(made() > before && made() <= 6); const want = ok(await engineer.get(RUN)).positions.find((p: any) => p.position === 'architect').model; assert.ok(asked.every((a) => a[a.indexOf('--model') + 1] === want));
  const { inCompany } = await import('../server/companyScope.ts'), question = { purpose: 'bare' as const, system: 's', prompt: 'p', schema: {}, model: want, effort: 'low', recordKey: '', route: { brand: 'claude' as const, way: 'account' as const } }, used = made();
  await assert.rejects(inCompany('home', () => app.context.llm.ask(question)), /เจ้าของแอป/, 'the queue has the plain door'); await assert.rejects(inCompany('home', () => app.context.llm.ask({ ...question, operator: {} })), /เจ้าของแอป/); assert.equal(made(), used);
  const { withOperatorAi } = await import('../server/ai/operator.ts'), id = (u: string) => app.context.db.prepare('SELECT * FROM users WHERE username = ?').get(u) as any;
  const user = (u: string, more = {}) => ({ id: id(u).id, username: u, displayName: u, role: id(u).role, companyId: id(u).company_id, ...more }), llm = app.context.llm, at = '/api/architect/draft';
  assert.notEqual(withOperatorAi(app.context, llm, user('builder'), at), llm);
  const mine = withOperatorAi(app.context, llm, user('builder'), at), agent = { id: 'architect', version: 1 };
  await assert.rejects(inCompany('home', () => mine.ask({ ...question, agent, model: 'claude-opus-5-6', effort: 'medium' })), /cannot name them/); await assert.rejects(inCompany('home', () => mine.ask({ ...question, agent: { id: 'architect', version: 9 } })), /not in the active set/); await assert.rejects(inCompany('home', () => mine.ask(question)), /not in the active set/); assert.equal(made(), used);
});
test('a model of a provider that is not connected, or that nobody offers, is refused: the other one is not used', async () => {
  const { db } = app.context, me = (db.prepare("SELECT id FROM users WHERE role = 'owner'").get() as any).id, t = new Date().toISOString(), put = (v: number, model: string, effort = 'medium') => {
    db.prepare("INSERT INTO app_agent_versions (agent, version, contract, model, effort, limits, orders, changed, evidence, made, source, taken_by, taken_at) SELECT 'propose', ?, 1, ?, ?, '{}', ?, '', 'null', 'hand', '', ?, ?").run(v, model, effort, '## part: main\nx\n', me, t);
    db.prepare('INSERT INTO app_agent_sets (version, what, made_by, made_at) VALUES (?, ?, ?, ?)').run(v, JSON.stringify({ agents: { propose: { version: v } } }), me, t); db.prepare("INSERT INTO app_agent_set_uses (version, back, moved, by_user, at) VALUES (?, 0, '[]', ?, ?)").run(v, me, t);
  };
  const at = async () => { const one = ok(await engineer.post(`${RUN}/check`, { position: 'propose' })); assert.deepEqual((await page()).positions.find((p: any) => p.position === 'propose'), one); return one; }, used = made();
  put(2, 'gpt-test-big'); let p = await at(); assert.deepEqual([p.set, p.version, p.provider, p.model, p.ready, p.code], [2, 2, null, 'gpt-test-big', false, 'models_unread']); assert.ok(ok(await engineer.post(`${RUN}/check`, { position: 'architect' })).ready || used >= 6);
  await signIn('codex'); p = await at(); assert.equal(p.code, used >= 6 ? 'calls_used' : null); assert.deepEqual(ok(await owner.get('/api/owner/runtime-health')).ai.providers.map((x: any) => x.id), ['claude', 'codex']);
  put(3, 'model-of-nobody'); assert.deepEqual([(await at()).code, (await at()).provider], ['model_not_offered', null]); put(4, 'gpt-test-big', 'xhigh'); assert.equal((await at()).code, 'effort_not_offered');
  ok(await post('disconnect', { provider: 'codex' })); put(5, 'gpt-test-big'); assert.equal((await at()).code, 'provider_not_connected'); assert.equal(made(), used);
});
test('Disconnect signs nobody out, and Connect takes the kept sign-in back without a page', async () => {
  const list = () => (fs.readdirSync(dir('claude'), { recursive: true }) as string[]).filter((f) => !f.endsWith('calls.jsonl')).sort().map((f) => `${f} ${fs.statSync(path.join(dir('claude'), f)).isFile() ? fs.statSync(path.join(dir('claude'), f)).size : 'dir'}`), was = list(), logins = () => argsOf('claude').filter((a) => a[1] === 'login').length, n = logins();
  const p = of(ok(await post('disconnect', { provider: 'claude' })), 'claude'); assert.deepEqual([p.state, p.bound, p.verified], ['disconnected', false, null]); assert.deepEqual(list(), was); assert.equal(ok(await owner.get('/api/owner/runtime-health')).ai.why, 'none');
  const back = of(ok(await post('connect', { provider: 'claude' })), 'claude'); assert.deepEqual([back.state, back.verified], ['connected', null]); assert.equal(logins(), n);
  ok(await post('connect', { provider: 'claude', again: true })); finish('claude'); await until('claude', 'connected'); assert.equal(logins(), n + 1, 'Reconnect signs in anew');
  const code = ['server/ai/connection.ts', 'server/ai/operator.ts', 'server/routes/ai-connection.ts', 'server/ai/claudeAccount.ts', 'server/ai/codexAccount.ts'].map((f) => fs.readFileSync(path.join(import.meta.dirname, '..', f), 'utf8')).join('\n'); assert.doesNotMatch(code, /['"`]logout['"`]/);
});
test('the join ends: refused at the next request, also when an account is closed', async () => {
  const { db } = app.context; ok(await engineer.get(RUN)); db.prepare("UPDATE users SET active = 0 WHERE role = 'owner'").run(); await refused(engineer.get(RUN), 'operator_ended'); db.prepare("UPDATE users SET active = 1 WHERE role = 'owner'").run(); ok(await engineer.get(RUN));
  ok(await post('end')); await refused(engineer.get(RUN), 'operator_ended'); assert.equal((await post('end')).status, 409);
});
test('the company of the joined engineer can still be deleted, and the join is over', async () => {
  const who = await app.login('clinic-builder'), c = await code(); await refused(who.post('/api/ai/operator', { code: 'NOPE' }), 'code_wrong'); ok(await who.post('/api/ai/operator', { code: c })); const { name, id } = ok(await owner.get('/api/owner/companies')).companies.find((x: any) => x.id === 'clinic');
  ok(await owner.post(`/api/owner/companies/${id}/delete`, { name })); const j = (await page()).operator.joined; assert.equal(j.works, false); ok(await post('end')); assert.equal((await page()).operator.joined, null);
});
test('five wrong codes, and the right one has to wait', async () => { const c = await code(), who = await app.login('repair-builder'); for (let i = 0; i < 5; i += 1) await refused(who.post('/api/ai/operator', { code: `WRONG${i}` }), 'code_wrong'); await refused(who.post('/api/ai/operator', { code: c }), 'code_tries', 429); });
test('nothing a program said is in the database, the log of the app or its answers', () => {
  const { db, config } = app.context; for (const t of ['ai_connections', 'ai_events', 'ai_operators', 'ai_operator_codes']) assert.doesNotMatch(JSON.stringify(db.prepare(`SELECT * FROM ${t}`).all()), SECRET);
  for (const f of (fs.readdirSync(config.dataDir, { recursive: true }) as string[]).filter((x) => /log/.test(x) && !x.startsWith('local'))) { const at = path.join(config.dataDir, f); if (fs.statSync(at).isFile()) assert.doesNotMatch(fs.readFileSync(at, 'utf8'), SECRET); }
});

test('after a start of the app: checking, then what the program says now', async () => {
  const one = await start({}), me = await one.login('owner'), AI = path.join(one.context.config.localDir, 'ai', 'claude', 'config');
  fs.mkdirSync(AI, { recursive: true }); fs.writeFileSync(path.join(AI, 'signed-in'), 'subscription'); ok(await me.post(`${AT}/connect`, { provider: 'claude' })); assert.equal(of(ok(await me.get(AT)), 'claude').state, 'connected'); const { dataDir, localDir, projectsDir } = one.context.config; await one.stop();
  fs.rmSync(path.join(AI, 'signed-in')); const { startApp } = await import('../server/app.ts'), two = await startApp({ ...one.context.config, port: 0, dataDir, localDir, projectsDir });
  try { const c = connectionOf(two.context); assert.equal(c.stateOf('claude'), 'checking'); assert.equal(c.record('claude').checkedAt, null); await c.check('claude'); assert.equal(c.stateOf('claude'), 'ended'); } finally { await two.context.queue.idle(); await new Promise((r) => { two.server.close(r); }); two.context.db.close(); }
});
test('without the start for a test: Unsupported, no sign-in, no code, no engineer; a program that is not there is said', async () => {
  const plain = await start({ aiOperator: null, codexBin: '/nowhere/codex' }), me = await plain.login('owner');
  try {
    const d = ok(await me.get(AT)); assert.deepEqual(d.providers.map((p: any) => [p.state, p.ready.code]), [['unsupported', 'provider_unsupported'], ['unsupported', 'provider_unsupported']]); for (const provider of ['claude', 'codex']) assert.equal((await me.post(`${AT}/connect`, { provider })).status, 409);
    assert.equal(fs.existsSync(path.join(plain.context.config.localDir, 'ai')), false); assert.equal((await me.post(`${AT}/code`)).data.code, 'operator_off'); const e = await plain.login('builder'); await refused(e.get(RUN), 'operator_off'); await refused(e.post('/api/ai/operator', { code: 'x' }), 'operator_off');
  } finally { await plain.stop(); }
  const gone = await start({ codexBin: '/nowhere/codex' }), he = await gone.login('owner'); try { ok(await he.post(`${AT}/refresh`)); assert.equal(of(ok(await he.get(AT)), 'codex').state, 'not_installed'); assert.equal((await he.post(`${AT}/connect`, { provider: 'codex' })).status, 409); } finally { await gone.stop(); }
});
test('set by hand on the machine: it works as before, is named so, is not opened, and cannot be connected or let go here', async () => {
  const token = path.join(app.temp, 'token'); fs.writeFileSync(token, 'zorblatt', { mode: 0o000 }); const hand = await start({ aiOperator: null, claudeTokenFile: token }), me = await hand.login('owner');
  try { const p = of(ok(await me.post(`${AT}/refresh`)), 'claude'); assert.deepEqual([p.state, p.hand, p.ready.is], ['by_hand', true, true]); for (const x of ['connect', 'disconnect']) assert.equal((await me.post(`${AT}/${x}`, { provider: 'claude' })).status, 409); assert.equal(ok(await me.get('/api/owner/runtime-health')).ai.providers[0].state, 'by_hand'); } finally { await hand.stop(); }
});
test('DOTLINE_AI_DIR: a copy joins the sign-in another copy keeps, writes nothing there, and never begins or ends one', async () => {
  const there = fs.mkdtempSync(path.join(os.tmpdir(), 'touchstone-ai-')), fakes = path.join(import.meta.dirname, 'fakes'), at = path.join(there, 'claude', 'config');
  fs.mkdirSync(at, { recursive: true }); fs.mkdirSync(path.join(there, 'claude', 'home'));
  const copy = await startTestApp({ latest: true, claudeBin: path.join(fakes, 'claude.mjs'), codexBin: path.join(fakes, 'codex.mjs'), claudeTokenFile: null, codexHome: null, aiOperator: 'test', realCallShare: 2, aiDir: there });
  try {
    const o = await copy.login('owner'), AT = '/api/owner/ai-connection', claude = async () => (await o.get(AT)).data.providers.find((p: any) => p.id === 'claude'), wait = async (state: string) => { for (let i = 0; i < 100 && (await claude()).state !== state; i += 1) await new Promise((r) => { setTimeout(r, 40); }); assert.equal((await claude()).state, state); };
    await wait('signed_out'); const no = await o.post(`${AT}/connect`, { provider: 'claude' }); assert.equal(no.status, 409); assert.match(no.data.error, /another copy/); assert.equal(fs.existsSync(path.join(at, 'login-pid')), false, 'no sign-in was begun');
    fs.writeFileSync(path.join(at, 'signed-in'), 'subscription'); await o.post(`${AT}/refresh`, {}); await wait('disconnected');
    assert.equal((await o.post(`${AT}/connect`, { provider: 'claude' })).status, 200); await wait('connected');
    assert.equal((await o.post(`${AT}/connect`, { provider: 'claude', again: true })).status, 409); assert.equal(fs.existsSync(path.join(at, 'login-pid')), false);
    assert.equal((await o.post(`${AT}/disconnect`, { provider: 'claude' })).status, 200); assert.ok(fs.existsSync(path.join(at, 'signed-in')), 'letting go signs nobody out');
    assert.equal(fs.existsSync(path.join(copy.context.config.localDir, 'ai')), false);
  } finally { await copy.stop(); }
});
