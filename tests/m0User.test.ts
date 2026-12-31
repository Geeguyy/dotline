// Team U of M0: what a person may use, the state of their own AI's connection, and what goes into a batch and comes out of it.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { startApp } from '../server/app.ts';
import { loadLatestConfig, seedLatest } from '../server/config.ts';
import { maskPersonalInfo } from '../server/pii.ts';
import { MAX_MESSAGE } from '../server/jobs.ts';
import { inputsOf } from '../server/capability/list.ts';
import { Client, fakeAi, settle, startTestApp, useLive } from './helpers.ts';

// ---------- the server's side: the release in use, in the latest app only ----------
let app: Awaited<ReturnType<typeof startApp>>;
const as = async (username: string) => { const c = new Client(app.url); assert.equal((await c.post('/api/login/trial', { username })).status, 200); return c.in('customer-reply'); };
before(async () => {
  const config = loadLatestConfig({ port: 0, dataDir: path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'touchstone-user-')), 'data'), privateProjectsDir: null, samples: true, claudeBin: '/usr/bin/false', codexBin: '/usr/bin/false' });
  seedLatest(config);
  app = await startApp(config);
});
after(async () => { await app.context.queue.idle(); await new Promise((done) => app.server.close(done)); app.context.db.close(); });

test('every AI word and verdict of a job says how it came to be, also once it was approved, and never which AI', async () => {
  const staff = await as('staff');
  useLive(app, 'v2');
  const send = async (message: string) => { const { id } = (await staff.post('/api/jobs', { message })).data; await settle(app); return id as string; };
  const draftOf = async (id: string) => (await staff.get(`/api/jobs/${id}/draft`)).data;
  const id = await send('ได้รับหมอนอิงเมื่อวาน สีไม่ตรงกับรูป ขอเปลี่ยนเป็นสีเทาได้ไหมคะ'), first = await draftOf(id);
  assert.deepEqual(first.checks.map((c: any) => c.proof), ['code', 'code', 'recorded']);
  assert.equal((await staff.post(`/api/jobs/${id}/decision`, { decision: 'return', reason: 'สั้นลง', draftHash: first.draftHash })).status, 200);
  await settle(app);
  const second = await draftOf(id);
  assert.deepEqual(second.rounds.map((r: any) => r.proof), ['recorded', 'recorded']);
  assert.equal((await staff.post(`/api/jobs/${id}/decision`, { decision: 'approve', draftHash: second.draftHash })).status, 200);
  assert.equal((await staff.get(`/api/jobs/${id}`)).data.finalProof, 'recorded');
  const ai = fakeAi(app, (r) => (r.purpose === 'judge' ? { result: 'pass', reason: 'ตรงนโยบาย' } : { reply: 'รับเรื่องแล้วค่ะ', risk: 'normal', reason: 'ถามทั่วไป' }));
  try {
    const real = await draftOf(await send('มีสีฟ้าไหมคะ'));
    assert.deepEqual([real.rounds[0].proof, real.checks.at(-1).proof, real.recorded], ['real', 'real', false]);
    assert.doesNotMatch(JSON.stringify(real), /claude|codex|opus|"model"/i);
  } finally { ai.restore(); }
});

test('the app on 8982 says no release and no proof to a user, as before', async () => {
  const normal = await startTestApp({ claudeBin: '/usr/bin/false', codexBin: '/usr/bin/false' });
  try {
    const staff = (await normal.login('staff')).in('customer-reply');
    const { id } = (await staff.post('/api/jobs', { message: 'ของยังไม่ถึงเลย ช้ามาก' })).data;
    await settle(normal);
    const draft = (await staff.get(`/api/jobs/${id}/draft`)).data;
    assert.ok(draft.checks.length && ![...draft.checks, ...draft.rounds].some((x: any) => 'proof' in x));
  } finally { await normal.stop(); }
});

// ---------- what goes into a batch ----------
test('numbers and addresses are hidden, what is asked and the number of an order stay', () => {
  for (const [t, n] of [['โทร 081-234-5678 ค่ะ', 1], ['+66 81 234 5678', 1], ['เลขคำสั่งซื้อ 100245', 0], ['ส่งที่ 99/12 หมู่ 4 ต.บางนา 10260 นะคะ', 1], ['บ้านเลขที่ 5 ซอย 3 10110 โทร 0812345678', 2], ['02-123-4567 กับ 0899999999', 2], ['ไม่มีอะไร', 0]] as const) {
    const { text, count } = maskPersonalInfo(t);
    assert.equal(count, n, t); assert.equal(text === t, n === 0, t);
  }
});

// ---------- the contract of an ability, and a form that changes ----------

test('what a job takes and gives, and the limit its contract says is the one that holds', async () => {
  const staff = await as('staff'), { id } = (await staff.post('/api/jobs', { message: 'มีหน้าร้านให้ไปดูของจริงไหมคะ' })).data;
  await settle(app);
  const draft = (await staff.get(`/api/jobs/${id}/draft`)).data, job = (await staff.get(`/api/jobs/${id}`)).data;
  assert.ok(id && typeof draft.draft === 'string' && Array.isArray(draft.checks) && Array.isArray(job.questions));
  assert.equal((inputsOf(undefined) as any).properties.message.maxLength, MAX_MESSAGE);
  assert.equal((await staff.post('/api/jobs', { message: 'ก'.repeat(MAX_MESSAGE + 1) })).status, 400);
});
