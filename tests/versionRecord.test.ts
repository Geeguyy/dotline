// The record of what differs between versions (GET /api/versions, /api/versions/record), the draft made from a version that is named,
// and the counting the builder's three working pages do in the browser.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { sendTry, settle, startTestApp, type Client } from './helpers.ts';

let app: Awaited<ReturnType<typeof startTestApp>>, builder: Client, admin: Client, staff: Client;
before(async () => { app = await startTestApp(); [builder, admin, staff] = [await app.login('builder'), await app.login('admin'), await app.login('staff')].map((c) => c.in('customer-reply')); });
after(() => app.stop());

test('the list says of every version what it was made from, how much it changed, and whether it was ever in use', async () => {
  const { versions } = (await builder.get('/api/versions')).data;
  assert.deepEqual(versions.map((v: any) => [v.id, v.from, v.changes > 0, v.wasInUse]), [['v3', 'v2', true, false], ['v2', 'v1', true, true], ['v1', null, false, true]]);
  assert.deepEqual(versions[1].topics, ['ขั้น']);
  assert.deepEqual(versions.map((v: any) => v.jobs), [0, 0, 0].map(() => ({ done: 0, sentBack: 0 })));
});

test('a trial job is not real work of a version', async () => {
  const was = (await builder.get('/api/versions')).data.versions.map((v: any) => v.jobs.done);
  sendTry(app, 'builder', 'customer-reply', 'v3', 'เปิดกี่โมงคะ');
  await settle(app);
  assert.deepEqual((await builder.get('/api/versions')).data.versions.map((v: any) => v.jobs.done), was);
});

test('who may read it: builder and admin of the company; a user, and people of another company, may not', async () => {
  const [otherBuilder, otherAdmin] = [await app.login('clinic-builder'), await app.login('clinic-admin')];
  for (const url of ['/api/versions']) {
    assert.equal((await admin.get(url)).status, 200, url);
    assert.equal((await staff.get(url)).status, 403, url);
    assert.equal((await app.anonymous().get(url)).status, 401, url);
    for (const c of [otherBuilder, otherAdmin]) {
      const got = await c.in('customer-reply').get(url);
      assert.ok(got.status >= 400 && !JSON.stringify(got.data).includes('v3'), `${url} ${got.status}`);
    }
  }
});
