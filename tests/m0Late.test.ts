// Two tabs of one browser: a page of one person neither reads nor presses as another who has signed in since.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { startTestApp } from './helpers.ts';

let app: any;
before(async () => { app = await startTestApp({ latest: true }); });
after(() => app.stop());

test('the request of a page of somebody else is refused before it reads or writes; the server says so in a way the page can tell from other refusals', async () => {
  const [staff, builder] = [await app.login('staff'), await app.login('builder')], ids = { staff: (await staff.get('/api/me')).data.id, builder: (await builder.get('/api/me')).data.id };
  const ask = (method: string, path: string, as: number | null, body?: unknown) => fetch(`${app.url}${path}`, { method, body: body === undefined ? undefined : JSON.stringify(body),
    headers: { cookie: staff.cookie, 'x-dotline-project': 'customer-reply', ...(as === null ? {} : { 'x-dotline-user': String(as) }), ...(body === undefined ? {} : { 'content-type': 'application/json' }) } });
  const jobs = async () => (await (await ask('GET', '/api/jobs?mine=true', null)).json()).length, before = await jobs();
  for (const [method, path, body] of [['GET', '/api/jobs?mine=true', undefined], ['POST', '/api/jobs', { message: 'ของยังไม่ถึงเลย เลขคำสั่งซื้อ 100277', requestId: crypto.randomUUID() }]] as const) {
    const said = await ask(method, path, ids.builder, body);
    assert.deepEqual([said.status, said.headers.get('x-dotline-person')], [409, 'other'], path);
  }
  assert.equal(await jobs(), before, 'nothing was sent in the name of the one who is signed in');
  assert.equal((await ask('GET', '/api/jobs?mine=true', ids.staff)).status, 200);
  assert.equal((await ask('GET', '/api/me', ids.builder)).status, 200, 'who is here may always be asked');
});

test('nor may a page that was open before an update, with the older name of the header, take a file, change the password, or sign out the person who is here now', async () => {
  const staff = await app.login('staff'), id = (await staff.get('/api/me')).data.id;
  const ask = (method: string, path: string, as: number, body?: unknown) => fetch(`${app.url}${path}`, { method, body: body === undefined ? undefined : JSON.stringify(body), headers: { cookie: staff.cookie, 'x-touchstone-user': String(as), ...(body === undefined ? {} : { 'content-type': 'application/json' }) } });
  for (const [method, path, body] of [['GET', '/api/files/customer-reply/a.png', undefined], ['POST', '/api/me/password', { current: app.passwords.staff, next: 'another-Password-9' }], ['POST', '/api/logout', {}]] as const) {
    const said = await ask(method, path, id + 1, body);
    assert.deepEqual([said.status, said.headers.get('x-touchstone-person'), said.headers.get('set-cookie')], [409, 'other', null], path);
  }
  assert.equal((await staff.get('/api/me')).status, 200, 'still signed in');
  await app.login('staff'); // with the password of before
  assert.equal((await ask('POST', '/api/logout', id, {})).status, 200);
  assert.equal((await fetch(`${app.url}/api/me`, { headers: { cookie: staff.cookie } })).status, 401);
  assert.equal((await ask('POST', '/api/logout', id + 1, {})).status, 200, 'nobody is here: nobody to keep');
});

