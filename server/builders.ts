// The company's workflow builders, for its admin: what each one looks after and how it stands (work, not a ranking),
// and giving, moving or taking back a project. Taking a project back from its owner needs a new owner first,
// so no project is left with nobody responsible. Only people and projects of the admin's own company.
import { handOver } from './readers.ts';
import { ownerIdOf } from './access.ts';
import { record } from './audit.ts';
import type { User } from './auth.ts';
import type { AppContext } from './context.ts';
import { personOf } from './people.ts';
import { Refusal } from './util.ts';

const projectOfCompany = (context: AppContext, projectId: unknown) => {
  const project = context.projects().find((p) => p.id === projectId);
  if (!project) throw new Refusal('ไม่พบโปรเจกต์นี้ในบริษัทของคุณ', 404);
  return project;
};

const ownerOf = (context: AppContext, projectId: string) => ownerIdOf(context.db, projectId);

/** give a project to a builder, or change someone's role in it (builder or user) */
export function setMember(context: AppContext, admin: User, projectId: unknown, body: { userId?: unknown; role?: unknown }) {
  const project = projectOfCompany(context, projectId);
  const person = personOf(context.db, body.userId);
  const role = body.role;
  if (role !== 'user' && role !== 'builder') throw new Refusal('บทบาทในโปรเจกต์ต้องเป็น ผู้ใช้ หรือผู้สร้าง');
  if (!person.active) throw new Refusal('บัญชีนี้ปิดอยู่', 409);
  if (role === 'builder' && person.role === 'user') throw new Refusal(`${person.display_name} มีบทบาทเป็นผู้ใช้ในบริษัท เปลี่ยนบทบาทเป็นผู้สร้างก่อน`, 409);
  if (role === 'user' && ownerOf(context, project.id) === person.id) throw new Refusal(`${person.display_name} เป็นเจ้าของโปรเจกต์นี้ เลือกเจ้าของใหม่ก่อน งานจะได้ไม่ค้าง`, 409);
  context.db.prepare(`INSERT INTO project_members (project_id, user_id, role) VALUES (?, ?, ?) ON CONFLICT(project_id, user_id) DO UPDATE SET role = excluded.role`).run(project.id, person.id, role);
  record(context.db, admin, 'project.member', project.id, { person: person.username, role });
  return { ok: true };
}

/** take a project back from someone; from its owner only with a new owner (a builder of this company) named in the same step */
export function removeMember(context: AppContext, admin: User, projectId: unknown, userId: unknown, body: { newOwner?: unknown }) {
  const project = projectOfCompany(context, projectId);
  const person = personOf(context.db, userId);
  if (ownerOf(context, project.id) === person.id) {
    if (body.newOwner === undefined) throw new Refusal(`${person.display_name} เป็นเจ้าของโปรเจกต์นี้ เลือกเจ้าของใหม่ก่อน งานจะได้ไม่ค้าง`, 409);
    const next = personOf(context.db, body.newOwner);
    if (next.role !== 'builder' || !next.active || next.id === person.id) throw new Refusal('เจ้าของใหม่ต้องเป็นผู้สร้าง workflow ที่ยังใช้งานอยู่ของบริษัทนี้', 409);
    context.db.prepare(`INSERT INTO project_members (project_id, user_id, role) VALUES (?, ?, 'builder') ON CONFLICT(project_id, user_id) DO UPDATE SET role = 'builder'`).run(project.id, next.id);
    context.db.prepare('UPDATE projects SET owner_id = ? WHERE id = ?').run(next.id, project.id);
    record(context.db, admin, 'project.owner', project.id, { from: person.username, to: next.username });
  }
  context.db.prepare('DELETE FROM project_members WHERE project_id = ? AND user_id = ?').run(project.id, person.id);
  record(context.db, admin, 'project.unmember', project.id, { person: person.username });
  handOver(context, admin);
  return { ok: true };
}
