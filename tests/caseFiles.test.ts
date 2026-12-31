// An app that takes a file, from nothing to a job of an employee: its test case holds a file that is kept with the project, and a case whose file is not there does not pass.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { join, localApp, NO_BOX, PROJECT } from './fakes/local.ts';
import type { Client } from './helpers.ts';

const skip = NO_BOX, CSV = Buffer.from('ชื่อ,ราคา\nแจกัน,100\n');
const FORM = [{ id: 'table', name: 'ตารางสินค้า', kind: 'file', must: true, accept: 'table' }];
const step = (id: string, name: string, more: object) => ({ id, name, does: '', agent: null, skills: [], tools: [], notes: [], ...more });
let x: Awaited<ReturnType<typeof localApp>>, staff: Client, builder: Client;
const put = (name: string, value: object) => { const dir = path.join(x.at, PROJECT, 'draft'); fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(path.join(dir, `${name}.json`), JSON.stringify(value)); };
const give = (who: Client, bytes: Buffer, q: string) => fetch(`${x.app.url}/api/uploads?project=${PROJECT}&field=table&name=${encodeURIComponent('สินค้า.csv')}&${q}`, { method: 'POST', headers: { cookie: who.cookie, 'content-type': 'application/octet-stream' }, body: new Uint8Array(bytes) }).then(async (r) => ({ status: r.status, data: await r.json() as any }));
const cases = (one: object) => put('cases', { formatVersion: 1, cases: [{ id: 'C-1', name: 'ก', given: 'สินค้า.csv', input: { table: 'สินค้า.csv' }, expect: 'คัดแถว', want: 'pass', ...one }] });
before(async () => {
  if (skip) return;
  x = await localApp({ allow: false, scripts: [{ id: 'pick', name: 'คัดแถว', about: 'คัดแถว', file: 'pick.sh', runner: 'sh', in: { table: 'table' }, args: ['{file.table}', '{out}'], out: { file: 'rows.csv', kind: 'table' } }, join()] });
  fs.writeFileSync(path.join(x.at, PROJECT, 'local', 'pick.sh'), 'cp "$1" "$2/rows.csv"\n'); await x.allowAll();
  [staff, builder] = [(await x.app.login('staff')).in(PROJECT), (await x.app.login('builder')).in(PROJECT)];
  put('flow', { formatVersion: 1, steps: [step('pick', 'คัดแถว', { who: 'machine', script: 'pick' }), step('ok', 'ดูผล', { who: 'person', kind: 'gate', to: { who: 'sender' } })] }); put('form', { formatVersion: 1, fields: FORM });
});
after(async () => { if (!skip) await x.stop(); });

test('a name alone is no file: the case lacks it on the page and fails on the server', { skip }, async () => {
  cases({});
  const run = (await builder.post('/api/draft/test', {})).data;
  assert.deepEqual([run.right, /ตารางสินค้า: เลือกไฟล์อีกครั้ง/.test(run.results[0].why)], [0, true]);
});

test('the file of a case is kept in the project, once, by whoever builds it; the case passes, the version is turned on, and an employee sends a table of their own', { skip }, async () => {
  for (const [who, bytes, status] of [[staff, CSV, 403], [builder, Buffer.from('<html>'), 415], [await x.app.login('clinic-staff'), CSV, 404], [builder, Buffer.alloc(11 * 1024 ** 2, 44), 413]] as const) assert.equal((await give(who as Client, bytes as Buffer, 'for=case')).status, status);
  const one = await give(builder, CSV, 'for=case'), two = await give(builder, CSV, 'for=case'), dir = path.join(x.at, PROJECT, 'case-files');
  assert.deepEqual([one.status, one.data.name, one.data.id === two.data.id, fs.readdirSync(dir), fs.readFileSync(path.join(dir, one.data.id)).equals(CSV)], [200, 'สินค้า.csv', true, [one.data.id], true]);
  assert.equal((x.db.prepare('SELECT COUNT(*) AS n FROM uploads').get() as { n: number }).n, 0, 'it is no upload any more, which would go away after a day');
  const { id, name, bytes } = one.data, files = { table: { id, name, bytes } };
  cases({ files });
  const run = (await builder.post('/api/draft/test', {})).data;
  assert.deepEqual([run.right, run.total], [1, 1], run.results[0].why);
  assert.deepEqual((await builder.get('/api/files')).data.unknown ?? [], [], 'the folder is known to the app');
  // tried by hand with a file of one's own
  const tried = await give(builder, CSV, 'version=draft'); assert.equal((await builder.post('/api/draft/try', { input: { table: tried.data.id } })).status, 200);
  assert.equal((await builder.post('/api/draft/try', { input: { table: 'สินค้า.csv' } })).status, 400);
  const v = (await builder.post('/api/draft/publish', { why: 'ก' })).data.version;
  x.live(v);
  const mine = await give(staff, CSV, ''), job = await staff.post('/api/jobs', { app: 'main', input: { table: mine.data.id } });
  await x.settle(); assert.deepEqual([job.status, x.state(job.data.id).state], [200, 'waiting']);
});

test('a file of a case that was changed on the disk, or names a place outside, is not used', { skip }, async () => {
  const { id, name, bytes } = (await give(builder, CSV, 'for=case')).data, why = async () => (await builder.post('/api/draft/test', {})).data.results[0].why;
  for (const other of ['../draft/form.json', '/etc/hosts', '0123456789abcdef.csv']) { cases({ files: { table: { id: other, name, bytes } } }); assert.match(await why(), /เลือกไฟล์อีกครั้ง/, other); }
  cases({ files: { table: { id, name, bytes } } }); fs.appendFileSync(path.join(x.at, PROJECT, 'case-files', id), 'x,1\n');
  assert.match(await why(), /เลือกไฟล์อีกครั้ง/);
});
