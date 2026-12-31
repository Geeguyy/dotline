// Where the agent of Engineering comes from, as the server says it: an install without an Active Set, with one, and rolled back; and what lets a step name a tool. No AI is asked: the program is the pretend one of tests/fakes.
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { makeOperator } from '../server/operator.ts';
import { ranAs, standingOf, toolStanding } from '../server/studio/standing.ts';
import { FIRST } from './fakes/workflowAnswers.ts';
import { startTestApp, type Client } from './helpers.ts';

const FAKES = path.join(import.meta.dirname, 'fakes'), PASS = crypto.randomBytes(12).toString('hex'), AI = '/api/owner/ai-connection';
let app: Awaited<ReturnType<typeof startTestApp>>, me: Client;
const ok = (r: { status: number; data: any }) => { assert.equal(r.status, 200, JSON.stringify(r.data).slice(0, 400)); return r.data; };
const as = async (role: string) => ok(await me.post('/api/session/role', { role })), world = async () => ok(await me.get('/api/studio/world')), stands = async () => (await world()).agents.architect;
const owner = () => app.context.db.prepare("SELECT id, display_name AS name FROM users WHERE role = 'owner'").get() as { id: number; name: string };
function put(v: number) {
  const { db } = app.context, by = owner().id, t = `2026-0${v}-01T00:00:00.000Z`;
  db.prepare("INSERT INTO app_agent_versions (agent, version, contract, model, effort, limits, orders, changed, evidence, made, source, taken_by, taken_at) SELECT 'architect', ?, 1, 'claude-sonnet-5-6', 'medium', '{}', ?, '', 'null', 'hand', '', ?, ?").run(v, '## part: main\nx\n', by, t);
  db.prepare('INSERT INTO app_agent_sets (version, what, made_by, made_at) VALUES (?, ?, ?, ?)').run(v, JSON.stringify({ agents: { architect: { version: v } } }), by, t); db.prepare("INSERT INTO app_agent_set_uses (version, back, moved, by_user, at) VALUES (?, 0, '[]', ?, ?)").run(v, by, t); return t;
}
const back = async (v: number) => { await as('owner'); ok(await me.post(`/api/owner/agents-sets/${v}/use`, {})); await as('engineer'); };
before(async () => {
  app = await startTestApp({ latest: true, claudeBin: path.join(FAKES, 'claude.mjs'), codexBin: path.join(FAKES, 'codex.mjs'), claudeTokenFile: null, codexHome: null, aiOperator: 'test', realCallShare: 12, pretendAi: true });
  makeOperator(app.context.db, { username: 'test.operator', password: PASS, owner: 'owner', engineer: 'builder' }); me = app.anonymous(); ok(await me.post('/api/login', { username: 'test.operator', password: PASS })); await as('engineer');
});
after(() => app.stop());

test('an install without a set says so: no set, nobody, no day, and the agent that comes with the code', async () => {
  assert.deepEqual(await stands(), { agent: 'architect', version: 1, builtIn: true, set: null, since: null, by: null, back: false, empty: false, stopped: false });
});
test('with a set in use: its number, the version, since when and who; a run keeps the set it ran in', async () => {
  const t = put(2); assert.deepEqual(await stands(), { agent: 'architect', version: 2, builtIn: false, set: 2, since: t, by: owner().name, back: false, empty: false, stopped: false });
  await as('owner'); ok(await me.post(`${AI}/connect`, { provider: 'claude' })); fs.writeFileSync(path.join(app.context.config.localDir, 'ai', 'claude', 'config', 'finish'), 'ok');
  for (let i = 0; i < 100 && ok(await me.get(AI)).providers.find((p: any) => p.id === 'claude').state !== 'connected'; i += 1) await new Promise((r) => { setTimeout(r, 40); });
  await as('engineer'); fs.writeFileSync(path.join(app.context.config.localDir, 'ai', 'claude', 'home', 'answer.json'), JSON.stringify(FIRST));
  const id = ok(await me.post('/api/projects', { name: 'Product post', about: 'A post.', from: 'draft' })).id; ok(await me.in(id).post('/api/architect/propose', { words: 'Turn a product note into a short post.' }));
  const source = async () => (await world()).projects.find((p: any) => p.id === id).thread.at(-1).source, was = await source(); assert.deepEqual([was.agent, was.version, was.set, was.kept, was.builtIn], ['architect', 2, 2, true, false]);
  await back(1); assert.deepEqual(await source(), was, 'what answered then does not change with the set of today');
});
test('rolled back: to an earlier set it is that set, brought back; to what comes with the code there is no Active Set', async () => {
  let x = await stands(); assert.deepEqual([x.set, x.version, x.builtIn, x.back, x.by], [null, 1, true, true, owner().name]); assert.ok(x.since);
  put(3); assert.equal((await stands()).set, 3); await back(2); x = await stands(); assert.deepEqual([x.set, x.version, x.back, x.by], [2, 2, true, owner().name]); assert.ok(x.since > '2026-03-01');
  const { db } = app.context; assert.deepEqual(ranAs(db, { agent: 'architect', version: 1, set: 1 }), { builtIn: true, kept: false }); assert.equal(ranAs(db, { agent: 'architect', version: 1, set: null }).kept, null);
});
test('a position left empty and a stopped version are said, not hidden behind the set', async () => {
  const { db } = app.context, by = owner().id;
  db.prepare("INSERT INTO app_agent_stops (agent, version, stopped, why, by_user, at) VALUES ('architect', 2, 1, 'x', ?, 'now')").run(by); assert.equal(standingOf(db, 'architect').stopped, true);
  db.prepare("INSERT INTO app_agent_sets (version, what, made_by, made_at) VALUES (4, ?, ?, 'now')").run(JSON.stringify({ agents: { architect: { version: 3, off: true } } }), by); db.prepare("INSERT INTO app_agent_set_uses (version, back, moved, by_user, at) VALUES (4, 0, '[]', ?, 'now')").run(by); assert.equal(standingOf(db, 'architect').empty, true);
});
test('a tool: nobody approved what comes with the code; a made one and a script name the person and the day, and only while the record stands', async () => {
  const id = ok(await me.post('/api/projects', { name: 'Tools', about: 'A', from: 'draft' })).id, project = app.context.projects().find((p) => p.id === id)!, context = { ...app.context, project } as any, { db } = app.context, by = owner();
  const tools = (await world()).projects.find((p: any) => p.id === id).tools; assert.ok(tools.length); assert.ok(tools.every((t: any) => t.standing.kind === 'code'));
  const is = (tid: string, sort: string) => toolStanding(context, { id: tid, name: 'x', in: [], words: '', builtIn: false, sort } as any), company = (db.prepare('SELECT company_id AS c FROM projects WHERE id = ?').get(id) as { c: string }).c;
  assert.deepEqual(is('made:cut@1', 'made'), { kind: 'unknown' }); assert.deepEqual(is('script:frames', 'script'), { kind: 'unknown' }); assert.deepEqual(is('system:crm', 'system'), { kind: 'system' });
  db.prepare("INSERT INTO made_tools (company_id, id, project_id, created_at) VALUES (?, 'cut', ?, 'now')").run(company, id); db.prepare("INSERT INTO made_versions (company_id, tool, version, print, spec, tests, state, at, registered_at, registered_by) VALUES (?, 'cut', 1, 'p', '{}', '[]', 'registered', 'now', '2026-02-01', ?)").run(company, by.id);
  db.prepare("INSERT INTO local_approvals (project, entry, sha256, runner, approved_by, approved_at) VALUES (?, 'frames', 'x', 'node', ?, '2026-02-02')").run(id, by.id);
  assert.deepEqual({ ...is('made:cut@1', 'made') }, { kind: 'registered', by: by.name, at: '2026-02-01' }); assert.deepEqual({ ...is('script:frames', 'script') }, { kind: 'allowed', by: by.name, at: '2026-02-02' });
  db.prepare("UPDATE local_approvals SET ended_at = 'now'").run(); assert.deepEqual(is('script:frames', 'script'), { kind: 'unknown' });
});
