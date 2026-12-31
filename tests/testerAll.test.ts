// From the tester's walk through the whole app (28 Dec 2026): a system that is turned off, and an app that is mended while it is stopped.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { layFiles, LEAVE, settle, startTestApp, type Client } from './helpers.ts';

const ok = (r: { status: number; data: any }) => { assert.equal(r.status, 200, JSON.stringify(r.data).slice(0, 400)); return r.data; };
let app: Awaited<ReturnType<typeof startTestApp>>, maker: Client, other: Client, admin: Client, staff: Client, id = '';
const who = (name: string) => (app.context.db.prepare('SELECT id FROM users WHERE username = ?').get(name) as any).id;
before(async () => {
  app = await startTestApp({ latest: true, trialLogin: true, madeMode: 'stand-in' }); [maker, other, admin, staff] = [await app.login('builder2'), await app.login('builder'), await app.login('admin'), await app.login('staff')];
  id = ok(await maker.post('/api/projects', { name: 'ถามเรื่องวันลา', about: 'คำถาม → คำตอบ', from: 'draft' })).id;
  for (const [name, role] of [['staff', 'user'], ['builder', 'builder']]) ok(await admin.post(`/api/admin/projects/${id}/members`, { userId: who(name), role }));
  await layFiles(maker, id, LEAVE); const mine = maker.in(id); ok(await mine.post('/api/draft/test')); ok(await mine.post('/api/draft/publish', {})); ok(await mine.post('/api/versions/live', { version: 'v1', reason: 'x', against: '' }));
});
after(async () => { await app.stop(); });

test('F3 · a system that an app reads can be turned off', async () => {
  const project = ok(await maker.post('/api/projects', { name: 'ถามราคา', about: 'รหัส → ราคา', from: 'draft' })).id, { code } = ok(await admin.post('/api/admin/systems', { kind: 'file-table', name: 'ตารางราคา', project, table: 'รหัส,ราคา\nA1,590\n', key: 'รหัส' })), blank = { agent: null, skills: [], tools: [], notes: [], does: '' }, mine = maker.in(project);
  await layFiles(maker, project, { 'draft/flow.json': { steps: [{ ...blank, id: 's1', name: 'ดูราคา', who: 'code', kind: 'tool', tool: `system:${code}`, put: 'answer', with: { value: 'field:code' }, onFail: { do: 'answer', text: 'ไม่รู้' } }, { ...blank, id: 's2', name: 'อ่าน', who: 'person', kind: 'gate', to: { who: 'sender' } }] }, 'draft/form.json': { fields: [{ id: 'code', name: 'รหัส', kind: 'text', must: true, max: 20 }] }, 'draft/cases.json': { cases: [{ id: 'C-1', name: 'A1', given: 'A1', input: { code: 'A1' }, expect: '590', off: null }] } });
  assert.equal(ok(await mine.post('/api/draft/test')).passed, true); ok(await mine.post('/api/draft/publish', {})); ok(await mine.post('/api/versions/live', { version: 'v1', reason: 'x', against: '' }));
  ok(await admin.post('/api/admin/systems', { code, name: 'ตารางราคา', project, key: 'รหัส', state: 'off' }));
  assert.equal(ok(await admin.get('/api/admin/systems')).systems.find((x: any) => x.code === code).state, 'off');
});

test('F4 · an app stopped for a fault is mended while it is stopped, by its maker only; it takes no job until the admin opens it', async () => {
  ok(await admin.post(`/api/admin/projects/${id}/status`, { status: 'archived', reason: 'ราคาในโน้ตผิด', against: 'v1' })); const mine = maker.in(id);
  await layFiles(maker, id, { 'brain/ลาพักร้อน.md': '- ปีละ 12 วันทำการ\n', 'draft/cases.json': { cases: [{ ...LEAVE['draft/cases.json'].cases[0], expect: '12 วัน' }] } });
  assert.equal(ok(await mine.post('/api/draft/test')).passed, true); assert.equal(ok(await mine.post('/api/draft/publish', { why: 'แก้จำนวนวัน' })).version, 'v2'); ok(await mine.post('/api/versions/live', { version: 'v2', reason: 'แก้แล้ว', against: 'v1' }));
  for (const who of [mine, staff.in(id)]) assert.equal((await who.post('/api/jobs', { app: 'main', input: { question: 'ลาพักร้อนได้กี่วัน' } })).status, 409, 'no job meanwhile');
  assert.equal((await staff.in(id).get('/api/draft')).status, 409); assert.equal((await staff.in(id).put(`/api/project-files/${id}`, { path: 'brain/x.md', value: 'x', base: null })).status, 409, 'whoever only uses it changes nothing');
  ok(await admin.post(`/api/admin/projects/${id}/status`, { status: 'active' })); const { id: job } = ok(await staff.in(id).post('/api/jobs', { app: 'main', input: { question: 'ลาพักร้อนได้กี่วัน' } })); await settle(app); assert.match(ok(await staff.in(id).get(`/api/jobs/${job}/draft`)).draft, /12 วัน/);
});
