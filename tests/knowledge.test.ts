// What the AI knows, and how it gets better: notes with versions, finding without an AI, and proposals that change nothing by themselves.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { layFiles, LEAVE, startTestApp, useLive, type Client } from './helpers.ts';

let app: Awaited<ReturnType<typeof startTestApp>>, maker: Client, admin: Client, staff: Client, owner: Client, id = '', mine: Client;
const ok = (r: { status: number; data: any }) => { assert.equal(r.status, 200, JSON.stringify(r.data).slice(0, 400)); return r.data; };
const P = 'customer-reply', fileOf = (project: string, ...rest: string[]) => path.join(app.context.config.projectsDir, project, ...rest);
before(async () => {
  app = await startTestApp({ latest: true, madeMode: 'stand-in' });
  [maker, admin, staff, owner] = [await app.login('builder2'), await app.login('admin'), await app.login('staff'), (await app.login('builder')).in(P)];
  id = ok(await maker.post('/api/projects', { name: 'ถามเรื่องวันลา', about: 'x', from: 'draft' })).id; mine = maker.in(id);
  await layFiles(maker, id, LEAVE); useLive(app, 'v3', P);
});
after(async () => { await app.stop(); });
const note = async (who: Client, name: string) => ok(await who.get('/api/notes')).notes.find((n: any) => n.name === name);

test('noteReach: each note says its version, whose it is, and which steps read it; a new name keeps its history; changed outside the app is said', async () => {
  let n = await note(mine, 'ลาพักร้อน');
  assert.deepEqual([n.version, n.by, n.source, n.draft.steps, n.outside], [1, 'Pimmada Thongsuk', 'ระเบียบบริษัท', ['ตอบจากโน้ต'], false]);
  await layFiles(maker, id, { 'brain/กะกลางคืน.md': '---\nรหัส: n7\n---\n\nค่ากะ 200 บาท\n' });
  await layFiles(maker, id, { 'brain/กะกลางคืน.md': '---\nรหัส: n7\n---\n\nค่ากะ 250 บาท\n' });
  const flow = structuredClone(LEAVE['draft/flow.json']) as any; flow.steps[0].notes = ['ลาป่วย']; await layFiles(maker, id, { 'draft/flow.json': flow });
  n = await note(mine, 'กะกลางคืน');
  assert.deepEqual([n.version, n.history.map((h: any) => h.text), n.draft.steps], [2, ['ค่ากะ 200 บาท', 'ค่ากะ 250 บาท'], []], 'no step reads it now');
  const rev = ok(await mine.get(`/api/project-files/${id}`)).files['brain/กะกลางคืน.md'].rev;
  await layFiles(maker, id, { 'brain/ค่ากะกลางคืน.md': '---\nรหัส: n7\n---\n\nค่ากะ 250 บาท\n' }); ok(await mine.post(`/api/project-files/${id}/remove`, { path: 'brain/กะกลางคืน.md', base: rev }));
  n = await note(mine, 'ค่ากะกลางคืน'); assert.equal(n.history.length, 2, 'the same note under another name');
  fs.writeFileSync(fileOf(id, 'brain', 'ค่ากะกลางคืน.md'), '---\nรหัส: n7\n---\n\nค่ากะ 999 บาท\n');
  assert.equal((await note(mine, 'ค่ากะกลางคืน')).outside, true);
  await layFiles(maker, id, { 'brain/ค่ากะกลางคืน.md': '---\nรหัส: n7\n---\n\nค่ากะ 300 บาท\n' });
  n = await note(mine, 'ค่ากะกลางคืน'); assert.deepEqual([n.outside, n.history.map((h: any) => [h.text, h.why]).slice(-2)], [false, [['ค่ากะ 999 บาท', 'แก้นอกแอป'], ['ค่ากะ 300 บาท', '']]], 'what stood there is not lost');
  assert.equal(ok(await mine.get('/api/draft')).lacks.length, 0);
});

test('findNote: a question finds the note that holds it, by code; it says when no step is given that note', async () => {
  const clinic = (await app.login('clinic-builder')).in('clinic-faq'), sent = app.context.db.prepare('SELECT COUNT(*) AS n FROM other_ai_calls').get() as any;
  const r = ok(await clinic.post('/api/notes/find', { question: 'ปวดฟัน' }));
  assert.ok(r.found.length > 0 && /ปวด/.test(r.found[0].line), JSON.stringify(r.found));
  assert.deepEqual(ok(await mine.post('/api/notes/find', { question: 'ค่ากะกลางคืนเท่าไร' })).found[0].steps, []);
  assert.deepEqual(ok(await mine.post('/api/notes/find', { question: 'ลาป่วยต้องมีใบรับรองแพทย์ไหม' })).found[0].steps, ['ตอบจากโน้ต']);
  assert.deepEqual(ok(await mine.post('/api/notes/find', { question: 'ราคาน้ำมันพรุ่งนี้' })).found, []);
  assert.equal((app.context.db.prepare('SELECT COUNT(*) AS n FROM other_ai_calls').get() as any).n, sent.n, 'no AI was asked');
  assert.equal((await staff.in(P).post('/api/notes/find', { question: 'x' })).status, 403);
});
