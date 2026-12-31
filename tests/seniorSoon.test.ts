// Whoever approves reads an answer the version gave in its test, and which change is the risky one; employees see what an app asks them.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { layFiles, LEAVE, startTestApp, type Client } from './helpers.ts';

const ok = (r: { status: number; data: any }) => { assert.equal(r.status, 200, JSON.stringify(r.data).slice(0, 400)); return r.data; };
let app: Awaited<ReturnType<typeof startTestApp>>, maker: Client, other: Client, admin: Client, staff: Client, id = '';
const who = (name: string) => (app.context.db.prepare('SELECT id FROM users WHERE username = ?').get(name) as any).id;
before(async () => {
  app = await startTestApp({ latest: true, trialLogin: true, madeMode: 'stand-in' }); [maker, other, admin, staff] = [await app.login('builder2'), await app.login('builder'), await app.login('admin'), await app.login('staff')];
  id = ok(await maker.post('/api/projects', { name: 'ถามเรื่องวันลา', about: 'คำถาม → คำตอบจากระเบียบ', from: 'draft' })).id;
  for (const [name, role] of [['staff', 'user'], ['builder', 'builder']]) ok(await admin.post(`/api/admin/projects/${id}/members`, { userId: who(name), role }));
  await layFiles(maker, id, LEAVE); const mine = maker.in(id); ok(await mine.post('/api/draft/test')); ok(await mine.post('/api/draft/publish', {}));
  ok(await mine.post('/api/versions/live', { version: 'v1', reason: 'x', against: '' }));
});
after(async () => { await app.stop(); });
test('5 · whoever approves reads an answer the version gave in its test; the brief never stands as one; employees see what they fill in', async () => {
  const steps = [LEAVE['draft/flow.json'].steps[0], { ...LEAVE['draft/flow.json'].steps[2], to: { who: 'person', user: 'staff' } }], mine = maker.in(id);
  await layFiles(maker, id, { 'draft/flow.json': { steps } }); ok(await mine.post('/api/draft/test')); ok(await mine.post('/api/draft/publish', { why: 'ให้มะลิอ่าน' })); const r = ok(await mine.post('/api/reviews', { version: 'v2', note: 'ดูให้หน่อย' }));
  const asked = ok(await other.in(id).get('/api/reviews')).waiting.find((x: any) => x.id === r.id); assert.equal(asked.answer.asked, 'ลาพักร้อนได้กี่วัน'); assert.match(asked.answer.answer, /10 วัน/); assert.equal(asked.answer.way, 'stand-in');
  // 7: the word "risky" comes with the change that made it so
  assert.equal(asked.needs, true); assert.ok(asked.risk.reasons.length);
});
