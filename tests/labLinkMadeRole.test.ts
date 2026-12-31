// Tool Builder and Tool Evaluator are asked by role (server/made/agents.ts): the agent the set in use seats there, also one trained in Lab under its own id. No AI: the stand-in answers.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { writeTests, writeTool } from '../server/made/agents.ts';
import type { TraceLike } from '../server/made/spec.ts';
import { projectOf, startTestApp } from './helpers.ts';

let app: Awaited<ReturnType<typeof startTestApp>>, by = 0;
before(async () => { app = await startTestApp({ latest: true, madeMode: 'stand-in' }); by = (app.context.db.prepare("SELECT id FROM users WHERE username = 'owner'").get() as { id: number }).id; });
after(async () => { await app.stop(); });
const CASES = JSON.parse(fs.readFileSync(path.join(import.meta.dirname, '..', 'agents', 'tool-builder', 'cases.json'), 'utf8')).cases;
const traced = (): TraceLike & { rows: Record<string, any>[] } => { const rows: Record<string, any>[] = []; return { rows, add: (s) => { rows.push({ ...s }); return rows.length - 1; }, end: (seq, patch) => { Object.assign(rows[seq], patch); } }; };

test('the Builder and the Evaluator are the agents of their roles in the set in use', async () => {
  const { db } = app.context, context = { ...app.context, project: projectOf(app) } as any, c = CASES[0];
  const first = traced(); await writeTool(context, { spec: { ...c.spec, tests: [] }, requirement: c.requirement }, first); await writeTests(context, { spec: c.spec, requirement: c.requirement }, first);
  assert.deepEqual(first.rows.map((r) => [r.agent, r.version]), [['tool-builder', 1], ['tool-evaluator', 1]], 'set 1: the agents of their own ids');
  db.prepare("INSERT INTO app_agent_versions (agent, version, contract, model, effort, limits, orders, changed, evidence, made, source, taken_by, taken_at) VALUES ('lab-evaluator', 2, 1, 'claude-sonnet-5-6', 'high', '{}', '## part: system\nA made-up Evaluator from Lab.\n', 'x', 'null', 'lab', 'test', ?, '2026-12-28T00:00:00Z')").run(by);
  db.prepare('INSERT INTO app_agent_sets (version, what, made_by, made_at) VALUES (2, ?, ?, ?)').run(JSON.stringify({ agents: { 'tool-evaluator': { agent: 'lab-evaluator', version: 2 } } }), by, '2026-12-28T00:00:00Z');
  db.prepare("INSERT INTO app_agent_set_uses (version, moved, by_user, at) VALUES (2, '[]', ?, '2026-12-28T00:00:00Z')").run(by);
  const second = traced(); await writeTests(context, { spec: c.spec, requirement: c.requirement }, second);
  assert.deepEqual([second.rows[0].agent, second.rows[0].version], ['lab-evaluator', 2]);
});
