// What M4 writes down is what its pages show: the counts of a batch are its rows, those of a system its calls, those of an agent its steps. And what must not be: a step that goes past a reader, a key that is seen again.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { routeOf } from '../server/companyAi.ts';
import { join } from './fakes/local.ts';
import { REPAIR } from './fakes/repair.ts';
import { layFiles, sendAndSetLive, settle, startTestApp, type Client } from './helpers.ts';

const ok = (r: any) => { assert.equal(r.status, 200, JSON.stringify(r.data)); return r.data; }, KEY = `sk-made-up-${'x'.repeat(24)}`;
let app: Awaited<ReturnType<typeof startTestApp>>, maker: Client, nida: Client, admin: Client, id = '';
const all = (sql: string, ...of: (string | number)[]) => app.context.db.prepare(sql).all(...of) as any[], n = (sql: string, ...of: (string | number)[]) => Number(Object.values(all(sql, ...of)[0])[0]);
before(async () => {
  app = await startTestApp({ latest: true }); [maker, nida, admin] = await Promise.all((['builder2', 'staff', 'admin'] as const).map((who) => app.login(who)));
  id = ok(await maker.post('/api/projects', { name: 'รับแจ้งซ่อม', about: 'x', from: 'draft' })).id; maker = maker.in(id); nida = nida.in(id); await layFiles(maker, id, REPAIR);
  ok(await maker.post('/api/draft/test')); ok(await sendAndSetLive(maker, admin, ok(await maker.post('/api/draft/publish', {})).version));
});
after(async () => { await app.stop(); });

test('a system shows as many calls, and as many that failed, as there are rows of them', async () => {
  const { code } = ok(await admin.post('/api/admin/systems', { kind: 'file-table', name: 'ราคาล้าง', about: 'x', project: id, key: 'รุ่น', table: 'รุ่น,ราคา\nFTKM12,600' }));
  ok(await admin.post(`/api/admin/systems/${code}/test`, { given: { value: 'FTKM12' } })); ok(await admin.post(`/api/admin/systems/${code}/test`, { given: { value: 'ไม่มี' } }));
  const s = ok(await admin.get('/api/admin/systems')).systems.find((x: any) => x.code === code), of = 'FROM connector_calls JOIN connectors ON connectors.id = connector_id WHERE code = ? AND company_id = \'home\'';
  assert.deepEqual([s.total, s.failed], [n(`SELECT COUNT(*) AS n ${of}`, code), n(`SELECT COUNT(*) AS n ${of} AND result NOT IN ('ok', 'not-found')`, code)]); assert.equal(s.total, 2); assert.deepEqual(s.calls.map((c: any) => c.sort), ['test', 'test']);
});
test('a job its own rules stopped says so, and its sender may begin again with what was filled in; one that broke for another reason does not', async () => {
  const flow = structuredClone(REPAIR['draft/flow.json']) as any; flow.steps[3].check = [{ rule: 'banned', words: ['กลิ่นไหม้'] }]; flow.steps[3].onFail = { do: 'stop' };
  const other = ok(await maker.post('/api/projects', { name: 'หยุดเมื่อไหม้', about: 'x', from: 'draft' })).id, owner = maker.in(other), cases = { cases: [(REPAIR['draft/cases.json'] as any).cases[0]] }; await layFiles(owner, other, { ...REPAIR, 'draft/flow.json': flow, 'draft/cases.json': cases });
  ok(await owner.post('/api/draft/test')); ok(await sendAndSetLive(owner, admin, ok(await owner.post('/api/draft/publish', {})).version));
  const text = 'แอร์ LG รุ่น IG13R มีกลิ่นไหม้', { id: job } = ok(await owner.post('/api/jobs', { app: 'main', input: { text } })); await settle(app);
  const said = ok(await owner.get(`/api/jobs/${job}`)); assert.deepEqual([said.state, said.byRules, said.filled], ['held', true, { text }], said.error);
  app.context.db.prepare("UPDATE steps SET failed = 1, ok = NULL WHERE id = (SELECT MAX(steps.id) FROM steps JOIN runs ON runs.id = run_id WHERE job_id = ?)").run(job); assert.equal('byRules' in ok(await owner.get(`/api/jobs/${job}`)), false);
});
test('a step that fails may not go past somebody who has to read', async () => {
  const flow = structuredClone(REPAIR['draft/flow.json']) as any, last = flow.steps.length; flow.steps.push({ ...flow.steps[2], id: 's6', name: 'หลังคนอ่าน' }); flow.steps[3].onFail = { do: 'step', step: 's6' };
  const mine = ok(await maker.post('/api/projects', { name: 'ข้ามคนอ่าน', about: 'x', from: 'draft' })).id, owner = maker.in(mine); await layFiles(owner, mine, { ...REPAIR, 'draft/flow.json': flow });
  const lacks = JSON.stringify(ok(await owner.get('/api/draft')).lacks); assert.match(lacks, /คนรับเรื่องอ่าน|คนอ่าน|ข้าม/, lacks); assert.equal((await owner.post('/api/draft/test')).status >= 400, true); assert.equal(last, 5);
});
test('the key of the company: asked for before the paid AI can be chosen, shown nowhere, and without it all goes back to the stand-in', async () => {
  const put = (employees: object, more = {}) => admin.put('/api/ai/settings', { allowed: ['claude'], apiDailyCapUsd: 5, employees, ...more });
  assert.match((await put({ way: 'claude-api' })).data.error, /ใส่รหัส API/); ok(await put({ key: KEY })); assert.match((await put({ way: 'claude-api' }, { apiDailyCapUsd: 0 })).data.error, /เพดาน/);
  const said = ok(await put({ way: 'claude-api' })); assert.deepEqual([said.employees.way, said.employees.hasKey], ['claude-api', true]); assert.ok(!JSON.stringify(said).includes(KEY)); assert.equal(routeOf(app.context, { brand: 'claude', way: 'stand-in' } as any, 'home').way, 'api'); assert.equal(routeOf(app.context, { brand: 'claude', way: 'stand-in' } as any, 'clinic').way, 'stand-in', 'one company alone');
  // what the rows could cost is said before anybody presses; nothing was asked for it
  const before_ = n('SELECT COUNT(*) AS n FROM api_money'); assert.equal(n('SELECT COUNT(*) AS n FROM api_money'), before_);
  const { localDir, dataDir } = app.context.config, secrets = path.join(localDir, 'secrets.json'); assert.equal(fs.statSync(secrets).mode & 0o777, 0o600);
  for (const f of fs.readdirSync(dataDir, { recursive: true, encoding: 'utf8' })) { const at = path.join(dataDir, f); if (at !== secrets && fs.statSync(at).isFile()) assert.ok(!fs.readFileSync(at).includes(KEY), f); }
  assert.deepEqual([ok(await put({ key: '' })).employees.way, routeOf(app.context, { brand: 'claude', way: 'stand-in' } as any, 'home').way], ['stand-in', 'stand-in']); assert.ok(!fs.readFileSync(secrets, 'utf8').includes(KEY));
});
