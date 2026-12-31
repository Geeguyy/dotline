// What people ask the admin of their company for: to use an app, to have somebody in a project, a project of their own, a tool or a system. The admin says yes or no, with a line.
// A yes does the thing itself in the same step where the app can (access, member, project); a tool and a connector are written down only, until M4 brings them.
import { record } from './audit.ts';
import type { User } from './auth.ts';
import { setMember } from './builders.ts';
import { currentCompany } from './companyScope.ts';
import { notesOf, setAccess } from './capability/grants.ts';
import type { AppContext } from './context.ts';
import { personOf } from './people.ts';
import { createProject, freeId } from './projectAdmin.ts';
import { sentence } from './reviews.ts';
import { nowIso, Refusal } from './util.ts';

export const KINDS = { access: 'ขอใช้แอป', project: 'ขอโปรเจกต์', member: 'ขอเพิ่มคน', change: 'ขอเปลี่ยนโปรเจกต์', tool: 'ขอ tool', connector: 'ขอต่อระบบ' } as const;
type Kind = keyof typeof KINDS;
const DOES: Kind[] = ['access', 'member', 'project']; // a yes to these does it
type Row = { id: number; company_id: string; kind: Kind; project: string | null; person: number | null; words: string; why: string; data: string; asked_by: number; asked_at: string; result: 'yes' | 'no' | null; answer: string | null; decided_by: number | null; decided_at: string | null; askedBy: string; decidedBy: string | null; personName: string | null };
const SELECT = `SELECT requests.*, asker.display_name AS askedBy, decider.display_name AS decidedBy, someone.display_name AS personName FROM requests JOIN users AS asker ON asker.id = requests.asked_by
  LEFT JOIN users AS decider ON decider.id = requests.decided_by LEFT JOIN users AS someone ON someone.id = requests.person`;

const view = (context: AppContext, r: Row) => ({
  id: r.id, kind: r.kind, title: ownAi(r) ? 'ขอใช้แอปใน AI ของตัวเอง' : KINDS[r.kind], ownAi: ownAi(r), project: r.project, projectName: r.project ? context.projects().find((p) => p.id === r.project)?.name ?? null : null, person: r.personName, words: r.words, why: r.why, data: JSON.parse(r.data),
  ...(r.kind === 'access' && r.result === null ? { notes: notesOf(context, r.project) } : {}), askedBy: r.askedBy, askedAt: r.asked_at, state: r.result ?? 'waiting', answer: r.answer, decidedBy: r.decidedBy, decidedAt: r.decided_at, does: DOES.includes(r.kind),
});
/** they use the app already and ask for the way of their own Claude or Codex */
function ownAi(r: Pick<Row, 'kind' | 'data'>): boolean { return r.kind === 'access' && (JSON.parse(r.data) as { door?: string }).door === 'mcp'; }
const line = (x: unknown, most: number): string => { const t = typeof x === 'string' ? x.replace(/\s+/g, ' ').trim() : ''; if ([...t].length > most) throw new Refusal(`ยาวเกิน ${most} ตัวอักษร`); return t; };

export function requestsPage(context: AppContext) {
  const rows = (where: string) => (context.db.prepare(`${SELECT} WHERE requests.company_id = ? AND ${where}`).all(currentCompany()) as Row[]).map((r) => view(context, r));
  return { waiting: rows('result IS NULL ORDER BY requests.id'), decided: rows('result IS NOT NULL ORDER BY decided_at DESC LIMIT 30') };
}

/** answer: yes | no. A no always says why. doors, for an app: 'web' the page alone, 'both' also their own AI. Who asked for their own AI and is given the page alone reads that, and not a yes. ownerId: for a project, who will build it when whoever asked does not build */
export function decide(context: AppContext, admin: User, id: unknown, body: { answer?: unknown; why?: unknown; ownerId?: unknown; doors?: unknown }) {
  const row = context.db.prepare(`${SELECT} WHERE requests.id = ? AND requests.company_id = ?`).get(Number(id) || 0, currentCompany()) as Row | undefined;
  if (!row) throw new Refusal('ไม่พบคำขอนี้', 404);
  if (row.result) throw new Refusal('คำขอนี้ตอบไปแล้ว', 409);
  if (body.answer !== 'yes' && body.answer !== 'no') throw new Refusal('เลือก อนุมัติ หรือไม่อนุมัติ');
  const asksAi = ownAi(row);
  if (row.kind === 'access' && body.answer === 'yes' && !['web', 'both'].includes(String(body.doors ?? (asksAi ? '' : 'web')))) throw new Refusal('เลือกก่อนว่าให้ใช้ทางไหน: หน้าเว็บอย่างเดียว หรือใน AI ของคนนั้นด้วย');
  if (asksAi && body.answer === 'yes' && body.doors === 'web') body = { answer: 'no', why: line(body.why, 400) || 'ให้ใช้ในหน้าเว็บอย่างเดียว ยังไม่เปิดให้ใช้ใน AI ของตัวเอง' };
  const why = body.answer === 'no' ? sentence(body.why, 'บอกเหตุผลก่อน คนที่ขอจะเห็นข้อความนี้') : line(body.why, 500);
  let made: string | null = null;
  if (body.answer === 'yes') {
    if (row.kind === 'access' && body.doors === 'both') setAccess(context, admin, row.project, { userId: row.asked_by, doors: 'both' });
    else if (row.kind === 'access' || row.kind === 'member') setMember(context, admin, row.project, { userId: row.kind === 'access' ? row.asked_by : row.person, role: 'user' });
    if (row.kind === 'project') {
      const asker = personOf(context.db, row.asked_by);
      made = createProject(context, admin, { id: freeId(context), name: row.words.slice(0, 60), about: row.why.slice(0, 160), ownerId: asker.role === 'builder' ? asker.id : body.ownerId, from: 'draft' }).id;
    }
  }
  context.db.prepare('UPDATE requests SET result = ?, answer = ?, decided_by = ?, decided_at = ?, project = COALESCE(project, ?) WHERE id = ? AND result IS NULL').run(body.answer, why || null, admin.id, nowIso(), made, row.id);
  record(context.db, admin, 'request.answer', String(row.id), { kind: KINDS[row.kind], answer: body.answer, askedBy: row.askedBy, words: row.words, project: row.project, why });
  return requestsPage(context);
}
