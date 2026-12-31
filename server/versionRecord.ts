// The record of what differs between versions, for the people who read the project (engineer.read): what changed, who made it, when, why,
// which AI it asks, how its tests went, what the admin said, when it was in use and how many real jobs it did.
// Nothing here is kept apart: it is worked out from the version files and the rows that are already there, so it can never disagree with them.
import { named } from './connectors/names.ts';
import fs from 'node:fs';
import path from 'node:path';
import { emergenciesOf } from './audit.ts';
import { currentCompany } from './companyScope.ts';
import type { Context } from './context.ts';
import type { PlanMap } from './plan.ts';
import { readMap } from './project.ts';
import { versionDiff, type Change } from './versionDiff.ts';
import { getVersion, listVersions, VERSION_OF_JOB, type Live, type Version } from './versions.ts';

// the subjects a change is about, in the order the page says them
const TOPICS: [Change['group'], string][] = [['steps', 'ขั้น'], ['rules', 'คำสั่งและกฎ'], ['limits', 'เพดาน'], ['ai', 'AI'], ['notes', 'ความรู้']];
const topicsOf = (changes: Change[]) => TOPICS.filter(([group]) => changes.some((c) => c.group === group)).map(([, name]) => name);

/** what a version changed against the one it was made from; the first one is about nothing before it */
const ownChanges = (context: Context, version: Version, map: PlanMap | null) =>
  (version.basedOn ? named(context, context.project, versionDiff(getVersion(context.project.workflowDir, version.basedOn), version, map, context.config.latest)) : []);

/** real jobs by the version that did them, and how many of those a person sent back at least once */
function jobsByVersion(context: Context) {
  const { db, project } = context;
  const jobs = db.prepare(`SELECT ${VERSION_OF_JOB} AS version, COUNT(*) AS n FROM jobs WHERE project = ? AND trial = 0 GROUP BY 1`).all(project.id) as { version: string | null; n: number }[];
  const back = db.prepare(`SELECT runs.version, COUNT(DISTINCT approvals.job_id) AS n FROM approvals JOIN runs ON runs.id = approvals.run_id JOIN jobs ON jobs.id = approvals.job_id
    WHERE jobs.project = ? AND jobs.trial = 0 AND approvals.decision = 'return' GROUP BY runs.version`).all(project.id) as { version: string; n: number }[];
  return (id: string) => ({ done: jobs.find((r) => r.version === id)?.n ?? 0, sentBack: back.find((r) => r.version === id)?.n ?? 0 });
}

/** every version in short, newest first: what the list of versions adds to GET /api/workflows/:id */
export function versionList(context: Context) {
  const { project } = context;
  const map = readMap(project) as PlanMap | null, jobs = jobsByVersion(context);
  return {
    ...(context.config.latest ? { emergencies: emergenciesOf(context, project.id) } : {}), // what an admin did here, told to the workflow owner
    versions: listVersions(project.workflowDir).reverse().map((v) => {
      const changes = ownChanges(context, v, map);
      return { id: v.id, from: v.basedOn, changes: changes.length, topics: topicsOf(changes), jobs: jobs(v.id), wasInUse: timesInUse(context, v.id).length > 0 };
    }),
  };
}

/** each time it was set for real jobs, by whom, and instead of which: from the company's log (setting live and rolling back are always written there) */
function timesInUse(context: Context, id: string) {
  const { db, project } = context;
  const rows = db.prepare(`SELECT audit_log.action, audit_log.detail, audit_log.at, users.display_name AS by FROM audit_log LEFT JOIN users ON users.id = audit_log.actor_id
    WHERE audit_log.company_id = ? AND audit_log.target = ? AND audit_log.action IN ('version.live', 'version.rollback') ORDER BY audit_log.id DESC`)
    .all(currentCompany(), `${project.id}/${id}`) as { action: string; detail: string; at: string; by: string | null }[];
  const times = rows.map((r) => {
    const { from, as, why, emergency } = JSON.parse(r.detail) as { from?: string; as?: string; why?: string; emergency?: boolean };
    return { at: r.at as string | null, by: r.by, instead: from || null, back: r.action === 'version.rollback', ...(as === 'owner' ? { byOwner: true, why } : {}), ...(emergency ? { emergency: true, why } : {}) };
  });
  // the version a project came with was set before the log began (live.json, versions.ts getLive); of the one before that only the name is known
  const start = startOf(project.workflowDir);
  if (start?.version === id) times.push({ at: start.setAt, by: start.setBy, instead: start.previous, back: false });
  else if (start?.previous === id) times.push({ at: null, by: null, instead: null, back: false });
  return times;
}
const startOf = (workflowDir: string): Live | null => { const file = path.join(workflowDir, 'live.json'); return fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) as Live : null; };
