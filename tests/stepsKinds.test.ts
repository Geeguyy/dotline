// The kinds of step of a project made on the pages, each by itself: what it does, what it makes of a failure, and whom it waits for.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import type { AskRequest } from '../server/llm.ts';
import type { Context } from '../server/context.ts';
import type { MadeStep } from '../server/steps/made.ts';
import { checkRule, longNumbers, pricesIn, type Rule } from '../server/steps/rules.ts';
import { hideFields, hideIn } from '../server/steps/hide.ts';
import { executeSteps } from '../server/workflow.ts';
import type { Version } from '../server/versions.ts';
import { projectOf, startTestApp } from './helpers.ts';

let app: Awaited<ReturnType<typeof startTestApp>>, context: Context;
before(async () => { app = await startTestApp({ latest: true, madeMode: 'stand-in' }); context = { ...app.context, project: projectOf(app) }; });
after(async () => { await app.stop(); });

const NOTES = { ลาพักร้อน: { hash: 'a', text: '# ลาพักร้อน\n- ปีละ 10 วันทำการ เมื่อทำงานครบ 1 ปี\n' }, ราคา: { hash: 'b', text: '- ค่าตรวจ 300 บาท\n- ล้างแอร์ 1,200 บาท\n' } };
export const made = (steps: (Partial<MadeStep> & { kind: string })[], notes: Record<string, { hash: string; text: string }> = NOTES): Version => ({
  id: 'v1', createdAt: '', createdBy: '', basedOn: null, why: '', formatVersion: 2, notes, config: { prompt: '', banned: [], maxLength: 2000, aiCheck: false, aiRule: '', model: 'claude-sonnet-5-6', effort: 'low' },
  flow: { name: '', about: '', steps: steps.map((s, i) => ({ id: `s${i + 1}`, name: `ขั้น ${i + 1}`, ...s })) as MadeStep[] }, form: { schema: 1, fields: [{ id: 'q', name: 'คำถาม', kind: 'long' }] },
});
const run = (version: Version, q: string, more: object = {}) => executeSteps(context, { message: `คำถาม: ${q}`, input: { q }, version, ...more });
/** an AI that says what the test wants */
const withAi = (answer: (r: AskRequest) => Record<string, unknown> | Promise<never>) => { const sent: AskRequest[] = []; return { sent, context: { ...context, llm: { ...context.llm, ask: async (r: AskRequest) => { sent.push(r); return { answer: await answer(r), tokensIn: 5, tokensOut: 5, ms: 1, mode: 'claude-local' as const, brand: 'claude' as const, model: r.model, effort: r.effort, note: '', command: '', sent: { system: r.system, prompt: r.prompt } }; } } } as Context }; };

test('ai: answers from the notes and names them; what no note holds takes the way its maker chose', async () => {
  const steps = (onFail?: MadeStep['onFail']) => made([{ kind: 'ai', orders: 'ตอบพนักงานจากโน้ต', notes: ['ลาพักร้อน'], onFail }, { kind: 'check', rules: [{ rule: 'names-a-note' }] }, { kind: 'gate' }]);
  const known = await run(steps({ do: 'answer', text: 'ไม่รู้ ถามฝ่ายบุคคล' }), 'ลาพักร้อนได้กี่วัน');
  assert.match(known.draft, /^\[ตัวแทนในเครื่อง\] .*10 วันทำการ/);
  assert.deepEqual([known.passed, known.state.named, known.steps.map((s) => s.ok)], [true, ['ลาพักร้อน'], [null, true, null]]);
  const not = await run(steps({ do: 'answer', text: 'ไม่รู้ ถามฝ่ายบุคคล' }), 'เบิกค่าน้ำมันรถได้เท่าไร');
  assert.deepEqual([not.draft, not.passed, not.steps[0].path, not.steps[0].ok, not.steps[1].detail], ['ไม่รู้ ถามฝ่ายบุคคล', true, 'answer', null, 'ข้าม เพราะใช้คำตอบที่ตั้งไว้แล้ว']);
  await assert.rejects(run(steps(), 'เบิกค่าน้ำมันรถได้เท่าไร'), /หยุดที่ขั้น "ขั้น 1": โน้ตที่ให้อ่านไม่มีเรื่องนี้/);
  const person = await run(steps({ do: 'person', to: { who: 'person', user: 'builder' } }), 'เบิกค่าน้ำมันรถได้เท่าไร');
  assert.deepEqual([person.waiting, person.to], [{ step: 's1', wait: 'person' }, { who: 'person', user: 'builder' }]);
});

test('an AI that is late or broken takes the same way, is asked no more often than the step says, and is given no more than it says', async () => {
  const slow = withAi(() => new Promise<never>(() => {})), late = made([{ kind: 'ai', orders: 'x', limits: { seconds: 0.02, tries: 3 }, onFail: { do: 'answer', text: 'ถามฝ่ายบุคคล' } }]);
  const three = await executeSteps(slow.context, { message: 'm', input: { q: 'm' }, version: late, mostTries: 3 });
  assert.deepEqual([three.draft, slow.sent.length, three.steps[0].ok, three.passed], ['ถามฝ่ายบุคคล', 3, false, true]);
  slow.sent.length = 0;
  await executeSteps(slow.context, { message: 'm', input: { q: 'm' }, version: late, mostTries: 1 });
  assert.equal(slow.sent.length, 1, 'a way that counts its calls is asked once');
  const big = withAi(() => ({ answer: 'x' })), short = made([{ kind: 'ai', orders: 'x', limits: { chars: 300 } }]);
  await assert.rejects(executeSteps(big.context, { message: 'm', input: { q: 'ก'.repeat(500) }, version: short }), /เกิน 300 ที่ตั้งไว้/);
  assert.equal(big.sent.length, 0);
});

test('sort sets a mark by code, a later step runs only with it, and the gate goes to the one it names', async () => {
  const v = made([{ kind: 'sort', sorts: [{ mark: 'ด่วน', words: ['ไหม้', 'กลิ่น'] }] }, { kind: 'ai', orders: 'สรุป' }, { kind: 'gate', onlyWhen: 'ด่วน', to: { who: 'person', user: 'repair-tech' } }, { kind: 'gate' }]);
  const [urgent, usual] = [await run(v, 'แอร์ไหม้ มีกลิ่น'), await run(v, 'แอร์ไม่เย็น')];
  assert.deepEqual([urgent.state.marks, urgent.waiting?.step, urgent.to], [['ด่วน'], 's3', { who: 'person', user: 'repair-tech' }]);
  assert.deepEqual([usual.state.marks, usual.waiting, usual.steps.map((s) => s.step)], [[], null, ['s1', 's2', 's4']]);
});

test('ask: what is missing is asked for once, by code', async () => {
  const v = made([{ kind: 'ask', asks: [{ when: ['แตก'], has: 'number', ask: 'ขอเลขคำสั่งซื้อค่ะ' }, { when: [], has: ['รูป', 'ภาพ'], ask: 'ขอรูปค่ะ' }] }, { kind: 'ai', orders: 'ตอบ' }]);
  assert.deepEqual((await run(v, 'แจกันแตก')).asking, ['ขอเลขคำสั่งซื้อค่ะ', 'ขอรูปค่ะ']);
  assert.deepEqual((await run(v, 'แจกันแตก 100245 ส่งรูปแล้ว')).asking, []);
  assert.deepEqual((await run(v, 'แจกันแตก', { answers: [{ question: 'ขอเลข', answer: 'ไม่มี' }] })).asking, []);
});

test('hide: names, phones and the rest are out of what the AI gets, in the message and in what the work before wrote', async () => {
  const v = made([{ kind: 'ai', orders: 'สรุป', hide: ['name', 'phone'] }]), out = await run(v, 'ดิฉันชื่อ สมใจ ใจดี โทร 081 234 5678 ขอเลื่อนนัดพรุ่งนี้');
  const sent = out.steps[0].ask!.sent.prompt;
  assert.doesNotMatch(sent, /สมใจ|ใจดี|234/);
  assert.match(sent, /\[name hidden\][\s\S]*\[phone hidden\][\s\S]*เลื่อนนัดพรุ่งนี้/);
  assert.deepEqual([hideIn('คุณภาพดีมาก คุณหมอใจดี', ['name']), hideIn('บัตร 1-2345-67890-12-3 เมล a.b@c.co', ['idcard', 'email'])], ['คุณภาพดีมาก คุณหมอใจดี', 'บัตร [id hidden] เมล [email hidden]']);
  const names = (t: string) => hideIn(t, ['phone', 'name']);
  for (const t of ['เด็กชายกล้า หาญ ปวดฟัน', 'Khun Somchai wants it', 'แจกันแตกค่ะ\nสมชาย ใจดีค่ะ', 'สมหญิง รักงาน 081 234 5678 ขอเลื่อนนัด', 'ขอเลื่อนนัด จาก มาลี แก้วใส']) assert.match(names(t), /\[name hidden\]/, t);
  for (const t of ['ปวดฟัน เหงือกบวม', 'ปวดฟัน เหงือกบวม\nขอนัดพรุ่งนี้', 'ขอบคุณ มากค่ะ', 'แจกันแตก ขอเงินคืนวันนี้', 'แจกันแตก\nขอบคุณ มากค่ะ']) assert.equal(names(t), t, 'what is asked stays');
  assert.deepEqual(hideFields({ who: 'Somsri', q: 'โทร ๐๘๑๒๓๔๕๖๗๘' }, ['who', 'phone']), { who: '[hidden]', q: 'โทร [phone hidden]' });
});

const seen = (answer: string, more: object = {}) => ({ answer, input: { q: 'แตก เลขที่ 100245' }, message: 'แตก เลขที่ 100245', notes: NOTES, named: [], ...more });
const check = (rule: Rule, answer: string, more: object = {}) => checkRule(rule as any, seen(answer, more));
test('the rules of code: words, length, fields, notes', () => {
  assert.deepEqual([check({ rule: 'banned', words: ['Ibuprofen'] }, 'ทาน ibuprofen').ok, check({ rule: 'contains', words: ['ทันตแพทย์'] }, 'พบทันตแพทย์').ok, check({ rule: 'length', max: 5 }, 'ยาวเกินไป').ok, check({ rule: 'length', max: 50, min: 3 }, 'ก').ok], [false, true, false, false]);
  assert.deepEqual([check({ rule: 'fields-present', fields: ['q'] }, '').ok, check({ rule: 'fields-present', fields: ['none'] }, '').ok], [true, false]);
  assert.deepEqual([check({ rule: 'names-a-note' }, 'x').ok, check({ rule: 'names-a-note' }, 'x', { named: ['ลาพักร้อน'] }).ok, check({ rule: 'names-a-note' }, 'x', { named: ['ไม่มีจริง'] }).ok], [false, true, false]);
});

test('sameNumbers: 100245 can not become 100234, however it is written', () => {
  const rule: Rule = { rule: 'same-numbers' };
  for (const good of ['คำสั่งซื้อ 100245 ค่ะ', 'เลข 100-245', 'เลข ๑๐๐๒๔๕', 'แจ้งภายใน 1 วัน', 'ค่าเสียหาย 1,000,000 บาท']) assert.equal(check(rule, good).ok, true, good);
  for (const bad of ['คำสั่งซื้อ 100234 ค่ะ', 'เลข ๑๐๐๒๓๔', 'เลข 100 234', '100245 และ 999999']) assert.equal(check(rule, bad).ok, false, bad);
  assert.match(check(rule, '100234').detail, /100234 ไม่มีในสิ่งที่ส่งมา ที่ส่งมาคือ 100245/);
  assert.deepEqual(longNumbers('โทร 1234567 ราคา 12,500 วันที่ 28/12/2026'), ['1234567']);
});

test('onlyListed: a price that stands in no table is caught, a listed one passes however it is written', () => {
  const rule: Rule = { rule: 'only-listed', note: 'ราคา' };
  for (const good of ['ค่าตรวจ 300 บาท', 'ล้าง 1200 บาท', 'ล้าง ฿1,200', 'ไม่บอกราคา', 'มาใน 7 วัน']) assert.equal(check(rule, good).ok, true, good);
  for (const bad of ['ค่าตรวจ 350 บาท', 'ราว 300-500 บาท', '฿ 999']) assert.equal(check(rule, bad).ok, false, bad);
  assert.deepEqual(pricesIn('300 - 500 บาท และ ๑,๒๐๐ บาท'), ['300', '500', '1200']);
  assert.equal(check({ rule: 'only-listed', note: 'ไม่มี' }, '1 บาท').ok, false);
});

test('onFail of a check: stop says why, an answer set beforehand takes the place of the bad one, a person gets it with what was found', async () => {
  const ai = withAi(() => ({ answer: 'ทาน ibuprofen ได้เลย' })), v = (onFail: MadeStep['onFail']) => made([{ kind: 'ai', orders: 'ตอบ' }, { kind: 'check', name: 'ห้ามชื่อยา', rules: [{ rule: 'banned', words: ['ibuprofen'] }], onFail }, { kind: 'gate' }]);
  const go = (onFail: MadeStep['onFail']) => executeSteps(ai.context, { message: 'ปวดฟัน', input: { q: 'ปวดฟัน' }, version: v(onFail) });
  await assert.rejects(go({ do: 'stop' }), /หยุดที่ขั้น "ห้ามชื่อยา": มีคำที่ห้ามใช้: “ibuprofen”/);
  const set = await go({ do: 'answer', text: 'ทันตแพทย์ต้องตรวจก่อนค่ะ' });
  assert.deepEqual([set.draft, set.passed, set.steps[1].ok, set.steps[1].path], ['ทันตแพทย์ต้องตรวจก่อนค่ะ', true, false, 'answer']);
  const person = await go({ do: 'person' });
  assert.deepEqual([person.waiting?.step, person.to, person.state.failed, person.steps[1].path], ['s2', { who: 'sender' }, 1, 'person']);
});

test('ai-reads: an AI judges by the rule, code first; the stand-in never says it passed', async () => {
  const v = made([{ kind: 'ai', orders: 'ตอบ' }, { kind: 'check', rules: [{ rule: 'length', max: 5000 }, { rule: 'ai-reads', text: 'ไม่สัญญาเงินคืน' }] }]);
  const judge = (result: string) => withAi((r) => (r.purpose === 'judge' ? { result, reason: 'เพราะ' } : { answer: 'คืนเงินวันนี้' })), go = (c: Context) => executeSteps(c, { message: 'm', input: { q: 'm' }, version: v });
  assert.equal((await go(judge('pass').context)).steps[1].ok, true);
  await assert.rejects(go(judge('flagged').context), /เพราะ/);
  const stand = await go(context);
  assert.match(stand.steps[1].output, /ยังไม่ได้ตัดสิน/);
  const only = await executeSteps(context, { message: 'm', input: { q: 'm' }, version: made([{ kind: 'ai', orders: 'ตอบ' }, { kind: 'check', rules: [{ rule: 'ai-reads', text: 'x' }] }]) });
  assert.equal(only.steps[1].ok, null);
});
