// ONCE, point 8: the real file is given in the person's own AI when the workflow runs. dotline keeps what it is (name, kind, size, fingerprint), checked against the field, and takes neither the file nor its path. In a test session and in a job.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { layFiles, LEAVE, startTestApp, type Client } from './helpers.ts';
import { mcpClient, plainBrain } from './fakes/mcpClient.ts';

let app: Awaited<ReturnType<typeof startTestApp>>, me: Client; const open: ReturnType<typeof mcpClient>[] = [];
const ok = (r: { status: number; data: any }) => { assert.equal(r.status, 200, JSON.stringify(r.data).slice(0, 400)); return r.data; };
const client = async (key: string) => { const c = mcpClient(app.url, key, 'codex', '1'); open.push(c); await c.start(); return c; }, SHA = 'ab'.repeat(32), PATH = ['', 'Users', 'somebody', 'meeting.wav'].join('/'), FILE = { name: 'meeting.wav', kind: 'sound', bytes: 48_211_034, sha256: SHA };
const uploads = () => app.context.db.prepare('SELECT * FROM uploads').all() as any[], onDisk = () => { const d = path.join(app.context.config.dataDir, 'uploads'); return fs.existsSync(d) ? fs.readdirSync(d) : []; };
const FORM = { fields: [{ id: 'rec', name: 'Recording', kind: 'file', accept: 'sound', must: true }, { id: 'note', name: 'Note', kind: 'long' }] };
const draft = async (name: string, steps: object[]) => { const id = ok(await me.post('/api/projects', { name, about: '', from: 'draft' })).id as string; await layFiles(me, id, { 'draft/flow.json': { steps }, 'draft/form.json': FORM, 'draft/cases.json': { cases: [] } }); return id; };
const AI = { id: 'cut', name: 'Cut', who: 'ai', kind: 'ai', where: 'client', does: 'Cut the recording.' }, GATE = { id: 'end', name: 'Read it', who: 'person', kind: 'gate', does: 'Is it right?' };
before(async () => { app = await startTestApp({ latest: true, madeMode: 'stand-in' }); me = await app.login('builder'); });
after(async () => { for (const c of open) c.close(); await app.stop(); });

test('a session of a draft that takes a file: the AI says what the file is, every step and the page have it, and no file and no path is kept', async () => {
  const id = await draft('Takes a recording', [AI, GATE]), s = ok(await me.post(`/api/studio/projects/${id}/sessions`)), ai = await client(s.key), [a] = (await ai.call('apps_list')).apps, f = a.inputs.properties.rec;
  assert.deepEqual([f.type, f.required, f.properties.kind.enum], ['object', ['name', 'kind', 'bytes', 'sha256'], ['sound']]); assert.match(f.description, /wav/); assert.doesNotMatch(f.description, /file_slot/, 'a session takes no upload');
  const j = await ai.call('job_start', { app: id, schema_version: a.schema_version, inputs: { rec: FILE, note: 'The start only' } }); assert.equal(j.state, 'step_due', JSON.stringify(j));
  const step = await ai.call('step_next', { job: j.job }); assert.deepEqual(step.files, [{ field: 'rec', ...FILE }]);
  const slot = await ai.call('file_slot', { app: id, field: 'rec', name: 'meeting.wav' }); assert.equal(slot.refused, 'bad_input'); assert.match(slot.message, /test session keeps no file.*name, kind, bytes and sha256/, 'the field does take a file: it is the session that keeps none');
  const job = ok(await me.get(`/api/studio/projects/${id}/sessions/${s.id}`)).work[0]; assert.deepEqual(job.handed, [{ field: 'rec', name: 'Recording', file: FILE }]); assert.equal(job.input.rec, 'meeting.wav'); assert.deepEqual(onDisk(), []);
  assert.deepEqual(uploads().map((u) => [u.job_id, u.name, u.kind, u.bytes, u.sha256]), [[j.job, 'meeting.wav', 'wav', FILE.bytes, SHA]], 'kept with the run');
});
test('what does not fit is refused with words the AI can act on, and nothing is kept', async () => {
  const id = await draft('Refuses', [AI, GATE]), s = ok(await me.post(`/api/studio/projects/${id}/sessions`)), ai = await client(s.key), was = uploads().length;
  const no = async (rec: unknown, words: RegExp) => { const r = await ai.call('job_start', { app: id, schema_version: 1, inputs: { rec } }); assert.equal(r.refused, 'bad_input', JSON.stringify(r)); assert.match(r.message, words); assert.ok(r.tell_the_person); assert.equal(uploads().length, was); };
  await no(PATH, /name, kind, bytes and sha256/); await no({ ...FILE, path: PATH }, /path.*leave it out/i); await no({ ...FILE, name: PATH }, /name only/i);
  await no({ ...FILE, name: 'slides.pdf' }, /wav, mp3/); await no({ ...FILE, kind: 'video' }, /sound/); await no({ ...FILE, bytes: 3 * 1024 ** 3 }, /2 GB/); await no({ ...FILE, bytes: 0 }, /size in bytes/); await no({ ...FILE, sha256: 'short' }, /shasum -a 256/); await no(undefined, /rec/);
  assert.equal((await ai.call('job_start', { app: id, schema_version: 1, inputs: { rec: FILE } })).state, 'step_due');
});
test('the same request again is the same job, and leaves no second record', async () => {
  const id = await draft('Twice', [AI, GATE]), s = ok(await me.post(`/api/studio/projects/${id}/sessions`)), ai = await client(s.key), was = uploads().length, ask = { app: id, schema_version: 1, inputs: { rec: FILE }, request_id: 'the-same-1' };
  const [a, b] = [await ai.call('job_start', ask), await ai.call('job_start', ask)]; assert.equal(a.job, b.job, JSON.stringify(b)); assert.equal(uploads().length, was + 1);
});
test('a tool of dotline that reads the file itself needs the file: such a session is still refused, and says so', async () => {
  const id = await draft('Reads it here', [{ id: 't', name: 'Measure', who: 'code', kind: 'tool', tool: 'made:measure@1', with: { rec: 'field:rec' }, put: 'facts' }, GATE]), r = await me.post(`/api/studio/projects/${id}/sessions`);
  assert.equal(r.status, 409); assert.ok(['needs_files', 'draft_lacks'].includes(r.data.code), JSON.stringify(r.data));
});
test('a job of a released app takes the same record, and an upload by an address still works beside it', async () => {
  const maker = await app.login('builder2'), admin = await app.login('admin'), staff = await app.login('staff'), id = ok(await maker.post('/api/projects', { name: 'Reads a picture', about: 'x', from: 'draft' })).id as string;
  await layFiles(maker, id, { ...LEAVE, 'draft/form.json': { fields: [{ id: 'question', name: 'คำถาม', kind: 'long', must: true, max: 500 }, { id: 'photo', name: 'รูป', kind: 'file', accept: 'image' }] } }); const mine = maker.in(id);
  ok(await mine.post('/api/draft/test')); ok(await mine.post('/api/draft/publish', {})); ok(await mine.post('/api/reviews', { version: 'v1', note: 'x' })); const wait = ok(await admin.get('/api/admin/reviews')).waiting[0]; ok(await admin.post(`/api/admin/reviews/${wait.id}/approve`, { against: wait.live })); ok(await mine.post('/api/versions/live', { version: 'v1', reason: 'x', against: '' })); ok(await admin.post(`/api/admin/access/${id}`, { dept: 'cs', doors: 'both' }));
  const ai = await client(ok(await staff.post('/api/my/mcp-keys', {})).key), j = await ai.call('job_start', { app: id, schema_version: 1, inputs: { question: 'ลาพักร้อนได้กี่วัน', photo: { name: 'cup.png', kind: 'image', bytes: 900, sha256: SHA } } }); assert.equal(j.state, 'step_due', JSON.stringify(j));
  assert.equal((await ai.steps(j.job, plainBrain)).now.state, 'waits_for_a_person'); assert.deepEqual(onDisk(), []); assert.deepEqual(uploads().filter((u) => u.job_id === j.job).map((u) => [u.field, u.name, u.sha256]), [['photo', 'cup.png', SHA]], 'it is not dropped in silence');
  assert.match((await ai.call('file_slot', { app: id, field: 'photo', name: 'a.png' })).url, /mcp-file/);
});
// Real answers of Architect 3 in the exam, 30 Dec 2026: the AI of the person makes a file, and the draft could not be tested because a client step gave no file
test('a step of the outside AI hands back a file as what it is: asked for typed, refused when it does not fit, read by the next step, and unproved until a person looks', async () => {
  const id = await draft('Gives a file', [{ ...AI, outputs: [{ id: 'clip', name: 'Clip', kind: 'sound' }, { id: 'seconds', name: 'Seconds', kind: 'number' }] }, { ...AI, id: 'tell', name: 'Tell', does: 'Tell what was made.' }, GATE]);
  const s = ok(await me.post(`/api/studio/projects/${id}/sessions`)), ai = await client(s.key), a = (await ai.call('apps_list')).apps[0], j = await ai.call('job_start', { app: id, schema_version: a.schema_version, inputs: { rec: FILE } });
  const step = await ai.call('step_next', { job: j.job }), asks = step.answer_schema.properties.outputs.properties.clip; assert.deepEqual([asks.type, asks.required, asks.properties.kind.enum], ['object', ['name', 'kind', 'bytes', 'sha256'], ['sound']]);
  const give = (clip: unknown) => ai.call('step_submit', { job: j.job, turn: step.turn, answer: { answer: 'Cut.', outputs: { clip, seconds: 58 } } });
  for (const [bad, words] of [[{ ...FILE, name: PATH }, /name only/i], [{ ...FILE, sha256: 'x' }, /sha256/], [{ ...FILE, name: 'a.txt' }, /does not end so/], ['clip.wav', /must be object/]] as [unknown, RegExp][]) { const r = await give(bad); assert.equal(r.refused, 'bad_answer', JSON.stringify(r)); assert.match(r.message, words); }
  const next = await give({ ...FILE, name: 'cut.wav' }); assert.equal(next.refused, undefined, JSON.stringify(next)); const two = await ai.call('step_next', { job: j.job }); assert.match(two.content, /cut\.wav/); assert.deepEqual(onDisk(), []);
  const proof = ok(await me.get(`/api/studio/projects/${id}/sessions/${s.id}`)).work[0].proof as any[]; assert.deepEqual(proof.filter((p) => /Clip|Seconds/.test(p.rule)).map((p) => [p.checked, p.verdict]), [['nobody', 'unproved'], ['dotline', 'pass']]);
});
