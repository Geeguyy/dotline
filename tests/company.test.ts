// The projects page and the admin's database page: each person sees only their projects; only an admin sees SQL,
// and never a password hash, a session token, a key or a column nobody listed.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { settle, startTestApp } from './helpers.ts';
import { TABLES } from '../server/dbView.ts';

let app: Awaited<ReturnType<typeof startTestApp>>;
before(async () => { app = await startTestApp(); });
after(async () => { await app.stop(); });

test('the projects page: an admin sees every project, an engineer only the ones they are in, each with their role', async () => {
  const ids = async (who: 'admin' | 'builder' | 'builder2' | 'staff') => (await (await app.login(who)).get('/api/projects')).data.map((p: any) => `${p.id}:${p.role}`).sort();
  assert.deepEqual(await ids('admin'), ['customer-reply:admin', 'staff-leave:admin']);
  assert.deepEqual(await ids('builder2'), ['staff-leave:builder']);
  assert.deepEqual(await ids('builder'), ['customer-reply:builder', 'staff-leave:builder']);
  assert.deepEqual(await ids('staff'), ['customer-reply:user']);
  const card = (await (await app.login('builder')).get('/api/projects')).data.find((p: any) => p.id === 'customer-reply');
  assert.equal(card.live, 'v2');
  assert.equal(typeof card.waiting, 'number');
  assert.ok(card.owner);
});

test('the database page is the owner\'s only; anyone of a company asking for it directly is refused', async () => {
  for (const who of ['staff', 'builder', 'builder2', 'admin', 'clinic-admin'] as const) {
    const c = await app.login(who);
    assert.equal((await c.get('/api/owner/db/users')).status, 403, who);
    assert.equal((await c.get('/api/db')).status, 404, `${who}: the old address is gone`);
  }
});

test('no secret and no work leaves: no hash, token or key column, no message, draft or name, not even a column added later', async () => {
  await (await app.login('staff')).post('/api/jobs', { message: 'ของแตก โทร 081-234-5678 ด่วนค่ะ' });
  await settle(app);
  const owner = await app.login('owner');
  app.context.db.exec("ALTER TABLE users ADD COLUMN later_secret TEXT DEFAULT 'do-not-show'");
  for (const t of TABLES) {
    const r = await owner.get(`/api/owner/db/${t.name}`);
    assert.equal(r.status, 200, t.name);
    for (const column of r.data.columns) assert.doesNotMatch(column, /hash|(?<!max_)token(?!s_)|fingerprint|hint|secret|password|^message$|^draft$|^reason$|^answer$|^question$|display_name|username/, `${t.name}.${column}`);
    const text = JSON.stringify(r.data.rows);
    assert.ok(!text.includes('do-not-show'), t.name);
    assert.ok(!text.includes('ของแตก'), `${t.name} shows a customer's words`);
    assert.ok(!text.includes(owner.cookie.split('=')[1]), `${t.name} has the session token`);
  }
  for (const bad of ['sqlite_master', 'users%3B%20DROP%20TABLE%20users', 'nothing']) assert.equal((await owner.get(`/api/owner/db/${bad}`)).status, 404, bad);
});
