// Archive and Restore: a plain press of whoever builds a project. It rests, stands under Archived, can be read, and takes no change until it is brought back (access.ts notArchived, app.ts). Nothing of it is moved or
// written: its files, its talk and the way back of each person stand as they were. It is not the emergency stop of the admin (projectAdmin.ts setStatus), which has a reason and is theirs to end.
import { archivedOf, isPaused, notArchived, ownerIdOf } from '../access.ts';
import { answering } from '../atWork.ts';
import { record } from '../audit.ts';
import type { User } from '../auth.ts';
import { isComparing } from '../compare/ways.ts';
import type { Context } from '../context.ts';
import { inTransaction, type Db } from '../db.ts';
import { isRunning } from '../made/build.ts';
import { nextAt } from '../schedule.ts';
import { nowIso, Refusal } from '../util.ts';

export const no = (code: string, words: string, status = 409, more: object = {}): Refusal => new Refusal(words, status, { code, ...more });
const some = (db: Db, sql: string, id: string): { id: string }[] => db.prepare(sql).all(id) as { id: string }[];

/** what of a project goes on at this moment, in words for the page. null: nothing does. What only waits (a job in line, one that waits for a person or for their own AI) rests with the project */
export function working({ db, project }: Pick<Context, 'db' | 'project'>): string | null {
  const now = answering(db, project.id);
  if (now.some((path) => /^\/api\/architect\//.test(path))) return 'The Architect is answering in this project. Wait for its answer.';
  if (now.length) return 'Something in this project is still being saved or worked on. Try again in a moment.';
  if (some(db, "SELECT id FROM jobs WHERE project = ? AND state = 'running' AND NOT EXISTS (SELECT 1 FROM runs WHERE runs.job_id = jobs.id AND runs.state = 'running' AND runs.wait = 'client')", project.id).length) return 'A run of this project is going on. Wait until it is done, or stop it first.';
  if (some(db, "SELECT job_tasks.id FROM job_tasks JOIN jobs ON jobs.id = job_tasks.job_id WHERE jobs.project = ? AND job_tasks.state = 'running'", project.id).length) return 'A script of this project is running. Wait until it is done, or stop it first.';
  if (some(db, "SELECT id FROM compare_runs WHERE project = ? AND state = 'running'", project.id).some((r) => isComparing(r.id))) return 'Two versions of this project are being compared. Wait until that is done, or stop it first.';
  if ((db.prepare('SELECT company_id AS company, id FROM made_tools WHERE project_id = ?').all(project.id) as { company: string; id: string }[]).some((t) => isRunning(t.company, t.id))) return 'A tool of this project is being built. Wait until that is done.';
  return null;
}
/** its owner, or an editor: the admin of the company has a stop of their own */
function mayArchive({ db, project }: Context, user: User): void {
  if (user.role === 'builder' && (ownerIdOf(db, project.id) === user.id || db.prepare("SELECT 1 FROM project_members WHERE project_id = ? AND user_id = ? AND role = 'builder'").get(project.id, user.id))) return;
  throw no('not_yours', 'Only the owner or an editor of this project can archive or restore it.', 403);
}

export function archive(context: Context, user: User) {
  const { db, project } = context; mayArchive(context, user); notArchived(db, project.id);
  if (isPaused(db, project.id)) throw no('paused', 'The administrator has stopped this project. Only they can open it again.');
  const why = working(context); if (why) throw no('working', why);
  inTransaction(db, () => {
    db.prepare("UPDATE projects SET status = 'archived', archived_by = ?, archived_at = ? WHERE id = ?").run(user.id, nowIso(), project.id);
    record(db, user, 'project.archive', project.id, { name: project.name });
  });
  return { ok: true, archived: archivedOf(db, project.id) };
}
export function restore(context: Context, user: User, now = Date.now()) {
  const { db, project } = context; mayArchive(context, user);
  if (!archivedOf(db, project.id)) throw no('not_archived', isPaused(db, project.id) ? 'The administrator has stopped this project. Only they can open it again.' : 'This project is not archived.');
  inTransaction(db, () => {
    db.prepare("UPDATE projects SET status = 'active', archived_by = NULL, archived_at = NULL WHERE id = ?").run(project.id);
    // work by the clock goes on at its next time: the times that passed while the project rested are not made up for
    const s = db.prepare("SELECT days, at_time AS at FROM schedules WHERE project = ? AND state = 'on' AND next_at <= ?").get(project.id, new Date(now).toISOString()) as { days: string; at: string } | undefined;
    if (s) db.prepare('UPDATE schedules SET next_at = ? WHERE project = ?').run(new Date(nextAt(JSON.parse(s.days) as number[], s.at, now)).toISOString(), project.id);
    record(db, user, 'project.unarchive', project.id, { name: project.name });
  });
  context.queue.kick();
  return { ok: true };
}
/** for Recent activity: when it was put away and brought back, and by whom. The log keeps them; they are no change of the draft, so Undo does not know them */
export const movesOf = ({ db }: Pick<Context, 'db'>, project: string) => (db.prepare("SELECT audit_log.id, at, action, actor_id AS by, display_name AS name FROM audit_log JOIN users ON users.id = actor_id WHERE target = ? AND action IN ('project.archive', 'project.unarchive') ORDER BY audit_log.id DESC LIMIT 60").all(project) as { id: number; at: string; action: string; by: number; name: string }[])
  .reverse().map((r) => ({ id: r.id, at: r.at, by: r.by, name: r.name, text: r.action === 'project.archive' ? 'Archived the project' : 'Restored the project' }));
