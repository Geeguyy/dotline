// What the tester of M4 walked into (TEST-M4.md), one test a point, so that none of it comes back.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { letIn, layFiles, sendAndSetLive, settle, startTestApp, type Client } from './helpers.ts'; // first: the parts of the server are loaded in the order the app loads them
import { flowChanges } from '../server/flowDiff.ts';
import { versionDiff } from '../server/versionDiff.ts';
import { builtIn, wrongSettings } from '../server/steps/builtIn.ts';
import { checkRule, pricesIn } from '../server/steps/rules.ts';
import { REPAIR } from './fakes/repair.ts';

const ok = (r: any) => { assert.equal(r.status, 200, JSON.stringify(r.data)); return r.data; };
let app: Awaited<ReturnType<typeof startTestApp>>, maker: Client, nida: Client, admin: Client, id = '', code = '';
const base = { agent: null, skills: [], tools: [], notes: [] }, all = (sql: string, ...of: (string | number)[]) => app.context.db.prepare(sql).all(...of) as any[];
/** an app without any AI: it reads a table of the company, and a person looks */
const flow = () => ({ steps: [{ ...base, id: 'f', name: 'หารุ่น', who: 'code', kind: 'tool', does: '', tool: 'extract', put: 'facts', with: { text: 'message' }, set: { finds: [{ name: 'รุ่น', take: 'model' }] } }, { ...base, id: 'p', name: 'ดูราคา', who: 'code', kind: 'tool', does: '', tool: `system:${code}`, put: 'answer', with: { value: 'fact:รุ่น' } }, { ...base, id: 'g', name: 'อ่าน', who: 'person', kind: 'gate', does: '', to: { who: 'sender' } }] });
before(async () => {
  app = await startTestApp({ latest: true, trialLogin: true }); [maker, nida, admin] = await Promise.all((['builder2', 'staff', 'admin'] as const).map((who) => app.login(who)));
  id = ok(await maker.post('/api/projects', { name: 'ราคาล้างแอร์', about: 'x', from: 'draft' })).id; maker = maker.in(id); nida = nida.in(id);
  code = ok(await admin.post('/api/admin/systems', { kind: 'file-table', name: 'ราคา', about: 'x', project: id, key: 'รุ่น', table: 'รุ่น,ราคา\nFTKM12,600\nIG13R,700' })).code;
  await layFiles(maker, id, { ...REPAIR, 'draft/flow.json': flow(), 'draft/cases.json': { cases: [{ id: 'C-1', name: 'หนึ่ง', given: 'FTKM12', expect: '600', off: null }] } });
  ok(await maker.post('/api/draft/test')); ok(await sendAndSetLive(maker, admin, ok(await maker.post('/api/draft/publish', {})).version));
  await letIn(app, admin, 'staff', id);
});
after(async () => { await app.stop(); });

test('one worker, also when much is laid in line at one moment: no two rounds at the same time', async () => {
  const at = async (n: number) => nida.post('/api/jobs', { app: 'main', input: { text: `FTKM12 ${n}` } }); await Promise.all([1, 2, 3, 4, 5].map(at)); await settle(app);
  const runs = all("SELECT started_at AS a, ended_at AS b FROM runs JOIN jobs ON jobs.id = job_id WHERE message LIKE 'FTKM12 _' ORDER BY runs.rowid"); assert.equal(runs.length, 5); for (let i = 1; i < runs.length; i += 1) assert.ok(runs[i].a >= runs[i - 1].b, 'one after the other');
});
test('S4 · a price that changed in the table of a step is read by whoever approves, with the row it stands in', () => {
  const v = (table: string) => ({ id: 'v', notes: {}, form: { fields: [] }, flow: { steps: [{ id: 't', name: 'ค่าส่ง', kind: 'tool', tool: 'table-lookup', set: { table, key: 'จังหวัด' } }, { id: 'g', name: 'อ่าน', kind: 'gate' }] } }) as any;
  const [c] = flowChanges(v('จังหวัด,ค่าส่ง,วัน\nภูเก็ต,66,3\nเชียงใหม่,80,2\nตราด,70,3'), v('จังหวัด,ค่าส่ง,วัน\nภูเก็ต,660,3\nกระบี่,90,3\nตราด,70,3'))!;
  assert.deepEqual([c.label, c.before, c.after, c.rest], ['สิ่งที่ tool ใช้ในขั้น "ค่าส่ง"', '3 แถว\nภูเก็ต: ค่าส่ง 66\nเชียงใหม่: ค่าส่ง 80, วัน 2\nกระบี่: (ไม่มี)', '3 แถว: เปลี่ยน 1 · เพิ่ม 1 · เอาออก 1 · เหมือนเดิม 1\nภูเก็ต: ค่าส่ง 660\nเชียงใหม่: (เอาออก)\nกระบี่: ค่าส่ง 90, วัน 3', undefined]);
  assert.match(flowChanges(v('จังหวัด,ค่าส่ง\nก,1\nข,2'), v('จังหวัด,ค่าส่ง\nข,2\nก,1'))![0].after, /เรียงใหม่/);
  // a long one: the count and the first ones, and every other row in the fold
  const many = (add: number) => v(['จังหวัด,ค่าส่ง', ...Array.from({ length: 40 }, (_, i) => `จ${i},${i + add}`)].join('\n')), [long] = flowChanges(many(0), many(5))!; assert.match(long.after, /^40 แถว: เปลี่ยน 40\nจ0: ค่าส่ง 5\n/); assert.equal(long.after.split('\n').length, 9); assert.equal(long.rest!.length, 32); assert.deepEqual(long.rest!.at(-1), ['จ39: ค่าส่ง 39', 'จ39: ค่าส่ง 44']);
});
test('S4, everywhere · nothing a version holds changes without what it was and is: no two sides with the same words', () => {
  const step = { id: 's', name: 'ขั้น', kind: 'ask', orders: 'x', by: 'code', asks: [{ when: ['ล้าง'], has: 'model', ask: 'รุ่นอะไรคะ' }], sorts: [{ mark: 'ด่วน', words: ['ไหม้'], means: 'อันตราย' }], onlyWhen: 'ด่วน', list: true }, field = { id: 'f', name: 'เรื่อง', kind: 'choice', must: true, max: 10, options: [['a', 'หนึ่ง']], help: 'บอกสั้น ๆ' };
  const v = (s: object, f: object = field) => ({ id: 'v', notes: {}, form: { fields: [f] }, flow: { steps: [s, { id: 'g', name: 'อ่าน', kind: 'gate' }] } }) as any, was = v(step);
  const other: [string, any][] = [['asked less often', v({ ...step, asks: [{ ...step.asks[0], when: ['ล้าง', 'ซ่อม'] }] })], ['asked of something else', v({ ...step, asks: [{ ...step.asks[0], has: 'number' }] })], ['a mark means another thing', v({ ...step, sorts: [{ ...step.sorts[0], means: 'เรื่องเงิน' }] })], ['who decides', v({ ...step, by: 'ai' })], ['only when', v({ ...step, onlyWhen: 'ปกติ' })], ['rows', v({ ...step, list: false })],
    ['the most a field takes', v(step, { ...field, max: 500 })], ['the code of a choice', v(step, { ...field, options: [['b', 'หนึ่ง']] })], ['the words beside a field', v(step, { ...field, help: 'บอกยาว ๆ' })]];
  for (const [what, now] of other) { const changes = flowChanges(was, now)!; assert.equal(changes.length, 1, `${what}: ${JSON.stringify(changes)}`); assert.notEqual(changes[0].before, changes[0].after, what); }
  const reply = (when: string[]) => ({ id: 'v', notes: {}, config: { banned: [], infoRules: [{ ask: 'เลขอะไร', when, has: 'number' }] } }) as any, [r] = versionDiff(reply(['คืนเงิน']), reply(['คืนเงิน', 'ส่งช้า']), null); assert.match(r.after, /เมื่อพูดถึง คืนเงิน, ส่งช้า/); assert.doesNotMatch(r.before + r.after, /กฎเดิม|เปลี่ยน/);
});
test('a value that stands twice in a table with two prices is said when it comes in; several numbers are not compared by the first', async () => {
  assert.match(wrongSettings('table-lookup', { table: 'รุ่น,ราคา\nA1,890\nA1,900', key: 'รุ่น' })!, /"A1" มีหลายแถวที่บอกไม่เหมือนกัน/); assert.equal(wrongSettings('table-lookup', { table: 'รุ่น,ราคา\nA1,890\nA1,890', key: 'รุ่น' }), null);
  ok(await admin.post('/api/admin/systems', { code, name: 'ราคา', about: 'x', project: id, key: 'รุ่น', state: 'on', table: 'รุ่น,ราคา\nFTKM12,600\nFTKM12,650\nIG13R,700' })); assert.deepEqual(ok(await admin.get('/api/admin/systems')).systems[0].twice, ['FTKM12']);
  ok(await admin.post(`/api/admin/systems/${code}/test`, { given: { value: 'IG13R' } })); ok(await admin.post('/api/admin/systems', { code, name: 'ราคาใหม่', about: 'x', project: id, key: 'รุ่น', state: 'on' })); assert.equal(ok(await admin.get('/api/admin/systems')).systems[0].stale, true, 'the test is from before the change');
  const run = (left: string) => builtIn('compare-numbers')!.run({ left, right: '1000' }, { how: '<=' }); assert.deepEqual([run('ราคา 890 ถึง 900').ok, run('ราคา 890 ถึง 900').said], [false, 'เลขที่จะตรวจมีหลายตัวเลข (890, 900) บอกไม่ได้ว่าใช้ตัวไหน']); assert.equal(run('รุ่น FTKM12 ราคา 890 บาท').ok, true, 'the digits of a model are no number');
});

test('N1 · a number is taken whole, whatever stands behind it; two of them, a telephone number, a code and 5k are refused and never read as a shorter one', () => {
  const read = (left: string) => { const r = builtIn('compare-numbers')!.run({ left, right: '0' }, { how: '>=' }); return /^(-?[\d,.]+) /.exec(r.said)?.[1] ?? r.said; };
  for (const [words, number] of [['1290Baht', '1,290'], ['1,290THB', '1,290'], ['890THB', '890'], ['250ml', '250'], ['12.5kg', '12.5'], ['1290บาท', '1,290'], ['๑๒๙๐', '1,290'], ['๑,๒๙๐บาท', '1,290'], ['-5', '-5'], ['−5', '-5'], ['-฿500', '-500'], ['1,290.50', '1,290.5'], ['1290.-', '1,290'], ['.5', '0.5'], ['1.29E+03', '1,290'], ['ราคา 890 รุ่น A1290', '890'], ['ราคา 890 รุ่น SRK-10YXP', '890'], ['890, 890', '890'], ['ปลูก 5 พันธุ์', '5']]) assert.equal(read(words), number, words);
  for (const words of ['890-900', '890–900', '890 - 900', '890 ถึง 900', '10,20', '12,90', '1,2900', '1.2.3']) assert.match(read(words), /มีหลายตัวเลข/, words);
  for (const words of ['08-1234-5678', '081-234-5678', '0812345678', '+66812345678', '2026-12-28', '5k', '2 พันบาท', '1.5 ล้าน', '3M']) assert.match(read(words), /มีเบอร์โทร วันที่ หรือเลขย่อ/, words);
  for (const words of ['A1290', 'FTKM12', 'SRK-10', '2x500', '12.5kg-2', 'ไม่มีเลข']) assert.match(read(words), /ไม่พบตัวเลข/, words);
});
test('N1, the other readers · the price check and the same-numbers rule never read a shorter number either', () => {
  for (const [words, prices] of [['1290Baht', ['1290']], ['1,290THB', ['1290']], ['890THB', ['890']], ['1290บาท', ['1290']], ['๑๒๙๐ บาท', ['1290']], ['1,290.50 บาท', ['1290.5']], ['890-900 บาท', ['890', '900']], ['890–900 บาท', ['890', '900']], ['ราคา 1290Baht', ['1290']], ['250ml', []], ['12.5kg', []], ['08-1234-5678', []]] as [string, string[]][]) assert.deepEqual(pricesIn(words), prices, words);
  // the rule reads numbers of six digits or more
  const same = (sent: string, answer: string) => checkRule({ rule: 'same-numbers' }, { answer, input: { f: sent }, message: sent, notes: {}, named: [] }).ok;
  for (const words of ['1290450Baht', '100245THB', '250000ml', '100-245', 'A1290450', '๑๒๙๐๔๕๐ ค่ะ', 'เลข 1290450, ส่งแล้ว']) { assert.equal(same(words, words), true, words); assert.equal(same(words, words.replace(/[\d๐-๙](?=[^\d๐-๙]*$)/, '99')), false, `${words} with another end`); }
});
