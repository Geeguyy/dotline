// A try of a version leaves no job and is refused to whoever may not; and in the latest app a node needs its reason before a version is kept.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { projectOf, startTestApp, type Client } from './helpers.ts';

let app: Awaited<ReturnType<typeof startTestApp>>;
let admin: Client, builder: Client, workflow: any, plan: any, tests: any;
before(async () => {
  app = await startTestApp({ latest: true, claudeBin: '/usr/bin/false', codexBin: '/usr/bin/false' });
  [admin, builder] = [(await app.login('admin')).in('customer-reply'), (await app.login('builder')).in('customer-reply')];
  await builder.post('/api/evals', { version: 'v3' });
  tests = (await admin.get('/api/evals')).data;
});
after(async () => { await app.stop(); });
const run = async (version: string, message: string) => (await admin.post('/api/workflows/draft/try', { version, message })).data;
const story = (id: string) => tests.stories.find((s: any) => s.id === id);

test('a try leaves no job; a user and another company are refused the stories and the try', async () => {
  const jobs = (await admin.get('/api/jobs')).data.length;
  await run('v3', story('easy').message);
  assert.equal((await admin.get('/api/jobs')).data.length, jobs);
  const staff = (await app.login('staff')).in('customer-reply'), clinic = (await app.login('clinic-admin')).in('customer-reply');
  for (const [who, status] of [[staff, 403], [clinic, 404]] as const) {
    assert.equal((await who.get('/api/evals')).status, status);
    assert.equal((await who.post('/api/workflows/draft/try', { version: 'v3', message: 'x' })).status, status);
  }
});

test('a version that switches on a node with no reason is refused in the latest app, by the node\'s name; the normal app is as it was', async () => {
  const normal = await startTestApp();
  try {
    for (const a of [app, normal]) {
      const file = path.join(projectOf(a).dir, 'map.json'), map = JSON.parse(fs.readFileSync(file, 'utf8')), b = (await a.login('builder')).in('customer-reply');
      const save = (steps: Record<string, boolean>) => b.put('/api/workflows/draft', { basedOn: 'v2', why: 'ลอง', changes: { steps } });
      assert.equal((await save({ S2: true, 'S4/strict': true })).status, 200, 'with its reason it is kept');
      map.steps.find((s: any) => s.id === 'S3').why = ' ';
      fs.writeFileSync(file, JSON.stringify(map));
      assert.equal((await save({ S2: true, S3: false })).status, 200, 'a node that stays off needs none');
      const r = await save({ S2: true, S3: true });
      assert.equal(r.status, a === app ? 409 : 200);
      if (a === app) {
        assert.match(r.data.error, /node "คัดความเสี่ยง" ยังไม่มีเหตุผล/);
      }
    }
  } finally { await normal.stop(); }
});
