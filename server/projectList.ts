// The projects page: one card per project this person may open (an admin: every project, those kept outside the
// repo too; anyone else: the ones they are in), with what someone needs to pick one: what it does, who owns it,
// the version real jobs use, the last test (and whether it is stale), jobs waiting for a person, the last change, my role.
import fs from 'node:fs';
import path from 'node:path';
import { visibleProjects } from './access.ts';
import type { User } from './auth.ts';
import type { Context } from './context.ts';
import { evalForList, scoreOf } from './evals.ts';
import { ROLE_NAMES } from './permissions.ts';
import { hasOf } from './projectParts.ts';
import { getLive, listVersions, workingVersion } from './versions.ts';

/** the newest of: a version written, a version set live, a job changed, the map edited */
function lastChange(context: Context): string | null {
  const { project, db } = context;
  const times: string[] = [];
  if (project.hasWorkflow) {
    times.push(getLive(context.db, project.workflowDir).setAt, ...listVersions(project.workflowDir).map((v) => v.createdAt));
  }
  const job = db.prepare('SELECT MAX(updated_at) AS at FROM jobs WHERE project = ? AND trial = 0').get(project.id) as { at: string | null };
  if (job.at) times.push(job.at);
  const map = path.join(project.dir, 'map.json');
  if (fs.existsSync(map)) times.push(fs.statSync(map).mtime.toISOString());
  return times.filter(Boolean).sort().at(-1) ?? null;
}

export function projectCards(context: Context, user: User) {
  return visibleProjects(context.db, user, context.projects()).map((p) => {
    const scoped: Context = { ...context, project: p };
    const live = p.hasWorkflow ? getLive(context.db, p.workflowDir).version || null : null;
    const test = p.hasWorkflow ? evalForList(scoped, workingVersion(context.db, p.workflowDir)) : null;
    const owner = context.db.prepare('SELECT users.display_name AS name FROM projects JOIN users ON users.id = projects.owner_id WHERE projects.id = ?').get(p.id) as { name: string } | undefined;
    const waiting = (context.db.prepare("SELECT COUNT(*) AS n FROM jobs WHERE project = ? AND trial = 0 AND state = 'waiting'").get(p.id) as { n: number }).n;
    return {
      id: p.id, name: p.name, about: p.about, owner: owner?.name ?? null,
      hasWorkflow: p.hasWorkflow, hasMap: p.hasMap, ...(context.config.latest ? { has: hasOf(p) } : {}),
      // which version and its tests are for those who build; a user's card says neither
      ...(p.role === 'user' ? {} : { live, test: test && { ...scoreOf(test), at: test.runAt } }),
      waiting, lastChange: lastChange(scoped), role: p.role, roleName: ROLE_NAMES[p.role],
    };
  });
}
