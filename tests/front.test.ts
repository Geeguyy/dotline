// The two sides of a company: the front page says what work is open and what waits, never what is behind it;
// the back office's first page shows numbers that are exactly what SQL counts.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { startTestApp, type Client } from './helpers.ts';

let app: Awaited<ReturnType<typeof startTestApp>>;
let staff: Client, builder: Client, admin: Client;
before(async () => {
  app = await startTestApp({ claudeBin: '/usr/bin/false', codexBin: '/usr/bin/false' });
  [staff, builder, admin] = [await app.login('staff'), (await app.login('builder')).in('customer-reply'), await app.login('admin')];
});
after(async () => { await app.stop(); });

/** every field name anywhere in an answer */
const fields = (x: unknown): string[] => (Array.isArray(x) ? x.flatMap(fields) : x && typeof x === 'object' ? Object.entries(x).flatMap(([k, v]) => [k, ...fields(v)]) : []);

test('the log says who and what in words, not in user names and ids', async () => {
  const people = (await admin.get('/api/admin/people')).data;
  const id = people.find((p: any) => p.username === 'builder2').id;
  await admin.post('/api/admin/projects/customer-reply/members', { userId: id, role: 'builder' });
  await admin.put('/api/ai/settings', { allowed: ['claude'], apiDailyCapUsd: 2 });
  const log = (await admin.get('/api/admin/log')).data;
  assert.match(log.rows[0].about, /เป็น Claude · เพดาน \$2 ต่อวัน$/);
  assert.match(log.rows[1].about, /^Pimmada Thongsuk ใน "ตอบลูกค้าตามนโยบาย" เป็นผู้สร้าง$/);
  assert.ok(log.rows.every((r: any) => r.about && !/undefined|null|\[object/.test(r.about)), JSON.stringify(log.rows.map((r: any) => r.about)));
  assert.ok(log.people.some((p: any) => p.name === 'Orapin Sriwaree'));
});

test('who came in last is still known after they sign out, and the ended session opens nothing', async () => {
  const visitor = await app.login('builder2');
  await visitor.post('/api/logout');
  assert.equal((await visitor.get('/api/me')).status, 401);
  const row = (await admin.get('/api/admin/people')).data.find((p: any) => p.username === 'builder2');
  assert.ok(Date.now() - Date.parse(row.lastLogin) < 60_000);
});
