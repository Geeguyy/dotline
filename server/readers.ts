// A job that waits for one person's reading must not wait for somebody who has left. When an account is closed, or a person is taken out of the project, what waited for them goes to the owner of the
// workflow, who is told by a notice until the job goes on. Asked at once by the presses that make somebody leave, and once a minute for whatever else did (a company's file, an older app).
// And a job that waits for a department is read by everybody in it, also by those who never had the app (jobToRead): exactly that job, and no right to send one.
import type { AppContext, Context } from './context.ts';
import { isOutside, ownerIdOf } from './access.ts';
import { record } from './audit.ts';
import type { User } from './auth.ts';
import { inTransaction } from './db.ts';
import { departmentName, departmentOf, peopleOf } from './departments.ts';
import type { Project } from './project.ts';
import type { MadeStep, To } from './steps/made.ts';
import { nowIso } from './util.ts';
import { getVersion, type Version } from './versions.ts';

/** may this person still read jobs of this project? An admin reads every one of the company */
const GONE = `(users.active = 0 OR (users.role <> 'admin' AND NOT EXISTS (SELECT 1 FROM project_members WHERE project_members.project_id = jobs.project AND project_members.user_id = users.id)
  AND NOT EXISTS (SELECT 1 FROM app_grants WHERE app_grants.project = jobs.project AND app_grants.dept = users.department AND users.department <> '' AND app_grants.door = 'web')))`;

/** by: who made them leave, for the log; nobody when the app found it → how many jobs went over */
export function handOver({ db }: Pick<AppContext, 'db'>, by: User | null = null): number {
  const empty = db.prepare(`SELECT jobs.id, jobs.project, jobs.waits_dept AS dept, projects.company_id AS company FROM jobs JOIN projects ON projects.id = jobs.project WHERE jobs.state = 'waiting' AND jobs.waits_user IS NULL AND jobs.waits_dept IS NOT NULL
    AND NOT EXISTS (SELECT 1 FROM users WHERE users.company_id = projects.company_id AND users.active = 1 AND users.department = jobs.waits_dept)`).all() as { id: string; project: string; dept: string; company: string }[];
  let n = 0;
  // it waits for a whole department and nobody is in it: the owner of the workflow reads it
  for (const j of empty) { const owner = ownerIdOf(db, j.project); if (!owner) continue; inTransaction(db, () => { n += Number(db.prepare("UPDATE jobs SET waits_user = ?, updated_at = ? WHERE id = ? AND state = 'waiting' AND waits_user IS NULL").run(owner, nowIso(), j.id).changes); record(db, by?.companyId === j.company ? by : { id: null, companyId: j.company }, 'person.reader', j.id, { from: 'แผนกที่ยังไม่มีคน', project: j.project }); }); }
  const left = db.prepare(`SELECT jobs.id, jobs.project, jobs.waits_user AS reader, users.display_name AS name, projects.company_id AS company FROM jobs JOIN users ON users.id = jobs.waits_user JOIN projects ON projects.id = jobs.project
    WHERE jobs.state = 'waiting' AND ${GONE}`).all() as { id: string; project: string; reader: number; name: string; company: string }[];
  for (const j of left) {
    const owner = ownerIdOf(db, j.project);
    if (!owner || owner === j.reader) continue; // nobody better is known: an admin gives the project an owner first
    inTransaction(db, () => {
      n += Number(db.prepare("UPDATE jobs SET waits_user = ?, waits_from = ?, updated_at = ? WHERE id = ? AND state = 'waiting' AND waits_user = ?").run(owner, j.reader, nowIso(), j.id, j.reader).changes);
      record(db, by?.companyId === j.company ? by : { id: null, companyId: j.company }, 'person.reader', j.id, { from: j.name, project: j.project });
    });
  }
  return n;
}

// ---------- a department reads ----------

/** whom a step gives the work to; fails: only when the step itself did not do its part */
const givesTo = (step: MadeStep): { to: To; fails: boolean }[] => [...(step.kind === 'gate' || step.kind === 'person' ? [{ to: step.to ?? { who: 'sender' as const }, fails: false }] : []), ...(step.onFail?.do === 'person' ? [{ to: step.onFail.to ?? { who: 'sender' as const }, fails: true }] : [])];
const toOf = (step: MadeStep): To[] => givesTo(step).map((x) => x.to);
/**
 * The project of a job this person may read although they are not in it: the job waits for their department now, or they have decided on it and its version names their department.
 * null: not so, or they are in the project and come in by its own door (access.ts pickProject). context: of their company only
 */
export function jobToRead(context: AppContext, user: User, id: string): (Project & { role: 'user' }) | null {
  const { db } = context, dept = departmentOf(context, user.id), job = dept && db.prepare('SELECT project, state, waits_user, waits_dept, (SELECT version FROM runs WHERE job_id = jobs.id ORDER BY round DESC LIMIT 1) AS version FROM jobs WHERE id = ? AND trial = 0').get(id) as { project: string; state: string; waits_user: number | null; waits_dept: string | null; version: string | null } | undefined;
  const project = job && context.projects().find((p) => p.id === job.project);
  if (!job || !project || !isOutside(db, user, project)) return null;
  const waits = job.state === 'waiting' && job.waits_user === null && job.waits_dept === dept;
  const decided = () => job.version !== null && db.prepare('SELECT 1 FROM approvals WHERE job_id = ? AND decided_by = ?').get(id, user.id) !== undefined && ((getVersion(project.workflowDir, job.version).flow?.steps ?? []) as MadeStep[]).some((s) => toOf(s).some((t) => t.who === 'department' && t.id === dept));
  return waits || decided() ? { ...project, role: 'user' } : null;
}

export type Reads = { step: string; who: string; people: string[]; instead: string | null; outside: boolean; fails: boolean };
/** who reads the work of a version, by name, before anybody turns it on. people: empty for whoever sends the job · instead: nobody is in the department, so the owner of the workflow reads · outside: some of them do not have the app, and see only what is handed to them · fails: only what the step could not do, or a check said no to */
export function whoReads(context: Context, version: Version): Reads[] {
  const { db, project } = context, nameOf = (sql: string, value: string | number | null) => (db.prepare(`SELECT display_name AS name FROM users WHERE ${sql} = ?`).get(value) as { name: string } | undefined)?.name ?? '';
  const all = ((version.flow?.steps ?? []) as MadeStep[]).flatMap((s) => givesTo(s).map(({ to, fails }): Reads => {
    if (to.who === 'sender') return { step: s.name, who: 'คนส่งงาน', people: [], instead: null, outside: false, fails };
    if (to.who === 'person') return { step: s.name, who: nameOf('username', to.user) || to.user, people: [], instead: null, outside: false, fails };
    const people = peopleOf(context, project.company, to.id), ids = db.prepare('SELECT id, role, company_id AS companyId FROM users WHERE company_id = ? AND department = ? AND active = 1').all(project.company, to.id) as unknown as User[];
    return { step: s.name, who: `แผนก${departmentName(context, project.company, to.id)}`, people, instead: people.length ? null : nameOf('id', ownerIdOf(db, project.id)) || null, outside: ids.some((u) => isOutside(db, u, project)), fails };
  }));
  return all.filter((r, i) => all.findIndex((x) => x.step === r.step && x.who === r.who) === i);
}
