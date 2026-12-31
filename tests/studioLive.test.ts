// Engineering at /studio/ on the real server, with the pretend program of tests/fakes/claude.mjs in place of the AI: one operator with two roles, New Workflow → proposal → Apply → canvas, what refuses and changes nothing, and what the request of Build Workflow holds. No AI is asked.
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { makeOperator } from '../server/operator.ts';
import { toGraph } from '../studio/live/map.js';
import { BROKEN, CHANGE, FIRST } from './fakes/workflowAnswers.ts';
import { startTestApp, type Client } from './helpers.ts';

const FAKES = path.join(import.meta.dirname, 'fakes'), NAME = 'test.operator', PASS = crypto.randomBytes(12).toString('hex'), WORDS = 'Turn a product note into a short post. Check its length, then let a person approve it.';
let app: Awaited<ReturnType<typeof startTestApp>>, me: Client;
const ok = (r: { status: number; data: any }) => { assert.equal(r.status, 200, JSON.stringify(r.data).slice(0, 400)); return r.data; };
const no = async (p: Promise<{ status: number; data: any }>, code: string, status = 409) => { const r = await p; assert.deepEqual([r.status, r.data.code], [status, code], JSON.stringify(r.data).slice(0, 300)); assert.ok(r.data.error.length > 10); return r.data; };
const home = (name: string) => path.join(app.context.config.localDir, 'ai', 'claude', 'home', name), says = (first: object, change: object = CHANGE) => { fs.writeFileSync(home('answer.json'), JSON.stringify(first)); fs.writeFileSync(home('answer-change.json'), JSON.stringify(change)); fs.writeFileSync(home('answer-ask.json'), JSON.stringify({ answer: 'It counts the characters of the post.', ops: [{ op: 'remove-step', id: 's1' }] })); };
const as = async (role: string, who = me) => ok(await who.post('/api/session/role', { role }));
const world = async (who = me) => ok(await who.get('/api/studio/world')), project = async (id: string, who = me) => (await world(who)).projects.find((p: any) => p.id === id);
const fresh = async (who = me): Promise<string> => ok(await who.post('/api/projects', { name: 'Product post', about: WORDS, from: 'draft' })).id;
/** every byte of the project's own files and the number of kept runs and calls: what a refusal must not move */
const folder = (id: string) => app.context.projects().find((p) => p.id === id)!.dir;
const mark = (id: string) => { const all = (fs.readdirSync(folder(id), { recursive: true }) as string[]).map((f) => path.join(folder(id), f)).filter((f) => fs.statSync(f).isFile()).sort(); assert.ok(all.length); return crypto.createHash('sha256').update(all.map((f) => `${f}\n${fs.readFileSync(f, 'utf8')}`).join('\n')).digest('hex'); };
const runs = () => (app.context.db.prepare('SELECT COUNT(*) AS n FROM agent_runs').get() as { n: number }).n;
const asked = (): { args: string[]; said: string }[] => (fs.existsSync(home('asked.jsonl')) ? fs.readFileSync(home('asked.jsonl'), 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)) : []);
const still = async (id: string, press: () => Promise<unknown>) => { const was = [mark(id), runs(), asked().length]; await press(); assert.deepEqual([mark(id), runs(), asked().length], was, 'nothing changed, nothing was asked'); };
const AI = '/api/owner/ai-connection';
/** an active set whose Architect names this model */
function put(v: number, model: string) {
  const db = app.context.db, by = (db.prepare("SELECT id FROM users WHERE role = 'owner'").get() as any).id, t = new Date().toISOString();
  db.prepare("INSERT INTO app_agent_versions (agent, version, contract, model, effort, limits, orders, changed, evidence, made, source, taken_by, taken_at) SELECT 'architect', ?, 1, ?, 'medium', '{}', ?, '', 'null', 'hand', '', ?, ?").run(v, model, '## part: main\nx\n', by, t);
  db.prepare('INSERT INTO app_agent_sets (version, what, made_by, made_at) VALUES (?, ?, ?, ?)').run(v, JSON.stringify({ agents: { architect: { version: v } } }), by, t); db.prepare("INSERT INTO app_agent_set_uses (version, back, moved, by_user, at) VALUES (?, 0, '[]', ?, ?)").run(v, by, t);
}
async function signIn(provider = 'claude') {
  await as('owner'); ok(await me.post(`${AI}/connect`, { provider })); fs.writeFileSync(path.join(app.context.config.localDir, 'ai', provider, 'config', 'finish'), 'ok');
  for (let i = 0; i < 100; i += 1) { if (ok(await me.get(AI)).providers.find((p: any) => p.id === provider).state === 'connected') break; await new Promise((r) => { setTimeout(r, 40); }); }
  await as('engineer');
}
before(async () => {
  app = await startTestApp({ latest: true, claudeBin: path.join(FAKES, 'claude.mjs'), codexBin: path.join(FAKES, 'codex.mjs'), claudeTokenFile: null, codexHome: null, aiOperator: 'test', realCallShare: 12, pretendAi: true });
  makeOperator(app.context.db, { username: NAME, password: PASS, owner: 'owner', engineer: 'builder' });
  me = app.anonymous(); const d = ok(await me.post('/api/login', { username: NAME, password: PASS })); assert.deepEqual([d.role, d.operator], ['owner', true]);
});
after(() => app.stop());

test('one operator: one session is one of two accounts, a press moves it, and the server asks every request as that account', async () => {
  assert.equal((await me.get('/api/owner/agents')).status, 200); assert.equal((await me.get('/api/studio/world')).status, 404);
  const cookie = me.cookie, d = await as('engineer'); assert.deepEqual([d.role, d.operator, me.cookie], ['builder', true, cookie], 'the same session');
  assert.equal((await me.get('/api/owner/agents')).status, 403); assert.equal((await world()).me.operator, true);
  for (const role of ['admin', '', null]) assert.equal((await me.post('/api/session/role', { role })).status, 400);
  // an account of its own has one role, also the two behind the identity
  for (const who of ['owner', 'builder', 'admin'] as const) { const c = await app.login(who); assert.equal((await c.post('/api/session/role', { role: 'owner' })).status, 403); assert.equal(ok(await c.get('/api/me')).operator, undefined); }
  assert.equal((await app.anonymous().post('/api/login', { username: NAME, password: 'not this one' })).status, 401);
  assert.throws(() => makeOperator(app.context.db, { username: 'second', password: PASS, owner: 'owner', engineer: 'builder' }), /already/);
  const other = app.anonymous(); ok(await other.post('/api/login', { username: NAME, password: PASS })); const kept = other.cookie; ok(await other.post('/api/logout')); other.cookie = kept; assert.equal((await other.get('/api/me')).status, 401);
});
test('/studio/ is served by the app, with its own modules and none of the made-up data', async () => {
  const at = (p: string) => fetch(`${me.url}/studio/${p}`, { headers: { cookie: me.cookie } }), seen = new Set<string>();
  assert.match(await (await at('')).text(), /Engineering/); assert.doesNotMatch(await (await at('')).text(), /preview|sample/i);
  async function follow(p: string): Promise<void> {
    if (seen.has(p)) return; seen.add(p); const r = await at(p); assert.equal(r.status, 200, p); assert.match(r.headers.get('content-type') ?? '', /javascript/); assert.match(r.headers.get('content-security-policy') ?? '', /default-src 'self'/);
    const text = await r.text(); for (const m of text.matchAll(/(?:from|import)\s*\(?\s*['"](\.[^'"]+)['"]/g)) await follow(path.posix.join(path.posix.dirname(p), m[1]));
  }
  await follow('app.js'); assert.ok(seen.has('store.js') && seen.size > 20);
  for (const p of ['fixtures/agents.js', 'fixtures/samples.js', 'testing/fixtures.js', 'server.mjs', 'live/test/map.test.mjs', '../server/app.ts', '%2e%2e/package.json', 'live/at/store.js']) { const r = await at(p), t = await r.text(); assert.ok(r.status === 404 || (r.status === 200 && /nothing made up/i.test(t)), `${p} ${r.status}`); }
});
test('disconnected: the press refuses with its sentence; nothing is asked and no run is made, and the words stay in the thread', async () => {
  await as('engineer'); const id = await fresh(), was = [runs(), asked().length], d = await no(me.in(id).post('/api/architect/propose', { words: WORDS }), 'provider_not_connected'); assert.match(d.error, /connected/i); assert.deepEqual([runs(), asked().length], was); const x = await project(id); assert.deepEqual([x.thread.map((m: any) => m.type), x.draft.steps], [['words', 'failed'], []]);
  assert.equal(ok(await me.get('/api/ai/runtime')).positions.find((p: any) => p.position === 'architect').code, 'provider_not_connected');
});
let id = '';
test('New Workflow → a proposal of several steps → Apply → the graph of the canvas; a change, declined and applied; taken back once', async () => {
  await signIn(); says(FIRST); id = await fresh(); const p = me.in(id);
  assert.deepEqual(ok(await p.post('/api/architect/propose', { words: WORDS })).result, 'draft');
  let x = await project(id); assert.equal(x.draft.steps.length, 0, 'a proposal changes nothing'); let item = x.thread.at(-1); assert.deepEqual([item.type, item.state, item.stale, item.wrong, item.after.steps.length], ['proposal', 'open', false, [], 3]); assert.equal(x.thread[0].text, WORDS);
  ok(await p.post('/api/architect/decide', { run: item.run, what: 'apply', print: item.base }));
  x = await project(id); assert.deepEqual(x.draft.steps.map((s: any) => s.name), FIRST.steps.map((s) => s.name)); assert.equal(x.name, 'Product post'); assert.equal(x.thread.at(-1).state, 'applied'); { const m = x.thread.at(-1); assert.equal(m.revision, x.print, 'the revision an Apply made is kept'); assert.deepEqual([m.source.evidence, m.source.provider, typeof m.source.version, m.source.model === m.model], ['simulated', 'Claude Code', 'number', true]); }
  const auto = ok(await me.post('/api/projects', { name: 'Turn a product note into', about: '', from: 'draft' })).id; ok(await me.in(auto).post('/api/architect/propose', { words: WORDS })); const first = (await project(auto)).thread.at(-1); ok(await me.in(auto).post('/api/architect/decide', { run: first.run, what: 'apply', print: first.base })); assert.equal((await project(auto)).name, FIRST.name, 'a name that was only the first words takes the proposal’s');
  const g = toGraph(x.draft); assert.deepEqual(g.nodes.map((n: any) => n.type), ['input', 'input', 'agent', 'check', 'human', 'output']); assert.ok(g.edges.length >= 5);
  await no(p.post('/api/architect/decide', { run: item.run, what: 'apply', print: item.base }), 'proposal_closed'); await no(p.post('/api/architect/decide', { run: 'nothing', what: 'apply', print: '' }), 'proposal_gone', 404);
  // a change: declined, asked again, applied
  const change = async () => { ok(await p.post('/api/architect/propose', { words: 'Also refuse banned words.' })); return (await project(id)).thread.at(-1); };
  item = await change(); assert.deepEqual([item.before.steps.length, item.after.steps.length], [3, 4]); const was = JSON.stringify((await project(id)).draft); ok(await p.post('/api/architect/decide', { run: item.run, what: 'decline' })); assert.equal(JSON.stringify((await project(id)).draft), was);
  item = await change(); ok(await p.post('/api/architect/decide', { run: item.run, what: 'apply', print: item.base })); x = await project(id); assert.deepEqual(x.draft.steps.map((s: any) => s.name)[2], 'Check banned words'); assert.equal(x.thread.at(-1).canUndo, true);
  // an old one is stale, and says so
  await still(id, () => no(p.post('/api/architect/decide', { run: item.run, what: 'apply', print: item.base }), 'proposal_closed'));
  ok(await p.post('/api/architect/decide', { run: item.run, what: 'undo' })); assert.equal((await project(id)).draft.steps.length, 3); await no(p.post('/api/architect/decide', { run: item.run, what: 'undo' }), 'undo_closed');
});
test('Build Workflow asks with the build agent only: no skill and no tool of the Tool Builder in the whole request', async () => {
  const all = asked(); assert.equal(all.length, 8, 'four proposals, each with one round of the fill: the pretend program has nothing to add'); const out = process.env.STUDIO_LIVE_EVIDENCE; if (out) fs.writeFileSync(out, `${all.map((a) => JSON.stringify(a)).join('\n')}\n`);
  for (const a of all) { const whole = JSON.stringify(a); assert.ok(whole.includes('product note') || whole.includes('banned')); assert.doesNotMatch(whole, /tool.?builder|tool.?evaluator|build-tool|mcp-server/i); assert.ok(a.args.includes('--tools') || a.args.some((x) => x.startsWith('--allowed') || x.startsWith('--disallowed')), 'the program is told its tools'); }
  const w = await world(); assert.doesNotMatch(JSON.stringify(w), /tool.?builder|tool.?evaluator/i);
});
test('Ask: about a node and about the whole, answered in words, in the one thread; no byte of the project moves, and an answer can carry no change', async () => {
  const p = me.in(id), was = mark(id), x = await project(id), node = toGraph(x.draft).nodes.find((n: any) => n.type === 'check');
  const r = ok(await p.post('/api/architect/ask', { words: 'What does this step check?', about: node.id })); assert.equal(r.result, 'answer'); assert.deepEqual(Object.keys(r).sort(), ['result', 'run']);
  ok(await p.post('/api/architect/ask', { words: 'Who approves?' })); assert.equal(mark(id), was, 'nothing of the project was written');
  const after = await project(id), [q, a, q2] = after.thread.slice(-4); assert.deepEqual([q.who, q.about, a.who, a.text, q2.about], ['person', { id: node.id, name: node.name }, 'agent', 'It counts the characters of the post.', null]); assert.deepEqual([after.print, after.draft], [x.print, x.draft]); assert.deepEqual(after.thread.slice(0, -4), x.thread);
  const said = asked().slice(-2).map((y) => y.said); assert.ok(said[0].includes(node.name) && said[0].includes('What does this step check?')); assert.ok(said[1].includes('What does this step check?'), 'what was asked before goes along');
  for (const words of said) assert.doesNotMatch(words, /tool.?builder|tool.?evaluator/i);
  const steps = app.context.db.prepare('SELECT name, model, evidence, state FROM agent_run_steps WHERE run_id = ? ORDER BY seq').all(r.run) as any[]; assert.deepEqual(steps.map((s) => [s.name, s.state]), [['identity', 'done'], ['ask', 'done']]);
  // a pretend program is never written down as a real AI
  assert.equal(steps[1].evidence, 'simulated'); assert.deepEqual(app.context.db.prepare("SELECT DISTINCT evidence, usd_from FROM agent_runs").all().map((x: any) => [x.evidence, x.usd_from]), [['simulated', 'none']]);
  await still(id, () => no(p.post('/api/architect/ask', { words: 'x', about: 'nobody' }), 'step_gone')); await still(id, () => no(p.post('/api/architect/ask', { words: ' ' }), 'no_words', 400)); await still(id, () => no(p.post('/api/architect/ask', { words: 'x', ops: [] }), 'choice_not_allowed', 400));
  const bare = await fresh(); await still(bare, () => no(me.in(bare).post('/api/architect/ask', { words: 'x' }), 'empty_draft'));
  // the next proposal is asked as before: a question is not a wish
  ok(await p.post('/api/architect/propose', { words: 'Also refuse banned words.' })); assert.ok(!asked().at(-1)!.said.includes('Who approves?')); const last = (await project(id)).thread.at(-1); assert.equal(last.type, 'proposal'); ok(await p.post('/api/architect/decide', { run: last.run, what: 'decline' }));
});
test('a proposal that is stale, or does not hold together, is not applied', async () => {
  app.context.config.realCallShare = 30; const p = me.in(id);
  ok(await p.post('/api/architect/propose', { words: 'Refuse banned words.' })); const old = (await project(id)).thread.at(-1);
  // somebody else changes the draft in between
  const flow = path.join(folder(id), 'draft', 'flow.json'), was = fs.readFileSync(flow, 'utf8'); fs.writeFileSync(flow, was.replace('Write the post', 'Write one post'));
  const now = (await project(id)).thread.at(-1); assert.deepEqual([now.state, now.stale], ['open', true]);
  await still(id, async () => { for (const print of [old.base, (await project(id)).print]) { const d = await no(p.post('/api/architect/decide', { run: old.run, what: 'apply', print }), 'proposal_stale'); assert.equal(d.stale, true); } });
  says(BROKEN); const other = await fresh(), q = me.in(other); ok(await q.post('/api/architect/propose', { words: WORDS })); const bad = (await project(other)).thread.at(-1); assert.ok(bad.wrong.length);
  await still(other, async () => { const d = await no(q.post('/api/architect/decide', { run: bad.run, what: 'apply', print: bad.base }), 'proposal_invalid'); assert.ok(d.wrong.length); }); says(FIRST);
});
test('another engineer, another company, the owner: refused, and nothing changed', async () => {
  const w = await app.login('builder2'), theirs = await fresh(w); await still(theirs, () => no(w.in(theirs).post('/api/architect/propose', { words: WORDS }), 'not_operator', 403)); await still(theirs, () => no(w.in(theirs).post('/api/architect/ask', { words: WORDS }), 'not_operator', 403));
  const c = await app.login('clinic-builder'); assert.ok(!(await world(c)).projects.some((p: any) => p.id === id)); await still(id, async () => { const r = await c.in(id).post('/api/architect/propose', { words: WORDS }); assert.ok([403, 404].includes(r.status), String(r.status)); assert.ok(r.data.error); });
  const own = await fresh(c); await still(own, () => no(c.in(own).post('/api/architect/propose', { words: WORDS }), 'not_operator', 403));
  await as('owner'); await still(id, async () => { const r = await me.in(id).post('/api/architect/propose', { words: WORDS }); assert.ok([403, 404].includes(r.status)); }); await as('engineer');
});
test('a model the sign-in does not offer, and no calls left: refused, and nothing changed', async () => {
  const p = me.in(id); app.context.config.realCallShare = asked().length;
  await still(id, () => no(p.post('/api/architect/propose', { words: 'x' }), 'calls_used')); app.context.config.realCallShare = 40;
  await signIn('codex'); put(7, 'model-of-nobody'); await still(id, () => no(p.post('/api/architect/propose', { words: 'x' }), 'model_not_offered'));
});
