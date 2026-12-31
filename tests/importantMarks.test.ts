// The promise of an important case: a version is turned on only when each case that was important since the last one was turned on is passed by it, or was taken off before the eyes of a second person.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, before, beforeEach, test } from 'node:test';
import { quiet } from '../server/compare/ways.ts';
import { layFiles, LEAVE, sendAndSetLive, startTestApp, type Client } from './helpers.ts';

let app: Awaited<ReturnType<typeof startTestApp>>, maker: Client, admin: Client, id = '', mine: Client, n = 0;
const ok = (r: { status: number; data: any }) => { assert.equal(r.status, 200, JSON.stringify(r.data).slice(0, 600)); return r.data; };
const db = () => app.context.db;
before(async () => { app = await startTestApp({ latest: true, madeMode: 'stand-in' }); [maker, admin] = [await app.login('builder2'), await app.login('admin')]; });
after(async () => { await quiet(); await app.stop(); });

// ---------- as the tester did it: two cases, version 1 is in use, and only then a job that came back becomes the important case ----------
const two = () => { const c = structuredClone(LEAVE['draft/cases.json']) as any; c.cases.length = 2; return c; };
const IMPORTANT = { id: 'C-3', name: 'ไม่มีในโน้ต', given: 'เบิกค่าน้ำมันรถได้เท่าไร', expect: 'ไม่รู้ ถามฝ่ายบุคคล', important: true, off: null };
const lay = (cases: object[]) => layFiles(maker, id, { 'draft/cases.json': { cases } });
const file = () => path.join(app.context.config.projectsDir, id, 'draft', 'cases.json');
beforeEach(async () => {
  id = ok(await maker.post('/api/projects', { name: `เคสสำคัญ ${++n}`, about: 'ตอบเรื่องวันลา', from: 'draft' })).id; mine = maker.in(id);
  await layFiles(maker, id, { ...LEAVE, 'draft/cases.json': two() });
  ok(await mine.post('/api/draft/test')); ok(await mine.post('/api/draft/publish', {})); ok(await sendAndSetLive(mine, admin, 'v1'));
});
async function version(text: string) {
  const flow = structuredClone(LEAVE['draft/flow.json']) as any; flow.steps[0].onFail.text = text; await layFiles(maker, id, { 'draft/flow.json': flow });
  return ok(await mine.post('/api/draft/publish', { why: `ตอบว่า ${text}` })).version as string;
}
const GOOD = 'ไม่รู้ ถามฝ่ายบุคคลค่ะ', BAD = 'ตอบไม่ได้ค่ะ';
const exam = (v: string) => mine.post('/api/evals', { version: v });
const page = async (v: string) => ok(await mine.get(`/api/versions/delivery?version=${v}`));
const turnOn = async (v: string) => mine.post('/api/versions/live', { version: v, reason: 'ลอง', against: (await page(v)).live });
const ask = async (v: string) => { ok(await mine.post('/api/reviews', { version: v, note: 'ช่วยดู' })); return ok(await admin.get('/api/admin/reviews')).waiting.find((r: any) => r.project.id === id && r.version === v); };

test('way one: a case that came after version 1 was tested is retired, and the same version 2 is still asked for it: by a second person who saw its last result', async () => {
  const v2 = await version(BAD); await lay([...two().cases, IMPORTANT]); ok(await exam(v2));
  assert.match((await turnOn(v2)).data.error, /เคสสำคัญ "ไม่มีในโน้ต" \(C-3\).*รุ่นนี้ไม่ถูก/);
  await lay([...two().cases, { ...IMPORTANT, off: 'ไม่ใช้แล้ว' }]); ok(await exam(v2));
  const no = await turnOn(v2); assert.equal(no.status, 409);
  assert.match(no.data.error, /ต้องมีคนที่สองดูก่อน[\s\S]*เลิกใช้เคสสำคัญ "ไม่มีในโน้ต" \([^)]+: ไม่ใช้แล้ว\) ครั้งล่าสุด v2 ทำไม่ถูก/);
  const seen = await page(v2); assert.deepEqual([seen.risk.level, seen.needs, seen.off.length, seen.off[0].was.verdict, seen.off[0].now.verdict, seen.off[0].why], ['high', true, 1, 'none', 'wrong', 'ไม่ใช้แล้ว']);
  assert.match(seen.off[0].asked, /เบิกค่าน้ำมันรถได้เท่าไร\nต้องมี: ไม่รู้ ถามฝ่ายบุคคล/);
  // the second person cannot say yes to what the page did not show
  const r = await ask(v2); assert.equal(r.off.length, 1);
  assert.match((await admin.post(`/api/admin/reviews/${r.id}/approve`, { against: 'v1' })).data.error, /ยังไม่ได้แสดง: "ไม่มีในโน้ต"/);
  ok(await admin.post(`/api/admin/reviews/${r.id}/approve`, { against: 'v1', off: r.off.map((t: any) => t.key) }));
  assert.equal(ok(await turnOn(v2)).version, v2);
  const log = ok(await admin.get('/api/admin/log')).rows, of = (a: string) => log.find((e: any) => e.action === a).about;
  assert.match(of('review.approve'), /เห็นแล้ว: เลิกใช้เคสสำคัญ "ไม่มีในโน้ต"/); assert.match(of('version.live'), /เลิกใช้เคสสำคัญ "ไม่มีในโน้ต"/); assert.match(of('case.important'), /เลิกใช้เคสสำคัญ · เหตุผล: ไม่ใช้แล้ว/);
  // it was dealt with: the next version is not asked again
  assert.equal((await page(await version(GOOD))).off.length, 0);
});

test('a mark taken off, a question written anew, a case erased in Finder: each is asked for, with the name of whoever did it; one the new version passed is let go alone, and the log names it', async () => {
  await lay([...two().cases, IMPORTANT]); const v2 = await version(BAD); ok(await exam(v2));
  assert.match((await mine.post('/api/evals/important', { id: 'C-3', on: false })).data.error, /บอกเหตุผลก่อน/);
  ok(await mine.post('/api/evals/important', { id: 'C-3', on: false, why: 'ถามน้อย' }));
  let off = (await page(v2)).off; assert.deepEqual([off[0].what, off[0].why, Boolean(off[0].by)], ['unmark', 'ถามน้อย', true]);
  // marked again: it is asked for as before, and what it asks is changed to what version 2 says
  ok(await mine.post('/api/evals/important', { id: 'C-3', on: true })); assert.equal((await page(v2)).off.length, 0);
  await lay([...two().cases, { ...IMPORTANT, expect: BAD, markWhy: 'เขียนใหม่' }]); ok(await exam(v2));
  assert.match((await turnOn(v2)).data.error, /แก้คำถามของเคสสำคัญ "ไม่มีในโน้ต" \([^)]+: เขียนใหม่\) ครั้งล่าสุด v2 ทำไม่ถูก/);
  // in Finder
  fs.writeFileSync(file(), JSON.stringify({ formatVersion: 1, cases: two().cases })); ok(await exam(v2));
  off = (await page(v2)).off; assert.deepEqual(off.map((t: any) => [t.what, t.by, t.passed]), [['change', off[0].by, false], ['retire', null, true]]);
  const v3 = await version(GOOD); await lay([...two().cases, IMPORTANT]); ok(await exam(v3)); await lay(two().cases); ok(await exam(v3));
  assert.match((await turnOn(v3)).data.error, /เลิกใช้เคสสำคัญ "ไม่มีในโน้ต" \(แก้นอกแอป: เคสนี้ไม่อยู่ในไฟล์แล้ว\) v3 ไม่เคยผ่านเคสนี้/, 'version 3 never passed the other question');
  assert.match((await page(v3)).off.find((t: any) => t.asked.includes('ไม่รู้')).now.verdict, /right/);
});

test('going back does not begin a new count, and a yes given before another case was taken off no longer holds', async () => {
  await lay([...two().cases, IMPORTANT]); const v2 = await version(GOOD); ok(await exam(v2)); ok(await sendAndSetLive(mine, admin, v2));
  const v3 = await version(BAD); ok(await exam(v3)); await lay(two().cases); ok(await mine.post('/api/versions/rollback', { reason: 'ลองย้อน', against: v2 }));
  ok(await exam(v3)); assert.match((await turnOn(v3)).data.error, /เลิกใช้เคสสำคัญ "ไม่มีในโน้ต"/);
  await lay([...two().cases, { ...two().cases[0], id: 'C-7', name: 'อีกเรื่อง', important: true }]); ok(await exam(v3));
  const r = await ask(v3); ok(await admin.post(`/api/admin/reviews/${r.id}/approve`, { against: 'v1', off: r.off.map((t: any) => t.key) }));
  assert.equal((await page(v3)).review.state, 'approved');
  ok(await mine.post('/api/evals/important', { id: 'C-7', on: false, why: 'ลองดู' }));
  assert.equal((await page(v3)).review.state, 'approved', 'version 3 passed that one'); assert.equal(ok(await turnOn(v3)).version, v3);
  assert.match(ok(await admin.get('/api/admin/log')).rows.find((e: any) => e.action === 'version.live').about, /เคสสำคัญที่ถูกเอาออก: เอาเครื่องหมายสำคัญออกจากเคส "อีกเรื่อง"/);
});

test('a yes is about the cases it was shown: one that is taken off afterwards, and was not passed, needs another yes', async () => {
  const flow = structuredClone(LEAVE['draft/flow.json']) as any; flow.steps[0].onFail.text = BAD;
  await layFiles(maker, id, { 'draft/flow.json': flow, 'draft/cases.json': { cases: [...two().cases, IMPORTANT, { ...IMPORTANT, id: 'C-4', name: 'ค่าแท็กซี่', given: 'เบิกค่าแท็กซี่ได้เท่าไร' }] } });
  const v2 = ok(await mine.post('/api/draft/publish', { why: 'x' })).version; ok(await exam(v2));
  const both = JSON.parse(fs.readFileSync(file(), 'utf8')).cases; await lay(both.filter((c: any) => c.id !== 'C-3' && c.id !== 'C-4')); ok(await exam(v2));
  const r = await ask(v2); assert.equal(r.off.length, 2);
  assert.match((await admin.post(`/api/admin/reviews/${r.id}/approve`, { against: 'v1', off: [r.off[0].key] })).data.error, /"ค่าแท็กซี่"/);
  ok(await admin.post(`/api/admin/reviews/${r.id}/approve`, { against: 'v1', off: r.off.map((t: any) => t.key) })); assert.equal((await page(v2)).review.state, 'approved');
  await lay(both); await lay(both.slice(0, 2).concat({ ...both[2], given: 'จอดรถได้ที่ไหน' })); await lay(both.slice(0, 2));
  assert.equal((await page(v2)).review.state, 'expired'); assert.equal((await turnOn(v2)).status, 409);
});
