// The company's people, for its admin: add someone (they get a temporary password shown once), close an account
// (never deleted; their sessions stop at once because every request checks the account is open), change a role,
// give a new temporary password. Only people of the admin's own company; anyone else is "not found".
// Every change is in the company's log (audit.ts).
import { handOver } from './readers.ts';
import { record } from './audit.ts';
import { createUser, hashPassword, randomPassword, type User } from './auth.ts';
import { currentCompany } from './companyScope.ts';
import type { AppContext } from './context.ts';
import { inTransaction, type Db } from './db.ts';
import { ROLE_NAMES, type Role } from './permissions.ts';
import { nowIso, Refusal } from './util.ts';

const COMPANY_ROLES: Role[] = ['user', 'builder', 'admin'];
const TEMP_HOURS = 24;

type PersonRow = { id: number; username: string; display_name: string; role: Role; active: number; must_change_password: number };

/** a person of this company, or "not found" */
export function personOf(db: Db, id: unknown): PersonRow {
  const row = db.prepare('SELECT id, username, display_name, role, active, must_change_password FROM users WHERE id = ? AND company_id = ?').get(Number(id), currentCompany()) as PersonRow | undefined;
  if (!row) throw new Refusal('ไม่พบคนนี้ในบริษัทของคุณ', 404);
  return row;
}

const openAdmins = (db: Db) => (db.prepare("SELECT COUNT(*) AS n FROM users WHERE company_id = ? AND role = 'admin' AND active = 1").get(currentCompany()) as { n: number }).n;

/** the projects that were taken out (projectAdmin.ts removeProject): paused, and their folder is in Deleted. Nobody has to look after one until it is brought back */
const takenOut = (context: AppContext) => { const here = new Set(context.projects().map((p) => p.id)); return (row: { id: string; status: string }) => row.status === 'archived' && !here.has(row.id); };

/** a project always has an owner who can look after it: whoever owns one is replaced first */
function noProjectOwned(context: AppContext, id: number, cannot: string): void {
  const out = takenOut(context);
  const owns = (context.db.prepare('SELECT id, name, status FROM projects WHERE owner_id = ? AND company_id = ?').all(id, currentCompany()) as { id: string; name: string; status: string }[]).filter((p) => !out(p));
  if (owns.length) throw new Refusal(`${cannot} เพราะเป็นเจ้าของโปรเจกต์ ${owns.map((o) => o.name).join(', ')} ย้ายเจ้าของก่อน งานจะได้ไม่ค้าง`, 409);
}

export function listPeople(context: AppContext) {
  const rows = context.db.prepare(`SELECT users.id, username, display_name AS displayName, role, active, NULLIF(department, '') AS department, must_change_password AS mustChange,
      (SELECT MAX(created_at) FROM sessions WHERE sessions.user_id = users.id) AS lastLogin
    FROM users WHERE company_id = ? ORDER BY active DESC, role, display_name`).all(currentCompany()) as (Record<string, unknown> & { id: number; role: Role })[];
  const projects = context.db.prepare(`SELECT project_members.user_id AS userId, projects.id, projects.name, projects.status, project_members.role, projects.owner_id = project_members.user_id AS owns FROM project_members
    JOIN projects ON projects.id = project_members.project_id WHERE projects.company_id = ?`).all(currentCompany()) as { userId: number; id: string; name: string; status: string; role: string; owns: number }[];
  const out = takenOut(context), byDept = context.db.prepare("SELECT app_grants.dept, projects.id, projects.name FROM app_grants JOIN projects ON projects.id = app_grants.project WHERE app_grants.company_id = ? AND dept IS NOT NULL AND door = 'web'").all(currentCompany()) as { dept: string; id: string; name: string }[];
  return rows.map((r) => ({ ...r, ...(context.config.latest ? { byDepartment: byDept.filter((g) => g.dept === r.department && !projects.some((p) => p.userId === r.id && p.id === g.id)).map(({ id, name }) => ({ id, name })) } : {}), roleName: ROLE_NAMES[r.role], active: r.active === 1, mustChange: r.mustChange === 1, projects: projects.filter((p) => p.userId === r.id && !out(p)).map(({ userId: _, status: _s, owns, ...p }) => ({ ...p, owns: owns === 1 })) }));
}

/** a temporary password: shown once to the admin, works once, within 24 hours, then the person must set their own */
function giveTemp(db: Db, id: number): string {
  const temp = randomPassword();
  const until = new Date(Date.now() + TEMP_HOURS * 3_600_000).toISOString();
  db.prepare('UPDATE users SET password_hash = ?, must_change_password = 1, temp_until = ? WHERE id = ?').run(hashPassword(temp), until, id);
  db.prepare('UPDATE sessions SET expires_at = created_at WHERE user_id = ?').run(id);
  return temp;
}

export function addPerson(context: AppContext, admin: User, body: { username?: unknown; displayName?: unknown; role?: unknown }) {
  const username = String(body.username ?? '').trim().toLowerCase();
  const displayName = String(body.displayName ?? '').trim().slice(0, 60);
  const role = body.role as Role;
  if (!/^[a-z0-9][a-z0-9-]{2,29}$/.test(username)) throw new Refusal('ชื่อผู้ใช้ใช้ได้เฉพาะ a-z 0-9 และ - ยาว 3–30 ตัว');
  if (!displayName) throw new Refusal('ใส่ชื่อที่จะแสดง');
  if (!COMPANY_ROLES.includes(role)) throw new Refusal('บทบาทต้องเป็น ผู้ใช้ ผู้สร้าง หรือผู้ดูแล');
  if (context.db.prepare('SELECT 1 FROM users WHERE username = ?').get(username)) throw new Refusal('ชื่อผู้ใช้นี้มีคนใช้แล้ว', 409);
  const person = createUser(context.db, { username, displayName, role, password: randomPassword(), companyId: currentCompany() });
  const tempPassword = giveTemp(context.db, person.id);
  record(context.db, admin, 'person.add', username, { role, displayName });
  return { person: { id: person.id, username, displayName, role }, tempPassword, note: `รหัสชั่วคราวแสดงครั้งนี้ครั้งเดียว ใช้ได้ครั้งเดียวภายใน ${TEMP_HOURS} ชั่วโมง` };
}

export function closePerson(context: AppContext, admin: User, id: unknown) {
  const person = personOf(context.db, id);
  if (!person.active) throw new Refusal('บัญชีนี้ปิดอยู่แล้ว', 409);
  if (person.id === admin.id) throw new Refusal('ปิดบัญชีของตัวเองไม่ได้ ให้ผู้ดูแลคนอื่นปิด', 409);
  if (person.role === 'admin' && openAdmins(context.db) <= 1) throw new Refusal('ปิดไม่ได้ บริษัทต้องมีผู้ดูแลอย่างน้อย 1 คน', 409);
  noProjectOwned(context, person.id, 'ปิดไม่ได้');
  context.db.prepare('UPDATE users SET active = 0 WHERE id = ?').run(person.id);
  record(context.db, admin, 'person.close', person.username, {});
  const handed = handOver(context, admin); // what waited for them goes to the owner of its workflow
  return { ok: true, handed };
}

export function changeRole(context: AppContext, admin: User, id: unknown, role: unknown) {
  const person = personOf(context.db, id);
  if (!COMPANY_ROLES.includes(role as Role)) throw new Refusal('บทบาทต้องเป็น ผู้ใช้ ผู้สร้าง หรือผู้ดูแล');
  if (person.role === 'admin' && role !== 'admin' && openAdmins(context.db) <= 1) throw new Refusal('เปลี่ยนไม่ได้ บริษัทต้องมีผู้ดูแลอย่างน้อย 1 คน', 409);
  if (role === 'user') noProjectOwned(context, person.id, 'เปลี่ยนเป็นผู้ใช้ไม่ได้');
  const inProjects = (as: string) => (context.db.prepare(`SELECT projects.name FROM project_members JOIN projects ON projects.id = project_members.project_id
    WHERE user_id = ? AND project_members.role = ? AND projects.company_id = ? ORDER BY projects.name`).all(person.id, as, currentCompany()) as { name: string }[]).map((p) => p.name);
  const built = inProjects('builder');
  inTransaction(context.db, () => {
    context.db.prepare('UPDATE users SET role = ? WHERE id = ?').run(role as Role, person.id);
    // someone who is now a user builds nothing in any project either
    if (role === 'user') context.db.prepare("UPDATE project_members SET role = 'user' WHERE user_id = ?").run(person.id);
    record(context.db, admin, 'person.role', person.username, { from: person.role, to: role });
  });
  // the role in the company does not bring a project back: say which ones the admin has to give again
  const stopped = role === 'user' ? built : [];
  const giveAgain = role === 'builder' && person.role === 'user' ? inProjects('user') : [];
  return {
    ok: true, stopped, giveAgain,
    note: giveAgain.length ? `${person.display_name} เป็นผู้สร้างแล้ว แต่ยังเป็นแค่ผู้ใช้ในโปรเจกต์ ${giveAgain.join(', ')} ถ้าจะให้สร้างในโปรเจกต์นั้น ต้องมอบโปรเจกต์ให้อีกครั้ง`
      : stopped.length ? `${person.display_name} เป็นผู้ใช้แล้ว จึงสร้างไม่ได้อีกในโปรเจกต์ ${stopped.join(', ')}` : '',
  };
}

export function newTempPassword(context: AppContext, admin: User, id: unknown) {
  const person = personOf(context.db, id);
  // a temporary password lets whoever holds it take the account: never for oneself (that skips the current password),
  // and never from a session that proved no password itself
  if (admin.trial) throw new Refusal('เข้ามาด้วยปุ่มทดลองที่ไม่ใส่รหัส จึงออกรหัสให้คนอื่นไม่ได้ เข้าด้วยชื่อและรหัสผ่านก่อน', 403);
  if (person.id === admin.id) throw new Refusal('ออกรหัสชั่วคราวให้ตัวเองไม่ได้ เปลี่ยนรหัสของตัวเองที่เมนูบัญชี', 409);
  if (!person.active) throw new Refusal('บัญชีนี้ปิดแล้ว ออกรหัสให้ไม่ได้', 409);
  const tempPassword = giveTemp(context.db, person.id);
  record(context.db, admin, 'person.tempPassword', person.username, { at: nowIso() });
  return { tempPassword, note: `แสดงครั้งเดียว ใช้ได้ครั้งเดียวภายใน ${TEMP_HOURS} ชั่วโมง เข้าแล้วต้องตั้งรหัสของตัวเอง` };
}
