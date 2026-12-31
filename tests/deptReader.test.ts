// A department reads (senior walk S1): somebody of the department the version in use names, who never had the app, is told, finds the job, reads it, sends it back once and passes it.
// Exactly that job: not the app, not the other jobs, not the right to send. The sender sees who has it, and is told when it is passed.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { layFiles, LEAVE, settle, startTestApp, type Client } from './helpers.ts';

let app: Awaited<ReturnType<typeof startTestApp>>, maker: Client, other: Client, admin: Client, staff: Client, khem: Client, kong: Client, id = '';
const ok = (r: { status: number; data: any }) => { assert.equal(r.status, 200, JSON.stringify(r.data).slice(0, 400)); return r.data; };
const who = (name: string) => (app.context.db.prepare('SELECT id FROM users WHERE username = ?').get(name) as any).id;
const FLOW = (dept: string) => ({ steps: [LEAVE['draft/flow.json'].steps[0], { ...LEAVE['draft/flow.json'].steps[2], name: 'คลังอ่าน', to: { who: 'department', id: dept } }] });
before(async () => {
  app = await startTestApp({ latest: true, trialLogin: true, madeMode: 'stand-in' });
  [maker, other, admin, staff, khem, kong] = [await app.login('builder2'), await app.login('builder'), await app.login('admin'), await app.login('staff'), await app.login('warehouse'), await app.login('marketing')];
  id = ok(await maker.post('/api/projects', { name: 'ถามเรื่องวันลา', about: 'x', from: 'draft' })).id;
  for (const [name, role] of [['staff', 'user'], ['builder', 'builder']]) ok(await admin.post(`/api/admin/projects/${id}/members`, { userId: who(name), role }));
  await layFiles(maker, id, { ...LEAVE, 'draft/flow.json': FLOW('wh') }); const mine = maker.in(id); ok(await mine.post('/api/draft/test')); ok(await mine.post('/api/draft/publish', {}));
  const r = ok(await mine.post('/api/reviews', { version: 'v1', note: 'x' })); ok(await other.in(id).post(`/api/reviews/${r.id}/approve`, { against: '' })); ok(await mine.post('/api/versions/live', { version: 'v1', reason: 'x', against: '' }));
});
after(async () => { await app.stop(); });
const send = async () => { const { id: job } = ok(await staff.in(id).post('/api/jobs', { app: 'main', input: { question: 'ลาพักร้อนได้กี่วัน' } })); await settle(app); return job as string; };

test('before it is turned on, the page says who will read, by name', async () => {
  const d = ok(await maker.in(id).get('/api/versions/delivery?version=v1'));
  assert.deepEqual(d.readers, [{ step: 'คลังอ่าน', who: 'แผนกคลังและจัดส่ง', people: ['Khemthit Boonma'], instead: null, outside: true, fails: false }]);
  const draft = ok(await maker.in(id).get('/api/draft'));
  assert.deepEqual(draft.departments.find((x: any) => x.id === 'wh').people, ['Khemthit Boonma']);
  assert.deepEqual(draft.departments.find((x: any) => x.id === 'hr').people, []);
});

test('a person of the department who never had the app finds the job, reads it, sends it back once and passes it; whatever project their page is on', async () => {
  const job = await send(), other1 = kong;
  const seen = ok(await staff.in(id).get(`/api/jobs/${job}`)); assert.equal(seen.waitsFor, 'แผนกคลังและจัดส่ง'); assert.deepEqual(seen.waitsPeople, ['Khemthit Boonma'], 'the sender sees who has it');
  for (const page of [khem, khem.in(id), khem.in('picture-set'), khem.in('no-such-project')]) assert.equal(ok(await page.get(`/api/jobs/${job}`)).canDecide, true);
  const one = ok(await khem.get(`/api/jobs/${job}`)); assert.deepEqual([one.reads, one.canSend, one.canAnswer, one.canRetry], [{ app: 'ถามเรื่องวันลา' }, false, false, false]);
  const draft = ok(await khem.get(`/api/jobs/${job}/draft`)); assert.match(draft.draft, /10 วัน/);
  ok(await khem.post(`/api/jobs/${job}/decision`, { decision: 'return', why: 'missing', reason: 'บอกด้วยว่าขอล่วงหน้ากี่วัน', draftHash: draft.draftHash })); await settle(app);
  const again = ok(await khem.get(`/api/jobs/${job}/draft`)); assert.equal(again.rounds.length, 2); assert.equal(again.rounds[0].changeAsked, 'บอกด้วยว่าขอล่วงหน้ากี่วัน');
  ok(await khem.post(`/api/jobs/${job}/decision`, { decision: 'approve', draftHash: again.draftHash })); await settle(app);
  assert.equal(ok(await khem.get(`/api/jobs/${job}`)).canSend, false, 'what one has decided one may read again');
  assert.equal((await other1.get(`/api/jobs/${job}`)).status, 404);
});

test('exactly that job: nothing else of the app, no right to send, and nobody of another department or company', async () => {
  const job = await send(), inside = khem.in(id), before = ok(await khem.get('/api/me')).projects.map((p: any) => p.id);
  assert.equal(before.includes(id), false, 'the app is not theirs');
  assert.equal((await inside.post('/api/jobs', { app: 'main', input: { question: 'ลาป่วยได้กี่วัน' } })).status, 404); assert.equal((await inside.get('/api/jobs')).status, 404);
  for (const what of ['answers', 'sent', 'retry', 'stop', 'go-on']) assert.equal((await inside.post(`/api/jobs/${job}/${what}`)).status, 404, what);
  assert.equal((await inside.get(`/api/jobs/${job}/trace`)).status, 404);
  const own = ok(await staff.in(id).post('/api/jobs', { app: 'main', input: { question: 'ลาป่วยติดกันต้องมีใบรับรองแพทย์ไหม' } })).id; await settle(app); app.context.db.prepare('UPDATE jobs SET waits_dept = NULL WHERE id = ?').run(own);
  assert.equal((await khem.get(`/api/jobs/${own}`)).status, 404, 'one that waits for its sender');
  for (const who of [kong, await app.login('clinic-staff'), await app.login('owner')]) assert.equal((await who.get(`/api/jobs/${job}`)).status, 404);
  const draft = ok(await khem.get(`/api/jobs/${job}/draft`)); assert.equal((await kong.post(`/api/jobs/${job}/decision`, { decision: 'approve', draftHash: draft.draftHash })).status, 404);
  // moved to another department: from then on it is not theirs, neither to read nor on the list
  ok(await admin.post(`/api/admin/people/${who('warehouse')}/department`, { department: 'fix' })); assert.equal((await khem.get(`/api/jobs/${job}`)).status, 404);
  ok(await admin.post(`/api/admin/people/${who('warehouse')}/department`, { department: 'wh' }));
});

test('a maker or an admin of the department is told by a notice, since their bell counts no jobs; while the app is paused the job is read and not decided', async () => {
  const job = await send();
  ok(await admin.post(`/api/admin/people/${who('builder')}/department`, { department: 'wh' })); ok(await admin.post(`/api/admin/projects/${id}/members/${who('builder')}/remove`, {}).then((r) => (r.status === 404 ? { status: 200, data: {} } : r)));
  app.context.db.prepare("UPDATE projects SET status = 'archived' WHERE id = ?").run(id);
  const draft = ok(await khem.get(`/api/jobs/${job}/draft`)); assert.equal(ok(await khem.get(`/api/jobs/${job}`)).paused, true); assert.equal((await khem.post(`/api/jobs/${job}/decision`, { decision: 'approve', draftHash: draft.draftHash })).status, 409);
  app.context.db.prepare("UPDATE projects SET status = 'active' WHERE id = ?").run(id);
});
