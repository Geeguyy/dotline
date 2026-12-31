// What the workflow owner is told to do next ("ต้องสร้างอะไรต่อ", server/planTodo.ts), through the life of a draft.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { settle, startTestApp, type Client } from './helpers.ts';

let app: any, builder: Client;
before(async () => { app = await startTestApp({ latest: true, trialLogin: true, claudeBin: '/usr/bin/false', codexBin: '/usr/bin/false' }); builder = (await app.login('builder')).in('customer-reply'); });
after(() => app.stop());

test('through the life of a draft: not tested, tested, asked somebody, a job set aside', async () => {
  assert.equal((await builder.post('/api/evals', { version: 'v3' })).status, 200);
  const asked = await builder.post('/api/reviews', { version: 'v3', note: 'ช่วยดูขั้นถามกลับ' }); assert.ok(asked.status < 300, JSON.stringify(asked.data));
  const staff = (await app.login('staff')).in('customer-reply'), job = await staff.post('/api/jobs', { message: 'มีหน้าร้านไหมคะ' }); await settle(app);
  app.context.db.prepare("UPDATE jobs SET state = 'held', error = 'AI ไม่ตอบ' WHERE id = ?").run(job.data.id);
});
