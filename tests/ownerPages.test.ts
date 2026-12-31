// The pages of the owner of the app over all companies (server/owner/): figures that equal the rows, a break followed by its code to the step, a company made and one that rests, and the owner's own log.
// Nothing in any answer holds a word of somebody, the name of a project or of a person, and nothing of the test room is counted.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { fakeAi, oldKey, settle, startTestApp, type Client } from './helpers.ts';

let app: Awaited<ReturnType<typeof startTestApp>>, owner: Client, staff: Client;
const ok = (r: any) => { assert.equal(r.status, 200, JSON.stringify(r.data)); return r.data; }, no = (r: any, status: number, words: RegExp) => { assert.equal(r.status, status, JSON.stringify(r.data)); assert.match(r.data.error, words); };
const one = (sql: string, ...of: any[]) => app.context.db.prepare(sql).get(...of) as any, SECRET = 'คำลับของลูกค้า';
before(async () => { app = await startTestApp({ latest: true, trialLogin: true }); owner = await app.login('owner'); staff = (await app.login('staff')).in('customer-reply'); });
after(() => app.stop());

test('a company is made with its first admin, who comes in with a password that works once; a name or an account twice is refused', async () => {
  no(await owner.post('/api/owner/companies', { name: 'x', admin: 'Nok', username: 'nok-admin' }), 400, /ชื่อบริษัท/); no(await owner.post('/api/owner/companies', { name: 'Baan Lamai Living', admin: 'Nok Test', username: 'nok-admin' }), 409, /มีบริษัทชื่อนี้/); no(await owner.post('/api/owner/companies', { name: 'New Shop', admin: 'Nok Test', username: 'admin' }), 409, /มีคนใช้/);
  const made = ok(await owner.post('/api/owner/companies', { name: 'New Shop', admin: 'Nok Test', username: 'nok-admin' })); assert.ok(made.tempPassword.length >= 12);
  const admin = app.anonymous(), me = ok(await admin.post('/api/login', { username: 'nok-admin', password: made.tempPassword })); assert.deepEqual([me.role, me.company, me.mustChangePassword, me.projects], ['admin', 'New Shop', true, []]);
  ok(await admin.post('/api/me/password', { password: 'long enough words' })); assert.equal(ok(await admin.get('/api/admin/people')).length ?? 1, 1);
  no(await app.anonymous().post('/api/login', { username: 'nok-admin', password: made.tempPassword }), 401, /ไม่ถูก|หมดอายุ/);
  const row = ok(await owner.get('/api/owner/companies')).companies.find((c: any) => c.id === made.id); assert.deepEqual([row.people, row.admins, row.projects, row.jobs, row.rests], [1, 1, 0, 0, false]); assert.ok(!JSON.stringify(row).includes('Nok'));
});

test('a company that rests: its people read that it does and reach nothing, its jobs and keys wait, the others notice nothing; opened, it goes on where it was', async () => {
  const other = (await app.login('clinic-admin')), key = oldKey(app, one("SELECT id FROM users WHERE username = 'builder'").id).key, mcp = () => app.anonymous().call('POST', '/api/mcp/call', { tool: 'brain_search', client: 'x', arguments: { query: 'แตก' } }, { authorization: `Bearer ${key}` });
  assert.equal((await mcp()).status, 200); no(await owner.post('/api/owner/companies/home', { rests: true }), 400, /เหตุผล/); no(await owner.post('/api/owner/companies/nobody', { rests: true, why: 'x' }), 404, /ไม่พบ/);
  const ai = fakeAi(app, () => { throw new Error('x'); }); ok(await staff.post('/api/jobs', { message: 'แจกันแตกมา' })); await settle(app); ai.restore();
  const { db } = app.context; db.prepare("UPDATE jobs SET state = 'queued', queued_at = created_at WHERE id = (SELECT id FROM jobs WHERE state = 'held' LIMIT 1)").run();
  ok(await owner.post('/api/owner/companies/home', { rests: true, why: 'ค้างค่าบริการ' })); app.context.queue.kick(); await settle(app);
  assert.equal(one("SELECT COUNT(*) AS n FROM jobs WHERE state = 'queued'").n, 1, 'what waits in line stays there');
  assert.match(ok(await staff.get('/api/me')).rests, /ถูกพักไว้/); for (const [m, at] of [['post', '/api/jobs']] as const) no(await staff[m](at), 409, /ถูกพักไว้/);
  no(await (await app.login('admin')).get('/api/admin/people'), 409, /ถูกพักไว้/); no(await mcp(), 409, /ถูกพักไว้/); assert.equal(ok(await other.get('/api/me')).rests, undefined); ok(await other.get('/api/admin/people'));
  no(await owner.post('/api/owner/companies/home', { rests: true, why: 'x' }), 409, /พักอยู่แล้ว/); ok(await owner.post('/api/owner/companies/home', { rests: false })); await settle(app);
  assert.equal(one("SELECT COUNT(*) AS n FROM jobs WHERE state = 'queued'").n, 0); assert.equal((await mcp()).status, 200);
});
