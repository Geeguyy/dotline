// A project drawn on the pages becomes an app that people use (story H4): the draft is tested, kept as a locked version, looked at, turned on as a trial, asked for and used.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { letIn, layFiles, LEAVE, settle, startTestApp, type Client } from './helpers.ts';

let app: Awaited<ReturnType<typeof startTestApp>>, maker: Client, admin: Client, staff: Client, id = '', mine: Client;
const ok = (r: { status: number; data: any }) => { assert.equal(r.status, 200, JSON.stringify(r.data).slice(0, 400)); return r.data; };
before(async () => {
  app = await startTestApp({ latest: true, madeMode: 'stand-in' });
  [maker, admin, staff] = [await app.login('builder2'), await app.login('admin'), await app.login('warehouse')];
  id = ok(await maker.post('/api/projects', { name: 'ถามเรื่องวันลา', about: 'ตอบพนักงานเรื่องวันลา', from: 'draft' })).id;
  mine = maker.in(id);
});
after(async () => { await app.stop(); });
const dirOf = () => path.join(app.context.config.projectsDir, id);

test('an empty draft says what it lacks, in words, and is not kept', async () => {
  const page = ok(await mine.get('/api/draft'));
  assert.deepEqual(page.lacks.map((l: any) => l.page), ['flow'], 'the form is no gate (lab-link Gate A): a draft with no form lacks only its steps');
  const no = await mine.post('/api/draft/publish', { why: 'x' });
  assert.equal(no.status, 409);
  assert.match(no.data.error, /ยังไม่มีขั้นใน workflow/);
});

test('the draft is tried and tested on the server, and becomes version 1 with its test; pressed twice at once there is one version', async () => {
  await layFiles(maker, id, LEAVE);
  assert.deepEqual(ok(await mine.get('/api/draft')).lacks, []);
  const tried = ok(await mine.post('/api/draft/try', { input: { question: 'ลาพักร้อนได้กี่วัน' } }));
  assert.match(tried.draft, /10 วัน/);
  assert.equal((await mine.post('/api/draft/try', { input: {} })).data.problems[0].why, 'ยังว่างอยู่');
  const test1 = ok(await mine.post('/api/draft/test'));
  assert.deepEqual([test1.right, test1.total, test1.passed, test1.llmMode], [3, 3, true, 'stand-in']);
  const both = await Promise.all([mine.post('/api/draft/publish', {}), mine.post('/api/draft/publish', {})]);
  assert.deepEqual(both.map((r) => ok(r).version), ['v1', 'v1']);
  assert.deepEqual(fs.readdirSync(path.join(dirOf(), 'workflows', 'main')).sort(), ['flow.json', 'v1.json']);
  const version = JSON.parse(fs.readFileSync(path.join(dirOf(), 'workflows', 'main', 'v1.json'), 'utf8')), release = JSON.parse(fs.readFileSync(path.join(dirOf(), 'things', 'release', 'main', 'v1.json'), 'utf8'));
  assert.deepEqual([version.formatVersion, version.schemaVersion, version.flow.steps.length, version.form.fields[0].name, Object.keys(version.notes).sort()], [2, 1, 3, 'คำถาม', ['ลาป่วย', 'ลาพักร้อน']]);
  assert.equal(version.flow.steps[0].orders, 'ตอบคำถามพนักงานเรื่องวันลาสั้น ๆ', 'the orders stand in the version itself');
  assert.ok(release.spec.pieces.length === 2 && release.spec.steps.every((s: any) => /^[0-9a-f]{16}$/.test(s.print)));
  const page = ok(await mine.get('/api/versions'));
  assert.equal(page.versions?.length ?? page.length, 1);
  assert.equal(ok(await mine.get('/api/evals?version=v1')).score.right, 3, 'the test of the draft is the test of what it became');
});

test('trialRelease: the admin approves and turns nothing on, the owner turns it on, and with only the stand-in as evidence it is a trial, for everybody who meets it', async () => {
  const sent = ok(await mine.post('/api/reviews', { version: 'v1', note: 'รุ่นแรก ตอบเรื่องวันลา' }));
  const waiting = ok(await admin.get('/api/admin/reviews')).waiting.find((r: any) => r.id === sent.id);
  assert.deepEqual([waiting.trial, waiting.evidenceKind, waiting.changes.length > 0], [true, 'stand-in', true]);
  ok(await admin.post(`/api/admin/reviews/${sent.id}/approve`, { against: waiting.live }));
  assert.equal((await admin.in(id).post('/api/versions/live', { version: 'v1', reason: 'x', against: '' })).status, 403);
  const live = ok(await mine.post('/api/versions/live', { version: 'v1', reason: 'อนุมัติแล้ว', against: '' }));
  assert.deepEqual([live.version, live.trial], ['v1', true]);
});

test('an employee who may not use the app does not meet it; let in, they send a job and decide; the notes answer or the set answer does', async () => {
  assert.equal((await staff.in(id).post('/api/jobs', { app: 'main', input: { question: 'x' } })).status, 404, 'no right yet: it does not exist');
  await letIn(app, admin, 'warehouse', id);

  const use = staff.in(id);
  const ask = async (question: string) => { const { id: job } = ok(await use.post('/api/jobs', { app: 'main', input: { question } })); await settle(app); return [ok(await use.get(`/api/jobs/${job}`)), ok(await use.get(`/api/jobs/${job}/draft`))]; };
  const [status, draft] = await ask('ลาพักร้อนได้กี่วัน');
  assert.deepEqual([status.state, status.canDecide, status.input, draft.from, draft.proof], ['waiting', true, [['คำถาม', 'ลาพักร้อนได้กี่วัน']], ['ลาพักร้อน'], 'stand-in']);
  assert.match(status.follow, /^[2-9A-Z]{4}-[2-9A-Z]{4}$/);
  const [, none] = await ask('เบิกค่าน้ำมันรถได้เท่าไร');
  assert.deepEqual([none.draft, none.passed, none.from], ['ไม่รู้ ถามฝ่ายบุคคล', true, []]);
  const done = ok(await use.post(`/api/jobs/${status.id}/decision`, { decision: 'approve', draftHash: draft.draftHash }));
  assert.equal(done.state, 'approved');
});

test('ให้แก้ says one of five reasons, and the next round is given what was asked', async () => {
  const use = staff.in(id), { id: job } = ok(await use.post('/api/jobs', { app: 'main', input: { question: 'ลาป่วยได้กี่วัน' } }));
  await settle(app);
  const hash = async () => ok(await use.get(`/api/jobs/${job}/draft`)).draftHash;
  ok(await use.post(`/api/jobs/${job}/decision`, { decision: 'return', why: 'length', reason: '', draftHash: await hash() }));
  await settle(app);
  const { db } = app.context, kept = db.prepare('SELECT why, reason FROM approvals WHERE job_id = ?').get(job) as any;
  assert.deepEqual([kept.why, kept.reason], ['length', 'ยาวหรือสั้นไป']);
  const second = db.prepare("SELECT input_text AS t FROM steps JOIN runs ON runs.id = run_id WHERE job_id = ? AND round = 2 AND kind = 'ai'").get(job) as any;
  assert.match(second.t, /<change>\nยาวหรือสั้นไป/);
});

test('pastVersion: another version changes nothing of the one before, which opens with its own steps and is used again; it can be the draft again', async () => {
  const first = fs.readFileSync(path.join(dirOf(), 'workflows', 'main', 'v1.json'), 'utf8');
  const flow = structuredClone(LEAVE['draft/flow.json']) as any;
  flow.steps[0].onFail.text = 'ไม่มีในโน้ต ส่งให้ฝ่ายบุคคลแล้ว'; flow.steps[2].name = 'พนักงานอ่าน';
  const cases = structuredClone(LEAVE['draft/cases.json']); cases.cases[2].expect = 'ฝ่ายบุคคล';
  await layFiles(maker, id, { 'draft/flow.json': flow, 'draft/cases.json': cases });
  assert.match((await mine.post('/api/draft/publish', {})).data.error, /บอกก่อนว่าเปลี่ยนอะไรจากรุ่น 1/);
  assert.equal(ok(await mine.post('/api/draft/publish', { why: 'บอกว่าส่งต่อแล้ว' })).version, 'v2');
  assert.equal(fs.readFileSync(path.join(dirOf(), 'workflows', 'main', 'v1.json'), 'utf8'), first, 'not a byte of version 1 changed');
  const list = ok(await mine.get('/api/workflows/main')).versions, [v2, v1] = [list.find((v: any) => v.id === 'v2'), list.find((v: any) => v.id === 'v1')];
  assert.deepEqual([v1.flow.steps[2].name, v2.flow.steps[2].name], ['คนถามอ่าน', 'พนักงานอ่าน']);
  ok(await mine.post('/api/evals', { version: 'v2' }));
  ok(await mine.post('/api/versions/live', { version: 'v2', reason: 'ลองรุ่นใหม่', against: 'v1' }));
  assert.match((await mine.post('/api/versions/live', { version: 'v1', reason: 'กลับ', against: 'v2' })).data.error, /ทดสอบ/, 'its cases changed meanwhile: it is tested again first');
  ok(await mine.post('/api/evals', { version: 'v1' }));
  assert.equal(ok(await mine.post('/api/versions/live', { version: 'v1', reason: 'รุ่น 2 ตอบยาวไป', against: 'v2' })).version, 'v1');
  const back = ok(await mine.post('/api/draft/from', { version: 'v1' }));
  await layFiles(maker, id, back.files);
  assert.equal(ok(await mine.get('/api/draft')).lacks.length, 0);
  const again = ok(await mine.post('/api/draft/publish', { why: 'กลับไปเริ่มจากรุ่น 1' })).version, [a, c] = ['v1', again].map((v) => JSON.parse(fs.readFileSync(path.join(dirOf(), 'workflows', 'main', `${v}.json`), 'utf8')));
  assert.deepEqual(c.flow, a.flow, 'the draft from version 1 is version 1');
  // what was typed on a step of the canvas is in a version, and once only when that version becomes the draft again
  const ai = a.flow.steps.find((x: any) => x.kind === 'ai').id, canvas = path.join(dirOf(), 'draft', 'canvas.json'), had = fs.existsSync(canvas) ? fs.readFileSync(canvas) : null; fs.writeFileSync(canvas, JSON.stringify({ branches: [], groups: [], lines: [], loose: [], steps: { [ai]: { constraints: 'End with DONE' } } }));
  const typed = ok(await mine.get('/api/draft')); assert.equal(typed.lacks.length, 0); const v = ok(await mine.post('/api/draft/publish', { why: 'typed on the canvas' })).version, from = ok(await mine.post('/api/draft/from', { version: v })).files['draft/flow.json'].steps.find((x: any) => x.id === ai);
  assert.match(fs.readFileSync(path.join(dirOf(), 'workflows', 'main', `${v}.json`), 'utf8'), /End with DONE/); assert.doesNotMatch(from.does, /End with DONE/); if (had) fs.writeFileSync(canvas, had); else fs.rmSync(canvas);
});

test('too large is refused, not cut: 200 steps, a field of 256 KB', async () => {
  const many = { steps: Array.from({ length: 200 }, (_, i) => ({ ...LEAVE['draft/flow.json'].steps[0], id: `s${i + 1}` })) }, was = (await mine.get(`/api/project-files/${id}`)).data.files['draft/flow.json'].value;
  await layFiles(maker, id, { 'draft/flow.json': many });
  const no = await mine.get('/api/draft');
  assert.deepEqual([no.status, /200 ขั้น/.test(no.data.error)], [413, true]);
  await layFiles(maker, id, { 'draft/flow.json': was });
  const big = await staff.in(id).post('/api/jobs', { app: 'main', input: { question: 'ก'.repeat(90_000) } });
  assert.equal(big.status, 413);
  assert.match((await staff.in(id).post('/api/jobs', { app: 'main', input: { question: 'ก'.repeat(501) } })).data.error, /ใส่ได้ไม่เกิน 500/);
});

test('a person who is taken out loses the app at the next request', async () => {
  const user = (app.context.db.prepare("SELECT id FROM users WHERE username = 'warehouse'").get() as any).id;
  ok(await admin.post(`/api/admin/projects/${id}/members/${user}/remove`, {}));
  assert.equal((await staff.in(id).post('/api/jobs', { app: 'main', input: { question: 'x' } })).status, 404);
});
