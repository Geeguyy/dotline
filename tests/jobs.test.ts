// A job from start to finish through the HTTP API, with recorded AI answers, on v2:
// an older version must keep running as it always did after v3 added steps (the user loop has its own tests).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { createContext } from '../server/app.ts';
import { loadConfig } from '../server/config.ts';
import { recoverInterrupted } from '../server/queue.ts';
import { draftHash } from '../server/workflow.ts';
import { isThaiSentence, settle, startTestApp, useLive } from './helpers.ts';

let app: Awaited<ReturnType<typeof startTestApp>>;
before(async () => { app = await startTestApp(); useLive(app, 'v2'); });
after(async () => { await app.stop(); });

test('send a message: it is drafted, checked 3 ways and waits for you', async () => {
  const staff = await app.login('staff');
  const sent = await staff.post('/api/jobs', { message: 'แจกันที่สั่งไปแตกมาทั้งใบเลย เสียความรู้สึกมาก จะเอาเงินคืนวันนี้เลยได้ไหม' });
  assert.equal(sent.status, 200);
  await settle(app);
  const status = await staff.get(`/api/jobs/${sent.data.id}`);
  assert.equal(status.data.state, 'waiting');
  assert.equal(status.data.canDecide, true);
  const draft = await staff.get(`/api/jobs/${sent.data.id}/draft`);
  assert.ok(draft.data.draft.length > 20);
  assert.deepEqual(draft.data.checks.map((c: any) => c.name), ['ไม่มีคำต้องห้าม', 'ความยาว', 'AI ตรวจความหมาย']);
  assert.ok(draft.data.checks.every((c: any) => c.ok));
});

test('the trace shows every step with time, tokens, estimated money, version and notes', async () => {
  const staff = await app.login('staff');
  const builder = await app.login('builder');
  const sent = await staff.post('/api/jobs', { message: 'สั่งของไปตั้งแต่อาทิตย์ก่อน ยังไม่ถึงเลย ช้ามาก' });
  await settle(app);
  const trace = await builder.get(`/api/jobs/${sent.data.id}/trace`);
  const run = trace.data.runs[0];
  assert.equal(run.version, 'v2');
  assert.deepEqual(run.notesUsed.map((n: any) => n.name).sort(), ['นโยบายร้าน', 'น้ำเสียง']);
  const draftStep = run.steps.find((s: any) => s.kind === 'llm-draft');
  assert.ok(draftStep.tokensIn > 0 && draftStep.tokensOut > 0);
  assert.ok(draftStep.costUsd > 0);
  assert.equal(draftStep.llmMode, 'recorded');
  const rows = await builder.get(`/api/jobs/${sent.data.id}/rows`);
  assert.equal(rows.data.jobs[0].id, sent.data.id);
  assert.equal(rows.data.steps.length, run.steps.length, 'the trace is made of the real rows');
});

test('phone numbers and addresses never reach the database', async () => {
  const staff = await app.login('staff');
  const builder = await app.login('builder');
  const sent = await staff.post('/api/jobs', { message: 'ของแตกค่ะ โทร 081-234-5678 ส่งมาที่ บ้านเลขที่ 9/1 ถนนสายหนึ่ง เขตบางนา 10260' });
  await settle(app);
  const rows = await builder.get(`/api/jobs/${sent.data.id}/rows`);
  const everything = JSON.stringify(rows.data);
  assert.ok(!everything.includes('081-234-5678'));
  assert.ok(!everything.includes('10260'));
  assert.equal(rows.data.jobs[0].masked_count, 2);
});

test('a decision counts only for the draft that was read', async () => {
  const staff = await app.login('staff');
  const sent = await staff.post('/api/jobs', { message: 'สั่งของไปตั้งแต่อาทิตย์ก่อน ยังไม่ถึงเลย ช้ามาก' });
  await settle(app);
  const draft = await staff.get(`/api/jobs/${sent.data.id}/draft`);
  const stale = await staff.post(`/api/jobs/${sent.data.id}/decision`, { decision: 'approve', draftHash: 'old-text' });
  assert.equal(stale.status, 409);
  assert.ok(isThaiSentence(stale.data.error));
  const noReason = await staff.post(`/api/jobs/${sent.data.id}/decision`, { decision: 'return', draftHash: draftHash(draft.data.draft) });
  assert.equal(noReason.status, 400);
  const ok = await staff.post(`/api/jobs/${sent.data.id}/decision`, { decision: 'approve', draftHash: draftHash(draft.data.draft) });
  assert.equal(ok.data.state, 'approved');
  const again = await staff.post(`/api/jobs/${sent.data.id}/decision`, { decision: 'approve', draftHash: draftHash(draft.data.draft) });
  assert.equal(again.status, 409);
});

test('an empty or too long message is refused with a reason', async () => {
  const staff = await app.login('staff');
  const empty = await staff.post('/api/jobs', { message: '   ' });
  assert.equal(empty.status, 400);
  assert.ok(isThaiSentence(empty.data.error));
  const long = await staff.post('/api/jobs', { message: 'ก'.repeat(1501) });
  assert.equal(long.status, 400);
});

test('data stays after the app is closed and opened again; an unfinished job is put back in line', async () => {
  const staff = await app.login('staff');
  const sent = await staff.post('/api/jobs', { message: 'ของยังไม่ถึงเลย' });
  await settle(app);
  // pretend the app died while this job was running
  app.context.db.prepare(`UPDATE jobs SET state = 'running' WHERE id = ?`).run(sent.data.id);
  const config = loadConfig({ dataDir: path.join(app.temp, 'data'), localDir: path.join(app.temp, 'local'), projectsDir: path.join(app.temp, 'projects'), llmMode: 'recorded' });
  const reopened = createContext(config);
  assert.ok(fs.existsSync(path.join(app.temp, 'data', 'dotline.db')));
  assert.equal(recoverInterrupted(reopened), 1);
  const row = reopened.db.prepare('SELECT state FROM jobs WHERE id = ?').get(sent.data.id) as { state: string };
  assert.equal(row.state, 'queued');
  const total = reopened.db.prepare('SELECT COUNT(*) AS n FROM jobs').get() as { n: number };
  assert.ok(total.n >= 2);
  reopened.db.close();
});

test('each trace step shows what went to the AI, what came back, its unit price and when it started', async () => {
  const staff = await app.login('staff');
  const builder = await app.login('builder');
  const sent = await staff.post('/api/jobs', { message: 'ของแตกค่ะ โทร 0812345678' });
  await settle(app);
  const steps = (await builder.get(`/api/jobs/${sent.data.id}/trace`)).data.runs[0].steps;
  const draft = steps.find((s: any) => s.kind === 'llm-draft');
  assert.match(draft.input, /คำสั่งระบบ:/);
  assert.match(draft.input, /\[เบอร์โทรถูกปิด\]/);
  assert.ok(!draft.input.includes('0812345678'), 'the masked message is what the AI got');
  assert.ok(draft.output.length > 20);
  // the model's own price from config/claude-models.json (Sonnet 5.5: $2 in, $10 out), copied into the row
  assert.equal(draft.priceInPerMTok, 2);
  assert.equal(draft.priceOutPerMTok, 10);
  assert.equal(draft.raw.id, draft.id);
  const banned = steps.find((s: any) => s.kind === 'check-banned');
  assert.equal(banned.priceInPerMTok, null, 'a code check has no AI price');
  assert.ok(steps.every((s: any, i: number) => i === 0 || s.offsetMs >= steps[i - 1].offsetMs), 'steps start in order');
});

test('the same request id twice, even at the same moment, makes one job; another person with that id gets their own', async () => {
  const staff = await app.login('staff');
  const builder = await app.login('builder');
  const body = { message: 'สั่งของไปตั้งแต่อาทิตย์ก่อน ยังไม่ถึงเลย ช้ามาก', requestId: 'press-0001-aaaa' };
  const [a, b] = await Promise.all([staff.post('/api/jobs', body), staff.post('/api/jobs', body)]);
  assert.equal(a.status, 200);
  assert.equal(a.data.id, b.data.id);
  const again = await staff.post('/api/jobs', body);
  assert.equal(again.data.id, a.data.id);
  assert.equal(again.data.again, true);
  const rows = app.context.db.prepare(`SELECT COUNT(*) AS n FROM jobs WHERE request_id = ?`).get(body.requestId) as { n: number };
  const other = await builder.post('/api/jobs', body);
  assert.notEqual(other.data.id, a.data.id);
  assert.equal(rows.n, 1);
  const bad = await staff.post('/api/jobs', { ...body, requestId: '../x' });
  assert.equal(bad.status, 400);
  await settle(app);
});
