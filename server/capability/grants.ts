// Who may use an app, and through which door: the web page, or their own AI through MCP. A member of the project (project_members) has the web door. Beside them the admin opens an app to a whole department,
// or to one person, here (app_grants). The door 'mcp' always needs a row of its own, for everybody: also for a builder and an admin. It opens nothing to somebody who may not open the app in the web page.
import { ownerIdOf, roleIn } from '../access.ts';
import { record } from '../audit.ts';
import type { User } from '../auth.ts';
import { removeMember, setMember } from '../builders.ts';
import { currentCompany } from '../companyScope.ts';
import type { AppContext } from '../context.ts';
import type { Db } from '../db.ts';
import { inTransaction } from '../db.ts';
import { departmentsOf } from '../departments.ts';
import { whyNotOpen } from '../front.ts';
import { personOf } from '../people.ts';
import { getLive, getVersion } from '../versions.ts';
import { nowIso, Refusal } from '../util.ts';

export type Doors = 'none' | 'web' | 'both';
const DOORS: Doors[] = ['none', 'web', 'both'], SAID: Record<Doors, string> = { none: 'ไม่ให้ใช้', web: 'หน้าเว็บ', both: 'หน้าเว็บ และ AI ของตัวเอง' };

/** may this person use this app from their own AI: they may open it at all, and the door is open for them or their department */
export const mayByMcp = (db: Db, user: User, project: string): boolean => roleIn(db, user, project) !== null
  && db.prepare(`SELECT 1 FROM app_grants JOIN users ON users.id = ? WHERE app_grants.project = ? AND door = 'mcp' AND (app_grants.user_id = users.id OR (app_grants.dept = users.department AND users.department <> ''))`).get(user.id, project) !== undefined;

type Row = { project: string; dept: string | null; user_id: number | null; door: 'web' | 'mcp' };
const doorsOf = (rows: Row[]): Doors => (rows.some((r) => r.door === 'mcp') ? 'both' : rows.length ? 'web' : 'none');

/** the notes an app gives its AI to read, by name: with somebody's own AI these leave the company */
export function notesOf(context: AppContext, id: string | null): string[] {
  const project = context.projects().find((p) => p.id === id), live = project?.hasWorkflow ? getLive(context.db, project.workflowDir).version : '';
  return project && live ? Object.keys(getVersion(project.workflowDir, live).notes) : [];
}

/** the page ใครใช้แอปไหน: real departments, people and apps of this company */
export function accessPage(context: AppContext) {
  const { db } = context, company = currentCompany();
  const grants = db.prepare('SELECT project, dept, user_id, door FROM app_grants WHERE company_id = ?').all(company) as Row[];
  const people = (db.prepare("SELECT id, display_name AS name, role, department FROM users WHERE company_id = ? AND active = 1 ORDER BY display_name").all(company) as { id: number; name: string; role: string; department: string | null }[]).map((p) => ({ ...p, department: p.department || null }));
  const members = db.prepare('SELECT project_id AS project, user_id AS id, project_members.role FROM project_members JOIN users ON users.id = user_id WHERE users.company_id = ? AND users.active = 1').all(company) as { project: string; id: number; role: 'builder' | 'user' }[];
  return {
    departments: departmentsOf(context, company).map((d) => ({ ...d, people: people.filter((p) => p.department === d.id).length })), people,
    apps: context.projects().filter((p) => p.hasWorkflow).map((p) => {
      const live = getLive(db, p.workflowDir), mine = grants.filter((g) => g.project === p.id), inside = members.filter((m) => m.project === p.id);
      return {
        id: p.id, name: p.name, about: p.about, closed: whyNotOpen(db, p), release: live.version || null, trial: live.trial === true, notes: notesOf(context, p.id),
        departments: Object.fromEntries(departmentsOf(context, company).map((d) => [d.id, doorsOf(mine.filter((g) => g.dept === d.id))])),
        // one row for each person who has something of their own here: as a member, as a builder, or by a door opened for them alone
        people: people.filter((u) => inside.some((m) => m.id === u.id) || mine.some((g) => g.user_id === u.id)).map((u) => ({ id: u.id, name: u.name, builder: inside.find((m) => m.id === u.id)?.role === 'builder', owner: ownerIdOf(db, p.id) === u.id, doors: mine.some((g) => g.user_id === u.id && g.door === 'mcp') ? 'both' : 'web' as Doors, byDept: doorsOf(mine.filter((g) => g.dept !== null && g.dept === u.department)) })),
      };
    }),
  };
}

/** body: { dept } or { userId }, and doors. It counts at once, on the web and for every key */
export function setAccess(context: AppContext, admin: User, projectId: unknown, body: { dept?: unknown; userId?: unknown; doors?: unknown }) {
  const { db } = context, project = context.projects().find((p) => p.id === projectId), doors = body.doors as Doors;
  if (!project) throw new Refusal('ไม่พบแอปนี้ในบริษัทของคุณ', 404);
  if (!DOORS.includes(doors)) throw new Refusal('เลือกว่าให้ใช้ทางไหน');
  const add = db.prepare('INSERT INTO app_grants (company_id, project, dept, user_id, door, set_by, set_at) VALUES (?, ?, ?, ?, ?, ?, ?)');
  if (body.dept !== undefined) {
    const dept = departmentsOf(context, currentCompany()).find((d) => d.id === body.dept);
    if (!dept) throw new Refusal('ไม่พบแผนกนี้ในบริษัทของคุณ', 404);
    inTransaction(db, () => {
      db.prepare('DELETE FROM app_grants WHERE project = ? AND dept = ?').run(project.id, dept.id);
      for (const door of doors === 'none' ? [] : doors === 'web' ? ['web'] : ['web', 'mcp']) add.run(currentCompany(), project.id, dept.id, null, door, admin.id, nowIso());
      record(db, admin, 'access.set', project.id, { app: project.name, who: `แผนก${dept.name}`, doors: SAID[doors] });
    });
  } else {
    const person = personOf(db, body.userId), role = (db.prepare('SELECT role FROM project_members WHERE project_id = ? AND user_id = ?').get(project.id, person.id) as { role: string } | undefined)?.role;
    if (role === 'builder' && doors === 'none') throw new Refusal(`${person.display_name} สร้างแอปนี้ เอาออกได้ที่หน้าโปรเจกต์ทั้งหมด`, 409);
    if (doors === 'none') { if (role) removeMember(context, admin, project.id, person.id, {}); } else if (!role) setMember(context, admin, project.id, { userId: person.id, role: 'user' });
    inTransaction(db, () => {
      db.prepare("DELETE FROM app_grants WHERE project = ? AND user_id = ?").run(project.id, person.id);
      if (doors === 'both') add.run(currentCompany(), project.id, null, person.id, 'mcp', admin.id, nowIso());
      record(db, admin, 'access.set', project.id, { app: project.name, who: person.display_name, doors: SAID[doors] });
    });
  }
  return accessPage(context);
}
