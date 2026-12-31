// Skills as things with versions, the words that changed between two of them, and what projects of one company share.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { layFiles, LEAVE, startTestApp, type Client } from './helpers.ts';

let app: Awaited<ReturnType<typeof startTestApp>>, maker: Client, other: Client, id = '', mine: Client, second = '';
const ok = (r: { status: number; data: any }) => { assert.equal(r.status, 200, JSON.stringify(r.data).slice(0, 400)); return r.data; };
before(async () => {
  app = await startTestApp({ latest: true, madeMode: 'stand-in' });
  [maker, other] = [await app.login('builder2'), await app.login('builder')];
  id = ok(await maker.post('/api/projects', { name: 'ถามเรื่องวันลา', about: 'x', from: 'draft' })).id; mine = maker.in(id);
  second = ok(await other.post('/api/projects', { name: 'อีกโปรเจกต์', about: 'x', from: 'draft' })).id;
  await layFiles(maker, id, LEAVE);
});
after(async () => { await app.stop(); });

test('skillVersions: a skill gets versions that are never written over; the steps that were chosen read the new one, the others stay, and a kept version of the workflow has the words it had', async () => {
  const made = ok(await mine.post('/api/project-skills', { name: 'ตอบสั้น', text: 'Answer in two sentences at most.', steps: ['s1'], job: 'J-1' }));
  assert.deepEqual([made.version, made.moved], [1, ['ตอบจากโน้ต']]);
  ok(await mine.post('/api/draft/test')); ok(await mine.post('/api/draft/publish', {}));
  const flow = ok(await mine.get(`/api/project-files/${id}`)).files['draft/flow.json'].value; flow.steps.push({ ...flow.steps[0], id: 's9', name: 'ตอบอีกแบบ' }); delete flow.formatVersion; await layFiles(maker, id, { 'draft/flow.json': flow });
  assert.match((await mine.post('/api/project-skills', { id: made.id, text: 'Answer in one sentence.', seen: 1 })).data.error, /แก้เพราะอะไร/);
  assert.match((await mine.post('/api/project-skills', { id: made.id, text: 'Answer in two sentences at most.', why: 'x' })).data.error, /ยังไม่ได้แก้อะไร/);
  const next = ok(await mine.post('/api/project-skills', { id: made.id, text: 'Answer in one sentence. Name the note.', why: 'ถูกส่งแก้ว่ายาวไป', seen: 1, steps: ['s1'] })); assert.equal(next.version, 2);
  assert.equal((await mine.post('/api/project-skills', { id: made.id, text: 'x', why: 'x', seen: 1 })).status, 409, 'made from what is not the newest');
  const s = ok(await mine.get('/api/project-skills')).skills[0];
  assert.deepEqual([s.steps.map((x: any) => [x.id, x.version]), s.inVersions, s.versions.map((v: any) => v.why), s.versions[0].job], [[['s1', 2], ['s9', 1]], [{ version: 'v1', skill: 1 }], ['รุ่นแรก', 'ถูกส่งแก้ว่ายาวไป'], 'J-1']);
  // the same words for other steps: no version is made, and exactly those steps read it
  const only = ok(await mine.post('/api/project-skills', { id: made.id, text: 'Answer in one sentence. Name the note.', seen: 2, steps: ['s9'] })); assert.deepEqual([only.version, only.moved], [2, ['ตอบอีกแบบ']]);
  assert.deepEqual(ok(await mine.get('/api/project-skills')).skills[0].steps.map((x: any) => [x.id, x.version]), [['s9', 2]]);
  const kept = JSON.parse(fs.readFileSync(path.join(app.context.config.projectsDir, id, 'workflows', 'main', 'v1.json'), 'utf8')); assert.equal(kept.flow.steps[0].skills[0].text, 'Answer in two sentences at most.');
  assert.equal((await other.in('customer-reply').post('/api/project-skills', { name: 'x', text: 'y' })).status, 409, 'there the words are in the versions of the workflow');
});
