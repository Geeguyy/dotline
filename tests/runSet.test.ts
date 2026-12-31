// A run says which set of agents and which version answered (migration 082): the number of the set only when that set is what answered, the version of the Tool Builder as the set seats it, and who answered
// for the owner without a word of the company. No AI: the stand-in and agents of this test.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { companyOf } from '../server/access.ts';
import { inboxDir } from '../server/appAgents/inbox.ts';
import { quietTries } from '../server/appAgents/playground.ts';
import { ownerRun } from '../server/appAgents/trace.ts';
import { TEAM } from '../server/appAgents/whole.ts';
import { ROOT } from '../server/config.ts';
import { openDb } from '../server/db.ts';
import { settled, useAgents } from '../server/made/build.ts';
import { madeTools, RUNTIME } from './fakes/madeMachine.ts';
import { startTestApp, type Client } from './helpers.ts';

let app: Awaited<ReturnType<typeof startTestApp>>, owner: Client, maker: Client, mine: Client;
const ok = (r: { status: number; data: any }) => { assert.equal(r.status, 200, JSON.stringify(r.data).slice(0, 500)); return r.data; };
const draft = (agent: string, version: number) => owner.put('/api/owner/agents-draft', { agent, version }).then(ok), drop = () => owner.post('/api/owner/agents-draft/drop').then(ok);
const activate = async (agent: string, version: number): Promise<number> => { await draft(agent, version); const { draft: d } = ok(await owner.get('/api/owner/agents')); return ok(await owner.post('/api/owner/agents-draft/use', { seen: d.print, sure: true })).set.version; };
const back = (set: number) => owner.post(`/api/owner/agents-sets/${set}/use`).then(ok), run = (id: string) => owner.get(`/api/owner/agents-runs/${id}`).then(ok);
const draws = async (): Promise<string> => ok(await mine.post('/api/architect/draft', { brief: 'Headline checker: 1 to 60 characters PASS, else FAIL', simulated: true })).runId;
const tries = async (agent: string, more: object = {}) => { const { id } = ok(await owner.post('/api/owner/agents-playground', { agent, message: 'Headline checker: trim the input', way: 'stand-in', ...more })); await quietTries(); return run(ok(await owner.get(`/api/owner/agents-playground?agent=${agent}&try=${id}`)).shown.versions[0].turns[0].runId); };

before(async () => {
  app = await startTestApp({ latest: true, madeMode: 'stand-in', madeTools: madeTools() }); [owner, maker] = [await app.login('owner'), await app.login('builder2')];
  mine = maker.in(ok(await maker.post('/api/projects', { name: 'Made up', about: 'x', from: 'draft' })).id);
  fs.cpSync(path.join(ROOT, 'docs/agent-package/architect-2'), path.join(inboxDir(app.context), 'architect-2'), { recursive: true });
  const pack = ok(await owner.get('/api/owner/agents-inbox')).packs.find((p: any) => p.folder === 'architect-2'); ok(await owner.post('/api/owner/agents-inbox/architect-2', { seen: pack.print }));
  app.context.db.prepare("INSERT INTO app_agent_versions (agent, version, contract, model, effort, limits, orders, changed, evidence, made, source, taken_by, taken_at) SELECT 'tool-builder', 2, 1, 'claude-sonnet-5-6', 'high', '{}', '## part: system\nA made-up Builder.\n', 'x', 'null', 'hand', 'test', id, '2026-12-28T00:00:00Z' FROM users WHERE username = 'owner'").run();
});
after(async () => { useAgents(null); await quietTries(); await app.stop(); });

test('an engineer\'s run without helpers says the set in use; after a new set and the way back each run still says its own', async () => {
  const first = await draws(); assert.deepEqual([(await run(first)).set, (await run(first)).team], [1, null]);
  const b = await activate('architect', 2), onB = await draws(); await back(1); const again = await draws();
  assert.deepEqual([(await run(first)).set, (await run(onB)).set, (await run(onB)).version, (await run(again)).set, (await run(again)).version], [1, b, 2, 1, 1]);
  const listed = ok(await owner.get('/api/owner/agents-runs?agent=architect&days=30')).runs; assert.equal(listed.find((r: any) => r.id === onB).set, b); assert.equal('identity' in listed[0], false, 'who answered is for one run, not for the list');
});

test('the owner\'s try has the number only when the set in use would have answered the same', async () => {
  assert.equal((await tries('architect', { versions: [1] })).set, 1); assert.equal((await tries('architect', { versions: [2] })).set, null, 'a version chosen by hand'); assert.equal((await tries(TEAM)).set, 1);
  await draft('architect', 2); const t = await tries(TEAM); assert.deepEqual([t.set, t.version], [null, 2], 'a draft'); await drop(); assert.equal((await tries(TEAM)).set, 1);
});

test('Tool Builder says the version of the set, and both agents of the build are named', async () => {
  const set = await activate('tool-builder', 2), company = companyOf(app.context.db, mine.project)!;
  useAgents({ evidence: 'recorded', writeTool: async () => ({ code: '', tests: [] }), writeTests: async () => ({ tests: [] }) } as any);
  const row = ok(await mine.post('/api/made/propose', { requirement: 'x', spec: { form: 'touchstone.tool/1', id: 'shout', name: 'Shout', purpose: 'Capitals.', inputs: [{ id: 'text', name: 'Text', about: '', must: true, kind: 'text' }], outputs: [{ id: 'loud', name: 'Loud', about: '', kind: 'text' }], language: 'python', runtime: RUNTIME, programs: [], packages: [], limits: { seconds: 10, memoryMb: 256, outMb: 5 } } }));
  const { runId } = ok(await mine.post('/api/made/shout/build', { print: row.print })); await settled(company, 'shout');
  const r = await run(runId); assert.deepEqual([r.agent, r.version, r.set], ['tool-builder', 2, set]);
  assert.deepEqual([r.identity.agent, r.identity.version, r.identities.map((x: any) => [x.role, x.version])], ['tool-builder', 2, [['tool-evaluator', 1]]]); await back(1);
});

test('the owner reads who answered in a company\'s run, and no word of the company from any step', async () => {
  const SECRET = 'zanzibarquill', id = ok(await mine.post('/api/architect/draft', { brief: `Headline checker ${SECRET}`, simulated: true })).runId, { db } = app.context;
  const seen = await run(id); assert.deepEqual(Object.keys(seen.identity).sort(), ['agent', 'contract', 'effort', 'evidence', 'harness_digest', 'model', 'package_sha256', 'print', 'role', 'version']);
  assert.deepEqual([seen.identity.agent, seen.identity.version, seen.identity.evidence], ['architect', 1, 'simulated']); assert.match(seen.identity.harness_digest, /^[0-9a-f]{64}$/); assert.ok(seen.steps.every((s: any) => s.output === null && s.hidden === 'company'));
  const said = JSON.parse((db.prepare("SELECT output FROM agent_run_steps WHERE run_id = ? AND name = 'identity'").get(id) as any).output), write = (x: unknown) => db.prepare("UPDATE agent_run_steps SET output = ? WHERE run_id = ? AND name = 'identity'").run(typeof x === 'string' ? x : JSON.stringify(x), id);
  write({ ...said, note: SECRET, print: SECRET, model: `a ${SECRET}`, effort: SECRET, evidence: SECRET, role: { [SECRET]: 1 } });
  db.prepare("UPDATE agent_run_steps SET name = ?, output = ?, error = ? WHERE run_id = ? AND name <> 'identity'").run(SECRET, SECRET, SECRET, id);
  const again = await run(id); assert.ok(!JSON.stringify(again).includes(SECRET)); assert.deepEqual([again.identity.print, again.identity.model, again.identity.effort, again.identity.role, again.identity.version], [null, null, null, null, 1]);
  for (const bad of ['not json', '[]', 'null', '"x"', { ...said, agent: SECRET }]) { write(bad); assert.equal((await run(id)).identity, null); }
});

test('data from before 082 opens, and its runs say that no set was kept', () => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'run-set-')), 'old.db'), old = openDb(file);
  old.exec("ALTER TABLE agent_runs DROP COLUMN set_version; DELETE FROM schema_version WHERE id = '082'; INSERT INTO agent_runs (id, place, at, agent, version, team, evidence, state) VALUES ('R-OLD', 'playground', '2026-12-01T00:00:00Z', 'architect', 1, 3, 'simulated', 'done')"); old.close();
  const db = openDb(file), r = ownerRun(db, 'R-OLD'); assert.deepEqual([r.set, r.team, r.identity, r.identities], [null, 3, null, []]); db.close(); fs.rmSync(path.dirname(file), { recursive: true });
});
