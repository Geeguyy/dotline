// The versions of the app's own agents that a fresh install has, and what it says of them: which one is in use, which only waits, and that both were approved for tests only.
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { setInUse } from '../server/appAgents/sets.ts';
import { versionsOf } from '../server/appAgents/shelf.ts';
import { secretFile } from '../server/setup.ts';
import { startTestApp, type Client } from './helpers.ts';

let app: Awaited<ReturnType<typeof startTestApp>>, me: Client; const ok = (r: { status: number; data: any }) => { assert.equal(r.status, 200, JSON.stringify(r.data).slice(0, 300)); return r.data; };
before(async () => {
  app = await startTestApp({ latest: true, setup: true, samples: false }); me = app.anonymous(); const password = crypto.randomBytes(9).toString('hex');
  ok(await me.post('/api/setup', { secret: fs.readFileSync(secretFile(app.context.config), 'utf8').trim(), name: 'First Person', username: 'first.person', password, company: 'A Workspace' }));
  ok(await me.post('/api/login', { username: 'first.person', password })); ok(await me.post('/api/session/role', { role: 'owner' }));
});
after(async () => { await app.stop(); });

test('version 3 of the Architect is in use, version 2 came along and is not', () => {
  const { db } = app.context; assert.deepEqual(versionsOf(db, 'architect').map((v) => v.version), [1, 2, 3]); assert.deepEqual(setInUse(db).set, { agents: { architect: { version: 3 } } });
  const at = path.join(import.meta.dirname, '..', 'agents', 'architect', 'waits', 'orders.md'); assert.equal((db.prepare("SELECT orders FROM app_agent_versions WHERE agent = 'architect' AND version = 2").get() as { orders: string }).orders, fs.readFileSync(at, 'utf8'));
});
test('the pages are told that both were approved for tests only, and nothing says approved for release', async () => {
  const role = ok(await me.get('/api/owner/lab-link')).roles.find((r: any) => r.role === 'architect'), by = (v: number) => role.installed.find((x: any) => x.version === v);
  for (const v of [2, 3]) assert.deepEqual([by(v).testOnly, by(v).link.approval.scope], [true, 'test']); assert.deepEqual([by(3).inUse, by(2).inUse], [true, false]); assert.equal(by(1).link, null);
  assert.doesNotMatch(JSON.stringify(role), /"scope":"release"/);
});
test('version 2 cannot be put into use in an app that was not started as a test', async () => {
  ok(await me.put('/api/owner/agents-draft', { agent: 'architect', version: 2 })); const { draft } = ok(await me.get('/api/owner/agents'));
  const r = await me.post('/api/owner/agents-draft/use', { seen: draft.print, sure: true }); assert.notEqual(r.status, 200); assert.match(JSON.stringify(r.data), /DOTLINE_LAB_LINK_ENV=test/); assert.equal(setInUse(app.context.db).set.agents!.architect!.version, 3);
});
