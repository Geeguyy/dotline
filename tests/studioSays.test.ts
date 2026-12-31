// What the Architect says it cannot do, and what the company has to write down: shown with the proposal and, after Apply, in the one list of what the draft lacks, as the Architect's words, until a person writes the note or says
// the part is not wanted. The answers are those of real orders (tests/fakes/realAnswers.json); the pretend program gives them again.
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { makeOperator } from '../server/operator.ts';
import { CHANGE, FIRST } from './fakes/workflowAnswers.ts';
import { startTestApp, type Client } from './helpers.ts';

const FAKES = path.join(import.meta.dirname, 'fakes'), PASS = crypto.randomBytes(12).toString('hex'), AI = '/api/owner/ai-connection', REAL = JSON.parse(fs.readFileSync(path.join(FAKES, 'realAnswers.json'), 'utf8')) as Record<string, { words: string; first: any; fill: any }>;
const OVER = { latest: true, claudeBin: path.join(FAKES, 'claude.mjs'), codexBin: path.join(FAKES, 'codex.mjs'), claudeTokenFile: null, codexHome: null, aiOperator: 'test', realCallShare: 200, pretendAi: true };
let app: Awaited<ReturnType<typeof startTestApp>>, me: Client;
const ok = (r: { status: number; data: any }) => { assert.equal(r.status, 200, JSON.stringify(r.data).slice(0, 500)); return r.data; };
const no = async (p: Promise<{ status: number; data: any }>, code: string, status = 409) => { const r = await p; assert.deepEqual([r.status, r.data.code], [status, code], JSON.stringify(r.data).slice(0, 300)); };
const as = async (role: string) => ok(await me.post('/api/session/role', { role })), home = (f: string) => path.join(app.context.config.localDir, 'ai', 'claude', 'home', f);
const says = (first: object, fill: unknown[] = [], change: object = CHANGE) => { fs.writeFileSync(home('answer.json'), JSON.stringify(first)); fs.writeFileSync(home('answer-change.json'), JSON.stringify(change)); fs.writeFileSync(home('answer-fill.json'), JSON.stringify(fill)); };
const see = async (id: string) => ok(await me.get('/api/studio/world')).projects.find((p: any) => p.id === id), said = (rows: any[]) => rows.filter((r) => ['cannot', 'toWrite'].includes(r.kind));
const fresh = async () => ok(await me.post('/api/projects', { name: 'Said', about: '', from: 'draft' })).id as string;
const propose = async (id: string, words: string) => { ok(await me.in(id).post('/api/architect/propose', { words })); return (await see(id)).thread.at(-1); };
const press = async (id: string, item: any, what: string) => { ok(await me.in(id).post('/api/architect/decide', { run: item.run, what, ...(what === 'undo' ? {} : { print: item.base }) })); return see(id); };
const real = async (run: string) => { const r = REAL[run]; says(r.first, r.fill ? [r.fill].flat() : []); const id = await fresh(); return { id, item: await propose(id, r.words) }; };
const aside = async (id: string, row: string, more = {}) => me.in(id).post('/api/studio/about', { base: (await see(id)).words, aside: row, label: 'that a part is not wanted', ...more });
const turn = async (id: string, what: string) => { ok(await me.in(id).post('/api/studio/turn', { what })); return see(id); };
const write = (id: string, name: string, content: string, base: string | null, mark: string) => me.in(id).post(`/api/studio/projects/${id}/words`, { what: 'save', kind: 'note', id: 'n-1', name, content, seen: null, begun: null, base, mark });

before(async () => {
  app = await startTestApp(OVER); makeOperator(app.context.db, { username: 'test.operator', password: PASS, owner: 'owner', engineer: 'builder' }); me = app.anonymous(); ok(await me.post('/api/login', { username: 'test.operator', password: PASS }));
  await as('owner'); ok(await me.post(`${AI}/connect`, { provider: 'claude' })); fs.writeFileSync(path.join(app.context.config.localDir, 'ai', 'claude', 'config', 'finish'), 'ok');
  for (let i = 0; i < 100; i += 1) { if (ok(await me.get(AI)).providers.find((p: any) => p.id === 'claude').state === 'connected') break; await new Promise((r) => { setTimeout(r, 40); }); }
  await as('engineer');
});
after(() => app.stop());

test('R-RQV4HY27: the proposal says what is not done, why and what instead, and which notes have to be written; after Apply they stand in the one list, as the words of the Architect', async () => {
  const { id, item } = await real('R-RQV4HY27'), first = REAL['R-RQV4HY27'].first, rows = said(item.fill.left);
  assert.deepEqual(rows.map((r: any) => [r.kind, r.group, r.by, r.step, r.blocks]), [['toWrite', 'person', 'architect', null, false], ['toWrite', 'person', 'architect', null, false], ['cannot', 'connect', 'architect', null, false]]);
  assert.deepEqual(rows.slice(0, 2).map((r: any) => ({ name: r.name, wants: r.wants })), first.notes); const { what, why, instead } = rows[2]; assert.deepEqual({ what, why, instead }, first.cannot[0]);
  assert.match(rows[2].text, /^The Architect says .*Posting the approved answers/); assert.match(rows[0].text, /^The Architect says .*“Facts for answering customers”/); assert.deepEqual(rows[0].open, { page: 'brain', note: 'Facts for answering customers' });
  assert.deepEqual(said((await see(id)).lacks), [], 'nothing is of the draft before Apply');
  const p = await press(id, item, 'apply'); assert.deepEqual(said(p.lacks), rows); const off = p.lacks.filter((r: any) => r.group === 'connect'); assert.equal(off[0].kind, 'cannot', 'what is not done comes before the client that is not connected');
  assert.deepEqual(said(p.thread.at(-1).fill.left), rows, 'the proposal keeps what it said');
  const back = await press(id, p.thread.at(-1), 'undo'); assert.deepEqual(said(back.lacks), []); assert.deepEqual(said((await turn(id, 'redo')).lacks), rows, 'and Redo brings them back');
});
test('a note of that name with words in it takes the row away; an empty one, or one of another name, does not', async () => {
  const { id, item } = await real('R-RQV4HY27'); await press(id, item, 'apply'); const names = async () => said((await see(id)).lacks).filter((r: any) => r.kind === 'toWrite').map((r: any) => r.name), both = await names(); assert.equal(both.length, 2);
  let rev = ok(await write(id, both[0], '  ', null, 'mark-0001')).rev; assert.deepEqual(await names(), both); rev = ok(await write(id, 'Another', 'Lessons cost 500 baht.', rev, 'mark-0002')).rev; assert.deepEqual(await names(), both);
  rev = ok(await write(id, both[0].toUpperCase(), 'Lessons cost 500 baht.', rev, 'mark-0003')).rev; assert.deepEqual(await names(), [both[1]]);
  ok(await me.in(id).post('/api/notes', { name: both[1], text: 'Greet by name.', seen: null, why: '', approve: true })); assert.deepEqual(await names(), []);
});
test('R-YD9282YG: not wanted is one press, kept, one step of Undo and Redo, and changes nothing of the draft', async () => {
  const { id, item } = await real('R-YD9282YG'), p = await press(id, item, 'apply'), [row] = said(p.lacks), bytes = () => fs.readFileSync(path.join(app.context.projects().find((x) => x.id === id)!.dir, 'draft/talk.json'), 'utf8'), was = bytes();
  assert.equal(row.what, REAL['R-YD9282YG'].first.cannot[0].what); assert.equal(said(p.lacks).length, 1);
  await no(aside(id, 'cannot:something else'), 'words_invalid', 400); await no(aside(id, p.lacks.find((r: any) => r.kind === 'client').id), 'words_invalid', 400); await no(aside(id, row.id, { base: 'old' }), 'words_stale');
  ok(await aside(id, row.id)); let q = await see(id); assert.deepEqual(said(q.lacks), []); assert.deepEqual([q.print, q.seen, q.goal], [p.print, p.seen, p.goal]); assert.equal(q.edits.past.at(-1).label, 'that a part is not wanted'); assert.equal(ok(await aside(id, row.id)).same, true);
  q = await turn(id, 'undo'); assert.deepEqual(said(q.lacks), [row]); assert.equal(bytes(), was, 'byte for byte'); q = await turn(id, 'redo'); assert.deepEqual(said(q.lacks), []);
  ok(await me.in(id).post('/api/studio/about', { base: q.words, goal: 'Another goal for this work.', label: 'the goal' })); q = await turn(id, 'undo'); assert.equal(q.goal, p.goal); assert.deepEqual(said(q.lacks), []);
});
test('a change that leaves a part out says so too, beside what stood; said again, it stands again', async () => {
  const left = { what: 'Sending it to the shop', why: 'Nothing here sends.', instead: 'Copy it by hand.' }, other = { what: 'Reading the sheet', why: 'No sheet is connected.', instead: 'Paste the rows.' };
  says({ ...FIRST, cannot: [left] }, [], { ...CHANGE, cannot: [other] }); const id = await fresh(); let p = await press(id, await propose(id, 'Turn a note into a post.'), 'apply'); assert.deepEqual(said(p.lacks).map((r: any) => r.what), [left.what]); const old = said(p.lacks)[0].id; ok(await aside(id, old));
  let item = await propose(id, 'Change the post.'); assert.deepEqual(said(item.fill.left).map((r: any) => r.what), [other.what]); p = await press(id, item, 'apply'); assert.deepEqual(said(p.lacks).map((r: any) => r.what), [other.what]);
  says(FIRST, [], { ...CHANGE, ops: CHANGE.ops.slice(0, 1).map((o: any) => ({ ...o, step: { ...o.step, name: 'Once more' } })), cannot: [left] }); item = await propose(id, 'Change it again.'); if (item.type === 'proposal') { p = await press(id, item, 'apply'); assert.deepEqual(said(p.lacks).map((r: any) => r.what), [other.what, left.what]); } else assert.fail(JSON.stringify(item).slice(0, 300));
});
