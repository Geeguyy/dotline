// A person's own AI does a job of the company through MCP: one step at a time, checked by code, decided by a person in the web page, and in the record with its release.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { layFiles, LEAVE, startTestApp, type Client } from './helpers.ts';
import { mcpClient, plainBrain, type Step } from './fakes/mcpClient.ts';

let app: Awaited<ReturnType<typeof startTestApp>>, maker: Client, admin: Client, staff: Client, id = '', key = '', ai: ReturnType<typeof mcpClient>;
const ok = (r: { status: number; data: any }) => { assert.equal(r.status, 200, JSON.stringify(r.data).slice(0, 400)); return r.data; };
const all = (sql: string, ...v: any[]) => (app.context.db.prepare(sql).all(...v) as any[]).map((r) => ({ ...r }));
const REPLY = 'customer-reply';
before(async () => {
  app = await startTestApp({ latest: true, madeMode: 'stand-in' });
  [maker, admin, staff] = [await app.login('builder2'), await app.login('admin'), await app.login('staff')];
  id = ok(await maker.post('/api/projects', { name: 'ถามเรื่องวันลา', about: 'ตอบพนักงานเรื่องวันลา', from: 'draft' })).id;
  await layFiles(maker, id, { ...LEAVE, 'draft/flow.json': { steps: [{ id: 's0', name: 'ถามกลับ', who: 'code', does: '', agent: null, skills: [], tools: [], notes: [], kind: 'ask', asks: [{ when: ['เบิก'], has: 'number', ask: 'เบิกเท่าไร' }] }, ...LEAVE['draft/flow.json'].steps] }, 'draft/cases.json': { cases: LEAVE['draft/cases.json'].cases.slice(0, 2) } });
  const mine = maker.in(id); ok(await mine.post('/api/draft/test')); ok(await mine.post('/api/draft/publish', {}));
  ok(await mine.post('/api/reviews', { version: 'v1', note: 'รุ่นแรก' })); const w = ok(await admin.get('/api/admin/reviews')).waiting[0]; ok(await admin.post(`/api/admin/reviews/${w.id}/approve`, { against: w.live })); ok(await mine.post('/api/versions/live', { version: 'v1', reason: 'x', against: '' }));
  for (const p of [id, REPLY]) ok(await admin.post(`/api/admin/access/${p}`, { dept: 'cs', doors: 'both' }));
  key = ok(await staff.post('/api/my/mcp-keys', { label: 'Claude ของฉัน' })).key;
  ai = mcpClient(app.url, key); await ai.start();
});
after(async () => { ai?.close(); await app.stop(); });

test('the tools and all the app says to a client is English; a department opened the apps, and the key lists them with their form and release', async () => {
  const { tools } = (await ai.request('tools/list')).result;
  assert.deepEqual(tools.map((t: any) => t.name), ['apps_list', 'job_start', 'step_next', 'step_submit', 'job_answer', 'job_status', 'job_result', 'file_slot', 'job_files']);
  assert.doesNotMatch(JSON.stringify(tools), /[\u0E00-\u0E7F]/);
  const { apps } = await ai.call('apps_list'), leave = apps.find((a: any) => a.app === id);
  assert.deepEqual(apps.map((a: any) => a.app).sort(), [REPLY, id].sort());
  assert.deepEqual([leave.release, leave.schema_version, leave.on_trial, leave.inputs.required], ['v1', 1, true, ['question']]);
});

test('a whole job: only the step that is due is told, code checks it, a person decides in the web page, and then the result goes out', async () => {
  const at = await ai.call('job_start', { app: id, schema_version: 1, inputs: { question: 'ลาพักร้อนได้กี่วัน' } });
  assert.deepEqual([at.state, at.release, at.step, at.of_steps], ['step_due', 'v1', 2, 4], JSON.stringify(at));
  const step: Step = await ai.call('step_next', { job: at.job });
  assert.match(step.content, /ปีละ 10 วันทำการ/); assert.match(step.instructions, /You do one step/);
  assert.doesNotMatch(JSON.stringify(step), /บอกที่มา|คนถามอ่าน/, 'nothing of the steps after it');
  assert.deepEqual((await ai.call('step_next', { job: at.job })).turn, step.turn, 'asked twice, it is the same turn');
  const seen = ok(await staff.in(id).get(`/api/jobs/${at.job}`));
  assert.deepEqual([seen.state, seen.canDecide, seen.client.name], ['running', false, 'pretend-ai 1.0']);
  const done = await ai.call('step_submit', { job: at.job, turn: step.turn, answer: { known: true, answer: 'ลาพักร้อนได้ปีละ 10 วันทำการค่ะ', notes: ['ลาพักร้อน'] } });
  assert.equal(done.state, 'waits_for_a_person');
  assert.equal((await ai.call('job_result', { job: at.job })).refused, 'not_decided');
  const draft = ok(await staff.in(id).get(`/api/jobs/${at.job}/draft`));
  assert.deepEqual([draft.draft, draft.passed, draft.proof, draft.from], ['ลาพักร้อนได้ปีละ 10 วันทำการค่ะ', true, 'client', ['ลาพักร้อน']]);
  ok(await staff.in(id).post(`/api/jobs/${at.job}/decision`, { decision: 'approve', draftHash: draft.draftHash }));
  const result = await ai.call('job_result', { job: at.job });
  assert.deepEqual([result.result, result.release, result.decided_by], ['ลาพักร้อนได้ปีละ 10 วันทำการค่ะ', 'v1', 'Mali Kaewsai']);
  assert.deepEqual(all('SELECT door, state FROM jobs WHERE id = ?', at.job), [{ door: 'mcp', state: 'approved' }]);
  assert.deepEqual(all("SELECT steps.step, steps.llm_mode, model, tokens_in, cost_usd FROM steps JOIN runs ON runs.id = run_id WHERE job_id = ? AND steps.llm_mode IS NOT NULL", at.job), [{ step: 's1', llm_mode: 'client', model: 'pretend-ai 1.0', tokens_in: 0, cost_usd: 0 }]);
  assert.equal(ok(await admin.get('/api/admin/usage?per=day')).company.used.calls, 0, 'no AI of the company was used');
});

test('missing information: the questions go to the person, and their words bring the job on; what the notes do not hold gets the answer set beforehand', async () => {
  const at = await ai.call('job_start', { app: id, schema_version: 1, inputs: { question: 'เบิกค่ารถได้ไหม' } });
  assert.deepEqual([at.state, at.questions.map((q: any) => q.question)], ['needs_answers', ['เบิกเท่าไร']]);
  const on = await ai.call('job_answer', { job: at.job, answers: { [at.questions[0].id]: '4500 บาท' } });
  assert.equal(on.state, 'step_due', JSON.stringify(on));
  const { now } = await ai.steps(at.job, () => ({ known: false, answer: '', notes: [] }));
  assert.equal(now.state, 'waits_for_a_person');
  assert.equal(ok(await staff.in(id).get(`/api/jobs/${at.job}/draft`)).draft, 'ไม่รู้ ถามฝ่ายบุคคล');
});

test('what does not exist: a source that is no note stops the job, and the person is told why', async () => {
  const at = await ai.call('job_start', { app: id, schema_version: 1, inputs: { question: 'ลาป่วยได้กี่วัน' } });
  const { now } = await ai.steps(at.job, () => ({ known: true, answer: 'ลาป่วยได้ 90 วัน', notes: ['ระเบียบที่ไม่มีจริง'] }));
  assert.equal(now.state, 'stopped'); assert.match(now.tell_the_person, /ระเบียบที่ไม่มีจริง/);
  assert.equal((await ai.call('job_result', { job: at.job })).refused, 'not_decided');
});

test('the reply workflow of before runs the same way, and a draft sent back comes to the client again with the reason', async () => {
  const at = await ai.call('job_start', { app: REPLY, schema_version: 1, inputs: { message: 'แจกันแตก ขอเงินคืนวันนี้ เลขคำสั่งซื้อ 100245 แนบรูปแล้วค่ะ' } });
  const first = await ai.steps(at.job, plainBrain);
  assert.equal(first.now.state, 'waits_for_a_person', JSON.stringify(first.now));
  const who = staff.in(REPLY), draft = ok(await who.get(`/api/jobs/${at.job}/draft`));
  ok(await who.post(`/api/jobs/${at.job}/decision`, { decision: 'return', why: 'length', reason: 'ขอสั้นกว่านี้', draftHash: draft.draftHash }));
  const again = await ai.steps(at.job, plainBrain);
  assert.match(again.seen.map((s) => s.content).join('\n'), /ขอสั้นกว่านี้/);
  assert.equal(all('SELECT COUNT(*) AS n FROM runs WHERE job_id = ?', at.job)[0].n, 2);
});
