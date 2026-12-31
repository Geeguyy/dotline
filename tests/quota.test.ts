// Limits per day and month, for the company, a project or a person: a full one stops new work with words a person understands,
// never a job that is running or a round sent back; what was used is the sum of the steps; money only for the ways paid per use.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { sendTry, fakeAi, isThaiSentence, settle, startTestApp, type Client } from './helpers.ts';

let app: Awaited<ReturnType<typeof startTestApp>>;
let staff: Client, builder: Client, admin: Client;
before(async () => {
  app = await startTestApp({ claudeBin: '/usr/bin/false', codexBin: '/usr/bin/false' });
  [staff, builder, admin] = [await app.login('staff'), await app.login('builder'), await app.login('admin')];
});
after(async () => { await app.stop(); });
const LATE = 'สั่งของไปตั้งแต่อาทิตย์ก่อน ยังไม่ถึงเลย ช้ามาก';
const idOf = (username: string) => (app.context.db.prepare('SELECT id FROM users WHERE username = ?').get(username) as { id: number }).id;
const send = (as = staff) => as.post('/api/jobs', { message: LATE });
const limit = (scope: string, id: unknown, values: Record<string, unknown>, per = 'day') => admin.put('/api/admin/usage', { scope, id, per, ...values });
const page = async (per = 'day') => (await admin.get(`/api/admin/usage?per=${per}`)).data;
const steps = () => app.context.db.prepare("SELECT COUNT(*) AS calls, SUM(tokens_in + tokens_out) AS tokens FROM steps JOIN runs ON runs.id = run_id JOIN jobs ON jobs.id = job_id WHERE steps.llm_mode IS NOT NULL AND project IN ('customer-reply')").get() as { calls: number; tokens: number };

test('the third job of a limit of two is refused in words, and the page of the front keeps working', async () => {
  assert.equal((await limit('company', null, { jobs: 2 })).status, 200);
  assert.deepEqual([(await send()).status, (await send()).status], [200, 200]);
  const third = await send();
  assert.equal(third.status, 429);
  assert.equal(third.data.error, 'วันนี้ส่งงานครบจำนวนที่บริษัทตั้งไว้แล้ว (2 งาน) ส่งได้อีกพรุ่งนี้ หรือแจ้งผู้ดูแลของคุณ');
  await settle(app);
  assert.equal((await staff.get('/api/jobs')).data.length, 2, 'the refused job was not kept');
});

test('a full limit never cuts a job already sent: it is answered, sent back, runs again, and its tokens count', async () => {
  const [job] = (await staff.get('/api/jobs')).data;
  const before = steps();
  const draft = (await staff.get(`/api/jobs/${job.id}/draft`)).data;
  const back = await staff.post(`/api/jobs/${job.id}/decision`, { decision: 'return', reason: 'สั้นกว่านี้', draftHash: draft.draftHash });
  assert.equal(back.status, 200, JSON.stringify(back.data));
  await settle(app);
  const now = steps();
  assert.ok(now.calls > before.calls, 'the round ran');
  const { company, projects } = await page();
  assert.deepEqual([company.used.jobs, company.used.calls, company.used.tokens], [2, now.calls, now.tokens]);
  assert.deepEqual(projects.find((p: any) => p.id === 'customer-reply').used, company.used);
  assert.equal(company.state, 'full');
});

test('trial jobs are not jobs of the day, but their AI calls count and an AI limit stops them', async () => {
  const before = (await page()).company.used;
  assert.equal((sendTry(app, 'builder', 'customer-reply', 'v2', LATE)).status, 200, 'the limit on jobs does not stop a trial');
  await settle(app);
  const used = (await page()).company.used;
  assert.equal(used.jobs, before.jobs);
  assert.ok(used.calls > before.calls);
  // sent under the limit, and the limit is made full while it waits: it still goes to its end
  await limit('company', null, {});
  const running = await send();
  assert.equal(running.status, 200);
  await limit('company', null, { calls: 1 });
  await settle(app);
  assert.equal((await staff.get(`/api/jobs/${running.data.id}`)).data.state, 'waiting');
  for (const r of [sendTry(app, 'builder', 'customer-reply', 'v2', LATE), await builder.post('/api/workflows/draft/try', { version: 'v2', message: LATE }), await builder.post('/api/evals', { version: 'v2' }), await send()]) {
    assert.equal(r.status, 429, JSON.stringify(r.data));
    assert.match(r.data.error, /ใช้ AI ครบจำนวนที่บริษัทตั้งไว้แล้ว/);
  }
  await limit('company', null, {});
  assert.equal((await send()).status, 200, 'an empty form takes the limit away');
  await settle(app);
});

test('limits of one project and one person say whose they are, and stop only them', async () => {
  const mine = (await page()).people.find((p: any) => p.id === String(idOf('staff'))).used.jobs;
  await limit('user', idOf('staff'), { jobs: mine }, 'month');
  assert.match((await send()).data.error, /^เดือนนี้คุณส่งงานครบจำนวนที่ตั้งไว้ให้คุณแล้ว .*เดือนหน้า/);
  assert.equal((await send(admin.in('customer-reply'))).status, 200);
  await limit('user', idOf('staff'), {}, 'month');
  await limit('project', 'customer-reply', { jobs: 1 });
  assert.match((await send()).data.error, /งานของโปรเจกต์นี้ครบจำนวนที่ตั้งไว้แล้ว/);
  await limit('project', 'customer-reply', {});
  await settle(app);
});

test('money is counted only for ways paid per use; an account is in its plan', async () => {
  const ai = fakeAi(app, () => ({ answer: 'สวัสดีค่ะ', citations: [], ok: true, reason: '' }));
  await send();
  await settle(app);
  ai.restore();
  const { used } = (await page()).company;
  assert.ok(used.planCalls > 0);
  assert.deepEqual([used.apiUsd, used.apiCalls], [0, 0]);
  app.context.db.prepare("UPDATE steps SET llm_mode = 'claude-api', cost_usd = 0.42 WHERE id = (SELECT MAX(id) FROM steps WHERE llm_mode = 'claude-local')").run();
  assert.equal((await page()).company.used.apiUsd, 0.42);
  await limit('company', null, { apiUsd: 0.4 });
  assert.equal((await send()).status, 429);
  await limit('company', null, {});
});

test('only the admin of the company sets them, with numbers that make sense, and every change is in the log', async () => {
  for (const c of [staff, builder]) for (const r of [await c.get('/api/admin/usage'), await c.put('/api/admin/usage', { scope: 'company', per: 'day', jobs: 1 })]) assert.equal(r.status, 403);
  for (const jobs of [0, -1, 1.5, 'มาก']) { const r = await limit('company', null, { jobs }); assert.equal(r.status, 400, String(jobs)); assert.ok(isThaiSentence(r.data.error)); }
  assert.equal((await limit('planet', null, { jobs: 1 })).status, 400);
  assert.equal((await limit('project', 'clinic-faq', { jobs: 1 })).status, 404);
  assert.equal((await limit('user', idOf('clinic-staff'), { jobs: 1 })).status, 404);
  const clinic = await app.login('clinic-admin');
  await clinic.put('/api/admin/usage', { scope: 'company', per: 'day', jobs: 7 });
  assert.equal((await page()).company.limit, null, 'the limit of one company is not the limit of the other');
  await limit('project', 'customer-reply', { jobs: 200, calls: 500 });
  const [row] = (await admin.get('/api/admin/log?kind=quota')).data.rows;
  assert.deepEqual([row.what, row.about], ['ตั้งโควตา', 'ตอบลูกค้าตามนโยบาย ต่อวัน: งาน 200 · เรียก AI 500 ครั้ง']);
});
