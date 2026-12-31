// The company's front page (หน้าบ้าน), for the people who use what the builders made: which work is open to them,
// and which of their own jobs wait for them. Nothing here says which version, model or workflow does the work.
// And its settings, for the admin: the name and the welcome line, which cards are there, and their order. Nothing else.
import { type Db } from './db.ts';
import { type Project } from './project.ts';
import { getLive, listVersions } from './versions.ts';

/** the name people see: the one the admin wrote for the front page, else the company's own */
export const companyName = (db: Db, company: string): string => (db.prepare('SELECT COALESCE(front_title, name) AS name FROM companies WHERE id = ?').get(company) as { name: string }).name;

const CARD_OFF = 'ผู้ดูแลปิดการ์ดไว้';
type Card = { status: 'active' | 'archived'; visible: 0 | 1; at: number | null };
const cardOf = (db: Db, id: string) => db.prepare('SELECT status, front_visible AS visible, front_order AS at FROM projects WHERE id = ?').get(id) as Card;

/** why a project takes no new work and has no card on the front page; null = it is open */
export function whyNotOpen(db: Db, project: Project): string | null {
  const card = cardOf(db, project.id);
  if (card.status !== 'active') return 'โปรเจกต์พักอยู่';
  if (!project.hasWorkflow) return 'ยังไม่มี workflow';
  const live = getLive(db, project.workflowDir).version;
  if (!live) return 'ยังไม่มีรุ่นที่ตั้งใช้จริง';
  if (!listVersions(project.workflowDir).some((v) => v.id === live)) return `อ่านไฟล์ของรุ่น ${live} ที่ใช้จริงไม่ออก`; // broken or taken away by hand
  return card.visible ? null : CARD_OFF;
}

// ---------- the admin's settings of it ----------
