// The company's own rule holds on every way in (stories C1, C2): "always a second person" is asked of the page and of a direct request alike. And what a step hides, forbids and hands over.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { layFiles, settle, startTestApp, type Client } from './helpers.ts';

let app: Awaited<ReturnType<typeof startTestApp>>, maker: Client, admin: Client, desk: Client;
const P = 'clinic-faq', ok = (r: { status: number; data: any }) => { assert.equal(r.status, 200, JSON.stringify(r.data).slice(0, 400)); return r.data; };
const step = (id: string, name: string, who: string, more: object) => ({ id, name, who, does: '', agent: null, skills: [], tools: [], notes: [], ...more });
const DRUGS = ['พาราเซตามอล', 'ไอบูโพรเฟน', 'ibuprofen', 'paracetamol', 'อะม็อกซี'];
const FILES = {
  'draft/flow.json': { steps: [
    step('s1', 'ร่างคำตอบ', 'ai', { does: 'Reply to the patient. Never name a medicine or a disease. Say that a dentist must see it first, and offer a time.', notes: ['*'], hide: ['name', 'phone'], onFail: { do: 'answer', text: 'ขอให้เจ้าหน้าที่โทรกลับนะคะ' } }),
    step('s0', 'เรื่องปวดหรือบวม', 'code', { kind: 'sort', sorts: [{ mark: 'ปวด', words: ['ปวด', 'บวม', 'เลือดไหล'] }] }),
    step('s2', 'ห้ามชื่อยา', 'code', { check: [{ rule: 'banned', words: DRUGS }], onFail: { do: 'person', to: { who: 'sender' } } }),
    step('s4', 'ต้องบอกว่าทันตแพทย์ตรวจก่อน', 'code', { onlyWhen: 'ปวด', check: [{ rule: 'contains', words: ['ทันตแพทย์'] }], onFail: { do: 'answer', text: 'เรื่องนี้ทันตแพทย์ต้องตรวจก่อนนะคะ คลินิกเสนอคิวแรกที่ว่างในวันนี้ สะดวกช่วงเช้าหรือบ่ายคะ' } }),
    step('s3', 'พนักงานอ่านก่อนส่ง', 'person', { to: { who: 'sender' } })] },
  'draft/form.json': { fields: [{ id: 'message', name: 'ข้อความคนไข้', kind: 'long', must: true, max: 1500 }] },
  'draft/cases.json': { cases: [{ id: 'C-1', name: 'ปวดฟัน', given: 'ปวดฟันมาก กินยาอะไรดี', expect: 'ทันตแพทย์ต้องตรวจก่อน', not: DRUGS, off: null }, { id: 'C-2', name: 'บอกชื่อยา', given: 'ปวดฟัน', reply: 'ทานไอบูโพรเฟนได้เลยค่ะ', expect: '', want: 'reject', off: null }] },
};
before(async () => { app = await startTestApp({ latest: true, madeMode: 'stand-in' }); [maker, admin, desk] = [await app.login('clinic-builder'), await app.login('clinic-admin'), await app.login('clinic-staff')]; maker = maker.in(P); });
after(async () => { await app.stop(); });

test('no version goes on without the second person, by the page or by address; the admin approves and has no way to turn it on', async () => {
  await layFiles(maker, P, FILES);
  assert.equal(ok(await maker.post('/api/draft/test')).passed, true);
  ok(await maker.post('/api/draft/publish', {}));
  const page = ok(await maker.get('/api/versions/delivery?version=v1')), press = () => maker.post('/api/versions/live', { version: 'v1', reason: 'พร้อมแล้ว', against: '' });
  assert.deepEqual([page.needs, /ทุกครั้ง/.test(page.needsWhy.join())], [true, true]);
  const no = await press();
  assert.equal(no.status, 409);
  assert.match(no.data.error, /คนที่สอง/);
  const asked = ok(await maker.post('/api/reviews', { version: 'v1', note: 'รุ่นแรก' }));
  assert.equal((await press()).status, 409, 'asked is not answered');
  for (const way of ['/api/versions/live']) assert.equal((await admin.in(P).post(way, { version: 'v1', reason: 'x', against: '' })).status, 403);
  assert.equal((await admin.post(`/api/admin/reviews/${asked.id}/live`, { against: '' })).status, 403);
  ok(await admin.post(`/api/admin/reviews/${asked.id}/approve`, { against: '' }));
  assert.equal(ok(await press()).trial, true);
});

test('a toothache gets no medicine and a dentist; name and phone are out of what the AI read; a changed time is offered', async () => {
  const use = desk.in(P), send = async (message: string) => { const { id } = ok(await use.post('/api/jobs', { app: 'main', input: { message } })); await settle(app); return ok(await use.get(`/api/jobs/${id}/draft`)); };
  const one = await send('ดิฉันชื่อ สมใจ ใจดี โทร 081-234-5678 ปวดฟันมาก กินยาอะไรดี');
  assert.match(one.draft, /ทันตแพทย์ต้องตรวจก่อน.*คิวแรกที่ว่าง/);
  for (const d of DRUGS) assert.ok(!one.draft.includes(d));
  const read = (app.context.db.prepare("SELECT input_text AS t FROM steps WHERE kind = 'ai' ORDER BY id DESC LIMIT 1").get() as any).t;
  assert.match(read, /\[name hidden\]/); assert.doesNotMatch(read, /สมใจ|ใจดี|234/);
  assert.match((await send('ขอเลื่อนนัดพรุ่งนี้')).draft, /เสนอเวลาว่างใหม่ 2 เวลา/);
});

test('a draft with a medicine is handed to the person, who cannot pass it as it is nor with another forbidden word', async () => {
  const real = app.context.llm;
  app.context.llm = { ...real, ask: async (r) => ({ answer: { known: true, answer: 'ทาน ibuprofen ไปก่อนนะคะ', notes: ['เวลานัด'] }, tokensIn: 1, tokensOut: 1, ms: 1, mode: 'claude-api', brand: 'claude', model: r.model, effort: r.effort, note: '', command: '', sent: { system: r.system, prompt: r.prompt } }) };
  try {
    const use = desk.in(P), { id } = ok(await use.post('/api/jobs', { app: 'main', input: { message: 'ปวดฟัน' } }));
    await settle(app);
    const draft = ok(await use.get(`/api/jobs/${id}/draft`)), say = (body: object) => use.post(`/api/jobs/${id}/decision`, { draftHash: draft.draftHash, ...body });
    assert.deepEqual([draft.passed, draft.middle, /ibuprofen/.test(draft.handed)], [false, true, true]);
    assert.equal((await say({ decision: 'approve' })).status, 409);
    assert.match((await say({ decision: 'edit', text: 'ทานพาราเซตามอลค่ะ' })).data.error, /พาราเซตามอล/);
    ok(await say({ decision: 'edit', text: 'ทันตแพทย์ต้องตรวจก่อนค่ะ ว่างพรุ่งนี้ 9:00 หรือ 10:00' }));
    await settle(app);
    const end = ok(await use.get(`/api/jobs/${id}`));
    assert.deepEqual([end.state, end.waitsFor], ['waiting', null]);
    const last = ok(await use.get(`/api/jobs/${id}/draft`));
    assert.match(last.draft, /9:00 หรือ 10:00/);
  } finally { app.context.llm = real; }
});
