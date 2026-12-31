// The admin looks after the company's people and workflow builders. Only an admin of the same company;
// user and builder are refused every /api/admin/ route; every change is in the log.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { ROUTES } from '../server/routes.ts';
import { Client, startTestApp } from './helpers.ts';

let app: Awaited<ReturnType<typeof startTestApp>>;
before(async () => { app = await startTestApp(); });
after(async () => { await app.stop(); });

const idOf = async (admin: Client, username: string) => (await admin.get('/api/admin/people')).data.find((p: any) => p.username === username).id;
const loginWith = async (username: string, password: string) => { const c = app.anonymous(); return { c, r: await c.post('/api/login', { username, password }) }; };

test('a user and a builder are refused every /api/admin/ route; another company\'s person is "not found"', async () => {
  const admins = ROUTES.filter((r) => r.path.startsWith('/api/admin/') && !r.latestOnly); // those of the latest app alone: m0Walls.test.ts
  assert.ok(admins.length >= 9);
  for (const who of ['staff', 'builder', 'clinic-staff', 'clinic-builder'] as const) {
    const c = await app.login(who);
    for (const r of admins) assert.equal((await c.call(r.method, r.path.replace(/:\w+/g, '1'), r.method === 'GET' ? undefined : {})).status, 403, `${who} ${r.method} ${r.path}`);
  }
  const clinic = await app.login('clinic-admin');
  const homeStaff = await idOf(await app.login('admin'), 'staff');
  assert.equal((await clinic.post(`/api/admin/people/${homeStaff}/close`)).status, 404);
  assert.ok((await clinic.get('/api/admin/people')).data.every((p: any) => p.username.startsWith('clinic-')));
});

test('add a person: the temporary password is shown once, works once within 24 hours, and nothing else works until they set their own', async () => {
  const admin = await app.login('admin');
  const made = await admin.post('/api/admin/people', { username: 'new-staff', displayName: 'พนักงานใหม่', role: 'user' });
  assert.equal(made.status, 200, JSON.stringify(made.data));
  assert.ok(!JSON.stringify((await admin.get('/api/admin/people')).data).includes(made.data.tempPassword), 'never shown again');
  assert.equal((await admin.post('/api/admin/projects/customer-reply/members', { userId: made.data.person.id, role: 'user' })).status, 200);
  const first = await loginWith('new-staff', made.data.tempPassword);
  assert.equal(first.r.status, 200);
  assert.equal(first.r.data.mustChangePassword, true);
  assert.equal((await first.c.get('/api/jobs')).status, 403, 'nothing else until a password of their own');
  assert.equal((await loginWith('new-staff', made.data.tempPassword)).r.status, 401, 'the temporary password works once');
  assert.equal((await first.c.post('/api/me/password', { password: 'short' })).status, 400);
  assert.equal((await first.c.post('/api/me/password', { password: 'my-own-password-1' })).status, 200);
  assert.equal((await first.c.get('/api/jobs')).status, 200);
  assert.equal((await loginWith('new-staff', 'my-own-password-1')).r.status, 200);
  // a temporary password past its 24 hours does not work
  const again = await admin.post(`/api/admin/people/${made.data.person.id}/temp-password`);
  app.context.db.prepare("UPDATE users SET temp_until = '2000-01-01T00:00:00.000Z' WHERE username = 'new-staff'").run();
  assert.equal((await loginWith('new-staff', again.data.tempPassword)).r.status, 401);
  assert.equal((await admin.post('/api/admin/people', { username: 'new-staff', displayName: 'ซ้ำ', role: 'user' })).status, 409);
  assert.equal((await admin.post('/api/admin/people', { username: '../x', displayName: 'x', role: 'user' })).status, 400);
  assert.equal((await admin.post('/api/admin/people', { username: 'boss', displayName: 'x', role: 'owner' })).status, 400, 'no one is made owner here');
});

test('closing an account stops it at the very next request; the last admin and a project owner cannot be closed', async () => {
  const admin = await app.login('admin');
  const staff = await app.login('staff');
  assert.equal((await staff.get('/api/jobs')).status, 200);
  assert.equal((await admin.post(`/api/admin/people/${await idOf(admin, 'staff')}/close`)).status, 200);
  assert.equal((await staff.get('/api/jobs')).status, 401, 'the session in hand stops at once');
  const self = await admin.post(`/api/admin/people/${await idOf(admin, 'admin')}/close`);
  assert.equal(self.status, 409);
  const clinic = await app.login('clinic-admin');
  const last = await clinic.post(`/api/admin/people/${await idOf(clinic, 'clinic-admin')}/role`, { role: 'user' });
  assert.equal(last.status, 409);
  assert.match(last.data.error, /ผู้ดูแลอย่างน้อย 1 คน/);
  const owner = await admin.post(`/api/admin/people/${await idOf(admin, 'builder')}/close`);
  assert.equal(owner.status, 409);
  assert.match(owner.data.error, /เจ้าของโปรเจกต์/);
});

test('taking a project back from its owner needs a new owner; all of it in the log', async () => {
  const admin = await app.login('admin'), id = await idOf(admin, 'builder'), builder2 = await idOf(admin, 'builder2');
  const owner = () => (app.context.db.prepare("SELECT owner_id FROM projects WHERE id = 'customer-reply'").get() as { owner_id: number }).owner_id;
  assert.equal(owner(), id);
  const noNew = await admin.post(`/api/admin/projects/customer-reply/members/${id}/remove`, {});
  assert.equal(noNew.status, 409);
  assert.match(noNew.data.error, /เลือกเจ้าของใหม่ก่อน/);
  assert.equal((await admin.post(`/api/admin/projects/customer-reply/members/${id}/remove`, { newOwner: builder2 })).status, 200);
  assert.equal(owner(), builder2);
  assert.equal((await (await app.login('builder')).in('customer-reply').get('/api/evals')).status, 404, 'no longer in it');
  assert.equal((await admin.post('/api/admin/projects/customer-reply/members', { userId: id, role: 'builder' })).status, 200);
  assert.equal((await (await app.login('builder')).in('customer-reply').get('/api/evals')).status, 200, 'given back');
  const kinds = (await admin.get('/api/admin/log')).data.rows.map((r: any) => r.action);
  for (const k of ['person.add', 'person.close', 'person.tempPassword', 'project.owner', 'project.unmember', 'project.member']) assert.ok(kinds.includes(k), k);
  assert.equal((await (await app.login('clinic-admin')).post('/api/admin/projects/customer-reply/members', { userId: id })).status, 404);
});
