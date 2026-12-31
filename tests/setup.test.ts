// A fresh install on the real server: nobody and nothing made up in it, setup with the one-time secret, sign in, the two roles, a change of password, sign out, and the limit on wrong tries. No AI is asked.
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { agentForRole } from '../server/appAgents/door.ts';
import { setAt, setInUse } from '../server/appAgents/sets.ts';
import { printOf } from '../server/appAgents/shelf.ts';
import { secretFile } from '../server/setup.ts';
import { clearTries, MOST } from '../server/tries.ts';
import { startTestApp, type Client } from './helpers.ts';

const word = () => crypto.randomBytes(9).toString('hex'), PASS = word(), NEXT = word(), WHO = 'first.person', FAKES = path.join(import.meta.dirname, 'fakes');
let app: Awaited<ReturnType<typeof startTestApp>>, me: Client, secret = '';
const count = (t: string): number => (app.context.db.prepare(`SELECT COUNT(*) AS n FROM ${t}`).get() as { n: number }).n;
const all = () => ['companies', 'users', 'operators', 'ai_operators', 'sessions'].map(count);
const page = async (p: string, cookie = '') => { const r = await fetch(app.url + p, { redirect: 'manual', headers: cookie ? { cookie } : {} }); await r.text(); return [r.status, r.headers.get('location')]; };
const good = () => ({ secret, name: 'First Person', username: WHO, password: PASS, company: 'Small Workshop' });
const PAGES = ['/', '/index.html', '/studio/', '/studio/index.html', '/platform-admin/', '/platform-admin/index.html', '/platform-admin/operator.html', '/platform-admin/connect.html', '/platform-admin/index%2ehtml'];
const APIS = ['/api/me', '/api/studio/world', '/api/owner/agents', '/api/owner/ai-connection', '/api/ai/runtime', '/api/owner/db/users'];
before(async () => { app = await startTestApp({ latest: true, setup: true, samples: false, aiOperator: 'test', realCallShare: 4, claudeBin: path.join(FAKES, 'claude.mjs'), codexBin: path.join(FAKES, 'codex.mjs') }); me = app.anonymous(); secret = fs.readFileSync(secretFile(app.context.config), 'utf8').trim(); });
after(() => app.stop());

test('before setup there is nobody, the secret is for its owner only, and every page leads to setup', async () => {
  assert.deepEqual(all(), [0, 0, 0, 0, 0]); assert.equal(fs.existsSync(path.join(app.context.config.localDir, 'accounts.txt')), false);
  assert.equal(fs.statSync(secretFile(app.context.config)).mode & 0o777, 0o600); assert.ok(secret.length >= 30);
  for (const p of [...PAGES, '/login']) assert.deepEqual(await page(p), [302, '/setup'], p);
  assert.deepEqual(await page('/setup'), [200, null]); assert.equal((await me.get('/api/setup')).data.open, true);
  for (const p of APIS) assert.equal((await me.get(p)).status, 401, p);
  assert.equal((await me.post('/api/login', { username: 'owner', password: 'owner' })).status, 401);
});
test('a wrong secret and a wrong field make nothing', async () => {
  const was = all();
  for (const x of ['', 'not-this-one', secret.slice(1)]) { const r = await me.post('/api/setup', { ...good(), secret: x }); assert.deepEqual([r.status, r.data.field], [403, 'secret']); }
  for (const [k, v] of [['name', 'x'], ['username', 'No Spaces'], ['password', 'short'], ['company', '']]) { const r = await me.post('/api/setup', { ...good(), [k]: v }); assert.deepEqual([r.status, r.data.field], [400, k]); }
  assert.deepEqual(all(), was);
  assert.equal((await me.call('POST', '/api/setup', good(), { origin: 'http://elsewhere.example' })).status, 403);
});
test('the first step asks whether the secret is right: it spends nothing and makes nothing, and wrong ones count for the one limit of setup', async () => {
  const { db } = app.context, was = all(), check = (x: unknown, head = {}) => me.call('POST', '/api/setup/check', { secret: x }, head); clearTries(db, 'setup');
  for (let i = 0; i < 3; i += 1) assert.deepEqual([(await check(` ${secret.toUpperCase()} `)).data, (await me.get('/api/setup')).data.open], [{ right: true }, true], 'it works again: a page that is loaded again begins anew');
  assert.equal(fs.readFileSync(secretFile(app.context.config), 'utf8').trim(), secret); assert.deepEqual(all(), was); assert.equal(me.cookie, '', 'the server keeps nothing of it for the browser');
  assert.equal((await check(secret, { origin: 'http://elsewhere.example' })).status, 403); assert.equal((await me.get('/api/setup/check')).status, 401, 'never with the secret in an address');
  for (const x of ['', 'not-this-one', null]) { const r = await check(x); assert.deepEqual([r.status, r.data.field, r.data.code], [403, 'secret', 'setup_secret']); }
  for (let i = 3; i < MOST; i += 1) assert.equal((await me.post('/api/setup', { ...good(), secret: 'wrong' })).status, 403);
  for (const r of [await check(secret), await me.post('/api/setup', good())]) assert.deepEqual([r.status, r.data.code], [429, 'too_many_tries'], 'the right one waits too, at both addresses');
  assert.deepEqual(all(), was); clearTries(db, 'setup');
});
test('setup makes one company, the two accounts and the operator; after it setup is shut, also with the used secret', async () => {
  const [a, b] = await Promise.all([me.post('/api/setup', good()), me.post('/api/setup', { ...good(), username: 'second.person' })]);
  assert.deepEqual([a.status, b.status].sort(), [200, 409]); assert.deepEqual(all(), [1, 2, 1, 1, 0]);
  assert.equal(fs.existsSync(secretFile(app.context.config)), false, 'the file is gone');
  const again = await me.post('/api/setup', { ...good(), username: 'third.person' }); assert.deepEqual([again.status, again.data.code], [409, 'setup_closed']);
  for (const x of [secret, 'wrong']) { const r = await me.post('/api/setup/check', { secret: x }); assert.deepEqual([r.status, r.data.code], [409, 'setup_closed'], 'after it nobody learns whether a secret was right'); }
  assert.equal((await me.get('/api/setup')).data.open, false); assert.deepEqual(await page('/setup'), [302, '/login']); assert.deepEqual(await page('/login'), [200, null]);
  assert.deepEqual(await page('/studio/'), [302, '/login?to=studio']);
  const raw = fs.readdirSync(app.context.config.dataDir).filter((f) => f.startsWith('dotline.db')).map((f) => fs.readFileSync(path.join(app.context.config.dataDir, f), 'latin1')).join(''); assert.ok(!raw.includes(PASS) && !raw.includes(secret));
});
test('a fresh install begins with the Architect that was tested for delivery: the very bytes of its folder, in use as set 2, and set 1 is one press back', () => {
  const { db } = app.context, at = path.join(import.meta.dirname, '..', 'agents', 'architect', 'ships'), a = JSON.parse(fs.readFileSync(path.join(at, 'agent.json'), 'utf8')), inUse = agentForRole(db, 'architect')!;
  assert.equal((db.prepare("SELECT orders FROM app_agent_versions WHERE agent = 'architect' AND version = ?").get(a.version) as { orders: string }).orders, fs.readFileSync(path.join(at, 'orders.md'), 'utf8'));
  assert.deepEqual([inUse.version, inUse.contract, inUse.model, inUse.effort], [a.version, 3, a.model, a.effort]); assert.equal(printOf(inUse), '674591', 'other words are another version');
  assert.deepEqual([setInUse(db).version, setInUse(db).set, setAt(db, 1)], [2, { agents: { architect: { version: a.version } } }, { agents: {} }]);
});
test('sign in, both roles with one session, an empty Engineering and AI Connection', async () => {
  const r = await me.post('/api/login', { username: WHO, password: PASS }); assert.deepEqual([r.status, r.data.role, r.data.operator], [200, 'owner', true]);
  assert.deepEqual(await page('/', me.cookie), [302, '/platform-admin/']); for (const p of ['/platform-admin/', '/studio/']) assert.deepEqual(await page(p, me.cookie), [200, null], p); for (const p of ['/index.html', '/app.js', '/preview']) assert.deepEqual(await page(p, me.cookie), [404, null], p);
  const ai = await me.get('/api/owner/ai-connection'); assert.equal(ai.status, 200); assert.equal(ai.data.operator.joined.company, 'Small Workshop');
  assert.equal((await me.post('/api/session/role', { role: 'engineer' })).status, 200); const w = await me.get('/api/studio/world'); assert.deepEqual([w.status, w.data.company.name, w.data.projects], [200, 'Small Workshop', []]);
  assert.equal((await me.get('/api/ai/runtime')).status, 200); assert.equal((await me.get('/api/owner/agents')).status, 403);
  assert.equal((await me.post('/api/projects', { name: 'First one', about: '', from: 'draft' })).status, 200); assert.equal((await me.get('/api/studio/world')).data.projects.length, 1);
  assert.deepEqual(await page('/', me.cookie), [302, '/studio/']);
});
test('the operator changes the password: this session goes on, the others and the old password end', async () => {
  const other = app.anonymous(); await other.post('/api/login', { username: WHO, password: PASS });
  for (const [body, status, field] of [[{ current: 'no', password: NEXT }, 403, 'current'], [{ current: PASS, password: 'short' }, 400, undefined], [{ current: PASS, password: PASS }, 400, 'password']] as const) { const r = await me.post('/api/me/password', body); assert.deepEqual([r.status, r.data.field], [status, field]); }
  assert.equal((await me.post('/api/me/password', { current: PASS, password: NEXT })).status, 200);
  assert.equal((await me.get('/api/me')).status, 200); assert.equal((await other.get('/api/me')).status, 401);
  assert.equal((await app.anonymous().post('/api/login', { username: WHO, password: PASS })).status, 401); assert.equal((await app.anonymous().post('/api/login', { username: WHO, password: NEXT })).status, 200);
});
test('after sign out every page and address refuses, also with the old cookie', async () => {
  const kept = me.cookie; assert.equal((await me.post('/api/logout')).status, 200);
  for (const cookie of ['', kept]) { for (const p of PAGES) { const [status, to] = await page(p, cookie); assert.equal(status, 302, p); assert.match(String(to), /^\/login/); } for (const p of APIS) { const c = app.anonymous(); c.cookie = cookie; assert.equal((await c.get(p)).status, 401, p); } }
});
test('five wrong tries for a name, and it waits, also with the right password; a name nobody has is answered the same', async () => {
  for (const username of [WHO, 'nobody.here']) {
    for (let i = 0; i < 5; i += 1) assert.equal((await app.anonymous().post('/api/login', { username, password: 'wrong' })).status, 401);
    const r = await app.anonymous().post('/api/login', { username: ` ${username.toUpperCase()}`, password: NEXT }); assert.deepEqual([r.status, r.data.code], [429, 'too_many_tries']); assert.match(r.data.error, /Wait \d minutes?/);
  }
});
