// The quality loop, its proof: three ways on the same cases, an important case that cannot be let down, and cases that whoever builds never reads.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { quiet } from '../server/compare/ways.ts';
import { layFiles, LEAVE, sendAndSetLive, startTestApp, type Client } from './helpers.ts';

let app: Awaited<ReturnType<typeof startTestApp>>, maker: Client, admin: Client, staff: Client, id = '', mine: Client, reply: Client;
const ok = (r: { status: number; data: any }) => { assert.equal(r.status, 200, JSON.stringify(r.data).slice(0, 400)); return r.data; };
const db = () => app.context.db;
before(async () => {
  app = await startTestApp({ latest: true, madeMode: 'stand-in' });
  [maker, admin, staff] = [await app.login('builder2'), await app.login('admin'), await app.login('warehouse')];
  id = ok(await maker.post('/api/projects', { name: 'ถามเรื่องวันลา', about: 'ตอบพนักงานเรื่องวันลา', from: 'draft' })).id; mine = maker.in(id); reply = (await app.login('builder')).in('customer-reply');
  await layFiles(maker, id, LEAVE);
  ok(await mine.post('/api/draft/test')); ok(await mine.post('/api/draft/publish', {}));
  ok(await sendAndSetLive(mine, admin, 'v1'));
  ok(await admin.post(`/api/admin/projects/${id}/members`, { userId: (db().prepare("SELECT id FROM users WHERE username = 'warehouse'").get() as any).id, role: 'user' }));
});
after(async () => { await quiet(); await app.stop(); });
/** a version whose answer to what the notes do not hold is another one: the third case falls */
async function worse(text = 'ตอบไม่ได้ค่ะ') {
  const flow = structuredClone(LEAVE['draft/flow.json']) as any; flow.steps[0].onFail.text = text;
  await layFiles(maker, id, { 'draft/flow.json': flow });
  return ok(await mine.post('/api/draft/publish', { why: `เปลี่ยนคำตอบที่ตั้งไว้เป็น ${text}` })).version as string;
}
const mark = (case_: string, on = true) => mine.post('/api/evals/important', { id: case_, on, ...(on ? {} : { why: 'ไม่ใช่เรื่องใหญ่แล้ว' }) });

test('importantCase: one that the version in use gets right and the new one does not refuses it, whatever the total, and names the case; the mark makes no test old; going back is always allowed, and the log says without evidence', async () => {
  ok(await mark('C-3'));
  assert.equal(ok(await mine.get('/api/evals?version=v1')).score.fresh, true, 'a mark changes who may be let down, not what is asked');
  const v2 = await worse();
  const run = ok(await mine.post('/api/evals', { version: v2 }));
  assert.deepEqual(run.results.map((r: any) => r.right), [true, true, false]);
  for (const no of [await mine.post('/api/versions/live', { version: v2, reason: 'ลอง', against: 'v1' }), await mine.post('/api/reviews', { version: v2, note: 'ขอดู' })]) { assert.equal(no.status, 409); assert.match(no.data.error, /เคสสำคัญ "ไม่มีในโน้ต" \(C-3\) v1 ทำถูก รุ่นนี้ไม่ถูก/); }
  assert.match(ok(await mine.get(`/api/versions/delivery?version=${v2}`)).cannot, /เคสสำคัญ/);
  // taking the case out of use is no way around it: nothing refuses that, but a second person has to read it, and what it lets go
  const cases = structuredClone(LEAVE['draft/cases.json']) as any; cases.cases[2] = { ...cases.cases[2], important: true, off: 'ไม่เกี่ยว' };
  await layFiles(maker, id, { 'draft/cases.json': cases }); ok(await mine.post('/api/evals', { version: v2 }));
  const why = await mine.post('/api/versions/live', { version: v2, reason: 'ลอง', against: 'v1' });
  assert.match(why.data.error, /ต้องมีคนที่สองดูก่อน[\s\S]*เลิกใช้เคสสำคัญ "ไม่มีในโน้ต"/);
  ok(await sendAndSetLive(mine, admin, v2));
  assert.equal(ok(await mine.post('/api/versions/rollback', { reason: 'ตอบแย่ลง', against: v2 })).version, 'v1');
  const log = ok(await admin.get('/api/admin/log')).rows.find((e: any) => e.action === 'version.rollback');
  assert.match(log.about, /ย้อนโดยไม่มีหลักฐานใหม่/, 'the cases are others than those version 1 was tested on');
  cases.cases[2].off = null; await layFiles(maker, id, { 'draft/cases.json': cases });
});

test('a case may ask for a question back, and a judged answer that fills the form half says so', async () => {
  const cases = structuredClone(LEAVE['draft/cases.json']) as any, flow = structuredClone(LEAVE['draft/flow.json']) as any;
  flow.steps.unshift({ id: 'q', name: 'ถามกลับ', who: 'code', kind: 'ask', does: '', agent: null, skills: [], tools: [], notes: [], asks: [{ when: ['ลา'], has: ['ลาพักร้อน', 'ลาป่วย'], ask: 'ลาแบบไหนคะ' }] });
  cases.cases.push({ id: 'C-4', name: 'ไม่บอกว่าลาแบบไหน', given: 'อยากลา', want: 'ask', off: null }, { id: 'C-5', name: 'ตอบผิด', input: {}, given: '', reply: 'ลาได้ 99 วัน', want: 'reject', off: null });
  await layFiles(maker, id, { 'draft/cases.json': cases, 'draft/flow.json': flow });
  const r = ok(await mine.post('/api/draft/test')), of = (c: string) => r.results.find((x: any) => x.id === c);
  assert.deepEqual([of('C-4').right, of('C-4').got], [true, 'ask']);
  assert.deepEqual([of('C-5').right, /ใส่ไม่ครบตามฟอร์ม: คำถาม/.test(of('C-5').why)], [false, true]);
  await layFiles(maker, id, { 'draft/cases.json': LEAVE['draft/cases.json'], 'draft/flow.json': LEAVE['draft/flow.json'] });
});

test('a job that was sent back becomes a case that asks again: the words its answer lacked are looked for, and the job is known to be kept', async () => {
  assert.match((await mine.post('/api/evals/cases', { message: 'ลากิจได้กี่วัน', expect: 'answer', name: 'ลากิจ' })).data.error, /คำที่ต้องอยู่ในคำตอบ/);
  const { added } = ok(await mine.post('/api/evals/cases', { message: 'ลากิจได้กี่วัน', expect: 'answer', must: '3 วัน', not: '10 วัน, ไม่รู้', name: 'ลากิจ', important: true }));
  const page = ok(await mine.get('/api/evals')), kept = page.cases.find((c: any) => c.id === added.id); assert.deepEqual([kept.message, kept.must, kept.not, kept.reply ?? null, kept.important], ['ลากิจได้กี่วัน', ['3 วัน'], ['10 วัน', 'ไม่รู้'], null, true]);
  assert.equal((await mine.post('/api/evals/cases', { message: 'ลากิจได้กี่วัน', expect: 'answer', must: '3 วัน', name: 'ซ้ำ' })).status, 409);
});
