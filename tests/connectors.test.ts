// Systems of a company, against made-up ones on this machine: what may be reached, what never leaves (the key), what is written down, and who hears of it when one breaks.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { Client, layFiles, sendAndSetLive, settle, startTestApp } from './helpers.ts'; // first: the parts of the server are loaded in the order the app loads them
import { isInside } from '../server/connectors/http.ts';
import { linesOf } from '../server/connectors/connectors.ts';

const SECRET = 'sk-very-secret-42', ok = (r: any) => { assert.equal(r.status, 200, JSON.stringify(r.data)); return r.data; };
let app: Awaited<ReturnType<typeof startTestApp>>, admin: Client, maker: Client, mali: Client, owner: Client, shop: http.Server, at = '', asked: { url: string; key: string | undefined }[] = [], PROJECT = '';
before(async () => {
  shop = http.createServer((req, res) => {
    asked.push({ url: req.url!, key: req.headers['x-api-key'] as string | undefined }); const say = (code: number, body: unknown, more = {}) => { res.writeHead(code, { 'content-type': 'application/json', ...more }); res.end(typeof body === 'string' ? body : JSON.stringify(body)); };
    if (req.url === '/away') return say(302, '', { location: 'http://127.0.0.1:1/stock' }); if (req.url === '/same') return say(302, '', { location: '/stock/A1' });
    if (req.url === '/slow') return; if (req.url === '/big') return say(200, 'x'.repeat(300 * 1024)); if (req.url === '/page') return say(200, '<html>');
    if (req.headers['x-api-key'] !== SECRET) return say(401, { error: 'no', you: req.headers['x-api-key'] });
    return req.url === '/stock/A1' ? say(200, { sku: 'A1', stock: { qty: 4, at: 'คลัง 2' }, tags: ['ใหม่'], echo: `key=${SECRET}` }) : say(404, {});
  });
  await new Promise<void>((r) => { shop.listen(0, '127.0.0.1', r); }); at = `http://127.0.0.1:${(shop.address() as { port: number }).port}`;
  app = await startTestApp({ latest: true });
  [admin, maker, mali, owner] = await Promise.all(['admin', 'builder', 'staff', 'owner'].map((u) => app.login(u as 'admin')));
  PROJECT = ok(await maker.post('/api/projects', { name: 'เช็กของ', about: 'ดูว่ามีของไหม', from: 'draft' })).id; maker = maker.in(PROJECT);
  ok(await admin.post(`/api/admin/projects/${PROJECT}/members`, { userId: app.context.db.prepare("SELECT id FROM users WHERE username = 'staff'").get()!.id, role: 'user' })); mali = mali.in(PROJECT);
});
after(async () => { shop.closeAllConnections(); shop.close(); await app.stop(); });
const save = (body: object) => admin.post('/api/admin/systems', { kind: 'http-get', name: 'สต็อก', origin: at, path: '/stock/{sku}', header: 'X-Api-Key', ...body }), tryIt = async (code: string, given: object) => ok(await admin.post(`/api/admin/systems/${code}/test`, { given })).result;

test('addresses inside the network are told from the others, however they are written', () => {
  for (const ip of ['127.0.0.1', '10.1.2.3', '172.20.0.1', '192.168.1.1', '169.254.169.254', '100.64.0.1', '0.0.0.0', '::1', '::ffff:127.0.0.1', '::ffff:7f00:1', 'fd00::1', 'fe80::1', '64:ff9b::7f00:1', 'not an ip']) assert.equal(isInside(ip), true, ip);
  for (const ip of ['8.8.8.8', '172.32.0.1', '1.1.1.1', '2606:4700::1111']) assert.equal(isInside(ip), false, ip);
});
test('an answer becomes lines; only the ones that were chosen, under their names', () => {
  assert.deepEqual(linesOf({ a: { b: 1 }, c: [{ d: 'x' }], e: null }), [['a.b', '1'], ['c.1.d', 'x']]); assert.deepEqual(linesOf({ stock: { qty: 4 } }, [['stock.qty', 'คงเหลือ'], ['no', '']]), [['คงเหลือ', '4']]);
});
let code = '';
test('the key of a system is kept in a file of the machine and shown nowhere', async () => {
  const made = await save({ secret: SECRET }); code = ok(made).code;
  const file = path.join(app.temp, 'local', 'secrets.json'); assert.equal(fs.statSync(file).mode & 0o777, 0o600); assert.ok(fs.readFileSync(file, 'utf8').includes(SECRET));
  assert.ok(!JSON.stringify(made.data).includes(SECRET)); assert.ok(made.data.systems[0].secret.since);
});
test('a machine inside the network is refused until the owner of the app allows that host, and nothing has reached it', async () => {
  asked = []; assert.deepEqual([(await tryIt(code, { sku: 'A1' })).code, asked.length], ['private', 0]);
  const wait = ok(await owner.get('/api/owner/hosts')); assert.deepEqual(wait.waits.map((w: any) => [w.host, Object.keys(w).sort().join()]), [[new URL(at).host, 'company,companyName,host,last']], 'a host and whose company, not what it is for');
  assert.equal((await admin.post('/api/owner/hosts', { company: 'home', host: new URL(at).host })).status, 403); assert.equal((await owner.post('/api/owner/hosts', { company: 'home', host: '10.0.0.9' })).status, 404);
  ok(await owner.post('/api/owner/hosts', { company: 'home', host: new URL(at).host }));
  const got = await tryIt(code, { sku: 'A1' }); assert.deepEqual(got.lines, [['sku', 'A1'], ['stock.qty', '4'], ['stock.at', 'คลัง 2'], ['tags.1', 'ใหม่'], ['echo', 'key=[ปิดไว้]']], 'the key a system says back is taken out');
  assert.equal((await tryIt(code, { sku: 'B2' })).code, 'not-found'); assert.equal((await tryIt(code, { sku: '..' })).code, 'unreadable'); assert.equal((await tryIt(code, { sku: 'a/../../x?y=1' })).code, 'not-found'); assert.equal(asked.at(-1)!.url, '/stock/a%2F..%2F..%2Fx%3Fy%3D1');
});
test('no way to another host, no page, nothing too big, nothing that takes too long; a new host does not get the old key', async () => {
  const other = async (p: string) => { const c = ok(await save({ name: `x${p}`, path: p })).code; return (await tryIt(c, {})).code; };
  assert.deepEqual([await other('/away'), await other('/big'), await other('/page'), await other('/stock/A1')], ['redirect', 'too-big', 'unreadable', 'auth']);
  const began = Date.now(); assert.equal(await other('/slow'), 'timeout'); assert.ok(Date.now() - began < 6500);
  const c = ok(await save({ name: 'ย้าย', path: '/stock/A1', secret: SECRET })).code; assert.equal(ok(await save({ code: c, name: 'ย้าย', path: '/stock/A1', origin: 'https://example.invalid' })).systems.find((s: any) => s.code === c).secret, null);
  for (const [body, words] of [[{ origin: 'ftp://x' }, /https/], [{ origin: 'http://example.com' }, /https:\/\//], [{ origin: 'https://a:b@x.com' }, /ไม่มีรหัส/], [{ path: 'stock' }, /ขึ้นต้นด้วย \//], [{ path: '/{SKU}' }, /ภาษาอังกฤษ/], [{ header: 'Host' }, /ชื่อช่อง/]] as [object, RegExp][]) { const r = await save(body); assert.equal(r.status, 400); assert.match(r.data.error, words); }
});
test('a table in the folder of the project; the one before stays beside it', async () => {
  const table = 'รหัส,ชื่อ,คงเหลือ\nA1,แจกัน,4\nA2,โคมไฟ,0\n', made = ok(await admin.post('/api/admin/systems', { kind: 'file-table', name: 'ตารางของ', project: PROJECT, table, key: 'รหัส' })), dir = path.join(app.context.config.projectsDir, PROJECT, 'tables');
  assert.deepEqual((await tryIt(made.code, { value: 'a2' })).lines, [['รหัส', 'A2'], ['ชื่อ', 'โคมไฟ'], ['คงเหลือ', '0']]);
  ok(await admin.post('/api/admin/systems', { code: made.code, name: 'ตารางของ', project: PROJECT, table: table.replace('A2,โคมไฟ,0', 'A2,โคมไฟ,9'), key: 'รหัส' })); assert.equal((await tryIt(made.code, { value: 'A2' })).lines[2][1], '9'); assert.deepEqual(fs.readdirSync(dir).sort(), [`${made.code}.before.csv`, `${made.code}.csv`]);
  assert.match((await admin.post('/api/admin/systems', { kind: 'file-table', name: 'x', project: PROJECT, table, key: 'ไม่มี' })).data.error, /ไม่มีคอลัมน์ "ไม่มี"/);
});
test('a step reads it: the employee gets the answer, and the key stands in no answer, no row of the database, no log and no file of the project', async () => {
  const base = { agent: null, skills: [], tools: [], notes: [], does: '' };
  await layFiles(maker, PROJECT, { 'draft/flow.json': { steps: [{ ...base, id: 's1', name: 'ดูสต็อก', who: 'code', kind: 'tool', tool: `system:${code}`, put: 'answer', with: { sku: 'field:sku' }, onFail: { do: 'answer', text: 'ไม่รู้ ถามคลัง' } }, { ...base, id: 's2', name: 'อ่าน', who: 'person', kind: 'gate', to: { who: 'sender' } }] },
    'draft/form.json': { fields: [{ id: 'sku', name: 'รหัสสินค้า', kind: 'text', must: true }] }, 'draft/cases.json': { cases: [{ id: 'C-1', name: 'มีของ', given: 'A1', expect: 'stock.qty: 4', off: null }] } });
  assert.equal(ok(await maker.post('/api/draft/test')).results[0].got ?? null, ok(await maker.get('/api/draft')).test.results[0].got ?? null); ok(await sendAndSetLive(maker, admin, ok(await maker.post('/api/draft/publish', {})).version));
  const send = async (sku: string) => { const { id } = ok(await mali.post('/api/jobs', { app: 'main', input: { sku } })); await settle(app); return ok(await mali.get(`/api/jobs/${id}/draft`)); };
  assert.match((await send('A1')).draft, /stock\.qty: 4/); assert.equal((await send('Z9')).draft, 'ไม่รู้ ถามคลัง', 'what the system does not have goes the way the maker chose');
  assert.deepEqual(app.context.db.prepare('SELECT sort, result FROM connector_calls WHERE job_id IS NOT NULL ORDER BY id').all().map((r) => ({ ...r })), [{ sort: 'job', result: 'ok' }, { sort: 'job', result: 'not-found' }]);
  const everything = app.context.db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all().map((t) => JSON.stringify(app.context.db.prepare(`SELECT * FROM "${t.name}"`).all())).join(); assert.ok(!everything.includes(SECRET));
  const files = (dir: string): string[] => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(path.join(dir, e.name)) : [path.join(dir, e.name)])); for (const f of [...files(path.join(app.temp, 'data')), ...files(path.join(app.context.config.projectsDir, PROJECT))]) assert.ok(!fs.readFileSync(f).includes(SECRET), f);
  assert.equal((await maker.get('/api/admin/systems')).status, 403);
});
