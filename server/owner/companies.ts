// บริษัท for the owner of the app: how many people, projects and jobs each has, never which. A new company with its first admin, and a company that rests: its people may sign in and read that it does, and nothing else;
// what waits in line stays there. The test room is none of them.
import { record } from '../audit.ts';
import { createUser, hashPassword, randomPassword, type User } from '../auth.ts';
import type { AppContext } from '../context.ts';
import { inTransaction, type Db } from '../db.ts';
import { nowIso, Refusal } from '../util.ts';
import { goneCompanies } from './companyDelete.ts';

export const RESTS = 'บริษัทนี้ถูกพักไว้ งานและข้อมูลอยู่ครบ ติดต่อผู้ดูแลแอปเพื่อเปิดอีกครั้ง';
export const rests = (db: Db, company: string | null): boolean => company !== null && (db.prepare('SELECT status FROM companies WHERE id = ?').get(company) as { status: string } | undefined)?.status === 'closed';

const DAY = 86_400_000;
type Row = { id: string; name: string; status: 'active' | 'closed'; madeAt: string; people: number; admins: number; projects: number; jobs: number; held: number; lastJob: string | null; keys: number };
export function companiesPage(context: AppContext) {
  const { db } = context, from = new Date(Date.now() - 30 * DAY).toISOString(), jobs = (what: string) => `(SELECT ${what} FROM jobs JOIN projects ON projects.id = jobs.project WHERE projects.company_id = companies.id AND jobs.trial = 0`;
  return { at: nowIso(), companies: (db.prepare(`SELECT id, name, status, created_at AS madeAt, (SELECT COUNT(*) FROM users WHERE company_id = companies.id AND active = 1) AS people, (SELECT COUNT(*) FROM users WHERE company_id = companies.id AND active = 1 AND role = 'admin') AS admins,
      (SELECT COUNT(*) FROM projects WHERE company_id = companies.id AND status = 'active') AS projects, ${jobs('COUNT(*)')} AND jobs.created_at >= ?) AS jobs, ${jobs('COUNT(*)')} AND jobs.state = 'held') AS held, ${jobs('MAX(jobs.created_at)')}) AS lastJob,
      (SELECT COUNT(*) FROM mcp_keys JOIN users ON users.id = mcp_keys.user_id WHERE users.company_id = companies.id AND revoked_at IS NULL AND (mcp_keys.expires_at IS NULL OR mcp_keys.expires_at > ?)) AS keys
    FROM companies WHERE lab = 0 AND deleted_at IS NULL ORDER BY created_at, rowid`).all(from, nowIso()) as Row[]).map((r) => ({ ...r, rests: r.status === 'closed' })), gone: goneCompanies(context) };
}

const text = (x: unknown): string => String(x ?? '').replace(/\s+/g, ' ').trim();
/** the first admin gets a password that works once within a day; it is shown to the owner here and kept nowhere */
export function addCompany(context: AppContext, owner: User, body: { name?: unknown; admin?: unknown; username?: unknown }) {
  const { db } = context, name = text(body.name), admin = text(body.admin), username = text(body.username).toLowerCase();
  if (name.length < 2 || name.length > 60) throw new Refusal('ใส่ชื่อบริษัท 2 ถึง 60 ตัวอักษร');
  if (admin.length < 2 || admin.length > 60) throw new Refusal('ใส่ชื่อผู้ดูแลคนแรก 2 ถึง 60 ตัวอักษร');
  if (!/^[a-z0-9][a-z0-9-]{2,29}$/.test(username)) throw new Refusal('ชื่อที่ใช้เข้า ใช้ได้เฉพาะ a-z 0-9 และ - ยาว 3–30 ตัว');
  if (db.prepare('SELECT 1 FROM users WHERE username = ?').get(username)) throw new Refusal('ชื่อที่ใช้เข้านี้มีคนใช้แล้ว เลือกชื่ออื่น', 409);
  if (db.prepare('SELECT 1 FROM companies WHERE lower(name) = lower(?) AND deleted_at IS NULL').get(name)) throw new Refusal('มีบริษัทชื่อนี้แล้ว', 409);
  let id = ''; do id = `company-${randomPassword().slice(0, 6).toLowerCase()}`; while (db.prepare('SELECT 1 FROM companies WHERE id = ?').get(id));
  const password = randomPassword(), until = new Date(Date.now() + DAY).toISOString();
  inTransaction(db, () => {
    db.prepare('INSERT INTO companies (id, name, created_at) VALUES (?, ?, ?)').run(id, name, nowIso());
    const person = createUser(db, { username, displayName: admin, role: 'admin', password: randomPassword(), companyId: id });
    db.prepare("UPDATE users SET password_hash = ?, must_change_password = 1, temp_until = ?, department = '' WHERE id = ?").run(hashPassword(password), until, person.id);
    record(db, owner, 'company.add', id, { name });
  });
  return { id, username, tempPassword: password, until };
}
export function setCompany(context: AppContext, owner: User, id: string, body: { rests?: unknown; why?: unknown }) {
  const { db } = context, one = db.prepare('SELECT name, status FROM companies WHERE id = ? AND lab = 0 AND deleted_at IS NULL').get(id) as { name: string; status: string } | undefined, why = text(body.why).slice(0, 300);
  if (!one) throw new Refusal('ไม่พบบริษัทนี้', 404);
  if (typeof body.rests !== 'boolean') throw new Refusal('เลือกว่าพัก หรือเปิด');
  if (body.rests === (one.status === 'closed')) throw new Refusal(body.rests ? 'บริษัทนี้พักอยู่แล้ว' : 'บริษัทนี้เปิดอยู่แล้ว', 409);
  if (body.rests && !why) throw new Refusal('บอกเหตุผลที่พัก จะอยู่ในบันทึก');
  inTransaction(db, () => {
    db.prepare('UPDATE companies SET status = ? WHERE id = ?').run(body.rests ? 'closed' : 'active', id);
    record(db, owner, body.rests ? 'company.rest' : 'company.open', id, { name: one.name, ...(why ? { why } : {}) });
  });
  if (!body.rests) context.queue.kick(); // what waited goes on
  return companiesPage(context);
}
