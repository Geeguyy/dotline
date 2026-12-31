// ส่งมอบ: in the latest app the owner of a project sets its version live and goes back, and nobody else does; the app on 8982 is as it was.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { after, before, beforeEach, test } from 'node:test';
import { ROUTES } from '../server/routes.ts';
import { isThaiSentence, projectOf, settle, startTestApp, useLive, type Client } from './helpers.ts';

type App = Awaited<ReturnType<typeof startTestApp>>;
const AI = { claudeBin: '/usr/bin/false', codexBin: '/usr/bin/false' };
let app: App, normal: App;
let owner: Client, second: Client, admin: Client, staff: Client;
const people = async (a: App) => Promise.all((['builder', 'builder2', 'admin', 'staff'] as const).map(async (who) => (await a.login(who)).in('customer-reply')));
const idOf = (a: App, username: string) => (a.context.db.prepare('SELECT id FROM users WHERE username = ?').get(username) as { id: number }).id;
const addSecond = (a: App) => a.context.db.prepare("INSERT OR IGNORE INTO project_members (project_id, user_id, role) VALUES ('customer-reply', ?, 'builder')").run(idOf(a, 'builder2'));
const removeSecond = (a: App) => a.context.db.prepare("DELETE FROM project_members WHERE project_id = 'customer-reply' AND user_id = ?").run(idOf(a, 'builder2'));
before(async () => {
  [app, normal] = [await startTestApp({ ...AI, latest: true }), await startTestApp(AI)];
  for (const a of [app, normal]) addSecond(a);
  [owner, second, admin, staff] = await people(app);
});
after(async () => { await app.stop(); await normal.stop(); });
beforeEach(() => { useLive(app, 'v2'); app.context.db.prepare("UPDATE version_reviews SET result = 'expired' WHERE result IS NULL").run(); });

const refused = (r: { status: number; data: any }, status: number, about: RegExp) => { assert.equal(r.status, status, JSON.stringify(r.data)); assert.ok(isThaiSentence(r.data.error)); assert.match(r.data.error, about); };
const set = (who: Client, body: Record<string, unknown> = {}) => who.post('/api/versions/live', { version: 'v3', reason: 'ถามกลับเมื่อข้อมูลขาด', against: 'v2', ...body });
const back = (who: Client, body: Record<string, unknown> = {}) => who.post('/api/versions/rollback', { reason: 'ลูกค้าบ่นว่าถามเยอะ', against: 'v3', ...body });
const log = async (n: number) => (await admin.get('/api/admin/log')).data.rows.slice(0, n);
const tested = (version: string) => owner.post('/api/evals', { version });

test('the owner sets live only what is tested, passed and fresh, with a reason, and against the version the page showed', async () => {
  refused(await set(owner), 409, /ยังไม่เคยทดสอบ/);
  await tested('v1');
  refused(await set(owner, { version: 'v1' }), 409, /ไม่ผ่าน/);
  await tested('v3');
  for (const reason of [undefined, '', '   ']) refused(await set(owner, { reason }), 400, /เขียนเหตุผลก่อน/);
  refused(await set(owner, { against: 'v1' }), 409, /เปลี่ยนเป็น v2 แล้ว/);
  refused(await set(owner, { against: undefined }), 409, /เปิดหน้านี้ใหม่/);
  refused(await set(owner, { version: 'v2', against: 'v2' }), 409, /ใช้จริงอยู่แล้ว/);
  refused(await set(owner, { version: 'v99' }), 404, /ไม่พบ/);
  // a case that came after the test: the old pass no longer counts
  const file = projectOf(app).casesFile, was = fs.readFileSync(file, 'utf8'), cases = JSON.parse(was);
  fs.writeFileSync(file, JSON.stringify([...cases, { ...cases[0], id: 'x1', name: 'เคสใหม่' }]));
  try { refused(await set(owner), 409, /เก่าแล้ว/); } finally { fs.writeFileSync(file, was); }

  const done = await set(owner);
  assert.equal(done.status, 200, JSON.stringify(done.data));
  assert.deepEqual([done.data.version, done.data.previous, done.data.setBy], ['v3', 'v2', 'Natchanon Kanchanawet']);
  const [row] = await log(1);
  assert.equal(row.action, 'version.live');
  assert.deepEqual([row.detail.from, row.detail.to, row.detail.why, row.detail.as], ['v2', 'v3', 'ถามกลับเมื่อข้อมูลขาด', 'owner']);
  assert.match(row.about, /ใช้ v3 แทน v2 · เจ้าของ workflow ทำเอง · เหตุผล: ถามกลับเมื่อข้อมูลขาด/);
});

test('nobody else: another builder of the project, a user, the admin, another company, the owner of the app, a closed account, no one signed in', async () => {
  await tested('v3');
  refused(await set(second), 403, /เฉพาะเจ้าของ workflow/);
  refused(await back(second), 403, /เฉพาะเจ้าของ workflow/);
  for (const who of [staff, admin]) refused(await set(who), 403, /เฉพาะเจ้าของ workflow/);
  refused(await back(staff), 403, /เฉพาะเจ้าของ workflow/);
  for (const name of ['clinic-admin', 'clinic-builder', 'clinic-staff', 'owner'] as const) {
    const other = (await app.login(name)).in('customer-reply');
    for (const r of [await set(other), await back(other), await other.get('/api/versions/delivery?version=v3')]) refused(r, 404, /ไม่พบ/);
  }
  assert.equal((await set(app.anonymous().in('customer-reply'))).status, 401);
  // an account that was closed while its page was open
  const gone = (await app.login('builder')).in('customer-reply');
  app.context.db.prepare('UPDATE users SET active = 0 WHERE id = ?').run(idOf(app, 'builder'));
  try { for (const r of [await set(gone), await back(gone)]) assert.equal(r.status, 401); } finally { app.context.db.prepare('UPDATE users SET active = 1 WHERE id = ?').run(idOf(app, 'builder')); }
  // the page says the same: only the owner gets the two actions
  const mine = async (c: Client) => (await c.get('/api/me')).data.projects.find((p: any) => p.id === 'customer-reply');
  const has = async (c: Client) => { const p = await mine(c); return ['version.deliver', 'version.setLive'].map((a) => p.actions.includes(a)); };
  assert.deepEqual([await has(owner), await has(second), await has(admin), await has(staff)], [[true, true], [false, false], [false, true], [false, false]]);
  assert.deepEqual([(await mine(owner)).owns, (await mine(second)).owns, (await mine(second)).owner], [true, false, 'Natchanon Kanchanawet']);
  assert.ok(!(await owner.get('/api/me')).data.companyActions.includes('version.deliver'), 'not a right in the company, only in that project');
});

test('the right goes with the project: a new owner gets it and the old one loses it at once; a project of their own gives none in another', async () => {
  await tested('v3');
  assert.equal((await admin.post('/api/admin/projects/customer-reply/owner', { userId: idOf(app, 'builder2') })).status, 200);
  refused(await set(owner), 403, /เฉพาะเจ้าของ workflow/);
  assert.equal((await set(second)).status, 200);
  refused(await back(owner), 403, /เฉพาะเจ้าของ workflow/);
  assert.equal((await admin.post('/api/admin/projects/customer-reply/owner', { userId: idOf(app, 'builder') })).status, 200);
  refused(await back(second), 403, /เฉพาะเจ้าของ workflow/);
});

test('a paused project is not set live or taken back by its owner', async () => {
  await tested('v3');
  await admin.post('/api/admin/projects/customer-reply/status', { status: 'archived', reason: 'ลองพัก', against: 'v2' });
  try { for (const r of [await set(owner), await back(owner)]) refused(r, 409, /พักอยู่/); } finally { await admin.post('/api/admin/projects/customer-reply/status', { status: 'active' }); }
});

test('two at the same time: one of them changes it, the other is told to look again', async () => {
  await tested('v3');
  const twice = await Promise.all([set(owner), set(owner, { reason: 'อีกหน้าต่าง' })]);
  assert.deepEqual(twice.map((r) => r.status).sort(), [200, 409]);
  // the owner and the admin both go back: once, not there and back again
  const both = await Promise.all([back(owner), back(admin)]);
  assert.deepEqual(both.map((r) => r.status).sort(), [200, 409]);
  // the owner turns it on while the second reader approves: whichever comes first, it is on once and by the owner
  const { id } = (await owner.post('/api/reviews', { version: 'v3', note: 'ช่วยดูก่อน' })).data;
  const pair = await Promise.all([set(owner), second.post(`/api/reviews/${id}/approve`, { against: 'v2' })]);
  assert.equal(pair[0].status, 200); assert.ok([200, 409].includes(pair[1].status));
  assert.equal((app.context.db.prepare("SELECT previous FROM live_versions WHERE project = 'customer-reply'").get() as any).previous, 'v2');
});

test('going back: a reason and the version on the page for the owner; the admin in an emergency gives both too', async () => {
  await tested('v3');
  await set(owner);
  refused(await back(owner, { reason: ' ' }), 400, /เขียนเหตุผลก่อน/);
  refused(await back(owner, { against: 'v2' }), 409, /เปลี่ยนเป็น v3 แล้ว/);
  refused(await back(owner, { against: undefined }), 409, /เปิดหน้านี้ใหม่/);
  assert.equal((await back(owner)).data.version, 'v2');
  const [row] = await log(1);
  assert.match(row.about, /ใช้ v2 แทน v3 · เจ้าของ workflow ทำเอง · เหตุผล: ลูกค้าบ่นว่าถามเยอะ/);
  refused(await back(owner, { against: 'v2' }), 409, /ใหม่กว่า v2 ที่ใช้อยู่/); // not a way round the test
  await set(owner);
  refused(await admin.post('/api/versions/rollback'), 400, /เขียนเหตุผลก่อน/);
  assert.equal((await back(admin)).data.version, 'v2');
  assert.doesNotMatch((await log(1))[0].about, /เจ้าของ workflow/);
});

test('a request to the second reader that the owner does not wait for ends with the reason, and one about another version stays', async (t) => {
  removeSecond(app); t.after(() => addSecond(app)); // one builder: the admin is the second reader
  await tested('v3');
  const page = async () => (await admin.get('/api/admin/reviews')).data;
  const { id } = (await owner.post('/api/reviews', { version: 'v3', note: 'ช่วยดูเรื่องคืนเงิน' })).data;
  assert.equal((await page()).waiting.length, 1);
  assert.equal((await set(owner, { reason: 'รีบ ลูกค้ารออยู่' })).status, 200);
  const now = await page();
  assert.deepEqual([now.waiting.length, now.expired.length], [0, 0], 'nothing is left to decide');
  assert.deepEqual([now.decided[0].id, now.decided[0].byOwner, now.decided[0].reason, now.decided[0].decidedBy], [id, true, 'รีบ ลูกค้ารออยู่', 'Natchanon Kanchanawet']);
  for (const what of ['approve', 'return']) refused(await admin.post(`/api/admin/reviews/${id}/${what}`, { against: 'v3', reason: 'x' }), 409, /เจ้าของ workflow ตั้ง v3 ใช้จริงเองแล้ว/);
  assert.equal((await owner.get('/api/workflows/draft')).data.versions.find((v: any) => v.id === 'v3').review.byOwner, true);

  // back to v2 while v2 itself was sent: that request ends too. A request about v4 is still a question
  const made = (await owner.put('/api/workflows/draft', { basedOn: 'v3', changes: {}, why: 'ลอง' })).data.id;
  for (const v of ['v2', made]) { await tested(v); assert.equal((await owner.post('/api/reviews', { version: v, note: 'ดูให้หน่อย' })).status, 200, v); }
  assert.equal((await back(owner)).data.version, 'v2');
  assert.deepEqual((await page()).waiting.map((r: any) => r.version), [made]);
  // the second reader still decides one that waits, and one they sent back can still be set live by its owner
  const [ask] = (await page()).waiting;
  assert.equal((await admin.post(`/api/admin/reviews/${ask.id}/return`, { reason: 'ยังไม่ชัด' })).status, 200);
  assert.equal((await set(owner, { version: made })).status, 200);
  assert.equal((await page()).decided.find((d: any) => d.id === ask.id).state, 'returned', 'what was answered stays as it was answered');
});

test('before pressing: who and which jobs, what gets better and worse on the last tests, that the answers were recorded, and why not', async () => {
  await tested('v2'); await tested('v3');
  const send = async (message: string) => { const r = await staff.post('/api/jobs', { message }); await settle(app); return r.data.id; };
  await send('ของยังไม่ถึงเลย ช้ามาก');
  const d = (await owner.get('/api/versions/delivery?version=v3')).data;
  assert.deepEqual([d.version, d.live, d.owner, d.cannot], ['v3', 'v2', 'Natchanon Kanchanawet', null]);
  assert.deepEqual([d.reach.users, d.reach.builders, d.reach.people30, d.reach.keeps, d.reach.takes, d.reach.closed], [1, 2, 1, 1, 0, null]);
  assert.equal(d.reach.jobs30, (app.context.db.prepare("SELECT COUNT(*) AS n FROM jobs WHERE project = 'customer-reply' AND trial = 0").get() as any).n);
  assert.equal(d.test.llmMode, 'recorded');
  assert.ok(d.changes.length && d.evidence.cases.some((c: any) => c.kind === 'only') && !d.evidence.cases.some((c: any) => c.kind === 'worse'));
  assert.match((await owner.get('/api/versions/delivery?version=v2')).data.cannot, /ใช้จริงอยู่แล้ว/);
  assert.match((await owner.get('/api/versions/delivery?version=v1')).data.cannot, /ไม่ผ่าน|เก่าแล้ว/);
  assert.equal((await owner.get('/api/versions/delivery')).status, 404);
  // never tested: nothing is said about its steps, least of all that they are gone
  const untested = (await owner.put('/api/workflows/draft', { basedOn: 'v3', changes: {}, why: 'ยังไม่ทดสอบ' })).data.id;
  const u = (await owner.get(`/api/versions/delivery?version=${untested}`)).data;
  assert.deepEqual([u.test, u.evidence.cases], [null, []]);
  assert.match(u.cannot, /ยังไม่เคยทดสอบ/);
  // whoever may read the project may read this too; a user may not
  assert.deepEqual([(await second.get('/api/versions/delivery?version=v3')).status, (await admin.get('/api/versions/delivery?version=v3')).status], [200, 200]);
  assert.equal((await staff.get('/api/versions/delivery?version=v3')).status, 403);
});

test('the app on 8982 is as it was: no address to set live, the owner goes back no more than before, and a page is told nothing new', async () => {
  const [builder, , boss] = await people(normal);
  assert.equal((await builder.post('/api/evals', { version: 'v3' })).data.passed, true);
  const body = { version: 'v3', reason: 'ลอง', against: 'v2' };
  for (const who of [builder, boss]) {
    for (const r of [await who.post('/api/versions/live', body), await who.get('/api/versions/delivery?version=v3')]) refused(r, 404, /ไม่พบคำสั่งนี้/);
  }
  refused(await builder.post('/api/versions/rollback', { reason: 'ลอง', against: 'v2' }), 403, /สิทธิ์ ผู้สร้าง ในโปรเจกต์นี้ทำคำสั่งนี้ไม่ได้/);
  const mine = (await builder.get('/api/me')).data.projects.find((p: any) => p.id === 'customer-reply');
  assert.ok(!mine.actions.includes('version.deliver') && !mine.actions.includes('version.setLive') && !('owns' in mine) && !('owner' in mine));
  const { id } = (await builder.post('/api/reviews', { version: 'v3', note: 'ส่งตรวจ' })).data;
  assert.equal((await boss.post(`/api/admin/reviews/${id}/live`, { against: 'v2' })).data.version, 'v3');
  assert.equal((await boss.post('/api/versions/rollback')).data.version, 'v2');
  assert.deepEqual(ROUTES.filter((r) => r.latestOnly).map((r) => r.path), ['/api/project-files/:project', '/api/project-files/:project', '/api/project-files/:project/remove', '/api/projects', '/api/projects/:project/remove', '/api/admin/projects/:project/remove', '/api/deleted', '/api/deleted/restore', '/api/release-policy', '/api/release-policy', '/api/versions/delivery', '/api/versions/live', '/api/reviews', '/api/reviews/:id/evidence', '/api/reviews/:id/approve', '/api/reviews/:id/return', '/api/admin/reviews/:id/approve', '/api/draft', '/api/draft/try', '/api/draft/test', '/api/draft/publish', '/api/draft/from', '/api/jobs/:id/machine', '/api/jobs/:id/stop', '/api/jobs/:id/go-on', '/api/jobs/:id/again', '/api/jobs/:id/list', '/api/my/mcp', '/api/my/connections', '/api/my/connections', '/api/my/mcp-keys', '/api/my/mcp-keys/:id/revoke', '/api/jobs/:id/rows', '/api/admin/access', '/api/admin/access/:project', '/api/admin/people/:id/department', '/api/jobs/:id/drawn', '/api/jobs/:id/set', '/api/admin/systems', '/api/admin/systems', '/api/admin/systems/:code/test', '/api/evals/important', '/api/notes', '/api/notes', '/api/notes/stand', '/api/notes/find', '/api/project-skills', '/api/project-skills', '/api/project-skills/stand', '/api/architect/draft', '/api/architect/bind', '/api/architect/progress', '/api/architect/stop', '/api/architect/change', '/api/architect/runs', '/api/architect/runs/:id', '/api/architect/apply', '/api/architect/undo', '/api/architect/discard', '/api/architect/test', '/api/architect/mend', '/api/architect/lay', '/api/architect/english', '/api/studio/world', '/api/studio/canvas', '/api/studio/draft', '/api/studio/about', '/api/studio/turn', '/api/studio/projects/:project/archive', '/api/studio/projects/:project/restore', '/api/studio/projects/:project/thread', '/api/studio/projects/:project/answers', '/api/studio/projects/:project/note', '/api/studio/projects/:project/words', '/api/studio/projects/:project/words', '/api/studio/projects/:project/tests', '/api/studio/projects/:project/tests/:run', '/api/studio/projects/:project/tests', '/api/studio/projects/:project/tests/:run', '/api/studio/projects/:project/versions/:n', '/api/studio/projects/:project/versions-diff', '/api/studio/projects/:project/versions', '/api/studio/projects/:project/versions-restore', '/api/studio/projects/:project/tests/:run/evaluation', '/api/studio/projects/:project/tests-compare', '/api/studio/projects/:project/sessions', '/api/studio/projects/:project/sessions/:session', '/api/studio/projects/:project/sessions', '/api/studio/projects/:project/sessions/:session', '/api/studio/choices', '/api/studio/projects/:project/choice', '/api/studio/projects/:project/delete', '/api/studio/projects/:project/delete', '/api/architect/propose', '/api/architect/talk', '/api/studio/projects/:project/doing', '/api/studio/projects/:project/leave', '/api/architect/ask', '/api/architect/decide', '/api/app-agents', '/api/app-agents/steps', '/api/app-agents/steps/:id', '/api/admin/app-agents', '/api/admin/app-agents/:id', '/api/ai/runtime', '/api/ai/runtime/check', '/api/ai/operator', '/api/made', '/api/made/:id', '/api/made/propose', '/api/made/:id/build', '/api/made/:id/code', '/api/made/:id/repair', '/api/made/:id/register', '/api/made/:id/off']);
  for (const [method, url] of [['GET', '/api/reviews'], ['POST', `/api/reviews/${id}/approve`]]) refused(await builder.call(method, url, method === 'GET' ? undefined : body), 404, /ไม่พบคำสั่งนี้/);
  assert.ok(!mine.actions.includes('review.second') && !mine.actions.includes('brain.ask'));
});

test('the second reader is another builder of the project: they see it, read it, approve it or send it back; never their own, and the admin is not asked', async () => {
  await tested('v2'); await tested('v3');
  const ask = async (who: Client, note = 'ช่วยดูเรื่องคืนเงิน') => { const r = await who.post('/api/reviews', { version: 'v3', note }); assert.equal(r.status, 200, JSON.stringify(r.data)); return r.data; };
  const mine = async (who: Client) => (await who.get('/api/reviews')).data;
  const first = await ask(owner);
  assert.deepEqual(first.waitsFor, ['Pimmada Thongsuk']);
  const [request] = (await mine(second)).waiting;
  assert.deepEqual([request.id, request.version, request.live, request.project.id, request.test.passed], [first.id, 'v3', 'v2', 'customer-reply', true]);
  assert.ok(request.changes.length);
  assert.ok((await second.get(`/api/reviews/${first.id}/evidence`)).data.cases.length);
  const own = await mine(owner);
  assert.deepEqual([own.waiting, own.asked.map((r: any) => [r.id, r.mine])], [[], [[first.id, true]]]);
  for (const what of ['approve', 'return']) refused(await owner.post(`/api/reviews/${first.id}/${what}`, { against: 'v2', reason: 'x' }), 403, /คุณเป็นคนขอเอง/);
  assert.deepEqual((await admin.get('/api/admin/reviews')).data.waiting, []);
  for (const what of ['approve', 'return']) refused(await admin.post(`/api/admin/reviews/${first.id}/${what}`, { against: 'v2', reason: 'x' }), 403, /รอ Pimmada Thongsuk/);

  refused(await second.post(`/api/reviews/${first.id}/return`, { reason: '' }), 400, /ต้องแก้อะไร/);
  assert.equal((await second.post(`/api/reviews/${first.id}/return`, { reason: 'ถามสั้นกว่านี้' })).status, 200);
  refused(await second.post(`/api/reviews/${first.id}/approve`, { against: 'v2' }), 409, /ตัดสินไปแล้ว/);
  const again = await ask(owner, 'สั้นแล้ว');
  refused(await second.post(`/api/reviews/${again.id}/approve`, { against: 'v1' }), 409, /เปลี่ยนเป็น v2 แล้ว/);
  assert.equal((await second.post(`/api/reviews/${again.id}/approve`, { against: 'v2' })).data.state, 'approved');
  assert.match((await log(1))[0].about, /v3 · Natchanon Kanchanawet ขอไว้/);
  assert.deepEqual([(await mine(second)).waiting[0].approved.by, (await mine(owner)).asked[0].approved.by], ['Pimmada Thongsuk', 'Pimmada Thongsuk']);
  assert.equal((await set(owner)).status, 200);
  assert.deepEqual([(await mine(second)).decided[0].approved.by, (await mine(second)).decided[0].decidedBy], ['Pimmada Thongsuk', 'Natchanon Kanchanawet']);
  refused(await back(second), 403, /เฉพาะเจ้าของ workflow/);
});

test('a builder who does not own the project asks the owner; when the only other builder leaves or is closed, the request goes to the admin and does not hang', async (t) => {
  await tested('v3');
  const theirs = (await second.post('/api/reviews', { version: 'v3', note: 'พร้อมแล้ว' })).data;
  assert.deepEqual((await owner.get('/api/reviews')).data.waiting.map((r: any) => r.id), [theirs.id]);
  refused(await second.post(`/api/reviews/${theirs.id}/approve`, { against: 'v2' }), 403, /คุณเป็นคนขอเอง/);
  assert.equal((await owner.post(`/api/reviews/${theirs.id}/return`, { reason: 'ยังไม่ชัด' })).status, 200);
  const mine = (await owner.post('/api/reviews', { version: 'v3', note: 'ช่วยดู' })).data;
  app.context.db.prepare('UPDATE users SET active = 0 WHERE id = ?').run(idOf(app, 'builder2'));
  t.after(() => app.context.db.prepare('UPDATE users SET active = 1 WHERE id = ?').run(idOf(app, 'builder2')));
  assert.equal((await admin.post(`/api/admin/reviews/${mine.id}/approve`, { against: 'v2' })).data.state, 'approved');
});

test('a request is nobody else\'s: a user, a builder outside the project, another company, another project of the same person', async () => {
  await tested('v3');
  const { id } = (await owner.post('/api/reviews', { version: 'v3', note: 'ช่วยดู' })).data;
  const calls = (c: Client) => [c.get('/api/reviews'), c.get(`/api/reviews/${id}/evidence`), c.post(`/api/reviews/${id}/approve`, { against: 'v2' }), c.post(`/api/reviews/${id}/return`, { reason: 'x' })];
  for (const r of await Promise.all(calls(staff))) refused(r, 403, /สิทธิ์/);
  for (const name of ['clinic-builder', 'clinic-admin', 'clinic-staff', 'owner'] as const) for (const r of await Promise.all(calls((await app.login(name)).in('customer-reply')))) refused(r, 404, /ไม่พบ/);
  const elsewhere = (await app.login('clinic-builder'));
  for (const r of (await Promise.all(calls(elsewhere))).slice(1)) assert.equal(r.status, 404);
  removeSecond(app);
  try { for (const r of await Promise.all(calls(second))) refused(r, 404, /ไม่พบ/); } finally { addSecond(app); }
});
