// What a person changes by hand in Engineering is saved by the server (server/studio/save.ts), by the way back of the page itself (studio/live/back.js): whole or not at all, never over something newer, with Undo and Redo that outlive a restart.
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { promisify } from 'node:util';
import { makeOperator } from '../server/operator.ts';
import { cleanCanvas } from '../server/studio/canvas.ts';
import { CHANGE, FIRST } from './fakes/workflowAnswers.ts';
import { startTestApp, type Client } from './helpers.ts';
// @ts-ignore the pages are plain JavaScript
import { backOf } from '../studio/live/back.js';
// @ts-ignore
import { toGraph } from '../studio/live/map.js';
// @ts-ignore
import * as G from '../studio/workflow/graph.js';

const FAKES = path.join(import.meta.dirname, 'fakes'), PASS = crypto.randomBytes(12).toString('hex');
const OVER = { latest: true, claudeBin: path.join(FAKES, 'claude.mjs'), codexBin: path.join(FAKES, 'codex.mjs'), claudeTokenFile: null, codexHome: null, aiOperator: 'test', realCallShare: 40, pretendAi: true };
let app: Awaited<ReturnType<typeof startTestApp>>, me: Client, id: string;
const ok = (r: { status: number; data: any }) => { assert.equal(r.status, 200, JSON.stringify(r.data).slice(0, 400)); return r.data; };
const no = async (p: Promise<{ status: number; data: any }>, code: string, status = 409) => { const r = await p; assert.deepEqual([r.status, r.data.code], [status, code], JSON.stringify(r.data).slice(0, 300)); return r.data; };
const see = async (x = id, who = me) => ok(await who.get('/api/studio/world')).projects.find((p: any) => p.id === x);
const dir = (x = id) => app.context.projects().find((p) => p.id === x)!.dir;
const files = (x = id, skip: string[] = ['talk.json']) => fs.readdirSync(path.join(dir(x), 'draft')).filter((f) => !skip.includes(f)).sort().map((f) => f + fs.readFileSync(path.join(dir(x), 'draft', f), 'utf8')).join('\n');
const keptIn = (p: any) => ({ draft: p.draft, canvas: p.canvas }), asOf = (p: any) => ({ app: p.kind === 'app', toolId: (t: string) => (t.startsWith('wanted:') ? `${p.id}/${t}` : t) });
const graphOf = (p: any) => toGraph(p.draft, p.canvas, asOf(p));
/** one press on the canvas, as the page sends it */
const sent = (p: any, change: (g: any) => any) => { const was = graphOf(p), g = structuredClone(was), out = change(g); assert.ok(!out.error, out.error); const r = backOf(keptIn(p), was, g, asOf(p)); assert.equal(r.lost, undefined); const { cases: _, ...draft } = r.draft; return { base: p.seen, draft, canvas: r.canvas, label: out.label, act: out.act, out }; };
const press = async (change: (g: any) => any, x = id, who = me) => { const { out, ...body } = sent(await see(x, who), change); return { ...ok(await who.in(x).post('/api/studio/draft', body)), out }; };
const turn = (what: string, label?: string, x = id, who = me) => who.in(x).post('/api/studio/turn', { what, ...(label ? { label } : {}) });
const fresh = async (kind?: string, who = me) => ok(await who.post('/api/projects', { name: 'By hand', about: '', from: 'draft', ...(kind ? { kind } : {}) })).id as string;
const signIn = async () => { const c = app.anonymous(); ok(await c.post('/api/login', { username: 'test.operator', password: PASS })); if (ok(await c.get('/api/me')).role !== 'builder') ok(await c.post('/api/session/role', { role: 'engineer' })); return c; };

before(async () => {
  app = await startTestApp(OVER); makeOperator(app.context.db, { username: 'test.operator', password: PASS, owner: 'owner', engineer: 'builder' });
  me = app.anonymous(); ok(await me.post('/api/login', { username: 'test.operator', password: PASS })); ok(await me.post('/api/owner/ai-connection/connect', { provider: 'claude' })); fs.writeFileSync(path.join(app.context.config.localDir, 'ai', 'claude', 'config', 'finish'), 'ok');
  for (let i = 0; i < 100; i += 1) { if (ok(await me.get('/api/owner/ai-connection')).providers.find((p: any) => p.id === 'claude').state === 'connected') break; await new Promise((r) => { setTimeout(r, 40); }); }
  ok(await me.post('/api/session/role', { role: 'engineer' })); id = await fresh();
});
after(() => app.stop());

test('every project of the samples: read and sent back unchanged is the same byte for byte, and a new name changes only that name', async () => {
  const login = path.join(app.temp, 'login.txt'); fs.writeFileSync(login, `Name: test.operator\nPassword: ${PASS}\n`);
  const made = JSON.parse((await promisify(execFile)(process.execPath, [path.join(import.meta.dirname, 'frame', 'data.mjs'), app.url, login])).stdout) as Record<string, string>;
  const rows = ({ cases: _, ...d }: any) => d, all = ok(await me.get('/api/studio/world')).projects.filter((p: any) => p.draft.steps.length); assert.ok(all.length >= Object.keys(made).length - 1);
  const differs = (a: any, b: any, at = ''): string[] => (JSON.stringify(a) === JSON.stringify(b) ? [] : a && b && typeof a === 'object' && typeof b === 'object' ? [...new Set([...Object.keys(a), ...Object.keys(b)])].flatMap((k) => differs(a[k], b[k], `${at}/${k}`)) : [at]);
  let names = 0;
  for (const p of all) {
    const was = graphOf(p), same = backOf(keptIn(p), was, structuredClone(was), asOf(p)); assert.deepEqual([same.lost, JSON.stringify(same.draft), JSON.stringify(same.canvas)], [undefined, JSON.stringify(rows(p.draft)), JSON.stringify(p.canvas)], p.name);
    if (!p.version) { const at = files(p.id), { cases: _, ...draft } = same.draft; assert.equal(ok(await me.in(p.id).post('/api/studio/draft', { base: p.seen, draft, canvas: same.canvas, label: 'nothing' })).same, true, p.name); assert.equal(files(p.id), at); }
    for (const n of was.nodes) { const g = structuredClone(was); g.nodes.find((x: any) => x.id === n.id).name = 'Another name'; const r = backOf(keptIn(p), was, g, asOf(p)), d = differs({ draft: rows(p.draft), canvas: p.canvas }, { draft: r.draft, canvas: r.canvas }); assert.ok(!r.lost && d.length >= 1 && d.every((x) => /\/name$/.test(x)), `${p.name} ${n.id}: ${r.lost} ${d}`); names += 1; }
  }
  assert.ok(names > 50);
});

test('put down, join, write, move, delete, take back and do again; everything stands after a stop and a start', async () => {
  const kinds = ['input', 'agent', 'check', 'human', 'output'], made: string[] = [];
  for (const type of kinds) made.push((await press((g) => G.addNode(g, { type }, { at: { x: made.length * 220, y: 40 } }))).out.node);
  for (let i = 1; i < made.length; i += 1) await press((g) => G.connect(g, made[i - 1], made[i]));
  await press((g) => G.editStep(g, made[1], { name: 'Write the post', purpose: 'Writes one post.', instructions: 'Keep it short.', retries: 2, timeoutS: 30 }));
  await press((g) => G.move(g, [{ id: made[2], x: 777, y: 333 }]));
  let p = await see(), g = graphOf(p); assert.deepEqual(g.edges.map((e: any) => `${e.from}>${e.to}`), [1, 2, 3, 4].map((i) => `${made[i - 1]}>${made[i]}`), 'exactly the lines that were drawn');
  const n = g.nodes.find((x: any) => x.id === made[1]); assert.deepEqual([n.name, n.purpose, n.instructions, n.retries, n.timeoutS], ['Write the post', 'Writes one post.', 'Keep it short.', 2, 30]); assert.deepEqual(g.nodes.find((x: any) => x.id === made[2]).pos, { x: 777, y: 333 });
  assert.equal(p.draft.outputs[0].from, 'answer', 'the output takes the answer that comes to it through the check and the approval');
  const whole = files(); await press((x) => G.remove(x, [made[2]], { join: true })); const less = files(); assert.notEqual(less, whole);
  const edits = (await see()).edits; assert.equal(edits.past.length, 12); assert.equal(edits.future.length, 0);
  // stop and start
  const { dataDir, projectsDir, localDir } = app.context.config; const { passwords } = app; await app.stop(); app = await startTestApp({ ...OVER, dataDir, projectsDir, localDir }); Object.assign(app.passwords, passwords); me = await signIn();
  assert.equal(files(), less); assert.deepEqual((await see()).edits, edits);
  assert.equal(ok(await turn('undo', edits.past.at(-1).label)).label, edits.past.at(-1).label); assert.equal(files(), whole, 'byte for byte as before'); assert.equal((await see()).edits.future.length, 1);
  ok(await turn('redo')); assert.equal(files(), less); ok(await turn('undo')); assert.equal(files(), whole);
  for (let i = 0; i < 11; i += 1) ok(await turn('undo')); p = await see(); assert.deepEqual([p.draft.steps, p.draft.fields, p.draft.outputs ?? [], p.edits.past.length, p.edits.future.length], [[], [], [], 0, 12]); await no(turn('undo'), 'nothing_to_turn');
  for (let i = 0; i < 11; i += 1) ok(await turn('redo')); assert.equal(files(), whole);
  await press((x) => G.renameGroup(x, G.addNode(x, { type: 'loop' }).group!, 'Each post')); p = await see(); assert.equal(p.edits.future.length, 0, 'a new change ends the way forward'); await no(turn('redo'), 'nothing_to_turn');
});

test('at least thirty steps back', async () => {
  const x = await fresh(), one = (await press((g) => G.addNode(g, { type: 'agent' }, { at: { x: 0, y: 0 } }), x)).out.node; for (let i = 1; i <= 35; i += 1) await press((g) => G.move(g, [{ id: one, x: i, y: i }]), x);
  for (let i = 0; i < 35; i += 1) ok(await turn('undo', undefined, x)); assert.deepEqual(graphOf(await see(x)).nodes[0].pos, { x: 0, y: 0 });
});

test('a page on an old revision is refused whole; a move counts for the page and not for a proposal', async () => {
  const p = await see(), at = files(); await press((g) => G.move(g, [{ id: g.nodes[0].id, x: 5, y: 6 }])); const now = await see(); assert.equal(now.print, p.print, 'a proposal stands on the work, not on where it stands'); assert.notEqual(now.seen, p.seen);
  const { out: _, ...old } = sent(p, (g) => G.editStep(g, g.nodes[1].id, { name: 'From an old page' })), then = files(); const d = await no(me.in(id).post('/api/studio/draft', old), 'draft_stale'); assert.equal(d.stale, true); assert.match(d.error, /by you in another window/); assert.equal(files(), then); ok(await turn('undo')); assert.equal(files(), at);
});

test('both files or neither: a save that fails half way, or is cut off, leaves what was there', async () => {
  const x = await fresh('app'); await press((g) => G.addNode(g, { type: 'code' }, { at: { x: 1, y: 1 } }), x); const at = files(x), p = await see(x), body = () => { const { out: _, ...b } = sent(p, (g) => G.addNode(g, { type: 'agent' }, { at: { x: 9, y: 9 } })); return b; };
  // the second file cannot be written: a folder stands where it goes
  const canvas = path.join(dir(x), 'draft', 'canvas.json'), real = fs.renameSync; let n = 0;
  fs.renameSync = ((a: string, b: string) => { if (b === canvas && (n += 1) === 1) throw new Error('disk full'); return real(a, b); }) as typeof fs.renameSync; try { assert.equal((await me.in(x).post('/api/studio/draft', body())).status, 409); } finally { fs.renameSync = real; }
  assert.equal(files(x), at); assert.equal((await see(x)).edits.past.length, 1); assert.ok(!fs.existsSync(path.join(dir(x), 'draft', '.saving.json')));
  // the database refuses the row: the files go back too
  app.context.db.exec("CREATE TEMP TRIGGER refuse BEFORE INSERT ON studio_edits BEGIN SELECT RAISE(ABORT, 'no'); END"); assert.equal((await me.in(x).post('/api/studio/draft', body())).status, 500); app.context.db.exec('DROP TRIGGER refuse'); assert.equal(files(x), at);
  // the app was stopped after the first file: put back when it is read again
  const flow = path.join(dir(x), 'draft', 'flow.json'), was = fs.readFileSync(flow, 'utf8'); fs.writeFileSync(path.join(dir(x), 'draft', '.saving.json'), JSON.stringify({ mark: 'never-kept', files: [{ file: 'draft/flow.json', was }] })); fs.writeFileSync(flow, JSON.stringify({ formatVersion: 1, steps: [] }));
  assert.equal((await see(x)).draft.steps.length, 1); assert.equal(files(x), at); assert.ok(!fs.existsSync(path.join(dir(x), 'draft', '.saving.json')));
  // what makes no sense writes nothing
  const bad = body(); for (const [why, b] of [['two of one id', { ...bad, draft: { ...bad.draft, steps: [bad.draft.steps[0], bad.draft.steps[0]] } }], ['a list for a row', { ...bad, draft: { steps: [[]], fields: [] } }], ['cases', { ...bad, draft: { ...bad.draft, cases: [] } }], ['a line to nowhere', { ...bad, canvas: { ...bad.canvas, lines: [{ from: 'x', to: 'y' }] } }]] as [string, any][]) assert.equal((await me.in(x).post('/api/studio/draft', b)).status, 400, why); assert.equal(files(x), at);
});

test('two people: each has their own list, and nobody’s Undo writes over the other', async () => {
  const x = await fresh(), one = (await press((g) => G.addNode(g, { type: 'agent' }), x)).out.node, them = await app.login('builder2'), b2 = ok(await them.get('/api/me')).id; assert.ok([403, 404].includes((await them.in(x).post('/api/studio/draft', {})).status)); assert.ok([403, 404].includes((await turn('undo', undefined, x, them)).status)); assert.ok([403, 404].includes((await them.in(x).post('/api/studio/about', {})).status));
  app.context.db.prepare("INSERT INTO project_members (project_id, user_id, role) VALUES (?, ?, 'user')").run(x, b2); assert.ok([403, 404].includes((await them.in(x).post('/api/studio/draft', {})).status), 'who only uses the project does not edit it');
  app.context.db.prepare("UPDATE project_members SET role = 'builder' WHERE project_id = ? AND user_id = ?").run(x, b2);
  await press((g) => G.editStep(g, one, { name: 'Theirs' }), x, them); const at = files(x), d = await no(turn('undo', undefined, x), 'undo_closed'); assert.match(d.error, /was changed by .+“edited Theirs”/); assert.equal(files(x), at);
  assert.deepEqual([(await see(x)).edits.past.length, (await see(x, them)).edits.past.length], [1, 1]); ok(await turn('undo', undefined, x, them)); ok(await turn('undo', undefined, x)); assert.equal((await see(x)).draft.steps.length, 0);
});

test('Apply stands in the same list: undone and done again with its proposal, and the thread says the same', async () => {
  const x = await fresh(), home = (f: string) => path.join(app.context.config.localDir, 'ai', 'claude', 'home', f); fs.writeFileSync(home('answer.json'), JSON.stringify(FIRST)); fs.writeFileSync(home('answer-change.json'), JSON.stringify(CHANGE));
  const last = async () => (await see(x)).thread.at(-1), apply = async (words: string) => { ok(await me.in(x).post('/api/architect/propose', { words })); const t = await last(); ok(await me.in(x).post('/api/architect/decide', { run: t.run, what: 'apply', print: t.base })); };
  const empty = files(x); await apply('Write short posts.'); const first = files(x); await apply('Refuse banned words.'); const second = files(x); assert.equal((await see(x)).edits.past.length, 2);
  ok(await turn('undo', undefined, x)); assert.equal(files(x), first); assert.equal((await last()).state, 'undone'); ok(await turn('redo', undefined, x)); assert.equal(files(x), second); assert.deepEqual([(await last()).state, (await last()).canUndo], ['applied', true]);
  ok(await me.in(x).post('/api/architect/decide', { run: (await last()).run, what: 'undo' })); let e = (await see(x)).edits; assert.deepEqual([e.past.length, e.future.length], [1, 1], 'the Undo of the thread is the same step'); ok(await turn('undo', undefined, x)); const p = await see(x); assert.equal(p.draft.steps.length, 0); assert.equal(p.thread.find((t: any) => t.type === 'proposal').state, 'undone'); assert.ok(empty.length < first.length);
  ok(await turn('redo', undefined, x)); assert.equal(files(x), first); assert.equal((await see(x)).thread.find((t: any) => t.type === 'proposal').state, 'applied');
  // a step moved after it: the proposal can still be taken back in the thread, and the place is one more thing in the list
  ok(await turn('redo', undefined, x)); await press((g) => G.move(g, [{ id: g.nodes[0].id, x: 1, y: 2 }]), x); ok(await me.in(x).post('/api/architect/decide', { run: (await last()).run, what: 'undo' })); e = (await see(x)).edits; assert.equal(e.past.length, 4); ok(await turn('undo', undefined, x)); ok(await turn('undo', undefined, x)); assert.equal((await see(x)).edits.past.length, 2);
});

test('the goal, the name and the description are kept with the same care; the owner gives the project away once', async () => {
  const x = await fresh(), about = (body: object, who = me) => who.in(x).post('/api/studio/about', { label: 'edited it', ...body }), p = await see(x), rest = () => { const { name: _, about: __, goal: ___, ...r } = JSON.parse(fs.readFileSync(path.join(dir(x), 'project.json'), 'utf8')); return r; }, was = rest();
  ok(await about({ base: p.words, goal: 'Every post is short.\n\nAnd true.' })); await no(about({ base: p.words, name: 'From an old page' }), 'words_stale'); let q = await see(x); assert.deepEqual([q.name, q.goal, q.print], ['By hand', 'Every post is short.\n\nAnd true.', p.print]);
  ok(await about({ base: q.words, name: 'Short posts', about: 'One line.' })); q = await see(x); assert.deepEqual([q.name, q.about, q.goal], ['Short posts', 'One line.', 'Every post is short.\n\nAnd true.']); assert.deepEqual(rest(), was, 'the rest of the file is as it was');
  for (const b of [{ name: '' }, { name: 'x'.repeat(61) }, { about: 'x'.repeat(161) }, { goal: ' ' }, { owner: 999 }]) assert.equal((await about({ base: q.words, ...b })).status, 400, JSON.stringify(b)); assert.equal((await about({ base: q.words, kind: 'app' })).status, 400);
  ok(await turn('undo', undefined, x)); assert.equal((await see(x)).name, 'By hand'); ok(await turn('redo', undefined, x)); assert.equal((await see(x)).name, 'Short posts');
  // a goal and a step in one list
  await press((g) => G.addNode(g, { type: 'agent' }), x); ok(await turn('undo', undefined, x)); ok(await turn('undo', undefined, x)); q = await see(x); assert.equal(q.about, '');
  const next = q.owners.find((o: any) => o.id !== q.owner); assert.ok(next); ok(await about({ base: q.words, owner: next.id })); q = await see(x); assert.deepEqual([q.owner, q.owners], [next.id, null]); assert.equal((await about({ base: q.words, owner: ok(await me.get('/api/me')).id })).status, 403);
});

test('the drawing has room for all that the canvas can say', () => {
  const steps = [{ id: 'a' }, { id: 'b' }], fields = [{ id: 'a', name: 'Same id' }], c = { branches: [{ id: 'q', name: 'Q', does: '', after: 'in-a', paths: [{ label: 'x', when: 'n ≠ 3', to: 'b', field: 'n', op: 'ne', value: '3' }] }], groups: [{ id: 'l', kind: 'loop', label: 'L', nodes: ['b'], limit: {}, stop: { label: 'stop', when: 'n > 3', field: 'n', op: 'gt', value: '3' } }, { id: 'p', kind: 'phase', label: 'P', nodes: ['a', 'l'] }], lines: [{ from: 'a', to: 'l', kind: 'data' }], loose: [], steps: { a: { skill: { kind: 'skill', id: 's', version: '2' }, checks: [{ id: '1', text: 'T', critical: false, rule: 'R' }] } }, hand: ['b'], places: { l: { x: 1.4, y: 2 }, gone: { x: 0, y: 0 } } };
  const kept = cleanCanvas(c, { steps, fields }, []); assert.deepEqual(kept.places, { l: { x: 1, y: 2 } }); assert.deepEqual(cleanCanvas(kept, { steps, fields }, []), kept); assert.equal((kept.groups[1] as any).nodes[1], 'l');
  for (const x of [{ hand: ['zz'] }, { places: { a: { x: 'left', y: 0 } } }, { lines: [{ from: 'a', to: 'b', kind: 'odd' }] }]) assert.throws(() => cleanCanvas(x, { steps, fields }, []));
});
test('a press that is sent again because no answer came is not done twice', async () => {
  const x = await fresh(), p = await see(x), { out: _, ...one } = sent(p, (g) => G.addNode(g, { type: 'agent' })), again = { ...one, mark: crypto.randomUUID() }, first = ok(await me.in(x).post('/api/studio/draft', again)), at = files(x);
  assert.deepEqual([ok(await me.in(x).post('/api/studio/draft', again)).seen, files(x), (await see(x)).edits.past.length], [first.seen, at, 1]);
  const back = { what: 'undo', mark: crypto.randomUUID() }; await press((g) => G.move(g, [{ id: g.nodes[0].id, x: 1, y: 1 }]), x); for (let i = 0; i < 2; i += 1) ok(await me.in(x).post('/api/studio/turn', back)); assert.equal((await see(x)).edits.past.length, 1);
  const goal = { base: p.words, goal: 'One goal of the project.', label: 'changed the goal', mark: crypto.randomUUID() }, w = ok(await me.in(x).post('/api/studio/about', goal)); assert.equal(ok(await me.in(x).post('/api/studio/about', goal)).words, w.words); assert.equal((await see(x)).edits.past.length, 2);
});

test('any order of presses: what the canvas shows is what the server gives back, and it stands still when nothing is pressed', () => {
  let seed = 7; const R = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff, pick = (a: any[]) => a[Math.floor(R() * a.length)];
  const all = ['input', 'agent', 'check', 'branch', 'loop', 'human', 'output'], done: Record<string, number> = {};
  for (let run = 0; run < 40; run += 1) {
    const isApp = run % 2 === 0, as = { app: isApp }, types = [...all, ...(isApp ? ['code'] : ['capability'])]; let kept: any = { draft: { steps: [], fields: [] }, canvas: cleanCanvas({}, { steps: [], fields: [] }, []) }, g = toGraph(kept.draft, kept.canvas, as); g.edges.forEach((e: any, i: number) => { e.id = `e${i + 1}`; });
    for (let k = 0; k < 40; k += 1) {
      const h = structuredClone(g), ids = h.nodes.map((n: any) => n.id), loops = h.groups.filter((x: any) => x.kind === 'loop').map((x: any) => x.id), any = [...ids, ...loops], line = () => pick(h.edges)?.id;
      const does: Record<string, () => any> = {
        add: () => G.addNode(h, { type: k === 2 ? 'loop' : pick(types) }, { at: { x: R() * 900, y: R() * 400 }, loop: R() < 0.3 ? pick(loops) ?? null : null }), insert: () => (h.edges.length ? G.insertOnEdge(h, line(), { type: pick(types) }) : { error: 1 }), connect: () => (any.length > 1 ? G.connect(h, pick(any), pick(any)) : { error: 1 }), join: () => (any.length > 1 ? G.connect(h, pick(any), pick(any)) : { error: 1 }),
        reconnect: () => (h.edges.length ? G.reconnect(h, line(), { to: pick(any) }) : { error: 1 }), disconnect: () => (h.edges.length ? G.disconnect(h, line()) : { error: 1 }), move: () => (any.length ? G.move(h, [{ id: pick(any), x: R() * 900, y: R() * 500 }]) : { error: 1 }), loop: () => (ids.length ? G.setLoop(h, pick(ids), R() < 0.4 ? null : pick(loops) ?? null) : { error: 1 }),
        remove: () => (any.length ? G.remove(h, [pick(any)], { join: R() < 0.5 }) : { error: 1 }), copy: () => (ids.length ? G.duplicate(h, [pick(ids)]) : { error: 1 }), tidy: () => G.tidy(h), write: () => (ids.length ? G.editStep(h, pick(ids), { name: `Step ${k} of ${run}`, purpose: pick(['', `Does ${k}.`]), retries: pick([null, 2]) }) : { error: 1 }),
      };
      const name = k < 5 ? 'add' : pick([...Object.keys(does), 'loop']), out = does[name](); if (!out || out.error || out.same) continue; done[name] = (done[name] ?? 0) + 1;
      const r = backOf(kept, g, h, as); assert.equal(r.lost, undefined, `${name}: ${r.lost}`); const canvas = cleanCanvas(r.canvas, r.draft, []), now = toGraph(r.draft, canvas, as);
      const shown = (x: any) => JSON.stringify([x.nodes.map((n: any) => [n.id, n.name, n.purpose, n.type, n.pos]), x.edges.map((e: any) => `${e.from}>${e.to}|${e.label ?? ''}`).sort(), x.groups.map((q: any) => [q.id, q.label, q.nodes])]); assert.equal(shown(now), shown(r.graph), name);
      now.edges.forEach((e: any, i: number) => { e.id = `e${i + 1}`; }); const still = backOf({ draft: r.draft, canvas }, now, structuredClone(now), as); assert.equal(JSON.stringify([still.lost, still.draft, still.canvas]), JSON.stringify([undefined, r.draft, canvas]), `${name}: still`); kept = { draft: r.draft, canvas }; g = now;
    }
  }
  for (const k of ['add', 'insert', 'connect', 'reconnect', 'disconnect', 'move', 'loop', 'remove', 'copy', 'tidy', 'write']) assert.ok(done[k] > 5, `${k}: ${done[k]}`);
});
