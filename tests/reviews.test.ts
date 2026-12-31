// A builder sends a version, an admin of the company decides. Nothing else makes a version the one real jobs use.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { after, before, test } from 'node:test';
import { ROUTES } from '../server/routes.ts';
import { isThaiSentence, projectOf, startTestApp, type Client } from './helpers.ts';

let app: Awaited<ReturnType<typeof startTestApp>>;
let builder: Client, admin: Client, clinic: Client;
before(async () => {
  app = await startTestApp({ claudeBin: '/usr/bin/false', codexBin: '/usr/bin/false' });
  [builder, admin, clinic] = [(await app.login('builder')).in('customer-reply'), (await app.login('admin')).in('customer-reply'), await app.login('clinic-admin')];
});
after(async () => { await app.stop(); });

const send = (version: string, note = 'เพิ่มการถามกลับและแยกความเสี่ยง') => builder.post('/api/reviews', { version, note });
const page = async (who = admin) => (await who.get('/api/admin/reviews')).data;
const refused = (r: { status: number; data: any }, status: number, about: RegExp) => { assert.equal(r.status, status, JSON.stringify(r.data)); assert.ok(isThaiSentence(r.data.error)); assert.match(r.data.error, about); };

test('only a version that is tested, passed and not in use can be sent, with a note', async () => {
  refused(await send('v3'), 409, /ยังไม่เคยทดสอบ/);
  await builder.post('/api/evals', { version: 'v1' });
  refused(await send('v1'), 409, /ไม่ผ่าน/);
  await builder.post('/api/evals', { version: 'v2' });
  refused(await send('v2'), 409, /ใช้จริงอยู่แล้ว/);
  assert.equal((await builder.post('/api/evals', { version: 'v3' })).data.passed, true);
  refused(await send('v3', '  '), 400, /บอกผู้ดูแลก่อน/);
  refused(await admin.post('/api/reviews', { version: 'v3', note: 'x' }), 403, /ผู้ดูแล/);
  assert.deepEqual((await page()).waiting, []);
});

test('send → sent back with a reason → send again → set live; the builder sees each answer, and all of it is in the log', async () => {
  const first = await send('v3');
  assert.equal(first.data.state, 'waiting', JSON.stringify(first.data));
  refused(await send('v3'), 409, /ส่งไปแล้ว/);

  const [request] = (await page()).waiting;
  assert.equal(request.version, 'v3');
  assert.equal(request.live, 'v2');
  assert.equal(request.note, 'เพิ่มการถามกลับและแยกความเสี่ยง');
  assert.deepEqual([request.test.passed, request.test.fresh, request.test.total], [true, true, 18]);
  const labels = request.changes.map((c: any) => c.label);
  assert.ok(labels.some((l: string) => l.startsWith('ขั้น "')) && !labels.includes('ให้แก้ได้กี่รอบ'), JSON.stringify(labels));
  // v2's file names no limit and v3's says 3: both mean 3, so there is nothing to tell the admin
  assert.ok(request.changes.every((c: any) => c.before !== c.after && !/undefined|null|\[object/.test(c.before + c.after)));

  refused(await admin.post(`/api/admin/reviews/${request.id}/return`, { reason: '' }), 400, /ต้องแก้อะไร/);
  assert.equal((await admin.post(`/api/admin/reviews/${request.id}/return`, { reason: 'ถามกลับสั้นกว่านี้ได้ไหม' })).status, 200);
  refused(await admin.post(`/api/admin/reviews/${request.id}/live`, { against: 'v2' }), 409, /ตัดสินไปแล้ว/);
  const shown = (await builder.get('/api/workflows/draft')).data.versions.find((v: any) => v.id === 'v3').review;
  assert.deepEqual([shown.state, shown.reason], ['returned', 'ถามกลับสั้นกว่านี้ได้ไหม']);

  const again = await send('v3', 'สั้นที่สุดแล้ว ขอให้ลองดูในหน้าทดลอง');
  refused(await admin.post(`/api/admin/reviews/${again.data.id}/live`, { against: 'v1' }), 409, /เปลี่ยนเป็น v2 แล้ว/);
  const live = await admin.post(`/api/admin/reviews/${again.data.id}/live`, { against: 'v2' });
  assert.equal(live.data.version, 'v3', JSON.stringify(live.data));
  assert.equal((app.context.db.prepare("SELECT review_id FROM live_versions WHERE project = 'customer-reply'").get() as any).review_id, again.data.id);
  assert.deepEqual((await page()).waiting, []);
  assert.deepEqual((await page()).decided.map((d: any) => d.state), ['live', 'returned']);
  const log = (await admin.get('/api/admin/log')).data.rows.map((r: any) => r.action).filter((a: string) => /^(review|version\.live)/.test(a));
  assert.deepEqual(log, ['version.live', 'review.send', 'review.return', 'review.send']);
  await admin.post('/api/versions/rollback');
});

test('a case added after sending: the request has expired, cannot be set live, and the builder tests and sends again', async () => {
  const sent = await send('v3');
  assert.equal(sent.status, 200, JSON.stringify(sent.data));
  const file = projectOf(app).casesFile;
  const cases = JSON.parse(fs.readFileSync(file, 'utf8'));
  fs.writeFileSync(file, JSON.stringify([...cases, { ...cases[0], id: 'x1', name: 'เคสใหม่' }]));
  refused(await admin.post(`/api/admin/reviews/${sent.data.id}/live`, { against: 'v2' }), 409, /หมดอายุ/);
  assert.equal((await page()).waiting.length, 0);
  assert.equal((await page()).expired.length, 1);
  refused(await send('v3'), 409, /เก่าแล้ว/);
  await builder.post('/api/evals', { version: 'v3' });
  const again = await send('v3');
  assert.equal(again.data.state, 'waiting');
  assert.equal((await page()).expired.length, 0, 'the new one takes its place');
});

test('another company\'s admin sees no request of this one and cannot decide it', async () => {
  const [request] = (await page()).waiting;
  assert.deepEqual(await page(clinic), { waiting: [], expired: [], decided: [] });
  for (const what of ['live', 'return']) refused(await clinic.post(`/api/admin/reviews/${request.id}/${what}`, { against: 'v2', reason: 'x' }), 404, /ไม่พบ/);
});

test('an admin reads and tries a builder\'s project but changes nothing in it: every such write is refused by the server', async () => {
  const before = projectOf(app).workflowDir;
  const files = () => fs.readdirSync(before).length + fs.readFileSync(projectOf(app).casesFile, 'utf8');
  const was = files();
  for (const [method, url] of [['PUT', '/api/workflows/draft'], ['POST', '/api/evals'], ['POST', '/api/evals/cases'], ['POST', '/api/reviews']]) {
    refused(await admin.call(method, url, { version: 'v1', target: 'S8', off: true, why: 'x', message: 'a', reply: 'b', expect: 'pass', note: 'x' }), 403, /ผู้ดูแล/);
  }
  assert.equal(files(), was);
  for (const url of ['/api/workflows/draft', '/api/evals', '/api/ai/options']) assert.equal((await admin.get(url)).status, 200, url);
  assert.equal((await admin.post('/api/workflows/draft/try', { version: 'v2', message: 'ของยังไม่ถึงเลย ช้ามาก' })).status, 200);
  assert.ok(!ROUTES.some((r) => /^\/api\/versions\/:id/.test(r.path)), 'no address sets a version live by itself');
});
