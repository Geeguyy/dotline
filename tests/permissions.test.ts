// The server, not the page, decides who may do what. Every check here calls the real HTTP API.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { ROUTES } from '../server/routes.ts';
import { can, type Role } from '../server/permissions.ts';
import { isThaiSentence, settle, startTestApp } from './helpers.ts';

let app: Awaited<ReturnType<typeof startTestApp>>;
before(async () => { app = await startTestApp(); });
after(async () => { await app.stop(); });

test('without login every API call is refused with 401', async () => {
  const anonymous = app.anonymous();
  for (const route of ROUTES) {
    const path = route.path.replace(':id', 'x').replace(':name', 'x');
    const r = await anonymous.call(route.method, path, route.method === 'GET' ? undefined : {});
    assert.equal(r.status, 401, `${route.method} ${route.path}`);
    assert.ok(isThaiSentence(r.data.error));
  }
});

test('each role gets exactly what the permission table says, route by route', async () => {
  const people: Record<Role, Awaited<ReturnType<typeof app.login>>> = {
    user: await app.login('staff'), builder: await app.login('builder'), admin: await app.login('admin'),
  };
  for (const [role, client] of Object.entries(people) as [Role, typeof people.user][]) {
    for (const route of ROUTES) {
      // a made-up id: allowed routes answer 404 or 400, refused routes answer 403 before looking
      const path = route.path.replace(':id', 'nothing').replace(':name', 'nothing');
      const r = await client.call(route.method, path, route.method === 'GET' ? undefined : {});
      // a command of the latest app alone does not exist here, whoever asks (tests/deliver.test.ts has the other side)
      if (route.latestOnly) assert.equal(r.status, 404, `${role} ${route.method} ${route.path}`);
      else if (can(role, route.needs)) assert.notEqual(r.status, 403, `${role} ${route.method} ${route.path}`);
      else {
        assert.equal(r.status, 403, `${role} ${route.method} ${route.path}`);
        assert.ok(isThaiSentence(r.data.error));
      }
    }
  }
});

test('a user sees only their own jobs, even when asking for all', async () => {
  const builder = await app.login('builder');
  const staff = await app.login('staff');
  const theirs = await builder.post('/api/jobs', { message: 'ของยังไม่ถึงเลย' });
  await settle(app);
  const list = await staff.get('/api/jobs');
  assert.ok(list.data.every((j: any) => j.owner !== 'Natchanon Kanchanawet'));
  const peek = await staff.get(`/api/jobs/${theirs.data.id}`);
  assert.equal(peek.status, 404, 'someone else\'s job looks like it does not exist');
  const decide = await staff.post(`/api/jobs/${theirs.data.id}/decision`, { decision: 'approve' });
  assert.equal(decide.status, 404);
});

test('only the owner decides; an admin who did not ask cannot approve for them', async () => {
  const staff = await app.login('staff');
  const admin = await app.login('admin');
  const job = await staff.post('/api/jobs', { message: 'ของยังไม่ถึงเลย' });
  await settle(app);
  const r = await admin.post(`/api/jobs/${job.data.id}/decision`, { decision: 'approve' });
  assert.equal(r.status, 403);
});

test('a write from another web site or not as JSON is refused', async () => {
  const staff = await app.login('staff');
  const foreign = await staff.call('POST', '/api/jobs', { message: 'x' }, { origin: 'https://evil.example' });
  assert.equal(foreign.status, 403);
  const form = await fetch(app.url + '/api/jobs', { method: 'POST', headers: { cookie: staff.cookie, 'content-type': 'application/x-www-form-urlencoded' }, body: 'message=x' });
  assert.equal(form.status, 415);
});

test('a host name other than this machine is refused (DNS rebinding)', async () => {
  const port = new URL(app.url).port;
  const http = await import('node:http');
  const status = await new Promise<number>((resolve) => {
    http.get({ host: '127.0.0.1', port, path: '/api/me', headers: { host: `evil.example:${port}` } }, (res) => { res.resume(); resolve(res.statusCode ?? 0); });
  });
  assert.equal(status, 403);
});

test('web files outside web/ cannot be read', async () => {
  const r = await fetch(app.url + '/..%2Fserver%2Fauth.ts');
  assert.equal(r.status, 404);
  const s = await fetch(app.url + '/../local/accounts.txt');
  assert.equal(s.status, 404);
});
