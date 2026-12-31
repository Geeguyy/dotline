// Who may see which project. Two questions for every request: may this person do this, and are they in this project?
// A project someone is not in answers "not found", so its existence is not given away.
import path from 'node:path';
import { record } from './audit.ts';
import type { User } from './auth.ts';
import { inTransaction, type Db } from './db.ts';
import type { Config } from './config.ts';
import { actionsOf, BUILDER_LATEST, OWNS, type Action, type Role } from './permissions.ts';
import type { LeftOut, Project } from './project.ts';
import { isLab, labProjects, withLabAi } from './owner/labAi.ts';
import type { Llm } from './llm.ts';
import { isSample } from './samples.ts';
import { Refusal, nowIso } from './util.ts';

/**
 * Copies a project's owner and members from project.json into SQL, once: the first time the project is known.
 * After that SQL is the truth, so someone an admin took out of a project does not come back at the next start.
 * An owner who is not in the project's company is never replaced by someone else: the project stays closed and the start says why.
 */
export function seedProjects(db: Db, projects: Project[]): void {
  for (const project of projects) {
    if (companyOf(db, project.id) !== null) continue;
    const owner = idIn(db, project.company, project.owner);
    if (owner === undefined) {
      console.error(`โปรเจกต์ ${project.id} ยังไม่เปิดให้ใคร: ไม่พบเจ้าของ "${project.owner}" ในบริษัท "${project.company}" แก้ช่อง owner ใน project.json แล้วเปิดแอปใหม่`);
      continue;
    }
    inTransaction(db, () => insertProject(db, project, owner));
  }
}

/**
 * The latest app: what is on the disk now, and what the database makes of it. A folder nobody knew yet is taken in at once, without a restart. One the app
 * put there itself, or one of the second place that whoever looks after the machine chose, is open; one copied in by hand brings its own list of people,
 * so it waits, paused, until the admin of its company opens it. One whose owner is nobody of its company is not opened, and the admin reads why.
 */
export function meet(db: Db, found: { projects: Project[]; leftOut: LeftOut[] }): { projects: Project[]; leftOut: LeftOut[] } {
  const stranger: LeftOut[] = [];
  const projects = found.projects.filter((project) => {
    if (companyOf(db, project.id) !== null) return true;
    const owner = idIn(db, project.company, project.owner);
    if (owner === undefined) { stranger.push({ name: project.id, company: project.company, reason: `ไม่พบเจ้าของ "${project.owner}" ในบริษัท แก้ช่อง owner ใน project.json เป็นชื่อเข้าใช้ของผู้สร้างในบริษัท` }); return false; }
    if (db.isTransaction) return false; // in the middle of another write: the next request takes it in
    const byHand = project.home && !isSample(path.dirname(project.dir), project.id);
    inTransaction(db, () => {
      insertProject(db, project, owner);
      if (!byHand) return;
      db.prepare("UPDATE projects SET status = 'archived' WHERE id = ?").run(project.id);
      record(db, { id: null, companyId: project.company }, 'project.found', project.id, { name: project.name, owner: project.owner });
    });
    return true;
  });
  return { projects, leftOut: [...found.leftOut, ...stranger] };
}

const idIn = (db: Db, company: string, username: string) => (db.prepare('SELECT id FROM users WHERE username = ? AND company_id = ?').get(username, company) as { id: number } | undefined)?.id;

/** the rows of a new project: called inside a transaction, so it is all there or not at all */
export function insertProject(db: Db, project: Project, owner: number): void {
  db.prepare('INSERT INTO projects (id, name, owner_id, created_at, company_id) VALUES (?, ?, ?, ?, ?)').run(project.id, project.name, owner, nowIso(), project.company);
  for (const [username, role] of Object.entries(project.members)) {
    if (role !== 'builder' && role !== 'user') continue; // written by hand: only the two roles there are
    const id = idIn(db, project.company, username);
    if (id !== undefined) db.prepare('INSERT INTO project_members (project_id, user_id, role) VALUES (?, ?, ?)').run(project.id, id, role);
  }
}

/** the company a project belongs to (as kept in SQL), or null for a project folder not seeded yet */
export function companyOf(db: Db, projectId: string): string | null {
  return (db.prepare('SELECT company_id FROM projects WHERE id = ?').get(projectId) as { company_id: string } | undefined)?.company_id ?? null;
}

/**
 * The role this person has in this project, or null when not in it. Nobody reaches a project of another company;
 * an admin is admin in every project of their own company; the owner is in no project at all.
 * A project never gives more than the person's role in the company: a "user" is a user everywhere.
 */
export function roleIn(db: Db, user: User, projectId: string): Role | null {
  if (user.role === 'owner' || !user.companyId || companyOf(db, projectId) !== user.companyId) return null;
  if (user.role === 'admin') return 'admin';
  const row = db.prepare(`SELECT role FROM project_members JOIN projects ON projects.id = project_members.project_id
                          WHERE project_id = ? AND user_id = ? AND projects.status = 'active'`).get(projectId, user.id) as { role: Role } | undefined;
  if (row) return user.role === 'user' ? 'user' : row.role;
  return isPaused(db, projectId) || !byDepartment(db, user.id, projectId) ? null : 'user';
}

/** is the app open to the department this person is in (capability/grants.ts)? Then they use it like a member, and may do nothing else there */
export const byDepartment = (db: Db, userId: number, projectId: string): boolean => db.prepare(`SELECT 1 ${DEPT_OPENS} AND app_grants.project = ?`).get(userId, projectId) !== undefined;
export const DEPT_OPENS = "FROM app_grants JOIN users ON users.department = app_grants.dept AND users.department <> '' WHERE door = 'web' AND users.id = ?";

/** the owner of a project: one builder of its company, changed only by the admin */
export const ownerIdOf = (db: Db, projectId: string): number | null => (db.prepare('SELECT owner_id FROM projects WHERE id = ?').get(projectId) as { owner_id: number } | undefined)?.owner_id ?? null;

/**
 * What this person may do in this project: what their role there allows, and in the latest app, for the builder who owns it, also
 * setting a version live and going back. role: the one roleIn or pickProject found for them, so a person outside the project never gets here.
 */
export function actionsIn(context: { db: Db; config: Config }, user: User, projectId: string, role: Role): Action[] {
  const actions = companyActionsIn(context, role);
  return context.config.latest && role === 'builder' && ownerIdOf(context.db, projectId) === user.id ? [...actions, ...OWNS] : actions;
}

/** what a role may do, in this app: outside any one project (a person's role in the company), and the base of the above */
export const companyActionsIn = (context: { config: Config }, role: Role): Action[] => (context.config.latest && role === 'builder' ? [...actionsOf(role), ...BUILDER_LATEST] : actionsOf(role));

/** in SQL, beside a row of projects: the owner of the app let the whole company rest (owner/companies.ts). Nothing of it is begun until it is opened again */
export const COMPANY_RESTS = "EXISTS (SELECT 1 FROM companies WHERE companies.id = projects.company_id AND companies.status = 'closed')";
export const isPaused = (db: Db, projectId: string): boolean =>
  (db.prepare('SELECT status FROM projects WHERE id = ?').get(projectId) as { status: string } | undefined)?.status === 'archived';

/** a project its own people put away (studio/archive.ts): who, and since when. null: it is open, or the admin stopped it, which is another thing */
export function archivedOf(db: Db, projectId: string): { by: number; name: string; at: string } | null {
  const row = db.prepare("SELECT archived_by AS by, display_name AS name, archived_at AS at FROM projects JOIN users ON users.id = archived_by WHERE projects.id = ? AND projects.status = 'archived'").get(projectId) as { by: number; name: string; at: string } | undefined;
  return row ? { ...row } : null;
}
export const ARCHIVED = 'This project is archived, so nothing in it can change. Restore it first.';
/** the one refusal of every write to a project that was put away, whoever asks and whatever way it comes */
export function notArchived(db: Db, projectId: string): void { if (archivedOf(db, projectId)) throw new Refusal(ARCHIVED, 409, { code: 'archived' }); }
/** the projects that were put away, for those who build them: to read, and to bring back. An admin has them among all the others */
export function archivedProjects(db: Db, user: User, all: Project[]): (Project & { role: Role })[] {
  if (user.role !== 'builder') return [];
  return all.filter((p) => companyOf(db, p.id) === user.companyId && archivedOf(db, p.id) && db.prepare("SELECT 1 FROM project_members WHERE project_id = ? AND user_id = ? AND role = 'builder'").get(p.id, user.id)).map((p) => ({ ...p, role: 'builder' as const }));
}

/** the paused projects this person is in. They may read their own jobs there and nothing else, whatever their role was; an admin still reads everything */
export function pausedProjects(db: Db, user: User, all: Project[]): (Project & { role: Role })[] {
  if (user.role === 'owner' || user.role === 'admin') return [];
  return all.filter((p) => companyOf(db, p.id) === user.companyId && isPaused(db, p.id) && (db.prepare('SELECT 1 FROM project_members WHERE project_id = ? AND user_id = ?').get(p.id, user.id) || byDepartment(db, user.id, p.id)))
    .map((p) => ({ ...p, role: 'user' as const }));
}
/** is this person in none of the ways of a project: no member, no department it is open to, no admin. A job of it may still be theirs to read (readers.ts) */
export const isOutside = (db: Db, user: User, project: Project): boolean => !roleIn(db, user, project.id) && !pausedProjects(db, user, [project]).length;
export const PAUSED = 'โปรเจกต์นี้พักอยู่ งานที่ส่งไว้ไม่หาย และทำต่อเมื่อผู้ดูแลเปิดอีกครั้ง';

/** what a builder of a paused app they drew may do meanwhile: mend it, test it, and put a mended version in use, so that it is right when the admin opens it. Not send, read or decide jobs */
export const MENDS: Action[] = ['engineer.read', 'workflow.edit', 'eval.run', 'review.send', 'brain.read', 'version.deliver', 'version.setLive'];
/** for what would run or change the work of a paused project: an admin can still ask for it, and is told what to do first */
export function mustBeOpen(context: { db: Db; project: Project; mending?: true }): void {
  notArchived(context.db, context.project.id);
  if (!context.mending && isPaused(context.db, context.project.id)) throw new Refusal(`เปิดโปรเจกต์ก่อน "${context.project.name}" พักอยู่ เปิดได้ที่หลังบ้าน หน้าโปรเจกต์`, 409);
}

/** what a request of this person may see: only the projects of their own company (the owner: none). In the test room new projects go to its own folder, and its AI is the one the owner chose for it */
export function companyContext<T extends { db: Db; config: Config; llm: Llm; projects: () => Project[]; leftOut: () => LeftOut[] }>(context: T, user: User): T {
  const lab = isLab(context.db, user.companyId) ? { config: { ...context.config, projectsDir: labProjects(context.config) }, llm: withLabAi(context, context.llm, user.companyId as string) } : {};
  return { ...context, ...lab, leftOut: () => context.leftOut().filter((f) => f.company === user.companyId), projects: () => context.projects().filter((p) => user.companyId !== null && companyOf(context.db, p.id) === user.companyId) };
}

/** the projects this person can open, in menu order */
export function visibleProjects(db: Db, user: User, all: Project[]): (Project & { role: Role })[] {
  return all.flatMap((p) => {
    const role = roleIn(db, user, p.id);
    return role ? [{ ...p, role }] : [];
  });
}

/** the project a request is about: the one asked for if this person is in it, else their first one */
export function pickProject(db: Db, user: User, all: Project[], asked: string | undefined): Project & { role: Role } {
  const visible = visibleProjects(db, user, all);
  if (asked) {
    const found = visible.find((p) => p.id === asked) ?? pausedProjects(db, user, all).find((p) => p.id === asked);
    if (!found) throw new Refusal('ไม่พบโปรเจกต์นี้', 404);
    return found;
  }
  if (!visible.length) throw new Refusal('คุณยังไม่ได้อยู่ในโปรเจกต์ไหน', 404);
  return visible[0];
}
