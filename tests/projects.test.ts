// The admin's projects and front page: a new project is made only in the private place, goes the whole way to the front page
// (draft → test → sent → set live), leaves it when put away or its card is closed, and strange ids are refused.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { sendTry, isThaiSentence, settle, startTestApp, type Client } from './helpers.ts';
import { ROOT } from '../server/config.ts';

let app: Awaited<ReturnType<typeof startTestApp>>;
let place: string;
let staff: Client, builder: Client, admin: Client;
before(async () => {
  place = fs.mkdtempSync(path.join(os.tmpdir(), 'touchstone-private-'));
  app = await startTestApp({ privateProjectsDir: place, claudeBin: '/usr/bin/false', codexBin: '/usr/bin/false' });
  [staff, builder, admin] = [await app.login('staff'), await app.login('builder'), await app.login('admin')];
});
after(async () => { await app.stop(); });
const idOf = (username: string) => (app.context.db.prepare('SELECT id FROM users WHERE username = ?').get(username) as { id: number }).id;
const make = (as: Client, more: Record<string, unknown> = {}) => as.post('/api/admin/projects', { id: 'insurance', name: 'ตอบเรื่องประกัน', about: 'ร่างคำตอบเรื่องเงื่อนไข', ownerId: idOf('builder'), ...more });

test('strange ids, names left out, and owners who are not builders here are refused, and nothing is written', async () => {
  for (const id of ['../out', 'a/b', '.hidden', 'UPPER', 'มี ไทย', '-x', 'a', 'x'.repeat(41), '', 'a.b', 'a%2fb']) {
    const r = await make(admin, { id });
    assert.equal(r.status, 400, id);
    assert.ok(isThaiSentence(r.data.error));
  }
  assert.equal((await make(admin, { name: '  ' })).status, 400);
  assert.equal((await make(admin, { about: '' })).status, 400);
  for (const who of ['staff', 'admin']) assert.equal((await make(admin, { ownerId: idOf(who) })).status, 409, who);
  assert.equal((await make(admin, { ownerId: idOf('clinic-builder') })).status, 404);
  // taken: one of this company, one of the other company, both told in the same words
  const [ours, theirs] = [await make(admin, { id: 'customer-reply' }), await make(admin, { id: 'clinic-faq' })];
  assert.deepEqual([ours.status, ours.data.error], [theirs.status, theirs.data.error]);
  for (const c of [staff, builder]) assert.equal((await make(c)).status, 403);
  assert.deepEqual(fs.readdirSync(place), []);
});

test('a machine with no private place, a missing one, or one inside the app makes nothing and says why', async () => {
  const config = app.context.config;
  const kept = config.privateProjectsDir;
  for (const dir of [null, path.join(place, 'gone'), path.join(ROOT, 'samples')]) {
    config.privateProjectsDir = dir;
    const r = await make(admin);
    assert.equal(r.status, 409, String(dir));
    const page = (await admin.get('/api/admin/projects')).data;
    assert.deepEqual([page.create.ok, page.create.reason], [false, r.data.error], 'the page says it before anyone fills the form');
    assert.ok(isThaiSentence(r.data.error) && (!dir || !r.data.error.includes(dir)), 'no folder of the machine in the answer');
  }
  config.privateProjectsDir = kept;
  assert.ok(!fs.existsSync(path.join(ROOT, 'samples', 'insurance')));
});

test('a new project: only in the private place, its owner is in it, and it reaches the front page when a version is set live', async () => {
  assert.equal((await make(admin)).status, 200);
  assert.deepEqual(fs.readdirSync(place), ['insurance']);
  assert.equal((await make(admin)).status, 409, 'made once');
  const row = (await admin.get('/api/admin/projects')).data.projects.find((p: any) => p.id === 'insurance');
  assert.deepEqual([row.owner, row.people, row.live, row.status, row.notOnFront], ['Natchanon Kanchanawet', 1, null, 'active', 'ยังไม่มีรุ่นที่ตั้งใช้จริง']);
  await admin.post('/api/admin/projects/insurance/members', { userId: idOf('staff'), role: 'user' });
  const [b, s] = [builder.in('insurance'), staff.in('insurance')];
  // every page of the project opens before any version is in use
  for (const p of ['/api/workflows/draft', '/api/evals', '/api/projects', '/api/jobs']) assert.equal((await b.get(p)).status, 200, p);
  const early = await s.post('/api/jobs', { message: 'ประกันคุ้มครองอะไรบ้าง' });
  assert.equal(early.status, 409);
  assert.match(early.data.error, /ยังไม่เปิดรับงานใหม่/);
  // tried as a draft, tested, sent, compared with nothing, and set live
  assert.equal(sendTry(app, 'builder', 'insurance', 'v1', 'ประกันคุ้มครองอะไรบ้าง').status, 200);
  await settle(app);
  assert.equal((await b.post('/api/evals', { version: 'v1' })).data.passed, true);
  await b.post('/api/reviews', { version: 'v1', note: 'รุ่นแรก' });
  const request = (await admin.get('/api/admin/reviews')).data.waiting[0];
  assert.equal(request.live, '');
  assert.ok(request.changes.some((c: any) => c.label === 'คำสั่งร่าง' && c.before === '(ไม่มี)'));
  assert.ok(request.changes.every((c: any) => !/undefined|null|NaN/.test(c.before + c.after)));
  assert.equal((await admin.post(`/api/admin/reviews/${request.id}/live`, { against: '' })).status, 200);
  const sent = await s.post('/api/jobs', { message: 'ประกันคุ้มครองอะไรบ้าง' });
  await settle(app);
  assert.equal((await s.get(`/api/jobs/${sent.data.id}`)).data.state, 'waiting');
  assert.equal((await admin.in('insurance').post('/api/versions/rollback')).status, 409, 'there is no version before the first');
  assert.match((await admin.get('/api/admin/log')).data.rows.find((r: any) => r.action === 'version.live').about, /ใช้ v1 เป็นรุ่นแรก/);
  // the next version is made on it, with the note as it is in the Brain now
  fs.appendFileSync(path.join(place, 'insurance', 'brain', 'นโยบายและข้อมูล.md'), '- **คุ้มครอง:** ของเสียหายระหว่างส่ง\n');
  assert.match(Object.values((await b.put('/api/workflows/draft', { why: 'ใส่นโยบาย', changes: {} })).data.notes as Record<string, { text: string }>)[0].text, /ของเสียหายระหว่างส่ง/);
});

test('put away: off the front page and closed to its people; opened again, everything is back; both are in the log', async () => {
  assert.equal((await admin.post('/api/admin/projects/customer-reply/status', { status: 'gone' })).status, 400);
  assert.equal((await admin.post('/api/admin/projects/customer-reply/status', { status: 'archived' })).status, 200);
  for (const c of [staff, builder]) {
    assert.deepEqual((await c.in('customer-reply').get('/api/jobs')).status, 200, 'their own jobs can still be read');
    const closed = await c.in('customer-reply').post('/api/jobs', { message: 'x' });
    assert.equal(closed.status, 409);
    assert.match(closed.data.error, /พักอยู่/);
  }
  assert.equal((await builder.in('customer-reply').get('/api/evals')).status, 409);
  assert.equal((await admin.in('customer-reply').post('/api/jobs', { message: 'x' })).status, 409);
  await admin.post('/api/admin/projects/customer-reply/status', { status: 'active' });
  assert.deepEqual((await admin.get('/api/admin/log?kind=project')).data.rows.slice(0, 2).map((r: any) => [r.what, r.about]), [['เปิดโปรเจกต์อีกครั้ง', '"ตอบลูกค้าตามนโยบาย"'], ['พักโปรเจกต์', '"ตอบลูกค้าตามนโยบาย"']]);
  const clinic = await app.login('clinic-admin');
  for (const [p, body] of [['status', { status: 'archived' }], ['owner', { userId: idOf('clinic-builder') }]] as const) assert.equal((await clinic.post(`/api/admin/projects/customer-reply/${p}`, body)).status, 404);
});

test('a new owner: a builder of the company; the one before stays as a builder', async () => {
  assert.equal((await admin.post('/api/admin/projects/insurance/owner', { userId: idOf('staff') })).status, 409);
  assert.equal((await admin.post('/api/admin/projects/insurance/owner', { userId: idOf('builder') })).status, 409, 'already the owner');
  assert.equal((await admin.post('/api/admin/projects/insurance/owner', { userId: idOf('builder2') })).status, 200);
  assert.equal((await admin.get('/api/admin/projects')).data.projects.find((p: any) => p.id === 'insurance').owner, 'Pimmada Thongsuk');
  assert.equal((await builder.in('insurance').get('/api/jobs')).status, 200);
});
