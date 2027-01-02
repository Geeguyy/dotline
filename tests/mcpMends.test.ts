// What a tester found on the way of a person's own AI: which apps a key opens, what the admin is told and chooses, which words leave as a result, when the form is another one, and who counts as somebody who uses an app.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { letIn, layFiles, LEAVE, startTestApp, type Client } from './helpers.ts';
import { mcpClient } from './fakes/mcpClient.ts';
import { reach } from '../server/deliver.ts';

const REPLY = 'customer-reply', KNOWN = 'มีหน้าร้านให้ไปดูของจริงไหมคะ';
let app: Awaited<ReturnType<typeof startTestApp>>, maker: Client, admin: Client, staff: Client, id = '', ai: ReturnType<typeof mcpClient>;
const ok = (r: { status: number; data: any }) => { assert.equal(r.status, 200, JSON.stringify(r.data).slice(0, 400)); return r.data; };
const FORM = (words: string) => ({ fields: [{ id: 'question', name: 'คำถาม', kind: 'long', must: true, max: 400 }, { id: 'where', name: 'มาจาก', kind: 'choice', must: false, options: [['o1', words], ['o2', 'ไลน์']] }] });
const live = async (version: string, against: string) => { const mine = maker.in(id); ok(await mine.post('/api/draft/test')); ok(await mine.post('/api/draft/publish', { why: 'x' })); ok(await mine.post('/api/reviews', { version, note: 'x' })); const w = ok(await admin.get('/api/admin/reviews')).waiting[0]; if (w) ok(await admin.post(`/api/admin/reviews/${w.id}/approve`, { against: w.live })); ok(await mine.post('/api/versions/live', { version, reason: 'x', against })); };
before(async () => {
  app = await startTestApp({ latest: true, madeMode: 'stand-in' }); [maker, admin, staff] = [await app.login('builder2'), await app.login('admin'), await app.login('staff')];
  ok(await admin.post(`/api/admin/access/${REPLY}`, { dept: 'cs', doors: 'both' }));
  id = ok(await maker.post('/api/projects', { name: 'ถามเรื่องวันลา', about: 'ตอบพนักงานเรื่องวันลา', from: 'draft' })).id;
  await layFiles(maker, id, { ...LEAVE, 'draft/form.json': FORM('เฟซบุ๊ก'), 'draft/cases.json': { cases: LEAVE['draft/cases.json'].cases.slice(0, 1) } });
});
after(async () => { ai?.close(); await app.stop(); });

test('a key opens every app of its person, also one opened later; one that was made narrower does not, and the list says which key opens what', async () => {
  const wide = ok(await staff.post('/api/my/mcp-keys', { label: 'Claude ของฉัน' })), small = ok(await staff.post('/api/my/mcp-keys', { label: 'Claude ของฉัน', apps: [REPLY] })); assert.deepEqual([wide.every, small.every, small.label], [true, false, 'Claude ของฉัน 2']);
  ai = mcpClient(app.url, wide.key); await ai.start(); const few = mcpClient(app.url, small.key); await few.start();
  const ids = async (who: typeof ai) => (await who.call('apps_list')).apps.map((a: any) => a.app).sort(); assert.deepEqual(await ids(ai), [REPLY]);
  await live('v1', ''); ok(await admin.post(`/api/admin/access/${id}`, { dept: 'cs', doors: 'both' }));
  assert.deepEqual([await ids(ai), await ids(few)], [[REPLY, id].sort(), [REPLY]]); assert.equal((await few.call('job_start', { app: id, schema_version: 1, inputs: {} })).refused, 'no_scope'); few.close();
  const mine = ok(await staff.get('/api/my/mcp')), of = (app_: string) => mine.apps.find((a: any) => a.id === app_).keys; assert.deepEqual([of(REPLY).sort(), of(id)], [['Claude ของฉัน', 'Claude ของฉัน 2'], ['Claude ของฉัน']]);
});

test('whoever is given the page alone has no door for their own AI; given both, they have it', async () => {
  const grants = () => app.context.db.prepare("SELECT COUNT(*) AS n FROM app_grants WHERE user_id = (SELECT id FROM users WHERE username = 'marketing') AND door = 'mcp'").get()!.n;
  await letIn(app, admin, 'marketing', REPLY); assert.equal(grants(), 0);
  await letIn(app, admin, 'warehouse', REPLY, 'both'); const other = await app.login('warehouse'); assert.equal(ok(await other.get('/api/my/mcp')).apps.find((a: any) => a.id === REPLY).mcp, true);
});

test('words recorded for another message never leave as the result; a recording of this message and the stand-in leave with their mark; what a person wrote is theirs', async () => {
  const mine = staff.in(REPLY), page = async (at: Client, body: object, edit = '') => { const { id: job } = ok(await at.post('/api/jobs', body)); let d: any; for (let i = 0; i < 200; i++) { d = (await at.get(`/api/jobs/${job}/draft`)).data; if (d.ready) break; await new Promise((r) => { setTimeout(r, 20); }); } assert.ok(d.ready); ok(await at.post(`/api/jobs/${job}/decision`, edit ? { decision: 'edit', text: edit, confirm: true, draftHash: d.draftHash } : { decision: 'approve', draftHash: d.draftHash })); return { job, d, out: await ai.call('job_result', { job }), files: await ai.call('job_files', { job }) }; };
  const other = await page(mine, { message: 'สินค้าที่ได้รับสีไม่ตรงกับในรูป อยากเปลี่ยนค่ะ เลขคำสั่งซื้อ 100399' }); assert.equal(other.d.forAnother, true, 'the page says so too'); for (const r of [other.out, other.files]) { assert.equal(r.refused, 'not_this_answer'); assert.match(r.tell_the_person, /another message/); } assert.ok(!JSON.stringify(other.out).includes(other.d.draft.slice(0, 20)));
  const own = await page(mine, { message: KNOWN }); assert.notEqual(own.d.forAnother, true); assert.match(own.out.result, /^\[A recorded answer/); assert.match(own.out.warning, /recorded earlier/); assert.ok(own.out.result.endsWith(own.d.draft));
  const wrote = await page(mine, { message: KNOWN }, 'ขออภัยค่ะ รบกวนส่งรูปความเสียหาย ทีมงานจะตรวจสอบให้ค่ะ'); assert.deepEqual([wrote.out.result, wrote.out.warning, wrote.out.edited_by_a_person], ['ขออภัยค่ะ รบกวนส่งรูปความเสียหาย ทีมงานจะตรวจสอบให้ค่ะ', undefined, true]);
  const made = await page(staff.in(id), { app: 'main', input: { question: 'ลาพักร้อนได้กี่วัน', where: 'o1' } }); assert.match(made.out.result, /^\[Words of a stand-in/);
});

test('other words for a choice, or another set of them, make another form: an AI that read the list before is refused, never understood wrongly', async () => {
  const now = async () => (await ai.call('apps_list')).apps.find((a: any) => a.app === id), was = await now();
  await layFiles(maker, id, { 'draft/form.json': FORM('อินสตาแกรม') }); await live('v2', 'v1'); const next = await now(); assert.deepEqual([was.schema_version, next.schema_version, next.release], [1, 2, 'v2']);
  const old = await ai.call('job_start', { app: id, schema_version: 1, inputs: { question: 'x', where: 'o1' } }); assert.equal(old.refused, 'schema_old'); assert.match(old.tell_the_person, /read the list of apps again/);
});

test('people who come by their department are people who use the app; the maker reads which departments have the way open', async () => {
  const project = app.context.projects().find((p) => p.id === id)!, cs = app.context.db.prepare("SELECT COUNT(*) AS n FROM users WHERE department = 'cs' AND active = 1 AND role = 'user' AND id NOT IN (SELECT user_id FROM project_members WHERE project_id = ?)").get(id)!.n as number;
  const by = reach({ ...app.context, project } as never) as any; assert.ok(cs > 0); assert.equal(by.users, cs + (app.context.db.prepare("SELECT COUNT(*) AS n FROM project_members JOIN users ON users.id = user_id WHERE project_id = ? AND project_members.role = 'user' AND active = 1").get(id)!.n as number));
  const { mcp } = ok(await maker.in(id).get('/api/draft')); assert.deepEqual(mcp, { departments: ['บริการลูกค้า'], people: 0 });
});

test('a note the app does not hold is no source: it is said apart; the word a maker gave the last gate is the mark of its files', async () => {
  const flow = structuredClone(LEAVE['draft/flow.json']) as any; flow.steps = flow.steps.filter((s: any) => s.who !== 'code'); flow.steps.at(-1).sign = 'อ่านแล้ว'; await layFiles(maker, id, { 'draft/flow.json': flow }); await live('v3', 'v2');
  const at = await ai.call('job_start', { app: id, schema_version: 2, inputs: { question: 'ลาพักร้อนได้กี่วัน', where: 'o1' } }), { now } = await ai.steps(at.job, () => ({ known: true, answer: '10 วัน', notes: ['ลาพักร้อน', 'โน้ตที่ไม่มีจริง'] })); assert.equal(now.state, 'waits_for_a_person', JSON.stringify(now));
  const d = ok(await staff.in(id).get(`/api/jobs/${at.job}/draft`)); assert.deepEqual([d.from, d.notHeld], [['ลาพักร้อน'], ['โน้ตที่ไม่มีจริง']]);
  // the word a maker gave the last gate becomes the mark of the files of the version, with the name of whoever passes it (lessonCut.test.ts has a whole job of it)
  assert.equal(ok(await maker.in(id).get('/api/draft')).mark, 'อ่านแล้วโดย {by}');
});
