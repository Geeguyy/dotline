// Delete of the thread of a project and its Undo (server/studio/talk.ts): one write that names the revision seen, whole or not at all; the goal, the requirements, the draft and the Undo of an applied proposal stay. The AI is the pretend program of tests/fakes.
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { enter } from '../server/atWork.ts';
import { makeOperator } from '../server/operator.ts';
import { mendHalf } from '../server/projectStore.ts';
import { CHANGE, FIRST } from './fakes/workflowAnswers.ts';
import { startTestApp, type Client } from './helpers.ts';
// @ts-ignore the pages are plain JavaScript
import { shape } from '../studio/live/shape.js';

const FAKES = path.join(import.meta.dirname, 'fakes'), PASS = crypto.randomBytes(12).toString('hex'), WORDS = 'Turn a product note into a short post.';
const OVER = { latest: true, claudeBin: path.join(FAKES, 'claude.mjs'), codexBin: path.join(FAKES, 'codex.mjs'), claudeTokenFile: null, codexHome: null, aiOperator: 'test', realCallShare: 40, pretendAi: true };
let app: Awaited<ReturnType<typeof startTestApp>>, me: Client, id: string;
const ok = (r: { status: number; data: any }) => { assert.equal(r.status, 200, JSON.stringify(r.data).slice(0, 400)); return r.data; };
const no = async (p: Promise<{ status: number; data: any }>, code: string, status = 409) => { const r = await p; assert.deepEqual([r.status, r.data.code], [status, code], JSON.stringify(r.data).slice(0, 300)); return r.data; };
const world = async () => ok(await me.get('/api/studio/world')), see = async (x = id) => (await world()).projects.find((p: any) => p.id === x);
const dir = (x = id) => app.context.projects().find((p) => p.id === x)!.dir;
const all = (x = id) => (fs.readdirSync(dir(x), { recursive: true }) as string[]).filter((f) => fs.statSync(path.join(dir(x), f)).isFile()).sort().map((f) => `${f}\n${fs.readFileSync(path.join(dir(x), f), 'utf8')}`);
const talk = (x = id) => JSON.parse(fs.readFileSync(path.join(dir(x), 'draft', 'talk.json'), 'utf8'));
const press = (body: object, x = id, who = me) => who.post(`/api/studio/projects/${x}/thread`, body);
const fresh = async () => ok(await me.post('/api/projects', { name: 'Threads', about: '', from: 'draft' })).id as string;
const propose = async (words: string, x = id) => { ok(await me.in(x).post('/api/architect/propose', { words })); return (await see(x)).thread.at(-1); };
const decide = (item: any, what: string, x = id) => me.in(x).post('/api/architect/decide', { run: item.run, what, print: item.base });

before(async () => {
  app = await startTestApp(OVER); makeOperator(app.context.db, { username: 'test.operator', password: PASS, owner: 'owner', engineer: 'builder' });
  me = app.anonymous(); ok(await me.post('/api/login', { username: 'test.operator', password: PASS })); ok(await me.post('/api/owner/ai-connection/connect', { provider: 'claude' })); fs.writeFileSync(path.join(app.context.config.localDir, 'ai', 'claude', 'config', 'finish'), 'ok');
  for (let i = 0; i < 100; i += 1) { if (ok(await me.get('/api/owner/ai-connection')).providers.find((p: any) => p.id === 'claude').state === 'connected') break; await new Promise((r) => { setTimeout(r, 40); }); }
  ok(await me.post('/api/session/role', { role: 'engineer' }));
  const home = path.join(app.context.config.localDir, 'ai', 'claude', 'home'); fs.writeFileSync(path.join(home, 'answer.json'), JSON.stringify(FIRST)); fs.writeFileSync(path.join(home, 'answer-change.json'), JSON.stringify(CHANGE)); fs.writeFileSync(path.join(home, 'answer-ask.json'), JSON.stringify({ answer: 'It counts.', ops: [] }));
  id = await fresh(); const first = await propose(WORDS); ok(await decide(first, 'apply')); ok(await me.in(id).post('/api/architect/ask', { words: 'What is checked?' })); ok(await decide(await propose('Also refuse banned words.'), 'apply'));
});
after(() => app.stop());

test('deleted: the words, proposals and questions are gone; every other byte of the project stays, and Undo makes the talk the same byte for byte', async () => {
  const was = all(), x = await see(), before = talk(); assert.ok(x.thread.length >= 6 && before.undo);
  const r = ok(await press({ what: 'delete', base: x.talk })), y = await see(), now = talk();
  assert.deepEqual(y.thread, []); assert.equal(y.talk, r.talk); assert.deepEqual([y.print, y.draft, y.goal, y.words, y.lacks, y.edits], [x.print, x.draft, x.goal, x.words, x.lacks, x.edits]);
  assert.deepEqual({ ...now, thread: 0, pending: 0 }, { ...before, thread: 0, pending: 0 }, 'what else the file keeps'); assert.deepEqual(now.thread, []);
  assert.deepEqual(all().filter((f) => !f.startsWith('draft/talk.json')), was.filter((f) => !f.startsWith('draft/talk.json')));
  // the pages: no thread, and what was applied from it is still told, still compared with the first draft
  const page = (p: any) => { const d = shape({ me: { id: 1, name: 'A' }, company: { id: 'c', name: 'C' }, projects: [p] }, null); return { d, lines: d.activity.map((a: any) => a.text), base: d.graphBase[`g-${p.id}`] }; }, a = page(x), b = page(y);
  assert.deepEqual([b.lines, b.base], [a.lines, a.base]); assert.equal(Object.values(b.d.threads).filter((t: any) => !t.deleted).length, 0); assert.equal(Object.values(b.d.threads).filter((t: any) => t.deleted).length, 1); assert.deepEqual(b.d.agentRuns.map((q: any) => q.id).sort(), a.d.agentRuns.map((q: any) => q.id).sort());
  ok(await press({ what: 'restore', id: r.id })); assert.deepEqual(all(), was); const z = await see(); assert.deepEqual([z.thread, z.talk, z.gone], [x.thread, x.talk, []]);
  await no(press({ what: 'restore', id: r.id }), 'talk_gone', 404);
});
test('a page that saw an older thread is refused, also when only a question came since; nothing moves', async () => {
  const old = (await see()).talk; ok(await me.in(id).post('/api/architect/ask', { words: 'Who approves?' })); const was = all();
  for (const base of [old, undefined, '']) { const d = await no(press({ what: 'delete', base }), 'talk_stale'); assert.equal(d.stale, true); } assert.deepEqual(all(), was); assert.equal((await see()).gone.length, 0);
});
test('while the Architect answers: refused. By somebody else of another company, or in an archived project: refused', async () => {
  const x = await see(), was = all(), end = enter(app.context.db, [id], '/api/architect/ask'); try { await no(press({ what: 'delete', base: x.talk }), 'busy'); } finally { end(); }
  const c = await app.login('clinic-builder'); assert.ok([403, 404].includes((await press({ what: 'delete', base: x.talk }, id, c)).status));
  ok(await me.post(`/api/studio/projects/${id}/archive`, {})); await no(press({ what: 'delete', base: x.talk }), 'archived'); ok(await me.post(`/api/studio/projects/${id}/restore`, {})); assert.deepEqual(all(), was);
});
test('the Undo of an applied proposal outlives the delete, by the list of changes; the thread that comes back says how it stands', async () => {
  const x = await see(), last = x.thread.findLast((i: any) => i.type === 'proposal'); assert.equal(last.canUndo, true); const { id: gone } = ok(await press({ what: 'delete', base: x.talk }));
  await no(decide(last, 'undo'), 'proposal_gone', 404); const turn = (what: string) => me.in(id).post('/api/studio/turn', { what });
  ok(await turn('undo')); assert.equal((await see()).draft.steps.length, x.draft.steps.length - 1); assert.equal((await see()).gone[0].thread.findLast((i: any) => i.type === 'proposal').state, 'undone');
  ok(await turn('redo')); assert.deepEqual((await see()).draft, x.draft); ok(await press({ what: 'restore', id: gone })); const back = (await see()).thread.findLast((i: any) => i.type === 'proposal'); assert.deepEqual([back.state, back.canUndo], ['applied', true]);
});
test('a new thread begins with nothing of the old; two threads are never put together', async () => {
  const x = await see(), { id: gone } = ok(await press({ what: 'delete', base: x.talk })), was = JSON.stringify((await see()).gone);
  ok(await me.in(id).post('/api/architect/ask', { words: 'Which step is first?' })); const asked = fs.readFileSync(path.join(app.context.config.localDir, 'ai', 'claude', 'home', 'asked.jsonl'), 'utf8').trim().split('\n').at(-1)!; assert.ok(asked.includes('Which step is first?') && !asked.includes('Who approves?'));
  const y = await see(); assert.equal(y.thread.length, 2); await no(press({ what: 'restore', id: gone }), 'talk_there'); assert.equal(JSON.stringify((await see()).gone), was);
  const second = ok(await press({ what: 'delete', base: y.talk })); assert.equal((await see()).gone.length, 2); await no(press({ what: 'delete', base: (await see()).talk }), 'talk_empty'); ok(await press({ what: 'restore', id: gone })); const z = await see(); assert.deepEqual(z.thread, x.thread); assert.deepEqual(z.gone.map((g: any) => g.id), [second.id]);
});
test('the database refuses, or the app stops in the middle: the thread is whole, or whole in its new place', async () => {
  const x = await see(), was = all(), { db } = app.context, file = path.join(dir(), 'draft', 'talk.json'), text = fs.readFileSync(file, 'utf8');
  db.exec("CREATE TEMP TRIGGER refuse BEFORE INSERT ON studio_talks BEGIN SELECT RAISE(ABORT, 'no'); END"); assert.equal((await press({ what: 'delete', base: x.talk })).status, 500); db.exec('DROP TRIGGER refuse'); assert.deepEqual(all(), was);
  const project = app.context.projects().find((p) => p.id === id)!, at = path.join(dir(), 'draft', '.saving.json');
  const r = ok(await press({ what: 'delete', base: x.talk })), mark = (db.prepare('SELECT mark FROM studio_talks WHERE id = ?').get(r.id) as any).mark, emptied = fs.readFileSync(file, 'utf8');
  fs.writeFileSync(at, JSON.stringify({ mark, files: [{ file: 'draft/talk.json', was: text }] })); mendHalf({ db, project }); assert.equal(fs.readFileSync(file, 'utf8'), emptied, 'its row is there: it was done');
  fs.writeFileSync(at, JSON.stringify({ mark: 'never-written', files: [{ file: 'draft/talk.json', was: text }] })); mendHalf({ db, project }); assert.equal(fs.readFileSync(file, 'utf8'), text, 'no row: as if it had never been pressed'); assert.ok(!fs.existsSync(at));
  fs.writeFileSync(file, emptied); ok(await press({ what: 'restore', id: r.id })); assert.deepEqual(all(), was);
});
