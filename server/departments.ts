// Which department somebody is in, and who is in it. The departments of a company are named in its file (companies.ts); who is in which is a column of users, which the admin changes.
import { record } from './audit.ts';
import type { User } from './auth.ts';
import type { AppContext } from './context.ts';
import { currentCompany } from './companyScope.ts';
import type { Db } from './db.ts';
import { personOf } from './people.ts';
import { Refusal } from './util.ts';

export type Department = { id: string; name: string };
const fileOf = (context: Pick<AppContext, 'companies'>, company: string | null) => context.companies.find((c) => c.id === company);
export function departmentsOf(context: Pick<AppContext, 'companies'>, company: string | null): Department[] {
  const shown = fileOf(context, company)?.shown ?? {}, all = [shown.depts, shown.moreDepts].flatMap((x) => (Array.isArray(x) ? x as Department[] : []));
  return all.filter((d) => typeof d?.id === 'string' && typeof d?.name === 'string').map(({ id, name }) => ({ id, name }));
}
export const departmentOf = ({ db }: { db: Db }, userId: number): string | null => (db.prepare('SELECT department FROM users WHERE id = ?').get(userId) as { department: string | null } | undefined)?.department || null;
export const departmentName = (context: Pick<AppContext, 'companies'>, company: string | null, id: string): string => departmentsOf(context, company).find((d) => d.id === id)?.name ?? id;

/** who is in a department now, by name: the people a job that waits for it can be read by */
export const peopleOf = ({ db }: { db: Db }, company: string, dept: string): string[] => (db.prepare("SELECT display_name AS name FROM users WHERE company_id = ? AND department = ? AND active = 1 ORDER BY display_name").all(company, dept) as { name: string }[]).map((p) => p.name);

/** at the start: whoever nobody has put anywhere yet gets the department their company's file names, once. After that the database is the truth */
export function seedDepartments({ db, companies }: Pick<AppContext, 'db' | 'companies'>): void {
  const put = db.prepare('UPDATE users SET department = ? WHERE username = ? AND company_id = ? AND department IS NULL');
  for (const c of companies) for (const [username, dept] of Object.entries(c.deptOf)) put.run(dept, username, c.id);
  db.prepare("UPDATE users SET department = '' WHERE department IS NULL AND company_id IS NOT NULL").run();
}

/** the admin moves somebody; '' = into none. What the department opened for them goes and comes with it, at once */
export function setDepartment(context: AppContext, admin: User, id: unknown, dept: unknown) {
  const person = personOf(context.db, id), to = String(dept ?? ''), found = departmentsOf(context, currentCompany()).find((d) => d.id === to);
  if (to && !found) throw new Refusal('ไม่พบแผนกนี้ในบริษัทของคุณ', 404);
  context.db.prepare('UPDATE users SET department = ? WHERE id = ?').run(to, person.id);
  record(context.db, admin, 'person.department', person.username, { to: found?.name ?? 'ไม่อยู่แผนกไหน' });
  return { ok: true };
}
