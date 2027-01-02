// The numbers of Overview come from rows: what the agents used (agent_runs, pretend apart), and every test round and run of the project. What is not known is null, never 0.
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { after, before, test } from 'node:test';
import { makeOperator } from '../server/operator.ts';
import { startTestApp, type Client } from './helpers.ts';

const PASS = crypto.randomBytes(12).toString('hex');
let app: Awaited<ReturnType<typeof startTestApp>>, me: Client, uid = 0;
const ok = (r: { status: number; data: any }) => { assert.equal(r.status, 200, JSON.stringify(r.data).slice(0, 400)); return r.data; };
const see = async (id: string) => ok(await me.get('/api/studio/world')).projects.find((p: any) => p.id === id);
const fresh = async (name: string) => ok(await me.post('/api/projects', { name, about: '', from: 'draft' })).id as string;
const put = (sql: string, ...v: any[]) => app.context.db.prepare(sql).run(...v);
/** one run of the agent, with one step for each question it asked: [tokens in, tokens out] */
const call = (project: string, evidence: string, asked: [number, number][], state = 'done') => { const id = crypto.randomUUID(); put("INSERT INTO agent_runs (id, place, project_id, at, agent, version, evidence, state, tokens_in, tokens_out) VALUES (?, 'studio', ?, '2026-12-29T10:00:00.000Z', 'architect', 1, ?, ?, ?, ?)", id, project, evidence, state, asked.reduce((n, [i]) => n + i, 0), asked.reduce((n, [, o]) => n + o, 0));
  asked.forEach(([i, o], n) => put("INSERT INTO agent_run_steps (run_id, seq, kind, name, evidence, state, at, tokens_in, tokens_out) VALUES (?, ?, 'agent', 'Draft', ?, ?, '2026-12-29T10:00:00.000Z', ?, ?)", id, n + 1, evidence, state, i, o)); };
const round = (project: string, id: string, at: string, rights: boolean[], ms = 1200, mode = 'code') => put("INSERT INTO eval_runs (id, workflow, version, fingerprint, llm_mode, passed, results, run_by, run_at, ms, project) VALUES (?, 'w', 'draft', 'x', ?, ?, ?, ?, ?, ?, ?)", id, mode, rights.every(Boolean) ? 1 : 0, JSON.stringify(rights.map((right, k) => ({ id: `C${k}`, right }))), uid, at, ms, project);

before(async () => {
  app = await startTestApp({ latest: true }); makeOperator(app.context.db, { username: 'test.operator', password: PASS, owner: 'owner', engineer: 'builder' });
  me = app.anonymous(); ok(await me.post('/api/login', { username: 'test.operator', password: PASS })); if (ok(await me.get('/api/me')).role !== 'builder') ok(await me.post('/api/session/role', { role: 'engineer' })); uid = ok(await me.get('/api/me')).id;
});
after(() => app.stop());

test('a project where nothing ran has no round and no call, and says nothing that looks like a result', async () => {
  const p = await see(await fresh('Quiet')); assert.deepEqual(p.ran, { rows: [], of: 0 }); assert.deepEqual(p.use, { real: { calls: 0, tokens: 0 }, simulated: { calls: 0, tokens: 0 } });
});
test('AI use is every question that was asked in this project, the same number as on Runs; pretend answers stand apart, a recorded one was no call, and tokens nobody counted are not 0', async () => {
  const id = await fresh('Used'), other = await fresh('Other'); call(id, 'live', [[90, 15], [10, 5]]); call(id, 'live', [[1, 2]]); call(id, 'simulated', [[200, 30]]); call(id, 'recorded', [[5, 5]]); call(other, 'live', [[9, 9]]); call(other, 'simulated', [[0, 0]], 'failed');
  const p = await see(id); assert.deepEqual(p.use, { real: { calls: 3, tokens: 123 }, simulated: { calls: 1, tokens: 230 } }); assert.deepEqual([p.spent.total.calls, p.spent.simulated.calls], [3, 1]); assert.deepEqual((await see(other)).use, { real: { calls: 1, tokens: 18 }, simulated: { calls: 1, tokens: null } });
});
test('every round and every run of this project is one row, oldest first, with how long it took and whether it passed; one still going is not there', async () => {
  const id = await fresh('Ran'), other = await fresh('Else'); round(id, 'E-2', '2026-12-29T11:00:00.000Z', [true, false, true], 900); round(id, 'E-1', '2026-12-29T10:00:00.000Z', [true], 50, 'recorded'); round(other, 'E-9', '2026-12-29T10:00:00.000Z', [true]);
  put("INSERT INTO jobs (id, project, message, state, created_by, created_at, updated_at) VALUES ('J-1', ?, 'words of a customer', 'approved', ?, 'x', 'x')", id, uid);
  const run = (rid: string, state: string, passed: number | null, end: string | null) => put("INSERT INTO runs (id, job_id, round, workflow, version, notes_used, llm_mode, state, passed, started_at, ended_at) VALUES (?, 'J-1', 1, 'w', 'v2', '[]', 'live', ?, ?, '2026-12-29T12:00:00.000Z', ?)", rid, state, passed, end);
  run('R-1', 'done', 1, '2026-12-29T12:00:02.500Z'); run('R-2', 'failed', null, '2026-12-29T12:00:01.000Z'); run('R-3', 'running', null, null);
  const p = await see(id); assert.equal(p.ran.of, 4); assert.doesNotMatch(JSON.stringify(p.ran), /customer/);
  assert.deepEqual(p.ran.rows.map((r: any) => [r.id, r.kind, r.ms, r.ok, r.passed, r.of, r.version, r.by]), [['E-1', 'test', 50, false, 1, 1, 'draft', 'recorded'], ['E-2', 'test', 900, false, 2, 3, 'draft', 'code'], ['R-1', 'run', 2500, true, null, null, 'v2', 'ai'], ['R-2', 'run', 1000, false, null, null, 'v2', 'ai']]);
});
