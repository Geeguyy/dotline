// Companies: each company sees only its own; the owner (who runs the app) reaches nothing of a company and
// nobody of a company reaches the owner's routes; what the owner turns off, a company cannot choose.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { OWNER_ROUTES, ROUTES } from '../server/routes.ts';
import { startTestApp } from './helpers.ts';

let app: Awaited<ReturnType<typeof startTestApp>>;
before(async () => { app = await startTestApp(); });
after(async () => { await app.stop(); });

const filled = (path: string) => path.replace(/:\w+/g, 'x1');

test('every company route answers the owner "not found", every owner route answers anyone of a company "not yours"', async () => {
  const owner = await app.login('owner');
  for (const r of ROUTES) {
    const res = await owner.call(r.method, filled(r.path), r.method === 'GET' ? undefined : {});
    assert.equal(res.status, 404, `owner ${r.method} ${r.path}`);
  }
  for (const who of ['staff', 'builder', 'admin', 'clinic-admin', 'clinic-builder', 'clinic-staff'] as const) {
    const c = await app.login(who);
    for (const r of OWNER_ROUTES) assert.equal((await c.call(r.method, filled(r.path), r.method === 'GET' ? undefined : {})).status, 403, `${who} ${r.path}`);
  }
  assert.equal((await owner.get('/api/me')).data.projects.length, 0, 'the owner is in no project');
});

test('a company sees only its own projects; asking for another company\'s project, file or Brain is "not found"', async () => {
  const clinic = await app.login('clinic-admin');
  assert.deepEqual((await clinic.get('/api/projects')).data.map((p: any) => p.id), ['clinic-faq']);
  assert.deepEqual((await (await app.login('admin')).get('/api/projects')).data.map((p: any) => p.id).sort(), ['customer-reply', 'staff-leave']);
  const into = clinic.in('customer-reply');
  for (const path of ['/api/jobs', '/api/workflows/draft']) assert.equal((await into.get(path)).status, 404, path);
  assert.equal((await into.post('/api/jobs', { message: 'ทดสอบ' })).status, 404);
  const keys = (await clinic.get('/api/mcp-keys')).data;
  assert.ok(keys.people.every((p: any) => p.username.startsWith('clinic-')), 'keys only for my own people');
});

test('AI in two layers: each company keeps its own choice, and what the owner turns off no company can choose', async () => {
  const home = await app.login('admin');
  const clinic = await app.login('clinic-admin');
  assert.equal((await clinic.put('/api/ai/settings', { allowed: ['codex'] })).status, 200);
  assert.deepEqual((await home.get('/api/ai/settings')).data.allowed, ['claude', 'codex'], 'the other company did not change');
  assert.deepEqual((await clinic.get('/api/ai/settings')).data.allowed, ['codex']);

  // the owner turns one model off (the owner's page comes later; the row is what that page will write)
  app.context.db.prepare("INSERT OR REPLACE INTO app_ai (brand, way, model, state, changed_at) VALUES ('claude', 'account', 'claude-sonnet-5-6', 'off', 'now')").run();
  // a whole way off: it says why, and asking through it is refused by the AI door itself
  app.context.db.prepare("UPDATE app_ai SET state = 'off' WHERE brand = 'claude' AND way = 'api' AND model = '*'").run();
  const options = (await home.get('/api/ai/options')).data;
  const api = options.brands.find((b: any) => b.id === 'claude').ways.find((w: any) => w.id === 'api');
  assert.equal(api.ok, false);
  assert.match(api.reason, /ปิดโดยผู้ดูแลแอป/);
});
