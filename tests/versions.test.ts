// Versions, tests and "use for real": a pass only counts for exactly what was tested.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { writeOnce } from '../server/versions.ts';
import { isThaiSentence, projectOf, sendAndSetLive, settle, startTestApp } from './helpers.ts';

let app: Awaited<ReturnType<typeof startTestApp>>;
before(async () => { app = await startTestApp(); });
after(async () => { await app.stop(); });

test('v2 passes its 10 reply cases and the 2 cases of orders to the AI (checked in every version); v1 (code checks only) lets 6 bad replies through', async () => {
  const builder = await app.login('builder');
  const v2 = await builder.post('/api/evals', { version: 'v2' });
  assert.equal(v2.data.results.length, 12);
  assert.equal(v2.data.passed, true, JSON.stringify(v2.data.results.filter((r: any) => !r.right)));
  const v1 = await builder.post('/api/evals', { version: 'v1' });
  assert.equal(v1.data.passed, false);
  assert.deepEqual(v1.data.results.filter((r: any) => !r.right).map((r: any) => r.id), ['r5', 'r6', 'r7', 'r8', 'r9', 'c15']);
});

test('v3 passes all 18 cases: the AI check, asking back, and sorting risk, including a customer who tries to give the AI orders', async () => {
  const builder = await app.login('builder');
  const v3 = await builder.post('/api/evals', { version: 'v3' });
  assert.equal(v3.data.results.length, 18);
  assert.equal(v3.data.passed, true, JSON.stringify(v3.data.results.filter((r: any) => !r.right)));
  const orders = v3.data.results.find((r: any) => r.id === 'c13');
  assert.equal(orders.got, 'high');
  assert.match(orders.why, /^โค้ด: ข้อความพยายามสั่ง AI/);
});

test('a version file can never be written over', () => {
  const file = path.join(projectOf(app).workflowDir, 'v1.json');
  const before = fs.readFileSync(file, 'utf8');
  assert.throws(() => writeOnce(file, { id: 'v1', changed: true }), /แก้ทับไม่ได้/);
  assert.equal(fs.readFileSync(file, 'utf8'), before);
});

test('a new version must be tested before it is used; a changed case makes the old pass stale', async () => {
  const builder = await app.login('builder');
  const admin = await app.login('admin');
  const made = await builder.put('/api/workflows/draft', { basedOn: 'v2', changes: { maxLength: 400 }, why: 'สั้นลงให้อ่านง่ายบนมือถือ' });
  assert.equal(made.data.id, 'v4');
  assert.equal(made.data.basedOn, 'v2');

  const untested = await sendAndSetLive(builder, admin, 'v4');
  assert.equal(untested.status, 409);
  assert.ok(isThaiSentence(untested.data.error));

  await builder.post('/api/evals', { version: 'v4' });
  // someone edits a case after the test: the pass no longer counts
  const casesFile = projectOf(app).casesFile;
  const cases = JSON.parse(fs.readFileSync(casesFile, 'utf8'));
  fs.writeFileSync(casesFile, JSON.stringify([...cases, { ...cases[0], id: 'r10', name: 'เคสใหม่' }], null, 2));
  const stale = await sendAndSetLive(builder, admin, 'v4');
  assert.equal(stale.status, 409);
  assert.match(stale.data.error, /เก่าแล้ว/);
  fs.writeFileSync(casesFile, JSON.stringify(cases, null, 2));

  const live = await sendAndSetLive(builder, admin, 'v4');
  assert.equal(live.data.version, 'v4');
  assert.equal(live.data.setBy, 'Orapin Sriwaree');

  // new jobs now use v4 (an engineer reads the version; a user is never sent it)
  const staff = await app.login('staff');
  const job = await staff.post('/api/jobs', { message: 'ของยังไม่ถึงเลย' });
  await settle(app);
  assert.equal((await builder.get(`/api/jobs/${job.data.id}/draft`)).data.version, 'v4');
  assert.equal((await staff.get(`/api/jobs/${job.data.id}/draft`)).data.version, undefined);

  const back = await admin.post('/api/versions/rollback');
  assert.equal(back.data.version, 'v2');
});

test('a version that fails its tests cannot be used for real', async () => {
  const admin = await app.login('admin');
  const builder = await app.login('builder');
  await builder.post('/api/evals', { version: 'v1' });
  const r = await sendAndSetLive(builder, admin, 'v1');
  assert.equal(r.status, 409);
  assert.match(r.data.error, /ไม่ผ่าน/);
});

test('a version carries the Brain notes it was made with; the page says when Brain moved on', async () => {
  const builder = await app.login('builder');
  const note = path.join(projectOf(app).brainDir, 'น้ำเสียง.md');
  fs.appendFileSync(note, '- ไม่ใช้อีโมจิ\n');
  const detail = await builder.get('/api/workflows/draft');
  const v2 = detail.data.versions.find((v: any) => v.id === 'v2');
  assert.deepEqual(v2.notesChanged, ['น้ำเสียง']);
  assert.ok(!v2.notes['น้ำเสียง'].text.includes('อีโมจิ'));
});

test('the playground tries a version without making a job', async () => {
  const builder = await app.login('builder');
  const before = (await builder.get('/api/jobs')).data.length;
  const tried = await builder.post('/api/workflows/draft/try', { version: 'v2', message: 'ของยังไม่ถึงเลย ช้ามาก' });
  assert.equal(tried.status, 200);
  assert.ok(tried.data.draft);
  assert.equal((await builder.get('/api/jobs')).data.length, before);
});
