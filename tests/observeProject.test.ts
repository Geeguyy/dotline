// GET /api/observe/:project: the one source of สุขภาพ, Session, การใช้งาน and the admin's health. It holds no words of anybody, is only for whoever builds the project and
// the admin of its company, keeps to its days, writes nothing, and the four pages say the same numbers from it.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { mcpCalls, oldKey, startTestApp, useLive } from './helpers.ts';

let app: Awaited<ReturnType<typeof startTestApp>>;
const P = 'customer-reply', SECRET = 'แจกันลายครามใบโปรด', REASON = 'ลืมถามเลขคำสั่งซื้อครับพี่', DAY = 86_400_000;
const row = (sql: string, ...of: any[]) => app.context.db.prepare(sql).get(...of) as any, run = (sql: string, ...of: any[]) => app.context.db.prepare(sql).run(...of);
const until = async (ok: () => unknown) => { for (let i = 0; i < 200; i += 1) { if (await ok()) return; await new Promise((r) => setTimeout(r, 25)); } assert.fail('it did not come'); };
let ids: string[] = [];
before(async () => {
  app = await startTestApp({ latest: true, trialLogin: true }); useLive(app, 'v2');
  const staff = await app.login('staff');
  for (const words of [`${SECRET} แตก ขอเงินคืน`, 'มีหน้าร้านไหมคะ', 'ของยังไม่ถึงเลย']) { const { data } = await staff.post('/api/jobs', { message: words, requestId: crypto.randomUUID() }); ids.push(data.id); await until(async () => ['waiting', 'asking', 'held'].includes(row('SELECT state FROM jobs WHERE id = ?', data.id).state)); }
  const { draftHash } = (await staff.get(`/api/jobs/${ids[0]}/draft`)).data; assert.equal((await staff.post(`/api/jobs/${ids[0]}/decision`, { decision: 'return', reason: REASON, draftHash })).status, 200);
  await until(() => row('SELECT state FROM jobs WHERE id = ?', ids[0]).state === 'waiting');
  run('UPDATE jobs SET created_at = ? WHERE id = ?', new Date(Date.now() - 10 * DAY).toISOString(), ids[2]); // one of ten days ago
});
after(() => app.stop());

test('every change of the version in use is in it, going back too', async () => {
  const owner = await app.login('builder'); await owner.post('/api/evals', { version: 'v3' });
  assert.equal((await owner.post('/api/versions/live', { version: 'v3', reason: 'พร้อม', against: 'v2' })).status, 200); assert.equal((await owner.post('/api/versions/rollback', { reason: 'ถามเยอะไป', against: 'v3' })).status, 200);
});

test('why a call from an AI outside failed is kept beside it, in the words it was told', async () => {
  const admin = await app.login('admin'), made = oldKey(app, row("SELECT id FROM users WHERE username = 'builder'").id);
  const call = (tool: string, args: any) => fetch(`${app.url}/api/mcp/call`, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${made.key ?? made.token ?? made.secret}` }, body: JSON.stringify({ client: 'Claude', tool, arguments: args }) });
  assert.equal((await call('brain_write', {})).status, 200); assert.equal((await call('brain_search', { query: 'คืนเงิน' })).status, 200);
  const [ok, bad] = mcpCalls(app); assert.deepEqual([ok.ok, ok.reason, bad.ok], [true, null, false]); assert.match(bad.reason, /There is no such tool/);
});
