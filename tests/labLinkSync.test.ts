// The REST client of agentlab.link/1 against a small made-up Lab: every way it can go wrong shows its own state and reason, the catalog of the last success stays and is marked old, and nothing that is
// installed or active moves. No AI is asked.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { identityOf } from '../server/appAgents/door.ts';
import { baseOf } from '../server/appAgents/link/client.ts';
import { artifactOf, connectLab, forgetLab, linkView, syncLab, TOKEN } from '../server/appAgents/link/sync.ts';
import { keepSecret, secretOf } from '../server/secrets.ts';
import { fakeLab, LAB_TOKEN } from './fakes/fakeLab.ts';
import { startTestApp } from './helpers.ts';

const me = { id: 0 }; // who presses: the owner
let app: Awaited<ReturnType<typeof startTestApp>>, lab: Awaited<ReturnType<typeof fakeLab>>;
before(async () => { app = await startTestApp({ latest: true, madeMode: 'stand-in' }); lab = await fakeLab(); me.id = (app.context.db.prepare("SELECT id FROM users WHERE username = 'owner'").get() as { id: number }).id; });
after(async () => { await lab.stop(); await app.stop(); });
const short = { ms: 200 };
/** everything installed or active: what a sync may never touch */
const installed = () => Object.fromEntries(['app_agent_versions', 'app_subagents', 'app_agent_sets', 'app_agent_set_uses', 'app_agent_set_draft', 'app_agent_stops'].map((t) => [t, app.context.db.prepare(`SELECT * FROM ${t}`).all()]));
const catalog = () => app.context.db.prepare('SELECT kind, id, version, status, package_sha256 FROM lab_link_versions ORDER BY id, version').all();
async function freePort(): Promise<number> { const s = http.createServer(); await new Promise<void>((r) => s.listen(0, '127.0.0.1', r)); const { port } = s.address() as AddressInfo; await new Promise((r) => s.close(r)); return port; }

test('only this machine may be a Lab; before anything the link says not_connected', async () => {
  for (const bad of ['https://127.0.0.1:9026', 'http://example.com:9026', 'http://10.0.0.2:9026', 'http://127.0.0.1', 'http://127.0.0.1:9026/x', 'http://u:p@127.0.0.1:9026', 'file:///etc/passwd']) assert.equal(baseOf(bad), null, bad);
  assert.equal(baseOf('http://localhost:9026/'), 'http://localhost:9026');
  assert.equal(linkView(app.context).state, 'not_connected'); assert.equal((await syncLab(app.context, me)).state, 'not_connected');
  await assert.rejects(connectLab(app.context, me, { base: 'http://example.com:1', token: LAB_TOKEN }), /เครื่องนี้/); await assert.rejects(connectLab(app.context, me, { base: lab.base, token: 'x' }), /รหัส/);
});

let before1: ReturnType<typeof installed>, good: unknown[], okAt: string;
test('right: connected, the catalog is kept with every version, and the token is only in secrets.json', async () => {
  before1 = installed(); const identity = identityOf(app.context.db, 'architect');
  assert.deepEqual(await connectLab(app.context, me, { base: lab.base, token: LAB_TOKEN }), { state: 'connected', reason: '', base: lab.base }, 'one press asks and keeps');
  assert.deepEqual(await syncLab(app.context, me), { state: 'connected', reason: '' });
  const view = linkView(app.context); assert.equal(view.state, 'connected'); assert.equal(view.catalog.current, true); assert.equal(view.hasToken, true); assert.deepEqual(view.lab, { name: 'Made-up Lab', commit: 'abc1234', instance: 'test' });
  assert.deepEqual(view.catalog.versions.map((v) => [v.id, v.version, v.status, v.roleHere]), [['lab-architect', 2, 'approved', true], ['lab-architect', 3, 'tested', true]]);
  assert.equal(secretOf(app.context.config, TOKEN), LAB_TOKEN); assert.doesNotMatch(JSON.stringify(view), new RegExp(LAB_TOKEN));
  const dump = Buffer.concat(fs.readdirSync(path.join(app.temp, 'data')).filter((f) => f.endsWith('.db')).map((f) => fs.readFileSync(path.join(app.temp, 'data', f)))).toString('latin1'); assert.ok(!dump.includes(LAB_TOKEN), 'the token is not in the database');
  // a second sync asks with the ETag and is told nothing changed
  const n = lab.state.calls.length; assert.equal((await syncLab(app.context, me)).state, 'connected'); assert.equal(lab.state.calls.length, n + 2);
  const got = await artifactOf(app.context, 'agent', 'lab-architect', 2); assert.ok('bytes' in got, JSON.stringify(got)); assert.equal(JSON.parse(got.bytes.toString()).agent, 'lab-architect');
  assert.match(JSON.stringify(await artifactOf(app.context, 'agent', 'lab-architect', 3)), /ยังไม่ได้รับอนุมัติ/);
  assert.deepEqual(installed(), before1, 'syncing and fetching install nothing'); assert.deepEqual(identityOf(app.context.db, 'architect'), identity, 'and the role is filled as before');
  good = catalog(); okAt = linkView(app.context).okAt!;
});

/** one failure: its state and reason, the old catalog stays with its time and is not current, and nothing installed moves */
async function fails(mode: Parameters<typeof setMode>[0], state: string, reason: RegExp, run: () => Promise<{ state: string; reason?: string } | { refused: string; state: string }> = () => syncLab(app.context, me, short)) {
  setMode(mode); const r = await run(); setMode('right');
  assert.equal(r.state, state, `${mode}: ${JSON.stringify(r)}`); const view = linkView(app.context);
  assert.equal(view.state, state, mode); assert.match(view.reason, reason, mode); assert.equal(view.catalog.current, false, mode); assert.equal(view.okAt, okAt, `${mode}: the last success keeps its time`); assert.ok(view.triedAt! >= okAt, mode);
  assert.deepEqual(catalog(), good, `${mode}: the catalog is as it was`); assert.deepEqual(installed(), before1, `${mode}: nothing installed or active moved`);
}
const setMode = (m: typeof lab.state.mode) => { lab.state.mode = m; };

test('401: unauthorized, in words that say what to do', async () => {
  keepSecret(app.context.config, TOKEN, 'a-token-that-lab-never-made-000000'); // the key that held is no longer one the Lab knows
  await fails('right', 'unauthorized', /ไม่รับรหัส/);
  keepSecret(app.context.config, TOKEN, LAB_TOKEN);
});
test('away: unreachable, and says the Lab may be closed', async () => {
  const db = app.context.db, at = (base: string) => db.prepare('UPDATE lab_link SET base = ?').run(base); at(`http://127.0.0.1:${await freePort()}`);
  await fails('right', 'unreachable', /ติดต่อ Lab .* ไม่ได้ Lab อาจปิดอยู่/); at(lab.base);
  assert.equal((await syncLab(app.context, me)).state, 'connected'); good = catalog(); okAt = linkView(app.context).okAt!;
});
test('slow: unreachable after the time limit', async () => { await fails('slow', 'unreachable', /ไม่ตอบภายใน/); });
test('too big: bad_data, the reading stops at the limit', async () => { await fails('big', 'bad_data', /เกิน 1024 KB/); });
test('not JSON: bad_data', async () => { await fails('not-json', 'bad_data', /ไม่อยู่ในรูปที่ตกลง/); });
test('redirect: bad_data, never followed', async () => { const n = lab.state.calls.length; await fails('redirect', 'bad_data', /ไม่ตามไป/); assert.equal(lab.state.calls.length, n + 1, 'one call, no second one elsewhere'); });
test('wrong contract: contract_mismatch, whether Lab says it in health or with 406', async () => { await fails('contract', 'contract_mismatch', /agentlab\.link\/2/); await fails('contract-header', 'contract_mismatch', /agentlab\.link\/2/); });
test('wrong hash: the bytes are refused before they are read, and only the refusal is kept', async () => {
  await syncLab(app.context, me); okAt = linkView(app.context).okAt!;
  await fails('hash', 'bad_data', /ไม่ตรงกับที่ Lab บอกไว้/, () => artifactOf(app.context, 'agent', 'lab-architect', 2, short));
  assert.match(String((linkView(app.context).refusals[0] as { why: string }).why), /ไม่ตรง/);
});
test('other bytes under the same version: the whole catalog is refused and the first hash stays', async () => {
  await syncLab(app.context, me); okAt = linkView(app.context).okAt!;
  await fails('changed', 'bad_data', /lab-architect รุ่น 2 มีเนื้อหาอื่น/);
});
test('withdrawn: said beside the version, its bytes are no longer given, and the connection stays honest', async () => {
  setMode('withdrawn'); assert.equal((await syncLab(app.context, me)).state, 'connected');
  const v = linkView(app.context).catalog.versions.find((x) => x.version === 2)!; assert.equal(v.status, 'withdrawn'); assert.equal(v.package_sha256, (good[0] as { package_sha256: string }).package_sha256);
  const r = await artifactOf(app.context, 'agent', 'lab-architect', 2); assert.ok('refused' in r && /ถอน/.test(r.refused)); setMode('right');
  assert.deepEqual(installed(), before1);
});
test('forgetting the Lab takes the token away and keeps what the catalog said, as old', async () => {
  forgetLab(app.context, me); const view = linkView(app.context); assert.equal(view.state, 'not_connected'); assert.equal(view.hasToken, false); assert.equal(view.catalog.current, false); assert.ok(view.catalog.versions.length);
  assert.equal(secretOf(app.context.config, TOKEN), null); assert.equal((await syncLab(app.context, me)).state, 'not_connected'); assert.deepEqual(installed(), before1);
});

