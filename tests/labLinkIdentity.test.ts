// identityOf(db, role) (docs/lab-link/CONTRACT.md 9): what fills a role in the set in use, said the same way in every run. A role is asked by its name; the set says which agent and which version stand there.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { agentForRole, holderOf, identityOf, isRole } from '../server/appAgents/door.ts';
import { harnessDigestOf, harnessHere, REPO } from '../server/appAgents/link/harness.ts';
import { printOf, withCode } from '../server/appAgents/shelf.ts';
import { laySubs } from './fakes/subagents.ts';
import { startTestApp } from './helpers.ts';

let app: Awaited<ReturnType<typeof startTestApp>>, by = 0;
before(async () => { app = await startTestApp({ latest: true, madeMode: 'stand-in' }); by = (app.context.db.prepare("SELECT id FROM users WHERE username = 'owner'").get() as { id: number }).id; });
after(async () => { await app.stop(); });
const use = (version: number, what: object) => { const { db } = app.context; db.prepare('INSERT INTO app_agent_sets (version, what, made_by, made_at) VALUES (?, ?, ?, ?)').run(version, JSON.stringify(what), by, '2026-12-28T00:00:00Z'); db.prepare('INSERT INTO app_agent_set_uses (version, moved, by_user, at) VALUES (?, ?, ?, ?)').run(version, '[]', by, '2026-12-28T00:00:00Z'); };
const version = (agent: string, n: number, orders: string) => app.context.db.prepare("INSERT INTO app_agent_versions (agent, version, contract, model, effort, limits, orders, changed, evidence, made, source, taken_by, taken_at) VALUES (?, ?, 2, 'claude-sonnet-5-6', 'high', '{}', ?, 'x', 'null', 'lab', 'test', ?, '2026-12-28T00:00:00Z')").run(agent, n, orders, by);

test('the four contract files are the frozen ones, byte for byte', () => {
  const want = { 'CONTRACT.md': '5e1be36a8d65c2b00af0788e5c8adc6d6f03d43972de2ada8015673e8dc84fdd', 'check-link.mjs': '02baddd910d1f0fa4f7ddce44e5e2c9d1de01cdb9e105ac4a046174a67f90596', 'harness-files.json': '1efe98adf63a9beba6a7d3fb80256450a0523da9887d3155cfd7d4d554795451', 'regression.json': '79b30f0b0e1bcdb246565edacf9b7b5b9451925b84256bfa9ad9147c3f3fe44b' };
  for (const [file, sha] of Object.entries(want)) assert.equal(crypto.createHash('sha256').update(fs.readFileSync(path.join(REPO, 'docs/lab-link', file))).digest('hex'), sha, file);
});

test('the harness digest is the one the shared checker prints for this checkout', () => {
  const printed = execFileSync(process.execPath, [path.join(REPO, 'docs/lab-link/check-link.mjs'), 'harness', REPO], { encoding: 'utf8' }).trim();
  assert.match(printed, /^[0-9a-f]{64}$/); assert.equal(harnessDigestOf(), printed); assert.equal(harnessHere(), printed);
});

test('set 1: every role is filled by the agent of the same id in version 1, and a slot nobody fills is null', () => {
  const { db } = app.context, id = identityOf(db, 'architect', { evidence: 'simulated' })!, a = withCode('architect');
  assert.deepEqual(id, { role: 'architect', agent: 'architect', version: 1, print: printOf(a), package_sha256: null, contract: 3, harness_digest: harnessHere(), model: a.model, effort: a.effort, evidence: 'simulated' });
  assert.equal(identityOf(db, 'judge')!.model, null, 'an agent in jobs leaves the model to the workflow'); assert.equal(identityOf(db, 'judge', { model: 'claude-sonnet-5-6' })!.model, 'claude-sonnet-5-6'); assert.equal(identityOf(db, 'judge')!.evidence, null);
  for (const role of ['tool-builder', 'tool-evaluator']) assert.equal(identityOf(db, role)!.version, 1);
  assert.equal(identityOf(db, 'slot:ask'), null); assert.equal(isRole('slot:nothing'), false); assert.equal(isRole('nobody'), false);
  assert.throws(() => identityOf(db, 'nobody'), /ไม่มีบทบาท/); assert.throws(() => identityOf(db, 'slot:nothing'), /ไม่มีบทบาท/);
});

test('a set written before roles had agents reads as it did; a seat may name another agent, and a slot its subagent', () => {
  const { db } = app.context;
  laySubs(db, by); version('architect', 2, '## part: system\nArchitect two.\n'); version('lab-architect', 3, '## part: system\nAn Architect trained in Lab under its own id.\n');
  use(2, { agents: { architect: { version: 2 } }, slots: { ask: { agent: 'lead', version: 1 } } });
  assert.deepEqual(holderOf(db, 'architect'), { agent: 'architect', version: 2 }); assert.equal(identityOf(db, 'architect')!.print, printOf(agentForRole(db, 'architect')!));
  const ask = identityOf(db, 'slot:ask')!; assert.deepEqual([ask.agent, ask.version, ask.contract, ask.model], ['lead', 1, 1, 'claude-sonnet-5-6']); assert.equal(identityOf(db, 'slot:layout'), null);
  use(3, { agents: { architect: { agent: 'lab-architect', version: 3 } } });
  const lab = identityOf(db, 'architect')!; assert.deepEqual([lab.role, lab.agent, lab.version, lab.contract], ['architect', 'lab-architect', 3, 2]); assert.notEqual(lab.print, identityOf(db, 'architect', { set: { agents: { architect: { version: 2 } } } })!.print);
  use(4, { agents: { architect: { agent: 'lab-architect', version: 9 } } }); assert.throws(() => identityOf(db, 'architect'), /ไม่มี agent "lab-architect" รุ่น 9/);
  use(5, { agents: {} }); assert.equal(identityOf(db, 'architect')!.version, 1);
});
