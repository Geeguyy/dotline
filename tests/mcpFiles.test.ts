// Files in and out by MCP: an address that works once, for ten minutes, only for its field or its job, and not after its key was cancelled.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { layFiles, LEAVE, startTestApp, type Client } from './helpers.ts';
import { mcpClient, plainBrain } from './fakes/mcpClient.ts';
import { saveOutput } from '../server/outputs.ts';

const PNG = Buffer.concat([Buffer.from('\x89PNG\r\n\x1a\n', 'latin1'), Buffer.alloc(200, 1)]);
let app: Awaited<ReturnType<typeof startTestApp>>, staff: Client, admin: Client, id = '', made: any, ai: ReturnType<typeof mcpClient>;
const ok = (r: { status: number; data: any }) => { assert.equal(r.status, 200, JSON.stringify(r.data).slice(0, 400)); return r.data; };
const send = async (url: string, bytes: Buffer) => { const r = await fetch(url.replace(/:\d+\//, `:${new URL(app.url).port}/`), { method: 'PUT', body: new Uint8Array(bytes) }); return { status: r.status, data: await r.json() as any }; };
const take = (url: string) => fetch(url.replace(/:\d+\//, `:${new URL(app.url).port}/`));
before(async () => {
  app = await startTestApp({ latest: true, madeMode: 'stand-in' });
  const maker = await app.login('builder2'); [admin, staff] = [await app.login('admin'), await app.login('staff')];
  id = ok(await maker.post('/api/projects', { name: 'ดูรูปของเสีย', about: 'x', from: 'draft' })).id;
  await layFiles(maker, id, { ...LEAVE, 'draft/form.json': { fields: [{ id: 'question', name: 'คำถาม', kind: 'long', must: true, max: 500 }, { id: 'photo', name: 'รูป', kind: 'file', accept: 'image' }] } });
  const mine = maker.in(id); ok(await mine.post('/api/draft/test')); ok(await mine.post('/api/draft/publish', {}));
  ok(await mine.post('/api/reviews', { version: 'v1', note: 'x' })); const w = ok(await admin.get('/api/admin/reviews')).waiting[0]; ok(await admin.post(`/api/admin/reviews/${w.id}/approve`, { against: w.live })); ok(await mine.post('/api/versions/live', { version: 'v1', reason: 'x', against: '' }));
  ok(await admin.post(`/api/admin/access/${id}`, { dept: 'cs', doors: 'both' })); made = ok(await staff.post('/api/my/mcp-keys', {})); ai = mcpClient(app.url, made.key); await ai.start();
});
after(async () => { ai?.close(); await app.stop(); });

test('a file goes in by an address that works once, of the kind its field takes, and into one job', async () => {
  const [one] = (await ai.call('apps_list')).apps; assert.match(one.inputs.properties.photo.description, /call file_slot/);
  assert.equal((await ai.call('file_slot', { app: id, field: 'question', name: 'x.png' })).refused, 'bad_input');
  const wrong = await ai.call('file_slot', { app: id, field: 'photo', name: 'x.png' }); assert.equal((await send(wrong.url, Buffer.from('<script>'))).status, 415); assert.equal((await send(wrong.url, PNG)).status, 404, 'used, whatever came of it');
  const slot = await ai.call('file_slot', { app: id, field: 'photo', name: 'แจกัน.png' }), sent = await send(slot.url, PNG); assert.equal(sent.status, 200, JSON.stringify(sent.data)); assert.deepEqual([sent.data.name, sent.data.bytes], ['แจกัน.png', PNG.length]);
  assert.equal((await send(slot.url, PNG)).status, 404); assert.equal((await take(slot.url)).status, 404, 'nor does it give the file back');
  const inputs = { question: 'ลาพักร้อนได้กี่วัน', photo: sent.data.file_id }, at = await ai.call('job_start', { app: id, schema_version: 1, inputs }); assert.equal(at.state, 'step_due', JSON.stringify(at));
  assert.equal((await ai.call('job_start', { app: id, schema_version: 1, inputs })).refused !== undefined, true, 'one file, one job');
  assert.equal((await ai.call('job_start', { app: id, schema_version: 1, inputs: { ...inputs, photo: 'U-22222222' } })).refused, 'bad_input');
});

test('a result goes out by an address for each file, once, after somebody said yes; nothing of it stands in the database', async () => {
  const slot = await ai.call('file_slot', { app: id, field: 'photo', name: 'a.png' }), file = (await send(slot.url, PNG)).data.file_id, at = await ai.call('job_start', { app: id, schema_version: 1, inputs: { question: 'ลาพักร้อนได้กี่วัน', photo: file } });
  saveOutput(app.context.config, at.job, 'ผล.txt', Buffer.from('ตกลง')); await ai.steps(at.job, plainBrain);
  assert.equal((await ai.call('job_files', { job: at.job })).refused, 'not_decided');
  const d = ok(await staff.in(id).get(`/api/jobs/${at.job}/draft`)); ok(await staff.in(id).post(`/api/jobs/${at.job}/decision`, { decision: 'approve', draftHash: d.draftHash }));
  const { files } = await ai.call('job_files', { job: at.job }); assert.deepEqual(files.map((f: any) => [f.name, f.bytes]), [['ผล.txt', 12]]);
  const got = await take(files[0].url); assert.deepEqual([got.status, await got.text()], [200, 'ตกลง']); assert.equal((await take(files[0].url)).status, 404);
  const token = files[0].url.split('/').at(-1); assert.ok(!JSON.stringify(app.context.db.prepare('SELECT * FROM file_slots').all()).includes(token)); assert.ok(!JSON.stringify(app.context.db.prepare('SELECT * FROM mcp_calls').all()).includes(token));
});

test('late, or its key cancelled since: the address opens nothing', async () => {
  const late = await ai.call('file_slot', { app: id, field: 'photo', name: 'a.png' }), next = await ai.call('file_slot', { app: id, field: 'photo', name: 'a.png' });
  app.context.db.prepare('UPDATE file_slots SET expires_at = ? WHERE used_at IS NULL AND rowid = (SELECT MIN(rowid) FROM file_slots WHERE used_at IS NULL)').run(new Date(Date.now() - 1000).toISOString());
  assert.equal((await send(late.url, PNG)).status, 404); ok(await staff.post(`/api/my/mcp-keys/${made.id}/revoke`)); assert.equal((await send(next.url, PNG)).status, 404);
});
