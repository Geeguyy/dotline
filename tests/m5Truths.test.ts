// Sentences people decide by, each held against the rows it is about: a comparison in one rule on both pages, orders of a drawn app that changed, what got lost on the way to English, a skill changed in
// Finder, a wish done in a version that was put aside, and shares of the jobs somebody decided.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { movedOf, quiet, type Arm } from '../server/compare/ways.ts';
import { lostIn } from '../server/lost.js';
import { layFiles, LEAVE, sendAndSetLive, startTestApp, type Client } from './helpers.ts';

let app: Awaited<ReturnType<typeof startTestApp>>, maker: Client, admin: Client, staff: Client, id = '', mine: Client;
const ok = (r: { status: number; data: any }) => { assert.equal(r.status, 200, JSON.stringify(r.data).slice(0, 500)); return r.data; }, db = () => app.context.db;
const flow = (over: object = {}) => { const f = structuredClone(LEAVE['draft/flow.json']) as any; Object.assign(f.steps[0], over); return { 'draft/flow.json': f }; };
const publish = async (why = 'x') => ok(await mine.post('/api/draft/publish', { why })).version as string, delivery = async (v: string) => ok(await mine.get(`/api/versions/delivery?version=${v}`));
before(async () => {
  app = await startTestApp({ latest: true, madeMode: 'stand-in' });
  [maker, admin, staff] = [await app.login('builder2'), await app.login('admin'), await app.login('warehouse')];
  id = ok(await maker.post('/api/projects', { name: 'ถามเรื่องวันลา', about: 'x', from: 'draft' })).id; mine = maker.in(id);
  await layFiles(maker, id, LEAVE); ok(await mine.post('/api/draft/test')); await publish(); ok(await sendAndSetLive(mine, admin, 'v1'));
  ok(await admin.post(`/api/admin/projects/${id}/members`, { userId: (db().prepare("SELECT id FROM users WHERE username = 'warehouse'").get() as any).id, role: 'user' }));
});
after(async () => { await quiet(); await app.stop(); });

test('movedOf: only cases both were judged on are held against each other, now - was is better - worse, and a right answer nobody can judge any more keeps "better" from being said', () => {
  const ARMS: Arm[] = ['bare', 'live', 'next'], cases = (...list: [string, string, number][]) => list.flatMap(([live, next, n]) => Array.from({ length: n }, () => ({ bare: 'right', live, next }) as any));
  // as the tester saw it: one better, two that nobody can judge any more
  const m = movedOf(ARMS, cases(['right', 'right', 7], ['wrong', 'right', 1], ['right', 'none', 2], ['wrong', 'wrong', 4]));
  assert.deepEqual([m.of, m.both, m.was, m.now, m.better, m.worse, m.lost, m.rest, m.word], [14, 12, 7, 8, 1, 0, 2, 0, 'unknown']);
  // what the older one had nothing to be asked about is no gain
  const gain = movedOf(ARMS, cases(['right', 'right', 4], ['skip', 'right', 4])); assert.deepEqual([gain.word, gain.was, gain.now, gain.rest], ['same', 4, 4, 4]);
  for (const [list, word] of [[cases(['wrong', 'right', 1]), 'better'], [cases(['right', 'wrong', 1], ['right', 'none', 1]), 'worse'], [cases(['right', 'wrong', 1], ['wrong', 'right', 1]), 'mixed'], [cases(['none', 'none', 2]), 'unknown']] as const) { const x = movedOf(ARMS, [...list]); assert.equal(x.word, word); assert.equal(x.now - x.was, x.better - x.worse); }
});

test('lostIn: a number is held against whole numbers, in Thai or Arabic digits, with or without a comma; a quoted word against the words', () => {
  assert.deepEqual(lostIn('ไม่เกิน ๔๐ คำ', 'At most 400 words'), ['40']); assert.deepEqual(lostIn('ไม่เกิน 1,000 คำ ใน ๓ วัน', 'At most 1000 words, 3 days'), []); assert.deepEqual(lostIn('พูดว่า "ขอบคุณ"', 'Say thanks'), ['ขอบคุณ']); assert.deepEqual(lostIn('พูดว่า "ขอบคุณ" 2 ครั้ง', 'Say thanks', ['ขอบคุณ']), ['2']);
});

test('a drawn app: a new skill in the orders is said where one decides, and so are the Thai its maker wrote and the number that got lost, until somebody lets it go', async () => {
  const was = 'ตอบไม่เกิน 400 ตัวอักษร พูดว่า "ถามฝ่ายบุคคล" ถ้าไม่รู้', does = 'Answer in at most 40 characters. If you do not know, say "ถามฝ่ายบุคคล".', thai = { says: 'ตอบสั้น ๆ', was, of: does };
  ok(await mine.post('/api/project-skills', { name: 'ตอบสั้น', text: 'Answer in one sentence.', steps: ['s1'] }));
  const skills = ok(await mine.get(`/api/project-files/${id}`)).files['draft/flow.json'].value.steps[0].skills; await layFiles(maker, id, flow({ does, thai, skills }));
  const v2 = await publish('คำสั่งอังกฤษ'), d = await delivery(v2);
  assert.ok(d.changes.some((c: any) => JSON.stringify(c).includes('ตอบจากโน้ต')), 'the step whose orders changed is named');
  ok(await mine.post('/api/evals', { version: v2 })); ok(await mine.post('/api/reviews', { version: v2, note: 'ช่วยดู' }));
  const asked = ok(await admin.get('/api/admin/reviews')).waiting.find((r: any) => r.version === v2); assert.deepEqual(asked.english.map((x: any) => [x.step, x.was, x.says, x.lost, x.fine]), [['ตอบจากโน้ต', was, 'ตอบสั้น ๆ', ['400'], []]]);
  // read and let go: the second person sees that too. Put back into the orders: nothing is lost
  await layFiles(maker, id, flow({ does, thai: { ...thai, fine: ['400'] }, skills })); assert.deepEqual((await delivery(await publish('อ่านแล้ว'))).english.map((x: any) => [x.lost, x.fine]), [[[], ['400']]]);
  const mended = does.replace('40 ', '400 '); await layFiles(maker, id, flow({ does: mended, thai: { ...thai, of: mended }, skills })); assert.deepEqual((await delivery(await publish('แก้แล้ว'))).english.map((x: any) => [x.lost, x.fine]), [[[], []]]);
  assert.ok(!JSON.stringify(ok(await mine.get(`/api/project-files/${id}`)).files['draft/flow.json'].value.steps[0].does).includes('ตัวอักษร'), 'no Thai of it is in what an AI reads');
});

test('a skill file changed in Finder is no longer the one a kept version holds', async () => {
  const page = async () => ok(await mine.get('/api/project-skills')).skills[0], was = await page(), file = path.join(app.context.config.projectsDir, id, 'things', 'skill', was.id, 'v1.json');
  assert.deepEqual([was.versions[0].outside, was.inVersions.some((v: any) => v.other)], [false, false]);
  const t = JSON.parse(fs.readFileSync(file, 'utf8')); t.spec.text = 'Answer as you like.'; fs.writeFileSync(file, JSON.stringify(t, null, 2));
  const now = await page(); assert.equal(now.versions[0].outside, true); assert.ok(now.inVersions.length && now.inVersions.every((v: any) => v.other === true), 'they hold the words from before');
});
