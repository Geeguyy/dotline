// A job keeps the version of its first finished round to the end, whatever is set live meanwhile; and the room a limit
// holds for it is counted from that version. Nothing extra is stored for it, so a job of an old database is the same.
import assert from 'node:assert/strict';
import { after, afterEach, before, test } from 'node:test';
import { startApp } from '../server/app.ts';
import type { Llm } from '../server/llm.ts';
import { fakeAi, settle, startTestApp, useLive, type Client } from './helpers.ts';

let app: Awaited<ReturnType<typeof startTestApp>>;
let staff: Client, builder: Client, admin: Client;
let realLlm: Llm;
before(async () => {
  app = await startTestApp();
  realLlm = app.context.llm;
  [staff, builder, admin] = [await app.login('staff'), await app.login('builder'), await app.login('admin')];
});
afterEach(() => { app.context.llm = realLlm; useLive(app, 'v2'); });
after(async () => { await app.stop(); });

const LATE = 'ของยังไม่ถึงเลย ช้ามาก เลขคำสั่งซื้อ 100245';
const answers = () => fakeAi(app, (r) => (r.purpose === 'judge' ? { result: 'pass', reason: 'ตรงนโยบาย' } : r.purpose === 'risk' ? { risk: 'normal', reason: 'ทั่วไป' }
  : r.purpose === 'draft-cited' ? { sentences: [{ text: 'ทีมงานจะตรวจกับขนส่งแล้วแจ้งภายใน 1 วันทำการค่ะ', source: 'นโยบายร้าน: ส่งช้า' }] } : { answer: 'ทีมงานจะตรวจกับขนส่งแล้วแจ้งภายใน 1 วันทำการค่ะ' }));
const breaks = () => { app.context.llm = { ...realLlm, ask: async () => { throw new Error('พังให้ดู'); } }; };
const send = async (message = LATE) => { const id = (await staff.post('/api/jobs', { message })).data.id as string; await settle(app); return id; };
const sendBack = async (id: string) => {
  const { draftHash } = (await staff.get(`/api/jobs/${id}/draft`)).data;
  const r = await staff.post(`/api/jobs/${id}/decision`, { decision: 'return', reason: 'สั้นลง', draftHash });
  await settle(app);
  return r;
};
const versions = (id: string) => (app.context.db.prepare('SELECT version FROM runs WHERE job_id = ? ORDER BY round').all(id) as { version: string }[]).map((r) => r.version);
const stateOf = async (id: string) => (await staff.get(`/api/jobs/${id}`)).data.state;

test('a v2 job sent back after v3 is set live stays v2, also when that round breaks and is tried again; a new job is v3', async () => {
  answers();
  useLive(app, 'v2');
  const id = await send();
  useLive(app, 'v3');
  await sendBack(id);
  assert.deepEqual(versions(id), ['v2', 'v2']);
  assert.deepEqual(versions(await send()), ['v3']);
  breaks();
  await sendBack(id);
  assert.equal(await stateOf(id), 'held');
  answers();
  await builder.post(`/api/jobs/${id}/retry`);
  await settle(app);
  assert.deepEqual([versions(id), await stateOf(id)], [['v2', 'v2', 'v2', 'v2'], 'waiting']);
});

test('a job that asked back on v3 goes on with v3 after a roll back to v2', async () => {
  answers();
  useLive(app, 'v3');
  const id = await send('ของยังไม่ถึงเลย ช้ามาก');
  assert.equal(await stateOf(id), 'asking');
  useLive(app, 'v2');
  const { questions } = (await staff.get(`/api/jobs/${id}`)).data;
  await staff.post(`/api/jobs/${id}/answers`, { answers: Object.fromEntries(questions.map((q: any) => [q.id, '100245'])) });
  await settle(app);
  assert.deepEqual([versions(id), await stateOf(id)], [['v3', 'v3'], 'waiting']);
});

test('a first round that never finished ties a job to nothing: its next try takes the version in use then', async () => {
  breaks();
  const id = await send();
  assert.equal((await builder.get(`/api/jobs/${id}`)).data.runsOn, null);
  useLive(app, 'v3');
  answers();
  await builder.post(`/api/jobs/${id}/retry`);
  await settle(app);
  assert.deepEqual(versions(id), ['v2', 'v3']);
});

test('after a restart in the middle of round 2 the job goes on with its own version; an old job follows its latest finished round', async () => {
  answers();
  useLive(app, 'v2');
  const [cut, old] = [await send(), await send()];
  useLive(app, 'v3');
  // the app stopped while round 2 ran: this is what is in the file then
  app.context.db.prepare("INSERT INTO runs (id, job_id, round, workflow, version, notes_used, llm_mode, state, started_at) VALUES ('R-cut', ?, 2, 'draft', 'v2', '[]', 'recorded', 'running', ?)").run(cut, new Date().toISOString());
  app.context.db.prepare("UPDATE jobs SET state = 'running' WHERE id = ?").run(cut);
  // from before this rule: round 1 on v1, round 2 on v2
  app.context.db.prepare("UPDATE runs SET version = 'v1' WHERE job_id = ?").run(old);
  app.context.db.prepare("INSERT INTO runs (id, job_id, round, workflow, version, notes_used, llm_mode, state, draft, passed, started_at) SELECT 'R-old', job_id, 2, workflow, 'v2', notes_used, llm_mode, 'done', draft, passed, started_at FROM runs WHERE job_id = ?").run(old);
  app.context.db.prepare("UPDATE jobs SET state = 'queued' WHERE id = ?").run(old);
  const again = await startApp({ ...app.context.config, port: 0 });
  await again.context.queue.idle();
  await new Promise((resolve) => again.server.close(resolve));
  again.context.db.close();
  assert.deepEqual([versions(cut), versions(old)], [['v2', 'v2', 'v2'], ['v1', 'v2', 'v2']]);
});

test('a limit holds room for the version a job will really use: 2 calls for a v2 job in line, not the 3 of v3', async () => {
  answers();
  useLive(app, 'v2');
  const id = await send();
  useLive(app, 'v3');
  app.context.db.prepare("UPDATE jobs SET state = 'queued' WHERE id = ?").run(id); // in line, and nobody woke the worker yet
  const { calls } = (await admin.get('/api/admin/usage')).data.company.used;
  await admin.put('/api/admin/usage', { scope: 'company', per: 'day', calls: calls + 3 });
  const next = await staff.post('/api/jobs', { message: LATE });
  assert.equal(next.status, 200, 'two calls are held, one is free');
  await settle(app);
  await admin.put('/api/admin/usage', { scope: 'company', per: 'day' });
});

test('the builder and the admin read which version a job runs on and which is in use; the person who sent it reads neither', async () => {
  answers();
  useLive(app, 'v2');
  const id = await send();
  useLive(app, 'v3');
  for (const who of [builder, admin]) { const { runsOn, liveVersion } = (await who.get(`/api/jobs/${id}`)).data; assert.deepEqual([runsOn, liveVersion], ['v2', 'v3']); }
  assert.doesNotMatch(JSON.stringify((await staff.get(`/api/jobs/${id}`)).data), /runsOn|liveVersion|"v[23]"/);
});
