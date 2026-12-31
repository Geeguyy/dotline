// What a person makes by hand in Engineering, beside the canvas: a test case, a note, a Skill, and what they are bound to. The server is the one that keeps it, and the one that refuses.
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { makeOperator } from '../server/operator.ts';
import { startTestApp, type Client } from './helpers.ts';

const PASS = crypto.randomBytes(12).toString('hex');
let app: Awaited<ReturnType<typeof startTestApp>>, me: Client, id: string, other: string;
const ok = (r: { status: number; data: any }) => { assert.equal(r.status, 200, JSON.stringify(r.data).slice(0, 400)); return r.data; };
const no = async (p: Promise<{ status: number; data: any }>, code: string, status = 409) => { const r = await p; assert.deepEqual([r.status, r.data.code], [status, code], JSON.stringify(r.data).slice(0, 300)); return r.data; };
const see = async (x = id) => ok(await me.get('/api/studio/world')).projects.find((p: any) => p.id === x);
const dir = (x = id) => app.context.projects().find((p) => p.id === x)!.dir;
const all = (at: string): string => fs.readdirSync(at, { recursive: true, withFileTypes: true }).filter((e) => e.isFile()).map((e) => path.join(e.parentPath, e.name)).sort().map((f) => f + fs.readFileSync(f, 'utf8')).join('\n');
const fresh = async (name: string) => ok(await me.post('/api/projects', { name, about: '', from: 'draft' })).id as string;

before(async () => {
  app = await startTestApp({ latest: true }); makeOperator(app.context.db, { username: 'test.operator', password: PASS, owner: 'owner', engineer: 'builder' });
  me = app.anonymous(); ok(await me.post('/api/login', { username: 'test.operator', password: PASS })); if (ok(await me.get('/api/me')).role !== 'builder') ok(await me.post('/api/session/role', { role: 'engineer' }));
  id = await fresh('By hand'); other = await fresh('The other one');
});
after(() => app.stop());

// ---------- a test case ----------
const cases = async (next: (l: any[]) => any[], more: object = {}, base?: string) => { const p = await see(); return me.in(id).post('/api/studio/draft', { base: base ?? p.seen, cases: next(p.draft.cases), label: 'a case', ref: { kind: 'case', id: 'C-1' }, ...more }); };
const ONE = { id: 'C-1', name: 'A short brief', given: 'Fourteen photos', expect: 'plan', must: ['shot 1'], not: ['price'], off: null };

test('a case is made, changed, marked important, taken out and brought back; Undo takes each back and nothing else moves', async () => {
  const there = all(dir(other)), was = await see(); ok(await cases((l) => [...l, ONE]));
  const a = await see(); assert.deepEqual(a.draft.cases[0], { ...a.draft.cases[0], ...ONE }); assert.deepEqual(a.draft.steps, was.draft.steps); assert.equal(a.edits.lines.length, 0, 'a save without a line says nothing in Recent activity');
  ok(await cases((l) => l.map((c) => ({ ...c, important: true, not: ['price', 'cost'] })), { act: 'C-1 changed' })); const b = await see(); assert.equal(b.draft.cases[0].important, true); assert.deepEqual(b.edits.lines.at(-1).ref, { kind: 'case', id: 'C-1' });
  assert.equal((app.context.db.prepare('SELECT what FROM important_marks WHERE project = ? AND case_id = ?').get(id, 'C-1') as any).what, 'mark');
  await no(cases((l) => l.map(({ important: _, ...c }) => c)), 'case_important', 400); await no(cases(() => []), 'case_important', 400); await no(cases((l) => l.map((c) => ({ ...c, off: 'old' }))), 'case_important', 400);
  ok(await cases((l) => l.map(({ important: _, ...c }) => ({ ...c, markWhy: 'It says the same as another' })))); assert.equal((app.context.db.prepare('SELECT why FROM important_marks WHERE project = ? ORDER BY id DESC').get(id) as any).why, 'It says the same as another');
  ok(await cases((l) => l.map((c) => ({ ...c, off: 'Taken out' })))); ok(await me.in(id).post('/api/studio/turn', { what: 'undo' })); assert.equal((await see()).draft.cases[0].off, null);
  ok(await cases(() => [])); assert.equal((await see()).draft.cases.length, 0); ok(await me.in(id).post('/api/studio/turn', { what: 'undo' })); assert.equal((await see()).draft.cases[0].name, ONE.name);
  assert.equal(all(dir(other)), there);
});

test('an old page is refused whole, and what no page could read again is not written', async () => {
  const old = await see(); ok(await cases((l) => l.map((c) => ({ ...c, name: 'Newer' })))); const at = all(dir());
  await no(cases((l) => l.map((c) => ({ ...c, name: 'Older' })), {}, old.seen), 'draft_stale');
  for (const bad of [{ ...ONE, name: '' }, { ...ONE, name: 7 }, { ...ONE, expect: '', must: [] }, { ...ONE, given: '' }, { ...ONE, must: 'x' }, { ...ONE, important: 'yes' }, { ...ONE, id: 'x y' }, { ...ONE, id: 'C-1' }, { ...ONE, id: 'C-9', secret: 1 }, null]) await no(cases((l) => [...l, bad && bad.id === 'C-1' && bad.name === ONE.name && bad.expect && bad.given && Array.isArray(bad.must) && bad.important === undefined ? bad : bad && { ...bad, id: bad.id === 'C-1' ? 'C-9' : bad.id }]), 'draft_invalid', 400);
  assert.equal(all(dir()), at);
  // what the app keeps of a case and this page does not show stays as it was
  const file = path.join(dir(), 'draft', 'cases.json'), kept = JSON.parse(fs.readFileSync(file, 'utf8')); kept.cases[0].files = { f: { name: 'a.pdf' } }; fs.writeFileSync(file, JSON.stringify(kept));
  ok(await cases((l) => l.map((c) => ({ ...c, name: 'With its file' })))); assert.deepEqual((await see()).draft.cases[0].files, { f: { name: 'a.pdf' } });
  await no(cases((l) => l.map((c) => ({ ...c, files: { f: { name: 'other.pdf' } } }))), 'draft_invalid', 400);
});

// ---------- a note, and whose press approved it ----------
const notes = async (x = id) => ok(await me.in(x).get('/api/notes')), noteOf = async (name: string) => (await notes()).notes.find((n: any) => n.name === name);
test('a note: written, approved by a press, written anew, approval taken back; put aside and brought back with its versions', async () => {
  const there = all(dir(other)); ok(await me.in(id).post('/api/notes', { name: 'Rooms first', text: 'Show the living room first.', seen: null })); const a = await noteOf('Rooms first'); assert.deepEqual(a.history.map((v: any) => [v.version, v.approved]), [[1, null]], 'a saved note is not approved by itself');
  await no(me.in(id).post('/api/notes/stand', { id: a.id, what: 'approve', seen: 'older' }), 'note_stale'); ok(await me.in(id).post('/api/notes/stand', { id: a.id, what: 'approve', seen: a.hash })); const b = await noteOf('Rooms first'); assert.equal(b.history[0].approved.by, ok(await me.get('/api/me')).displayName); await no(me.in(id).post('/api/notes/stand', { id: a.id, what: 'approve', seen: a.hash }), 'note_nothing');
  assert.equal((await me.in(id).post('/api/notes', { name: 'Rooms first', text: 'Other', seen: a.hash })).status, 400, 'an edit says why'); ok(await me.in(id).post('/api/notes', { name: 'Rooms first', text: 'Show the kitchen first.', seen: a.hash, why: 'Guests ask for it', approve: true }));
  const c = await noteOf('Rooms first'); assert.deepEqual([c.id, c.history.map((v: any) => Boolean(v.approved)), c.history[1].why], [a.id, [true, true], 'Guests ask for it']); assert.equal((await me.in(id).post('/api/notes', { name: 'Rooms first', text: 'From an old page', seen: a.hash, why: 'x', approve: true })).status, 409);
  ok(await me.in(id).post('/api/notes/stand', { id: a.id, what: 'revoke', seen: c.hash, why: 'Not true any more' })); const d = await noteOf('Rooms first'); assert.deepEqual(d.history.map((v: any) => v.revoked?.why), ['Not true any more', 'Not true any more']);
  // written outside the app: what a person approved is not what stands there now
  fs.writeFileSync(path.join(dir(), 'brain', 'Rooms first.md'), 'Changed by hand'); const e = await noteOf('Rooms first'); assert.equal(e.outside, true); ok(await me.in(id).post('/api/notes/stand', { id: a.id, what: 'approve', seen: e.hash })); const f = await noteOf('Rooms first'); assert.deepEqual([f.outside, f.history.length, f.history[2].text, Boolean(f.history[2].approved), f.history[2].by], [false, 3, 'Changed by hand', true, '']);
  ok(await me.post(`/api/project-files/${id}/remove`, { path: 'brain/Rooms first.md', base: f.rev })); assert.equal(await noteOf('Rooms first'), undefined); const away = (await notes()).away.find((n: any) => n.id === a.id); assert.deepEqual([away.name, away.history.length], ['Rooms first', 3]);
  ok(await me.post('/api/deleted/restore', { entry: away.entry })); const g = await noteOf('Rooms first'); assert.deepEqual([g.hash, Boolean(g.history[2].approved)], [f.hash, true]); assert.equal((await notes()).away.length, 0);
  const lines = (await see()).moves.map((m: any) => m.text); assert.ok(lines.includes('Approved “Rooms first” v1'), lines.join('|')); assert.equal(all(dir(other)), there);
});

test('a rule of the company is not approved here; nor is anything by somebody who does not own the project', async () => {
  fs.writeFileSync(path.join(dir(), 'brain', 'Rule.md'), '---\nกฎของบริษัท: ใช่\n---\nNever promise a price.\n'); const r = await noteOf('Rule'); await no(me.in(id).post('/api/notes/stand', { id: r.id, what: 'approve', seen: r.hash }), 'note_rule');
  app.context.db.prepare('UPDATE projects SET owner_id = (SELECT id FROM users WHERE id <> owner_id LIMIT 1) WHERE id = ?').run(other); fs.mkdirSync(path.join(dir(other), 'brain'), { recursive: true }); fs.writeFileSync(path.join(dir(other), 'brain', 'Theirs.md'), 'x'); app.context.db.prepare("INSERT OR IGNORE INTO project_members (project_id, user_id, role) VALUES (?, (SELECT id FROM users WHERE username = 'test.operator'), 'builder')").run(other);
  const n = (await notes(other)).notes.find((x: any) => x.name === 'Theirs'); assert.equal((await me.in(other).post('/api/notes/stand', { id: n.id, what: 'approve', seen: n.hash })).status, 403);
});

// ---------- a Skill, and what a step holds ----------
test('a Skill: made, approved, a new version; an older page is refused', async () => {
  const made = ok(await me.in(id).post('/api/project-skills', { name: 'Shot list', text: '# Steps\n1. Count the photos' })), of = async () => ok(await me.in(id).get('/api/project-skills')).skills.find((s: any) => s.id === made.id); assert.equal((await of()).versions[0].approved, null);
  ok(await me.in(id).post('/api/project-skills/stand', { id: made.id, what: 'approve', seen: 1 })); await no(me.in(id).post('/api/project-skills/stand', { id: made.id, what: 'approve', seen: 1 }), 'skill_nothing');
  ok(await me.in(id).post('/api/project-skills', { id: made.id, seen: 1, text: '# Steps\n1. Count the photos twice', why: 'One was missed', approve: true })); assert.equal((await me.in(id).post('/api/project-skills', { id: made.id, seen: 1, text: 'old page', why: 'x' })).status, 409); await no(me.in(id).post('/api/project-skills/stand', { id: made.id, what: 'revoke', seen: 1 }), 'skill_stale');
  assert.deepEqual((await of()).versions.map((v: any) => [v.version, Boolean(v.approved)]), [[1, true], [2, true]]);
});

test('a Skill and a note bound to an AI step stand in its row, by which the AI is given them; taken off, they are gone and what another put there stays', async () => {
  const [{ toGraph }, { backOf }] = await Promise.all([import(new URL('../studio/live/map.js', import.meta.url).href), import(new URL('../studio/live/back.js', import.meta.url).href)]);
  const row = { id: 's1', name: 'Write', does: 'Writes', who: 'ai', kind: 'ai', where: 'client', agent: null, skills: ['older@1'], tools: [], notes: ['Prices'], onFail: { do: 'stop' } }, kept = { draft: { steps: [row], fields: [] }, canvas: null };
  const opts = { app: true, noteName: (x: string) => ({ 'note-a': 'Rooms first' } as any)[x] ?? null }, was = toGraph(kept.draft, kept.canvas, opts), now = structuredClone(was), at = (g: any) => g.nodes.find((n: any) => n.id === 's1');
  Object.assign(at(now), { skill: { kind: 'skill', id: 'shot-list', version: '2' }, brain: [{ kind: 'brain', id: 'note-a', version: '1' }] }); const bound = backOf(kept, was, now, opts); assert.deepEqual([bound.draft.steps[0].skills, bound.draft.steps[0].notes], [['older@1', 'shot-list@2'], ['Prices', 'Rooms first']]);
  const again = toGraph(bound.draft, bound.canvas, opts); assert.deepEqual([at(again).skill.version, at(again).brain[0].id], ['2', 'note-a']); const off = structuredClone(again); delete at(off).skill; delete at(off).brain;
  const free = backOf(bound, again, off, opts); assert.deepEqual([free.draft.steps[0].skills, free.draft.steps[0].notes], [['older@1'], ['Prices']]);
  // another app moved the step to version 3 of the Skill, or took it off: the canvas says what the row says
  const moved = structuredClone(bound); moved.draft.steps[0].skills = ['shot-list@3']; assert.equal(at(toGraph(moved.draft, moved.canvas, opts)).skill.version, '3'); moved.draft.steps[0].skills = []; assert.equal(at(toGraph(moved.draft, moved.canvas, opts)).skill, undefined);
});

test('a write that names no project is refused and lands nowhere; reading goes on, and so does the page that names it in the address', async () => {
  const bare = me.in(''), there = [id, other].map((x) => all(dir(x))), try_ = async (at: string, body: object) => { const r = await bare.call('POST', at, body, { 'x-touchstone-project': '' }); assert.deepEqual([r.status, r.data.code], [400, 'project_wanted'], at); };
  await try_('/api/notes', { name: 'Nowhere', text: 'x', seen: null }); await try_('/api/project-skills', { name: 'Nowhere', text: 'x' }); await try_('/api/studio/draft', { base: '', label: 'x' }); await try_('/api/jobs', { inputs: {} });
  assert.deepEqual([id, other].map((x) => all(dir(x))), there); assert.equal((await bare.get('/api/notes')).status, 200); assert.equal((await me.in('no-such').post('/api/notes', { name: 'x', text: 'x', seen: null })).status, 404);
});

// ---------- the words that are being written: the server keeps them, apart from the versions ----------
const words = async (x = id, who = me) => ok(await who.get(`/api/studio/projects/${x}/words`)).words as any[], write = (body: object, x = id, who = me) => who.post(`/api/studio/projects/${x}/words`, body);
test('words not approved yet: kept by the server with who, when and what they were begun on; an older look is refused; Approve and Discard take them away', async () => {
  const s = ok(await me.in(id).post('/api/project-skills', { name: 'Tone', text: 'Speak plainly.', approve: true })), v2 = { what: 'save', kind: 'skill', id: s.id, name: 'Tone', content: 'Speak like a pirate.', seen: 1, begun: '1' };
  const x = await see(), { cases: _, ...flow } = x.draft; ok(await me.in(id).post('/api/studio/draft', { base: x.seen, label: 'bind', canvas: x.canvas, draft: { ...flow, steps: [{ id: 's1', name: 'Write', does: 'Writes', who: 'ai', kind: 'ai', where: 'client', agent: null, skills: [`${s.id}@1`], tools: [], notes: [], onFail: { do: 'stop' } }] } }));
  const { draftOf } = await import('../server/publish.ts'), given = () => JSON.stringify(draftOf({ ...app.context, project: app.context.projects().find((p) => p.id === id)! } as any)), v1 = given(), there = all(dir()), skills = JSON.stringify(ok(await me.in(id).get('/api/project-skills'))); assert.match(v1, /Speak plainly/);
  ok(await write({ ...v2, base: null, mark: 'mark-0001' })); const [w] = await words(); assert.deepEqual([w.content, w.rev, w.seen, w.begun, w.name], ['Speak like a pirate.', 'mark-0001', 1, '1', 'Tone']); assert.equal(w.by, ok(await me.get('/api/me')).id); assert.ok(w.at);
  assert.deepEqual([given(), all(dir()), JSON.stringify(ok(await me.in(id).get('/api/project-skills')))], [v1, there, skills], 'no step, no file and no list of versions knows a draft');
  ok(await write({ ...v2, base: null, mark: 'mark-0001' })); const late = await no(write({ ...v2, content: 'old page', base: null, mark: 'mark-0002' }), 'words_stale'); assert.equal(late.rev, 'mark-0001'); assert.equal((await words())[0].content, 'Speak like a pirate.');
  ok(await write({ ...v2, content: 'Speak like a judge.', base: 'mark-0001', mark: 'mark-0003' }));
  await no(me.in(id).post('/api/project-skills', { id: s.id, seen: 1, text: 'Speak like a pirate.', why: 'x', approve: true, words: { id: s.id, rev: 'mark-0001' } }), 'words_stale'); assert.equal(JSON.stringify(ok(await me.in(id).get('/api/project-skills'))), skills);
  ok(await me.in(id).post('/api/project-skills', { id: s.id, seen: 1, text: 'Speak like a judge.', why: 'x', approve: true, words: { id: s.id, rev: 'mark-0003' } })); assert.deepEqual(await words(), []);
  // a new note, thrown away and back again
  const n = { what: 'save', kind: 'note', id: 'Late', name: 'Late', content: '', seen: null, begun: null }; ok(await write({ ...n, base: null, mark: 'mark-0004' })); await no(write({ what: 'discard', kind: 'note', id: 'Late', base: 'mark-0001' }), 'words_stale'); ok(await write({ what: 'discard', kind: 'note', id: 'Late', base: 'mark-0004' })); ok(await write({ what: 'discard', kind: 'note', id: 'Late', base: 'mark-0004' })); assert.deepEqual(await words(), []); ok(await write({ ...n, content: 'x', base: null, mark: 'mark-0005' })); assert.equal((await words())[0].content, 'x');
  for (const bad of [{ kind: 'case' }, { id: '' }, { id: 'a/b' }, { name: ' ' }, { content: 5 }, { content: 'x'.repeat(60_001) }, { mark: 'x' }, { more: 1 }, { what: 'approve' }]) await no(write({ ...n, base: 'mark-0005', mark: 'mark-0006', ...bad }), 'words_invalid', 400);
});

test('words of a project that is put away, or of somebody else\'s, are not written; deleting the project takes them too', async () => {
  const x = await fresh('Put away'), n = { what: 'save', kind: 'note', id: 'A', name: 'A', content: 'secret', seen: null, begun: null, base: null, mark: 'mark-0007' }; ok(await write(n, x)); assert.deepEqual(await words(other), []);
  ok(await me.post(`/api/studio/projects/${x}/archive`, {})); assert.equal((await write({ ...n, content: 'later', base: 'mark-0007', mark: 'mark-0008' }, x)).status, 409); assert.equal((await words(x))[0].content, 'secret');
  const look = ok(await me.get(`/api/studio/projects/${x}/delete`)); ok(await me.post(`/api/studio/projects/${x}/delete`, { name: 'Put away', print: look.print })); assert.equal((app.context.db.prepare('SELECT COUNT(*) AS n FROM studio_words WHERE project = ?').get(x) as any).n, 0);
});
