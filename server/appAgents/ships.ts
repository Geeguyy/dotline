// The versions that a fresh install begins with. agents/<id>/ships/ holds one version later than 1, as a package has it (agent.json, orders.md); the first setup takes it in and puts it in use as set 2, just as an owner would by hand.
// agents/<id>/waits/ holds one version more that comes along without being in use. Each says what it was approved for ("approval"), and the pages say the same: approved for tests is not approved for release.
// An app that is set up already is never touched: what it uses is its owner's press (manage.ts). Without the folder a fresh install begins with set 1.
import fs from 'node:fs';
import path from 'node:path';
import type { Db } from '../db.ts';
import { nowIso } from '../util.ts';
import { FIRST, movedBetween, tidy, type AgentSet } from './sets.ts';
import { agentsHere, versionsOf, type LinkFrom } from './shelf.ts';

const DIR = path.resolve(import.meta.dirname, '..', '..', 'agents');
export function layShipped(db: Db, owner: number): void {
  const set: AgentSet = { agents: {} };
  for (const { id } of agentsHere()) {
    for (const place of ['ships', 'waits']) {
      const at = path.join(DIR, id, place); if (!fs.existsSync(at)) continue;
      const a = JSON.parse(fs.readFileSync(path.join(at, 'agent.json'), 'utf8')), link: LinkFrom | null = a.approval ? { base: '', lab: null, kind: 'agent', id, version: a.version, approval: a.approval, harness: null } : null;
      db.prepare("INSERT INTO app_agent_versions (agent, version, contract, model, effort, limits, orders, changed, evidence, made, source, taken_by, taken_at, link) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'null', 'lab', 'comes with the app', ?, ?, ?)")
        .run(id, a.version, a.contract, a.model, a.effort, JSON.stringify(a.limits), fs.readFileSync(path.join(at, 'orders.md'), 'utf8'), a.changed, owner, nowIso(), link && JSON.stringify(link));
      versionsOf(db, id); if (place === 'ships') set.agents[id] = { version: a.version };
    }
  }
  if (!Object.keys(set.agents).length) return;
  db.prepare('INSERT INTO app_agent_sets (version, what, made_by, made_at) VALUES (2, ?, ?, ?)').run(JSON.stringify(tidy(set)), owner, nowIso());
  db.prepare('INSERT INTO app_agent_set_uses (version, back, moved, by_user, at) VALUES (2, 0, ?, ?, ?)').run(JSON.stringify(movedBetween(FIRST, set)), owner, nowIso());
}
