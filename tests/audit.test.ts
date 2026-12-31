// The version in use lives in SQL and is changed only in the app; every change is in the company's log,
// which nobody can change or remove, and which each admin reads for their own company only.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { getLive } from '../server/versions.ts';
import { startTestApp } from './helpers.ts';

let app: Awaited<ReturnType<typeof startTestApp>>;
before(async () => { app = await startTestApp(); });
after(async () => { await app.stop(); });

const dirOf = () => app.context.projects().find((p) => p.id === 'customer-reply')!.workflowDir;

test('live.json is only the starting value: v2 comes across, and editing the file afterwards changes nothing', async () => {
  assert.equal(getLive(app.context.db, dirOf()).version, 'v2');
  const file = path.join(dirOf(), 'live.json');
  fs.writeFileSync(file, JSON.stringify({ version: 'v1', setBy: 'แก้ไฟล์เอง', setAt: new Date().toISOString(), previous: null }));
  assert.equal(getLive(app.context.db, dirOf()).version, 'v2');
});

test('the admin\'s buttons still work, and each press is in the log with who, what and when', async () => {
  const admin = await app.login('admin');
  const back = await admin.post('/api/versions/rollback');
  assert.equal(back.status, 200, JSON.stringify(back.data));
  assert.equal(back.data.version, 'v1');
  const log = (await admin.get('/api/admin/log')).data;
  assert.equal(log.rows[0].what, 'ย้อนรุ่นใช้จริง');
  assert.equal(log.rows[0].actor, 'Orapin Sriwaree');
  assert.deepEqual(log.rows[0].detail, { project: 'ตอบลูกค้าตามนโยบาย', from: 'v2', to: 'v1' });
  assert.equal((await admin.get(`/api/admin/log?person=${log.rows[0].actorId}&kind=version`)).data.rows.length, 1);
  assert.equal((await admin.get('/api/admin/log?kind=person')).data.rows.length, 0);
  const again = await admin.post('/api/versions/rollback');
  assert.equal(again.data.version, 'v2', 'and back again');
});

test('the log is the company\'s own, for its admin only, and cannot be changed or removed', async () => {
  assert.equal((await (await app.login('clinic-admin')).get('/api/admin/log')).data.rows.length, 0, 'the other company sees none of it');
  for (const who of ['builder', 'staff'] as const) assert.equal((await (await app.login(who)).get('/api/admin/log')).status, 403, who);
  assert.throws(() => app.context.db.exec("UPDATE audit_log SET action = 'x'"), /แก้ไม่ได้/);
  assert.throws(() => app.context.db.exec('DELETE FROM audit_log'), /ลบไม่ได้/);
  assert.ok((app.context.db.prepare('SELECT COUNT(*) AS n FROM audit_log').get() as { n: number }).n >= 2);
});
