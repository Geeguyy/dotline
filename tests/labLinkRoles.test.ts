// A role is filled by an agent and a version (agentlab.link/1): a seat may name an agent of another id, a set written before names none and reads as it did, and every agent of agents/*/about.json has its place on the map.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { agentNow, whyNot } from '../server/appAgents/door.ts';
import { movedBetween, seatOf, tidy } from '../server/appAgents/sets.ts';
import { agentsHere, MAP } from '../server/appAgents/shelf.ts';
import { startTestApp } from './helpers.ts';

let app: Awaited<ReturnType<typeof startTestApp>>, by = 0;
before(async () => { app = await startTestApp({ latest: true, madeMode: 'stand-in' }); by = (app.context.db.prepare("SELECT id FROM users WHERE username = 'owner'").get() as { id: number }).id; });
after(async () => { await app.stop(); });

test('every agent that has an about.json stands on the map once, Tool Builder and Tool Evaluator in a row of their own', () => {
  const placed = MAP.flatMap((r) => r.spots.flatMap((s) => (s.agent ? [s.agent] : [])));
  assert.deepEqual([...placed].sort(), agentsHere().map((a) => a.id).sort()); assert.equal(new Set(placed).size, placed.length);
  const tools = MAP.find((r) => r.spots.some((s) => s.agent === 'tool-builder'))!; assert.ok(tools.spots.some((s) => s.agent === 'tool-evaluator')); assert.equal(tools.kind, 'building');
});

test('a seat that names no agent is the agent of its id; one that names another is kept, moved and read by that agent', () => {
  assert.deepEqual(tidy({ agents: { architect: { version: 1 }, judge: { version: 2 } } }), { agents: { judge: { version: 2 } } }, 'a set from before is written as it was');
  assert.deepEqual(tidy({ agents: { architect: { agent: 'architect', version: 1 } } }), { agents: {} }, 'naming the agent of its own id is no change');
  assert.deepEqual(tidy({ agents: { architect: { agent: 'lab-architect', version: 1 } } }), { agents: { architect: { agent: 'lab-architect', version: 1 } } });
  assert.deepEqual(movedBetween({ agents: { architect: { version: 3 } } }, { agents: { architect: { agent: 'lab-architect', version: 3 } } }).map((m) => [m.agent, m.now.agent]), [['architect', 'lab-architect']]);
  const { db } = app.context;
  db.prepare("INSERT INTO app_agent_versions (agent, version, contract, model, effort, limits, orders, changed, evidence, made, source, taken_by, taken_at) VALUES ('lab-architect', 3, 2, 'claude-sonnet-5-6', 'high', '{}', '## part: system\nAn Architect from Lab.\n', 'x', 'null', 'lab', 'test', ?, '2026-12-28T00:00:00Z')").run(by);
  db.prepare('INSERT INTO app_agent_sets (version, what, made_by, made_at) VALUES (2, ?, ?, ?)').run(JSON.stringify({ agents: { architect: { agent: 'lab-architect', version: 3 } } }), by, '2026-12-28T00:00:00Z');
  db.prepare("INSERT INTO app_agent_set_uses (version, moved, by_user, at) VALUES (2, '[]', ?, '2026-12-28T00:00:00Z')").run(by);
  const now = agentNow(app.context as any, 'architect'); assert.deepEqual([now.id, now.version, now.parts.system], ['lab-architect', 3, 'An Architect from Lab.']);
  const owner = { id: by, role: 'admin' as const };
  db.prepare("INSERT INTO app_agent_stops (agent, version, stopped, why, by_user, at) VALUES ('lab-architect', 3, 1, 'ลองหยุด', ?, '2026-12-28T00:00:00Z')").run(by);
  const company = (db.prepare('SELECT id FROM companies LIMIT 1').get() as { id: string }).id;
  assert.match(whyNot(db, 'architect', owner, company) ?? '', /ลองหยุด/, 'a stop of the agent that fills the role is a stop of the role');
  db.prepare("INSERT INTO app_agent_stops (agent, version, stopped, why, by_user, at) VALUES ('lab-architect', 3, 0, '', ?, '2026-12-28T00:00:00Z')").run(by);
  assert.equal(seatOf({ agents: {} }, 'architect').agent, undefined);
});

test('choosing a version of the role\'s own agent in the draft fills the role with that agent again', async () => {
  const owner = await app.login('owner'), r = await owner.put('/api/owner/agents-draft', { agent: 'architect', version: 1 });
  assert.equal(r.status, 200, JSON.stringify(r.data).slice(0, 300));
  const draft = JSON.parse((app.context.db.prepare('SELECT what FROM app_agent_set_draft').get() as { what: string }).what); assert.deepEqual(draft.agents, {});
});
