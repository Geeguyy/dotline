// Tools of the app and what a step does with them: what they find, what they refuse, and the way a step goes when it fails. No page, no AI but the stand-in.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { startTestApp } from './helpers.ts'; // first: the parts of the server are loaded in the order the app loads them
import { builtIn, wrongSettings } from '../server/steps/builtIn.ts';
import { executeSteps } from '../server/workflow.ts';
import { valueOf } from '../server/steps/tool.ts';

const run = (id: string, given: Record<string, string>, set = {}, now?: Date) => builtIn(id)!.run(given, set, now);
test('extract finds words, models, numbers, prices and dates, and says what it did not find', () => {
  const finds = [{ name: 'ยี่ห้อ', take: 'words', words: [{ value: 'LG', any: ['แอลจี'] }, { value: 'Daikin', any: ['ไดกิ้น'] }] }, { name: 'รุ่น', take: 'model' }, { name: 'เลขที่', take: 'number' }, { name: 'ราคา', take: 'price' }, { name: 'วันนัด', take: 'date', other: 'ยังไม่นัด' }] as const;
  assert.deepEqual(run('extract', { text: 'แอร์ไดกิ้น srk-10yxp คำสั่งซื้อ ๑๐๐๒๔๕ จ่ายไป 1,290 บาท นัด 5 ม.ค.' }, { finds }).lines, [['ยี่ห้อ', 'Daikin'], ['รุ่น', 'srk-10yxp'], ['เลขที่', '100245'], ['ราคา', '1,290'], ['วันนัด', '5 ม.ค.']]);
  const none = run('extract', { text: 'ALGO เสีย' }, { finds }); assert.equal(none.ok, true); assert.deepEqual(none.lines.map((l) => l[1]), ['ไม่พบ', 'ไม่พบ', 'ไม่พบ', 'ไม่พบ', 'ยังไม่นัด'], 'LG is not in ALGO');
  assert.deepEqual([run('extract', { text: 'เสีย' }, { finds: [{ name: 'รุ่น', take: 'model', must: true }] })].map((r) => [r.ok, r.said]), [[false, 'ไม่พบรุ่นในข้อความ']]);
});
test('a table of the step: the row by its whole value, else the longest one that stands in the words', () => {
  const table = 'รุ่น,ราคา\nFTKM12,1200\nFTKM12X,1500\n';
  assert.deepEqual(run('table-lookup', { value: 'ftkm12' }, { table, key: 'รุ่น' }).lines, [['รุ่น', 'FTKM12'], ['ราคา', '1200']]); assert.equal(run('table-lookup', { value: 'แอร์ FTKM12X ไม่เย็น' }, { table, key: 'รุ่น' }).lines[1][1], '1500');
  assert.deepEqual([run('table-lookup', { value: 'ABC' }, { table }).ok, run('table-lookup', { value: 'ABC' }, { table }).empty], [false, true]);
});
test('numbers are compared, today is the day in Thailand', () => {
  assert.equal(run('compare-numbers', { left: 'ราคา ๑,๒๐๐ บาท', right: '1500' }, { how: '<=' }).ok, true); assert.deepEqual([run('compare-numbers', { left: '1600', right: '1500' }, { how: '<=' }).said, run('compare-numbers', { left: 'ไม่บอก', right: '1' }, { how: '=' }).said], ['1,600 ไม่ได้ไม่เกิน 1,500', 'ไม่พบตัวเลขในเลขที่จะตรวจ']);
  assert.deepEqual(run('today', {}, {}, new Date('2026-12-27T18:30:00Z')).lines, [['วันที่', '28 ธันวาคม 2569'], ['วัน', 'วันจันทร์'], ['เวลา', '01:30']]);
});
test('wrong settings are said to the maker', () => {
  assert.equal(wrongSettings('extract', {}), 'บอกก่อนว่าให้หาอะไร'); assert.match(wrongSettings('extract', { finds: [{ name: 'ก', take: 'words' }] })!, /"ก" ยังไม่ได้บอกคำที่ใช้หา/); assert.equal(wrongSettings('table-lookup', { table: 'a,b\n' }), 'ตารางมีแต่หัวคอลัมน์'); assert.equal(wrongSettings('compare-numbers', {}), 'เลือกวิธีเทียบ'); assert.equal(wrongSettings('today', {}), null);
});
test('a value comes from a field, the answer, another tool or the maker; what was answered when asked belongs to the message', () => {
  const at = { input: { a: 'หนึ่ง', b: 'สอง' }, message: 'x', answers: [{ question: 'รุ่น?', answer: 'FTKM12' }] } as any, state = { draft: 'ร่าง', facts: [{ from: 't', name: 'ราคา', value: '10' }] };
  assert.deepEqual(['field:b', 'answer', 'fact:ราคา', 'text:สวัสดี: ครับ', 'message', 'fact:ไม่มี'].map((s) => valueOf(s, at, state)), ['สอง', 'ร่าง', '10', 'สวัสดี: ครับ', 'หนึ่ง\nสอง\nFTKM12', '']);
});

const version = (steps: object[]) => ({ id: 'v1', createdAt: '', createdBy: '', basedOn: null, why: '', formatVersion: 2, config: { prompt: '', banned: [], maxLength: 2000, aiCheck: false, aiRule: '', model: 'claude-sonnet-5-6', effort: 'low' }, notes: {}, form: { schema: 1, fields: [{ id: 'text', name: 'ข้อความ', kind: 'long', must: true }] }, flow: { name: 'x', about: '', steps } }) as any;
test('what a tool found is given to the AI step after it as facts, hidden as the step says; a step that fails goes on with a later one, and the words that did not pass do not count for the new ones', async () => {
  const app = await startTestApp({ latest: true }), context = { ...app.context, project: app.context.projects()[0] }, sent: string[] = [], real = context.llm; context.llm = { ...real, ask: (q) => { sent.push(q.prompt); return real.ask(q); } };
  try {
    const steps = [{ id: 't', name: 'หา', kind: 'tool', tool: 'extract', put: 'facts', with: { text: 'field:text' }, set: { finds: [{ name: 'รุ่น', take: 'model' }, { name: 'โทร', take: 'words', words: [{ value: 'คุณสมชาย', any: [] }] }] } },
      { id: 'a', name: 'ร่าง', kind: 'ai', orders: 'Say it.', hide: ['name'] }, { id: 'c', name: 'ตรวจ', kind: 'check', rules: [{ rule: 'contains', words: ['รับประกัน'] }], onFail: { do: 'step', step: 'b' } }, { id: 'skip', name: 'ไม่ถึง', kind: 'ai', orders: 'Never.' }, { id: 'b', name: 'เขียนใหม่', kind: 'ai', orders: 'Again.' }, { id: 'g', name: 'อ่าน', kind: 'gate' }];
    const r = await executeSteps(context, { message: 'คุณสมชาย แอร์ FTKM12', input: { text: 'คุณสมชาย แอร์ FTKM12' }, version: version(steps) });
    assert.match(sent[0], /<facts>\nรุ่น: FTKM12\nโทร: คุณ\[name hidden\]\n<\/facts>/); assert.deepEqual(r.steps.map((s) => [s.step, s.ok, s.path ?? null]), [['t', true, null], ['a', null, null], ['c', false, 'step'], ['b', null, null], ['g', null, null]]);
    assert.equal(r.passed, true, 'the words that did not pass were written again'); assert.match(r.draft, /รุ่น: FTKM12/);
    const back = version([{ ...steps[2], onFail: { do: 'step', step: 'c' } }, steps[5]]); await assert.rejects(() => executeSteps(context, { message: 'x', input: { text: 'x' }, version: back }), /อยู่ก่อนหน้า/);
    // nobody wrote new words after it: the answer is still the one that did not pass
    const stay = await executeSteps(context, { message: 'x', input: { text: 'x' }, version: version([{ ...steps[2], onFail: { do: 'step', step: 'g' } }, steps[5]]) }); assert.equal(stay.passed, false);
  } finally { await app.stop(); }
});
