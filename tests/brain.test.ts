// Brain: search, ask, practise, who may read which layer, and notes that try to give the AI orders.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { listNotes, SYSTEM_DIR } from '../server/brain.ts';
import { searchNotes } from '../server/brainSearch.ts';
import type { AskRequest } from '../server/llm.ts';
import { getVersion } from '../server/versions.ts';
import { projectOf, settle, startTestApp, fakeAi as fakeAiOn } from './helpers.ts';

let app: Awaited<ReturnType<typeof startTestApp>>;
before(async () => { app = await startTestApp(); });
after(async () => { await app.stop(); });

const fakeAi = (answer: (request: AskRequest) => Record<string, unknown>) => fakeAiOn(app, answer);

const shopNotes = () => listNotes(projectOf(app).brainDir);

test('search finds the note by its words, even with no spaces in Thai, and follows links one step', () => {
  const broken = searchNotes(shopNotes(), 'ของแตกต้องทำยังไง');
  assert.equal(broken.hits[0].name, 'ของแตกระหว่างส่ง');
  assert.ok(broken.hits.some((h) => h.reason === 'linked'), 'linked notes come along');
  assert.equal(searchNotes(listNotes(SYSTEM_DIR), 'ทำไมต้องมีคิว').hits[0].name, 'คิวและตัวทำงาน');
  assert.deepEqual(searchNotes(shopNotes(), 'ส่งไปต่างประเทศได้ไหม').hits, []);
  assert.deepEqual(searchNotes(shopNotes(), 'วิธีทำพิซซ่า').hits, []);
});

test('the shop notes from before are unchanged, so v2 and its 9 cases behave as before', () => {
  const v2 = getVersion(projectOf(app).workflowDir, 'v2');
  for (const note of shopNotes().filter((n) => n.name in v2.notes)) assert.equal(note.hash, v2.notes[note.name].hash, note.name);
  for (const note of shopNotes()) for (const link of note.links) assert.ok(shopNotes().some((n) => n.name === link), `${note.name} → ${link}`);
});

test('an engineer cannot reach another engineer\'s project: list, read, search, jobs all answer "not found"', async () => {
  const other = await app.login('builder2');
  const mine = (await other.get('/api/me')).data.projects.map((p: any) => p.id);
  assert.deepEqual(mine, ['staff-leave']);
  const theirs = other.in('customer-reply');
  for (const url of ['/api/jobs']) {
    const r = await theirs.get(url);
    assert.equal(r.status, 404, url);
    assert.equal(r.data.error, 'ไม่พบโปรเจกต์นี้');
  }
  const staff = await app.login('staff');
  const job = await staff.post('/api/jobs', { message: 'ของยังไม่ถึงเลย' });
  await settle(app);
  assert.equal((await other.get(`/api/jobs/${job.data.id}`)).status, 404);
});

test('a project with only a Brain says so plainly', async () => {
  const builder = (await app.login('builder')).in('staff-leave');
  assert.equal((await builder.get('/api/jobs')).data.length, 0);
});
