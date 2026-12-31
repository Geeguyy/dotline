// A job waits for nobody who has left (tester of M1, Soon 2): an account that is closed, or a person taken out of the project, leaves their reading to the owner of the workflow, who is told until it is done.
// And two makers on one draft (Soon 3): nobody keeps a version of what somebody else wrote meanwhile without being told whose it is.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { layFiles, LEAVE, settle, startTestApp, type Client } from './helpers.ts';

let app: Awaited<ReturnType<typeof startTestApp>>, maker: Client, other: Client, admin: Client, staff: Client, id = '';
const ok = (r: { status: number; data: any }) => { assert.equal(r.status, 200, JSON.stringify(r.data).slice(0, 400)); return r.data; }, who = (name: string) => (app.context.db.prepare('SELECT id FROM users WHERE username = ?').get(name) as any).id;
const FLOW = { steps: [LEAVE['draft/flow.json'].steps[0], { id: 's2', name: 'หัวหน้าอ่าน', who: 'person', does: '', agent: null, skills: [], tools: [], notes: [], to: { who: 'person', user: 'warehouse' } }, LEAVE['draft/flow.json'].steps[2]] };
before(async () => {
  app = await startTestApp({ latest: true, trialLogin: true, madeMode: 'stand-in' }); [maker, other, admin, staff] = [await app.login('builder2'), await app.login('builder'), await app.login('admin'), await app.login('staff')];
  id = ok(await maker.post('/api/projects', { name: 'ถามเรื่องวันลา', about: 'x', from: 'draft' })).id;
  for (const [name, role] of [['warehouse', 'user'], ['staff', 'user'], ['builder', 'builder']]) ok(await admin.post(`/api/admin/projects/${id}/members`, { userId: who(name), role }));
  await layFiles(maker, id, { ...LEAVE, 'draft/flow.json': FLOW }); const mine = maker.in(id); ok(await mine.post('/api/draft/test')); ok(await mine.post('/api/draft/publish', {}));
  const r = ok(await mine.post('/api/reviews', { version: 'v1', note: 'x' })); ok(await other.in(id).post(`/api/reviews/${r.id}/approve`, { against: "" })); ok(await mine.post('/api/versions/live', { version: 'v1', reason: 'x', against: '' }));
});
after(async () => { await app.stop(); });
const send = async () => { const { id: job } = ok(await staff.in(id).post('/api/jobs', { app: 'main', input: { question: 'ลาพักร้อนได้กี่วัน' } })); await settle(app); return job; };

test('the account of a reader is closed: what waited goes to the owner, who is told and can decide; new jobs go there too; the notice ends when the job goes on', async () => {
  const job = await send(), seen = async () => ok(await staff.in(id).get(`/api/jobs/${job}`)); assert.equal((await seen()).waitsFor, 'Khemthit Boonma');
  assert.equal(ok(await admin.post(`/api/admin/people/${who('warehouse')}/close`)).handed, 1);
  assert.equal((await seen()).waitsFor, 'Pimmada Thongsuk');
  const next = await send(); assert.equal(ok(await staff.in(id).get(`/api/jobs/${next}`)).waitsFor, 'Pimmada Thongsuk', 'one sent afterwards');
  assert.equal((await staff.in(id).post(`/api/jobs/${job}/decision`, { decision: 'approve' })).status, 403, 'the sender still does not decide in the reader\'s place');
  const draft = ok(await maker.in(id).get(`/api/jobs/${job}/draft`)); ok(await maker.in(id).post(`/api/jobs/${job}/decision`, { decision: 'approve', draftHash: draft.draftHash })); await settle(app);
  assert.equal((await seen()).waitsFor ?? null, null, 'it is the sender\'s to read now');
  const log = JSON.stringify(ok(await admin.get('/api/admin/log'))); assert.match(log, /งานที่รอ Khemthit Boonma อ่าน/);
});

test('a job that waits for a department nobody is in goes to the owner of the workflow, who is told why; one with somebody in it waits for them', async () => {
  const { handOver } = await import('../server/readers.ts'), { db } = app.context, [full, empty] = [await send(), await send()], put = db.prepare('UPDATE jobs SET waits_user = NULL, waits_dept = ? WHERE id = ?'), at = (job: string) => ({ ...db.prepare('SELECT waits_user AS u FROM jobs WHERE id = ?').get(job) as any }).u;
  put.run('cs', full); put.run('hr', empty); assert.equal(handOver(app.context), 1); assert.deepEqual([at(full), at(empty)], [null, who('builder2')]);
});

test('two makers on one draft: the press is refused with whose change it is and when, and nothing is kept; seen again, it is kept', async () => {
  const mine = maker.in(id), page = ok(await mine.get('/api/draft')); assert.equal(page.changed, null, 'one\'s own changes are no news');
  await layFiles(maker, id, { 'draft/form.json': { fields: [...LEAVE['draft/form.json'].fields, { id: 'more', name: 'เพิ่มเติม', kind: 'text', must: false, max: 80 }] } });
  const now = ok(await mine.get('/api/draft')); await layFiles(other, id, { 'draft/flow.json': { steps: FLOW.steps.slice(0, 1).concat(FLOW.steps[2]) } });
  const no = await mine.post('/api/draft/publish', { why: 'เพิ่มช่อง', seen: now.print }); assert.equal(no.status, 409); assert.match(no.data.error, /ยังไม่ได้เก็บ Natchanon Kanchanawet แก้ร่างนี้เมื่อ .*\d\d[:.]\d\d.* \(.+\)/);
  assert.equal(ok(await mine.get('/api/versions')).versions.length, 1);
  const again = ok(await mine.get('/api/draft')); assert.equal(again.changed.by, 'Natchanon Kanchanawet'); assert.ok(again.changed.at && again.changed.what);
  assert.equal(ok(await mine.post('/api/draft/publish', { why: 'เพิ่มช่อง', seen: again.print })).version, 'v2');
});
