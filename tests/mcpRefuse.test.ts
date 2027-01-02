// What a client is refused, each with a code for it, a reason for its person, and a row in mcp_calls. Also the keys, the doors, the files that go in and out, and the figures of สถานะ MCP.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { letIn, startTestApp, type Client } from './helpers.ts';

let app: Awaited<ReturnType<typeof startTestApp>>, admin: Client, staff: Client, key = '', keyId = '';
const ok = (r: { status: number; data: any }) => { assert.equal(r.status, 200, JSON.stringify(r.data).slice(0, 400)); return r.data; };
const all = (sql: string, ...v: any[]) => (app.context.db.prepare(sql).all(...v) as any[]).map((r) => ({ ...r })), run = (sql: string, ...v: any[]) => app.context.db.prepare(sql).run(...v);
const REPLY = 'customer-reply', idOf = (username: string): number => all('SELECT id FROM users WHERE username = ?', username)[0].id;
const VASE = 'แจกันแตก ขอเงินคืนวันนี้ เลขคำสั่งซื้อ 100245 แนบรูปแล้วค่ะ';
/** one tool by the address mcp.ts uses */
async function call(tool: string, args: object = {}, with_ = key) {
  const r = await fetch(`${app.url}/api/mcp/call`, { method: 'POST', headers: { authorization: `Bearer ${with_}`, 'content-type': 'application/json' }, body: JSON.stringify({ tool, arguments: args, client: 'pretend-ai', clientVersion: '1.0' }) }), d = await r.json() as any;
  return JSON.parse(d.say ?? d.text ?? '{}');
}
const newKey = async (who: Client, body: object = {}) => ok(await who.post('/api/my/mcp-keys', body));
const refused = (r: any, rule: string) => { assert.equal(r.refused, rule, JSON.stringify(r).slice(0, 300)); assert.doesNotMatch(r.message, /[\u0E00-\u0E7F]/); assert.match(r.tell_the_person, /^[^\u0E00-\u0E7F]*(?:“[^”]*”[^\u0E00-\u0E7F]*)*$/); const last = all('SELECT rule, result, reason FROM mcp_calls ORDER BY id DESC LIMIT 1')[0]; assert.deepEqual([last.rule, last.result, last.reason], [rule, 'refused', r.tell_the_person], 'and it has its row'); };
const begin = async (message = VASE, k = key) => call('job_start', { app: REPLY, schema_version: 1, inputs: { message } }, k);
before(async () => {
  app = await startTestApp({ latest: true });
  [admin, staff] = [await app.login('admin'), await app.login('staff')];
  ok(await admin.post(`/api/admin/access/${REPLY}`, { dept: 'cs', doors: 'both' }));
  ({ key, id: keyId } = await newKey(staff, { label: 'Claude ของฉัน' }));
});
after(async () => { await app.stop(); });

test('a step out of order, a second submit, an answer of another shape, one that is too big', async () => {
  const at = await begin(), step = await call('step_next', { job: at.job });
  refused(await call('step_submit', { job: at.job, turn: 'T-22222222', answer: {} }), 'out_of_order');
  const bad = await call('step_submit', { job: at.job, turn: step.turn, answer: { nothing: 1 } }); refused(bad, 'bad_answer'); assert.match(bad.message, /is missing/);
  refused(await call('step_submit', { job: at.job, turn: step.turn, answer: { answer: 'x'.repeat(262_200) } }), 'too_big');
  const good = { answer: 'ขออภัยค่ะ ส่งรูปความเสียหายมาก่อน ทีมงานจะตรวจสอบค่ะ' };
  const two = await Promise.all([1, 2].map(() => call('step_submit', { job: at.job, turn: step.turn, answer: good })));
  assert.deepEqual(two.map((r) => r.refused ?? 'taken').sort(), ['already_submitted', 'taken'], JSON.stringify(two));
  refused(await call('step_submit', { job: at.job, turn: step.turn, answer: good }), 'already_submitted');
  refused(await call('job_answer', { job: at.job, answers: {} }), 'not_waiting');
});

test('an old form, an input nobody asked for, an empty one, a tool there is not', async () => {
  refused(await call('job_start', { app: REPLY, schema_version: 9, inputs: { message: VASE } }), 'schema_old');
  refused(await call('job_start', { app: REPLY, schema_version: 1, inputs: { message: VASE, more: 'x' } }), 'bad_input');
  refused(await call('job_start', { app: REPLY, schema_version: 1, inputs: {} }), 'bad_input');
  for (const tool of ['job_approve', 'job_decide', 'brain_search']) refused(await call(tool, {}), tool === 'brain_search' ? 'no_scope' : 'unknown_tool');
});

test('somebody else, another company, and an app that is not open at this door', async () => {
  const at = await begin(), clinic = await app.login('clinic-staff'), marketing = await app.login('marketing');
  assert.equal((await clinic.post('/api/my/mcp-keys', {})).status, 409, 'nothing is open to them, so there is no key to make');
  ok(await (await app.login('clinic-admin')).post('/api/my/mcp-keys', {})); // an admin reads Brain
  const theirs = (await newKey(await app.login('clinic-admin'))).key;
  for (const k of [theirs]) { refused(await call('job_status', { job: at.job }, k), 'not_found'); refused(await begin(VASE, k), 'not_found'); assert.deepEqual(await call('job_status', { job: at.job }, k), await call('job_status', { job: 'J-22222222' }, k), 'as if it did not exist'); }
  assert.equal(all('SELECT COUNT(*) AS n FROM mcp_calls WHERE user_id = ? AND (job_id IS NOT NULL OR app IS NOT NULL)', idOf('clinic-admin'))[0].n, 0, 'and its rows name nothing of the other company');
  // in the same company: the web door alone
  ok(await admin.post(`/api/admin/access/${REPLY}`, { userId: idOf('marketing'), doors: 'both' })); const k = (await newKey(marketing)).key;
  refused(await call('job_status', { job: at.job }, k), 'not_found');
  ok(await admin.post(`/api/admin/access/${REPLY}`, { userId: idOf('marketing'), doors: 'web' })); refused(await begin(VASE, k), 'door_closed');
  ok(await admin.post(`/api/admin/access/${REPLY}`, { userId: idOf('marketing'), doors: 'none' })); refused(await begin(VASE, k), 'not_found');
});

test('a key opens only the apps its person chose', async () => {
  const { key: k } = await newKey(staff, { label: 'ยังไม่มีแอป', apps: [REPLY] });
  run("UPDATE mcp_keys SET scopes = '[\"capability:another:run\"]' WHERE label = 'ยังไม่มีแอป'");
  refused(await begin(VASE, k), 'no_scope'); assert.deepEqual((await call('apps_list', {}, k)).apps, []);
  run("UPDATE mcp_keys SET scopes = NULL WHERE label = 'ยังไม่มีแอป'"); refused(await begin(VASE, k), 'no_scope'); // a key from before M3 reads Brain and nothing else
  assert.equal((await staff.post('/api/my/mcp-keys', { apps: ['staff-leave'] })).status, 409);
});

test('a full limit, a paused app, and a job begun before goes on after both', async () => {
  const at = await begin();
  ok(await admin.put('/api/admin/usage', { scope: 'user', id: idOf('staff'), per: 'day', jobs: 1 })); refused(await begin(), 'limit_full');
  ok(await admin.put('/api/admin/usage', { scope: 'user', id: idOf('staff'), per: 'day' }));
  ok(await admin.post(`/api/admin/projects/${REPLY}/status`, { status: 'archived', reason: 'ปรับนโยบาย', against: all('SELECT version FROM live_versions WHERE project = ?', REPLY)[0].version }));
  for (const r of [await begin(), await call('step_next', { job: at.job })]) refused(r, 'app_paused');
  ok(await admin.post(`/api/admin/projects/${REPLY}/status`, { status: 'active' })); assert.equal((await call('step_next', { job: at.job })).state, 'step_due');
});

test('keys: 90 days, made by the person alone, shown once; cancelled by them or the admin, run out, or with the account closed they stop at once', async () => {
  const made = await newKey(staff, { label: 'ตัวที่สอง' }), days = (Date.parse(made.expiresAt) - Date.now()) / 86_400_000;
  assert.ok(days > 89.9 && days <= 90); assert.ok(!JSON.stringify([ok(await staff.get('/api/my/mcp')), ok(await admin.get('/api/mcp-keys'))]).includes(made.key));
  assert.equal((await admin.post('/api/mcp-keys', { userId: idOf('staff'), label: 'แทนเขา' })).status, 403, 'nobody makes a key in the name of another');
  const other = await app.login('warehouse'); assert.equal((await other.post(`/api/my/mcp-keys/${made.id}/revoke`)).status, 404);
  ok(await staff.post(`/api/my/mcp-keys/${made.id}/revoke`)); refused(await call('apps_list', {}, made.key), 'key_revoked');
  const third = await newKey(staff, {}); ok(await admin.post(`/api/mcp-keys/${third.id}/revoke`)); refused(await call('apps_list', {}, third.key), 'key_revoked');
  const late = await newKey(staff, {}); run('UPDATE mcp_keys SET expires_at = ? WHERE id = ?', new Date(Date.now() - 1000).toISOString(), late.id); refused(await call('apps_list', {}, late.key), 'key_expired');
  ok(await admin.post(`/api/admin/access/${REPLY}`, { userId: idOf('warehouse'), doors: 'both' })); const gone = (await newKey(other)).key;
  assert.equal((await call('apps_list', {}, gone)).apps.length, 1); ok(await admin.post(`/api/admin/people/${idOf('warehouse')}/close`)); refused(await call('apps_list', {}, gone), 'account_closed');
  const before = all('SELECT COUNT(*) AS n FROM mcp_calls')[0].n; assert.deepEqual(await call('apps_list', {}, 'wsb_nobody'), {}); assert.equal(all('SELECT COUNT(*) AS n FROM mcp_calls')[0].n, before, 'a key nobody made belongs to nobody');
});

test('a job that waits for the AI of its sender can be set to rest: it takes no answer then, and goes on from the same step; the page knows when the way was closed', async () => {
  const at = await begin(), step = await call('step_next', { job: at.job }), mine = staff.in(REPLY); ok(await mine.post(`/api/jobs/${at.job}/stop`)); const now = await call('job_status', { job: at.job }); assert.deepEqual([now.state, now.tell_the_person], ['stopped', 'You stopped this job. You can continue it on its page.']);
  refused(await call('step_submit', { job: at.job, turn: step.turn, answer: { answer: 'x' } }), 'not_waiting'); const seen = ok(await mine.get(`/api/jobs/${at.job}`)); assert.deepEqual([seen.stoppedBy, seen.client.doorOpen, seen.client.waitsSince !== null, seen.client.step], ['sender', true, true, 'AI ร่าง']);
  ok(await mine.post(`/api/jobs/${at.job}/go-on`)); const again = await call('step_next', { job: at.job }); assert.deepEqual([again.state, again.content === step.content], ['step_due', true]); assert.equal((await call('step_submit', { job: at.job, turn: again.turn, answer: { answer: 'ขออภัยค่ะ ส่งรูปมาก่อน ทีมงานจะตรวจสอบค่ะ' } })).refused, undefined);
  assert.equal((await (await app.login('marketing')).in(REPLY).post(`/api/jobs/${at.job}/stop`)).status, 404);
});

test('grants: a department opens the app at once and closes it at once; moving somebody takes it from them; an open web page is not an open key', async () => {
  const kong = await app.login('marketing');
  const page = ok(await admin.post(`/api/admin/access/${REPLY}`, { dept: 'mkt', doors: 'web' })); assert.deepEqual([page.apps.find((a: any) => a.id === REPLY).departments.mkt, page.apps.find((a: any) => a.id === REPLY).departments.cs], ['web', 'both']);
  assert.equal((await kong.in(REPLY).post('/api/jobs', { message: VASE })).status, 200);
  assert.equal((await kong.post('/api/my/mcp-keys', {})).status, 409); await letIn(app, admin, 'marketing', REPLY, 'both');
  assert.equal((await newKey(kong)).apps.length, 1);
  ok(await admin.post(`/api/admin/access/${REPLY}`, { userId: idOf('marketing'), doors: 'none' }));
  ok(await admin.post(`/api/admin/people/${idOf('marketing')}/department`, { department: '' }));
  for (const [who, url] of [[staff, `/api/admin/access/${REPLY}`], [await app.login('builder'), `/api/admin/access/${REPLY}`]] as const) assert.equal((await who.post(url, { dept: 'cs', doors: 'none' })).status, 403);
  assert.equal((await (await app.login('clinic-admin')).post(`/api/admin/access/${REPLY}`, { dept: 'cs', doors: 'both' })).status, 404);
  const log = ok(await admin.get('/api/admin/log')).rows.map((r: any) => r.about); for (const said of ['"ตอบลูกค้าตามนโยบาย" · แผนกการตลาด: หน้าเว็บ', '"ตอบลูกค้าตามนโยบาย" · Kongphop Saengthong: หน้าเว็บ และ AI ของตัวเอง', 'Kongphop Saengthong: ไม่อยู่แผนกไหน']) assert.ok(log.includes(said), `${said} in ${log.slice(0, 12).join(' | ')}`);
});

test('too many calls in one minute: the key rests, and works again after it', async () => {
  const from = all('SELECT COUNT(*) AS n FROM mcp_calls WHERE key_id = ?', keyId)[0].n;
  for (let i = from; i < 120; i++) run("INSERT INTO mcp_calls (key_id, user_id, client, tool, arguments, notes_out, ok, created_at, result) VALUES (?, ?, 'pretend-ai', 'apps_list', '{}', '[]', 1, ?, 'ok')", keyId, idOf('staff'), new Date().toISOString());
  refused(await call('apps_list'), 'too_fast');
  run('UPDATE mcp_calls SET created_at = ? WHERE key_id = ?', new Date(Date.now() - 61_000).toISOString(), keyId); assert.equal((await call('apps_list')).apps.length, 1);
});
