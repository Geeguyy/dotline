// The work of M4 in the loop of quality of M5: rows of a batch count as the jobs they are, a tool that stops work counts as a check, and whoever approves is told of a changed tool, system, script or picture template by its name.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { layFiles, sendAndSetLive, startTestApp, type Client } from './helpers.ts'; // first: the parts of the server are loaded in the order the app loads them
import { flowChanges, flowRisks } from '../server/flowDiff.ts';
import { REPAIR } from './fakes/repair.ts';

const ok = (r: any) => { assert.equal(r.status, 200, JSON.stringify(r.data)); return r.data; };
let app: Awaited<ReturnType<typeof startTestApp>>, maker: Client, nida: Client, admin: Client, id = '', v1 = '';
const flowOf = () => structuredClone(REPAIR['draft/flow.json']) as any;
/** the first step asks for nothing, and the tool itself has to find the model: what it does not find stops the row */
const strict = () => { const f = flowOf(); f.steps = f.steps.slice(1); f.steps[0].set.finds[1].must = true; f.steps[0].onFail = { do: 'stop' }; return f; };
before(async () => {
  app = await startTestApp({ latest: true }); [maker, nida, admin] = await Promise.all((['builder2', 'staff', 'admin'] as const).map((who) => app.login(who)));
  id = ok(await maker.post('/api/projects', { name: 'รับแจ้งซ่อม', about: 'x', from: 'draft' })).id; maker = maker.in(id); nida = nida.in(id); await layFiles(maker, id, { ...REPAIR, 'draft/flow.json': strict() });
  ok(await maker.post('/api/draft/test')); v1 = ok(await maker.post('/api/draft/publish', {})).version; ok(await sendAndSetLive(maker, admin, v1));
});
after(async () => { await app.stop(); });

test('whoever approves reads which tool changed, what it looks for, where its words come from and which system it reads, by the name the system has now', async () => {
  const { code } = ok(await admin.post('/api/admin/systems', { kind: 'file-table', name: 'ราคาล้าง', about: 'x', project: id, key: 'รุ่น', table: 'รุ่น,ราคา\nFTKM12,600\nIG13R,700' }));
  const flow = strict(); flow.steps[0].set.finds[1].must = false; flow.steps[0].set.finds.push({ name: 'ราคา', take: 'price' });
  flow.steps.splice(1, 0, { ...flow.steps[0], id: 'p', name: 'ดูราคา', tool: `system:${code}`, with: { value: 'fact:รุ่น' }, set: undefined, onFail: { do: 'step', step: 's5' } }); await layFiles(maker, id, { 'draft/flow.json': flow });
  ok(await maker.post('/api/draft/test')); const v2 = ok(await maker.post('/api/draft/publish', { why: 'บอกราคา' })).version;
  const d = ok(await maker.get(`/api/versions/delivery?version=${v2}`)), said = JSON.stringify(d.changes); assert.match(said, /สิ่งที่ tool ใช้ในขั้น \\"ดึงข้อมูล\\"/); assert.match(said, /"before":"รุ่น \(รหัสรุ่น, ไม่พบแล้วไม่ผ่าน\)","after":"รุ่น \(รหัสรุ่น\) · ราคา \(ราคา\) · ที่เหลือ 3 อย่างเหมือนเดิม"/, 'only what is other'); assert.match(said, /ใช้ tool: ระบบ \\"ราคาล้าง\\"/); assert.doesNotMatch(said, /system:/, 'no code of a system');
  assert.deepEqual([d.risk.level, d.risk.reasons], ['high', ['ขั้น "ดึงข้อมูล" ตรวจน้อยลง: ต้องพบรุ่น']]); assert.deepEqual(d.reads.map((r: any) => [r.name, r.off, r.changed]), [['ราคาล้าง', false, null]]);
  assert.deepEqual(d.test.checks, [['ครบสี่อย่าง', 'โค้ด', 'ต้องมีคำว่า ยี่ห้อ:, รุ่น:, อาการ:, ความเร่งด่วน:']], 'its score names its own checks, not those of the reply sample');
  // the admin gives it another name, and then turns it off: the page says both, and that it was after the version
  ok(await admin.post('/api/admin/systems', { code, name: 'ราคาปีนี้', about: 'x', project: id, key: 'รุ่น', state: 'on' })); assert.match(JSON.stringify(ok(await maker.get(`/api/versions/delivery?version=${v2}`)).changes), /ระบบ \\"ราคาปีนี้\\"/);
  ok(await admin.post('/api/admin/systems', { code, name: 'ราคาปีนี้', about: 'x', project: id, key: 'รุ่น', state: 'off' })); const [r] = ok(await maker.get(`/api/versions/delivery?version=${v2}`)).reads; assert.equal(r.off, true); assert.ok(r.changed);
  const { id: review } = ok(await maker.post('/api/reviews', { version: v2, note: 'ช่วยดู' })), seen = ok(await admin.get('/api/admin/reviews')).waiting.find((x: any) => x.id === review); assert.match(JSON.stringify(seen.changes), /ราคาปีนี้/); assert.deepEqual(seen.reads?.map((x: any) => x.name), ['ราคาปีนี้'], 'the second person reads the same');
});

const v = (steps: object[]) => ({ id: 'v', notes: {}, form: { fields: [] }, flow: { steps } }) as any, gate = { id: 'g', name: 'อ่าน', kind: 'gate' };
test('a guard that is gone or passed by is a high risk: a comparison of numbers, a script, a tick of a person, a stop that became a way on', () => {
  const cmp = { id: 'c', name: 'เทียบราคา', kind: 'tool', tool: 'compare-numbers', set: { how: '<=' }, with: { left: 'fact:ราคา', right: 'text:1500' } }, risks = (a: object[], b: object[]) => flowRisks(v(a), v(b));
  assert.deepEqual(risks([cmp, gate], [gate]), ['เอาขั้น "เทียบราคา"ออก']); assert.deepEqual(risks([cmp, gate], [{ ...cmp, set: { how: '>' } }, gate]), ['ขั้น "เทียบราคา" ตรวจน้อยลง: เทียบตัวเลข ต้องไม่เกิน']);
  assert.deepEqual(risks([cmp, gate], [{ ...cmp, onFail: { do: 'step', step: 'g' } }, gate]), ['ขั้น "เทียบราคา" เคยหยุดหรือให้คนดูเมื่อไม่ผ่าน ตอนนี้ไปต่อที่ขั้นอื่น']);
  const script = { id: 's', name: 'ตรวจกฎ', kind: 'local-script', script: 'check' }; assert.deepEqual(risks([script, gate], [gate]), ['เอาขั้น "ตรวจกฎ"ออก']); assert.deepEqual(risks([{ ...gate, look: 'ใบเดิม' }], [gate]), ['ขั้น "อ่าน" ไม่ให้คนติ๊กแล้วว่า "ใบเดิม"']);
  const look = { id: 't', name: 'หา', kind: 'tool', tool: 'extract', set: { finds: [{ name: 'ราคา', take: 'price' }] } }; assert.deepEqual(risks([look, gate], [gate]), [], 'one that only looks guards nothing');
});
test('the words of each change, and the same steps in the short list of a version', () => {
  const draw = { id: 'd', name: 'วาด', kind: 'drawn', template: 'banners', tone: 'อุ่น', with: { name: 'field:name' } }, tool = { id: 't', name: 'หา', kind: 'tool', tool: 'extract', set: { finds: [{ name: 'รุ่น', take: 'model' }] }, with: { text: 'message' } };
  const was = v([tool, draw, gate]), now = v([{ ...tool, tool: 'table-lookup', set: { table: 'รุ่น,ราคา\nA,1\nB,2', key: 'รุ่น' }, with: { value: 'field:sku' }, onFail: { do: 'step', step: 'g' } }, { ...draw, tone: 'เข้ม' }, gate]);
  assert.deepEqual(flowChanges(was, now)!.map((c) => [c.label, c.before, c.after]), [['เมื่อขั้น "หา"ทำไม่ได้', 'หยุดและบอกเหตุผล', 'ไปต่อที่ขั้น "อ่าน"'], ['Tool ของขั้น "หา"', 'ดึงข้อมูลจากข้อความ', 'ค้นในตาราง'], ['สิ่งที่ tool ใช้ในขั้น "หา"', 'รุ่น (รหัสรุ่น)', 'ตาราง 2 แถว ค้นจาก รุ่น'], ['ข้อมูลเข้าของขั้น "หา"', 'text จาก ทุกช่องที่ส่งมา', 'value จาก ช่อง sku'], ['แม่แบบของขั้น "วาด"', 'แบนเนอร์สามขนาด สีอุ่น', 'แบนเนอร์สามขนาด สีเข้ม']]);
 assert.deepEqual(flowChanges(was, was), []);
});
