// "In use" and "Approved" stand only with the server's record behind them: no set, a set, one that was gone back from, and what lets a step use a tool.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { agentStanding, setOfRun, toolStandingOf } from '../standing.js';
import { shape } from '../shape.js';
import { effectiveSetup } from '../../playground/rows.js';

const AT = '2026-02-03T04:05:00.000Z', base = { agent: 'architect', version: 2, builtIn: false, set: 2, since: AT, by: 'Test Owner', back: false, empty: false, stopped: false }, first = { ...base, version: 1, builtIn: true, set: null, since: null, by: null };
const GOOD = /in use$|approved/i, seen = (x) => `${x.word} ${x.short} ${x.from}`;
test('with an Active Set: in use, with the number, the version, since when and by whom', () => {
  const x = agentStanding(base); assert.deepEqual([x.ok, x.state, x.word, x.short, x.name, x.v], [true, 'inUse', 'In use', 'Set 2', 'Architect', '2']); assert.match(x.why, /^Set 2, put in use .+2026.* by Test Owner\. /);
  assert.match(agentStanding({ ...base, back: true }).why, /^Set 2, brought back /); assert.equal(agentStanding({ ...base, agent: 'other-architect' }).name, 'other-architect');
});
test('without one no good word stands, and who would answer goes by its true name', () => {
  const x = agentStanding(first); assert.deepEqual([x.ok, x.word, x.short, x.name], [false, 'No Active Set · Not connected', 'No Active Set', 'Built-in Architect']); assert.doesNotMatch(seen(x), GOOD);
  assert.match(agentStanding({ ...first, since: AT, by: 'Test Owner', back: true }).why, /went back to the agents that come with dotline .+ by Test Owner/);
  for (const y of [null, { ...base, empty: true }, { ...base, stopped: true }]) { const z = agentStanding(y); assert.equal(z.ok, false); assert.doesNotMatch(z.word, GOOD); }
});
test('the pages are given the same: no approved version without a set, and the setup of a thread still opens', () => {
  const see = (architect) => shape({ me: { id: 1, name: 'Test Person', operator: true }, company: { id: 'co', name: 'Co' }, pretend: false, agents: { architect }, projects: [{ id: 'p1', name: 'P', about: 'A', goal: '', kind: 'workflow', role: 'builder', owner: 1, ownerName: 'Test Person', createdAt: AT, version: null, hasDraft: false, draft: { steps: [], fields: [], cases: [] }, canvas: null, tools: [], print: 'x', lacks: [], thread: [], asking: false, busy: false }] }, { positions: [{ position: 'architect', version: 9, model: 'm', ready: true }] });
  for (const [given, state, inUse, name] of [[base, 'approved', true, 'Architect 2'], [first, 'none', false, 'Built-in Architect 1'], [undefined, 'none', false, 'Architect —']]) { const d = see(given), v = d.agentLib.architect.versions[0]; assert.deepEqual([v.state, v.inUse], [state, inUse]); const s = effectiveSetup(d, d.projects.p1, null); assert.equal(`${s.agentName} ${s.version}`, name); assert.equal(`${d.agents.architect.name} ${d.agents.architect.version}`, name); }
});
test('a run says the set only when it is one that is kept', () => { assert.deepEqual([setOfRun({ set: 2, kept: true }), setOfRun({ set: 1, kept: false }), setOfRun({ set: null, kept: null })], ['Set 2', 'No Active Set', null]); });
test('a tool is approved only with a person and a day', () => {
  assert.deepEqual(toolStandingOf({ standing: { kind: 'code' } }), { status: 'here', stands: 'Comes with dotline', versionSaid: 'No version is kept', usedIn: 'Every project of this server' });
  for (const s of [{ kind: 'system' }, { kind: 'unknown' }, undefined]) { const x = toolStandingOf({ standing: s }); assert.equal(x.status, 'here'); assert.doesNotMatch(x.stands, /^approved|connected/i); }
  const r = toolStandingOf({ id: 'made:cut@3', standing: { kind: 'registered', by: 'Test Person', at: AT } }); assert.equal(r.status, 'approved'); assert.equal(r.versionSaid, 'Version 3'); assert.match(r.stands, /^Registered by Test Person, .*2026/);
  assert.match(toolStandingOf({ standing: { kind: 'allowed', by: 'Test Owner', at: AT } }).stands, /^Script allowed by Test Owner, /);
});
