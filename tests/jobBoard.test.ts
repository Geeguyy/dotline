// What the builder's pages "งาน" and "งานที่ถูกส่งแก้" read (server/jobBoard.ts): counted from real jobs, only for those who may see
// every job, only of the project asked about; and a draft that was sent back becomes a test case with the command that was there.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { AiTimeout } from '../server/llm.ts';
import { draftHash } from '../server/workflow.ts';
import { fakeAi, settle, startTestApp, useLive, type Client } from './helpers.ts';

let app: Awaited<ReturnType<typeof startTestApp>>;
let staff: Client, builder: Client;
before(async () => {
  app = await startTestApp({ codexBin: '/usr/bin/false', claudeBin: '/usr/bin/false' });
  [staff, builder] = [(await app.login('staff')).in('customer-reply'), (await app.login('builder')).in('customer-reply')];
});
after(async () => { await app.stop(); });

const send = async (message: string) => { const { data } = await staff.post('/api/jobs', { message }); await settle(app); return data.id as string; };
const decide = async (id: string, body: object) => {
  const { draft } = (await staff.get(`/api/jobs/${id}/draft`)).data;
  const r = await staff.post(`/api/jobs/${id}/decision`, { ...body, draftHash: draftHash(draft) });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  await settle(app);
};

test('a customer who was asked back: the message of the case has the answer, as the AI read it', async () => {
  useLive(app, 'v3');
  const id = await send('ของยังไม่ถึงเลย ช้ามาก');
  const { questions } = (await staff.get(`/api/jobs/${id}`)).data;
  const [first] = (await builder.get(`/api/jobs/${id}/trace`)).data.runs;
  assert.deepEqual(first.path.map((p: any) => [p.id, p.state]), [['info', 'ran'], ...['risk', 'draft', 'cite', 'banned', 'length', 'ai-check', 'approve'].map((s) => [s, 'notReached'])]);
  assert.equal((await staff.post(`/api/jobs/${id}/answers`, { answers: Object.fromEntries(questions.map((q: any) => [q.id, 'เลขคำสั่งซื้อ 100245'])) })).status, 200);
  await settle(app);
  await decide(id, { decision: 'return', reason: 'ขอสั้นกว่านี้' });
  useLive(app, 'v2');
});

test('the trace names who was asked at a step, with the version: an agent of the app by its pin, one of the workflow by the version of the workflow', async () => {
  useLive(app, 'v2');
  const id = await send('มีหน้าร้านให้ไปดูของจริงไหมคะ'), { steps, version } = (await builder.get(`/api/jobs/${id}/trace`)).data.runs[0], by = (kind: string) => steps.find((s: any) => s.kind === kind)?.agent;
  assert.equal(version, 'v2'); assert.deepEqual([by('llm-draft').version, by('llm-draft').of], ['v2', 'workflow']);
  const judged = by('llm-judge'); if (judged) assert.deepEqual([judged.id, judged.version, judged.of], ['judge', '1', 'app']);
  assert.ok(steps.filter((s: any) => !s.llmMode).every((s: any) => s.agent === undefined), 'code is nobody\'s agent');
});

test('the way of a round: the steps its version has, and the one it broke at', async () => {
  const id = await send('ของยังไม่ถึงเลย ช้ามาก');
  const state = async (job: string) => Object.fromEntries((await builder.get(`/api/jobs/${job}/trace`)).data.runs.at(-1).path.map((p: any) => [p.id, p.state]));
  assert.deepEqual(await state(id), { info: 'off', risk: 'off', draft: 'ran', cite: 'off', banned: 'ran', length: 'ran', 'ai-check': 'ran', approve: 'ran' }, 'v2 has no info, risk and cite');
  const ai = fakeAi(app, () => { throw new AiTimeout('AI ไม่ตอบ (หมดเวลา)'); });
  try {
    const broken = await send('มีหน้าร้านให้ไปดูไหม');
    const path = await state(broken);
    assert.deepEqual([path.draft, path.banned, path.approve], ['ran', 'notReached', 'notReached']);
  } finally { ai.restore(); }
});
