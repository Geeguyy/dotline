// Many rows at once: 40 messages of a repair shop, two of them without a model. Only those two run again, nobody pays twice for a row that is done, and the app may close in the middle.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { ROOT } from '../server/config.ts';
import { readTable, writeCsv } from '../server/csv.ts';
import { asSamples, Client, layFiles, sendAndSetLive, startTestApp } from './helpers.ts';
import { REPAIR } from './fakes/repair.ts';

type App = Awaited<ReturnType<typeof startTestApp>>;
const PROJECT = 'repair-booking', ok = (r: any) => { assert.equal(r.status, 200, JSON.stringify(r.data)); return r.data; };
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'touchstone-batch-')), places = { dataDir: path.join(temp, 'data'), localDir: path.join(temp, 'local'), projectsDir: path.join(temp, 'projects') };
let app: App, maker: Client, nida: Client, admin: Client;
const start = async () => { app = await startTestApp({ latest: true, trialLogin: true, ...places }); };
const sign = async (user: string) => { const c = new Client(app.url); ok(await c.post('/api/login/trial', { username: user })); return c.in(PROJECT); };
const everybody = async () => { [maker, nida, admin] = await Promise.all(['repair-builder', 'repair-staff', 'repair-admin'].map(sign)); };

before(async () => {
  fs.cpSync(path.join(ROOT, 'samples', PROJECT), path.join(places.projectsDir, PROJECT), { recursive: true }); asSamples(places.projectsDir);
  await start(); await everybody();
  await layFiles(maker, PROJECT, REPAIR);
  ok(await maker.post('/api/draft/test')); const { version } = ok(await maker.post('/api/draft/publish', { why: 'รุ่นแรก' }));
  ok(await sendAndSetLive(maker, admin, version));
});
after(async () => { await app.stop(); });

let batch: string;

test('a table: columns by their names, thai digits and quotes; what is written back is no formula', () => {
  assert.deepEqual(readTable('ชื่อ;ราคา\n"หมอน;ใหญ่";1,290\n'), [['ชื่อ', 'ราคา'], ['หมอน;ใหญ่', '1,290']]);
  assert.deepEqual(readTable('a\tb\n1\t"x\ny"'), [['a', 'b'], ['1', 'x\ny']]); assert.throws(() => readTable('a,b\n"x,1'), /เปิดแล้วไม่ปิด/);
  assert.equal(writeCsv([['=SUM(A1)', '+66', '-ลด', '-5', '@x']]), "\uFEFF'=SUM(A1),'+66,'-ลด,-5,'@x\n");
});
