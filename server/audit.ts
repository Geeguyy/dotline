// The company's log of who did what: set a version live, rolled back, added or closed an account, and so on.
// Only added to, never changed or removed (the schema's triggers refuse it). An admin reads their own company's.
import type { User } from './auth.ts';
import { BRANDS, type Brand } from './ai/types.ts';
import { currentCompany } from './companyScope.ts';
import type { AppContext } from './context.ts';
import type { Db } from './db.ts';
import { whoReally } from './owner/shoes.ts';
import { ROLE_NAMES, type Role } from './permissions.ts';
import { nowIso } from './util.ts';

// what each action is called on the page
export const ACTIONS: Record<string, string> = {
  // ----- made tools (made/) -----
  'made.propose': 'เสนอเครื่องมือใหม่',
  'made.build': 'กดให้สร้างและลองเครื่องมือ',
  'made.code': 'แก้โค้ดของเครื่องมือเอง',
  'made.repair': 'กดให้ซ่อมเครื่องมือ',
  'made.register': 'ลงทะเบียนเครื่องมือ',
  'made.off': 'ปิดใช้เครื่องมือ',
  'version.live': 'ตั้งรุ่นใช้จริง',
  'version.rollback': 'ย้อนรุ่นใช้จริง',
  'person.add': 'เพิ่มคน',
  'person.close': 'ปิดบัญชี',
  'person.role': 'เปลี่ยนบทบาท',
  'person.tempPassword': 'ออกรหัสชั่วคราว',
  'project.member': 'ใส่คนในโปรเจกต์',
  'project.unmember': 'เอาคนออกจากโปรเจกต์',
  'project.owner': 'เปลี่ยนเจ้าของโปรเจกต์',
  'project.add': 'สร้างโปรเจกต์',
  'project.pause': 'พักโปรเจกต์',
  'project.open': 'เปิดโปรเจกต์อีกครั้ง',
  'project.found': 'พบโฟลเดอร์โปรเจกต์ใหม่',
  'project.remove': 'เอาโปรเจกต์ออก',
  'project.restore': 'เอาโปรเจกต์กลับมา',
  'project.archive': 'เก็บโปรเจกต์เข้าที่เก็บ',
  'project.unarchive': 'เอาโปรเจกต์ออกจากที่เก็บ',
  'project.delete': 'ลบโปรเจกต์ถาวร',
  'person.reader': 'ส่งงานต่อให้เจ้าของ workflow',
  'file.write': 'บันทึกในโปรเจกต์',
  'file.remove': 'เอาออกจากโปรเจกต์',
  'file.restore': 'เอากลับเข้าโปรเจกต์',
  'front.set': 'ตั้งค่าหน้าบ้าน',
  'quota.set': 'ตั้งโควตา',
  'person.password': 'เปลี่ยนรหัสผ่านของตัวเอง',
  'review.send': 'ขอให้ตรวจรุ่น',
  'review.approve': 'อนุมัติรุ่น (ยังไม่เปิดใช้)',
  'review.return': 'ส่งรุ่นกลับให้แก้',
  'version.draft': 'ทำรุ่นร่างใหม่',
  'policy.set': 'ตั้งนโยบายส่งมอบ',
  'workflow.switch': 'ตั้งว่าทำหรือไม่ทำขั้นในผัง',
  'workflow.case': 'เพิ่มเคสทดสอบ',
  'ai.settings': 'เปลี่ยน AI ที่ใช้ได้หรือเพดานเงิน API',
  'ai.operator': 'ต่อบัญชีวิศวกรกับ AI ของเจ้าของแอป',
  // ----- M1 -----
  'request.ask': 'ขอผู้ดูแล',
  'request.answer': 'ตอบคำขอ',
  // ----- M3 -----
  'access.set': 'เปิดปิดแอปให้คน',
  'person.department': 'ย้ายแผนก',
  // -----
  'mcp.make': 'ออกรหัส MCP',
  'mcp.cancel': 'ยกเลิกรหัส MCP',
  // ----- M2: the owner of the app is in no company; what they allow is told to the one whose project it is -----
  'script.allow': 'อนุญาตสคริปต์ในเครื่อง',
  'script.end': 'เลิกอนุญาตสคริปต์ในเครื่อง',
  // ----- M4 -----
  'system.add': 'ต่อระบบของบริษัท',
  'system.change': 'แก้ระบบของบริษัท',
  'system.hostAllow': 'อนุญาตเครื่องในเครือข่าย',
  'system.hostEnd': 'เลิกอนุญาตเครื่องในเครือข่าย',
  // ----- M5 -----
  'note.approve': 'อนุมัติโน้ต',
  'note.revoke': 'ถอนการอนุมัติโน้ต',
  'skill.approve': 'อนุมัติ skill',
  'skill.revoke': 'ถอนการอนุมัติ skill',
  'case.important': 'ตั้งเคสสำคัญ',
  'holdout.set': 'เลือกเคสกันไว้',
  'compare.run': 'เทียบผล 3 แบบ',
  'note.propose': 'ให้ AI เสนอแก้โน้ต',
  'note.send': 'ส่งข้อเสนอให้ผู้ดูแล',
  'note.decide': 'ตัดสินข้อเสนอแก้โน้ต',
  'wish.answer': 'ตอบสิ่งที่คนใช้ขอ',
  'report.answer': 'ตอบเรื่องที่มีคนแจ้งปัญหา',
  'library.share': 'แบ่งให้โปรเจกต์อื่น',
  'library.take': 'หยิบจากโปรเจกต์อื่น',
  // ----- M6: what the owner of the app does; the row is in no company's log -----
  'company.add': 'สร้างบริษัท',
  'company.rest': 'พักบริษัท',
  'company.open': 'เปิดบริษัทอีกครั้ง',
  'company.delete': 'ลบบริษัท',
  'lab.make': 'เปิดบริษัททดลอง',
  'lab.clear': 'ล้างบริษัททดลอง',
  'lab.ai': 'เลือก AI ของบริษัททดลอง',
  'trouble.mark': 'บอกว่าแก้แล้ว',
  'backup.make': 'สำรองข้อมูล',
  'backup.rehearse': 'ซ้อมกู้',
  'backup.restore': 'กู้คืนข้อมูล',
  'lab.take': 'รับชุดที่ส่งเข้ามา', // no press of the app does this any more; the rows of before stay readable
  'app-agent.set': 'เปิดปิด agent ของแอป',
  'app-agent.notes': 'ให้ทีม agent ของแอปอ่านเนื้อหาโน้ต',
};

/** the row goes to the actor's own company; the owner is in none, so theirs is in no company's log. id null: nobody pressed, the app found it on the disk */
export function record(db: Db, actor: User | { id: null; companyId: string }, action: keyof typeof ACTIONS, target: string, detail: Record<string, unknown> = {}): void {
  db.prepare('INSERT INTO audit_log (company_id, actor_id, action, target, detail, at, really_by) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .run(actor.companyId, actor.id, action, target, JSON.stringify(detail), nowIso(), whoReally());
}

// the first part of an action, as the page's filter calls it
const KINDS: Record<string, string> = {
  version: 'รุ่น', review: 'การตรวจรุ่น', person: 'คนและบัญชี', project: 'โปรเจกต์และคนในโปรเจกต์', front: 'หน้าบ้าน', quota: 'โควตา', workflow: 'แผนและเคสทดสอบ', ai: 'AI ที่ใช้ได้', mcp: 'AI ภายนอก',
};

// the latest app only: there the admin says when a second person must look (releasePolicy.ts), and what is written in a project is files, so its filter has two more kinds
const LATEST_KINDS: Record<string, string> = { ...KINDS, access: 'ใครใช้แอปไหน', request: 'คำขอ', policy: 'นโยบายส่งมอบ', file: 'สิ่งที่เขียนในโปรเจกต์', script: 'สคริปต์ในเครื่อง', system: 'ระบบของบริษัท',
  case: 'เคสสำคัญ', skill: 'การอนุมัติ skill', holdout: 'เคสกันไว้', compare: 'การเทียบผล', note: 'ข้อเสนอแก้โน้ต', wish: 'สิ่งที่คนใช้ขอ', report: 'เรื่องที่มีคนแจ้งปัญหา', library: 'คลังที่ใช้ร่วมกัน', 'app-agent': 'Agent ของแอป', made: 'เครื่องมือที่สร้างขึ้น' };
const EVIDENCE: Record<string, string> = { real: 'AI จริง', recorded: 'คำตอบที่อัดไว้', 'stand-in': 'ตัวแทนในเครื่อง ไม่ใช่ AI', mixed: 'AI จริงปนคำตอบที่อัดไว้', code: 'โค้ดตรวจ ไม่ได้ถาม AI', missing: 'ไม่มีผลทดสอบ' };
/** the part of a delivery that only the latest app writes: how risky it was and what it stood on. '' for a row without it */
const stood = (d: Detail): string => [d.lost?.length ? `ด่านที่หายไป: ${d.lost.join(', ')}` : '', d.compared === false ? 'รุ่นแรก ไม่มีรุ่นก่อนให้เทียบ' : d.risk ? (d.risk === 'high' ? `เสี่ยงสูง: ${(d.reasons ?? []).join(', ')}` : 'เสี่ยงปกติ') : '', d.off?.length ? `เคสสำคัญที่ถูกเอาออก: ${d.off.join(', ')}` : '', d.unproven ? 'ย้อนโดยไม่มีหลักฐานใหม่' : '', d.letGo?.length ? `เคสสำคัญที่รุ่นนี้ทำไม่ถูก: ${d.letGo.join(', ')}` : '', d.evidence ? `หลักฐาน: ${EVIDENCE[d.evidence.kind] ?? 'ไม่รู้'}` : ''].filter(Boolean).map((t) => ` · ${t}`).join('');
const part = (d: Detail): string => (d.emergency ? ` · ฉุกเฉิน ผู้ดูแลทำ · เหตุผล: ${d.why}` : d.as === 'owner' ? `${d.approvedBy ? ` · ${d.approvedBy} อนุมัติก่อน` : ''} · เจ้าของ workflow ทำเอง · เหตุผล: ${d.why}` : d.as === 'second' ? ` · ดูให้เป็นคนที่สอง${d.askedBy ? ` ${d.askedBy} ขอไว้: ${d.note}` : ''}` : '');
const rule = (p: { mode: string; projects: string[] }): string => (p.mode === 'always' ? 'คนที่สองดูทุกครั้ง' : `คนที่สองดูเมื่อเสี่ยงสูง${p.projects.length ? ` และทุกครั้งใน ${p.projects.join(', ')}` : ''}`);

type Entry = { id: number; action: string; target: string; detail: string; at: string; actor: string | null; actorId: number; reallyBy: number | null };
type Detail = Record<string, any>;

/** what it was about, in one plain sentence: names people and projects as the pages do */
function about(row: Entry, d: Detail, person: (username: string) => string, project: (id: string) => string): string {
  const version = row.target.split('/')[1];
  switch (row.action) {
    case 'version.live': case 'version.rollback': return `${d.project}: ${d.from ? `ใช้ ${d.to} แทน ${d.from}` : `ใช้ ${d.to} เป็นรุ่นแรก`}${part(d)}${stood(d)}`;
    case 'version.draft': return `${d.project}: ${version}${d.from ? ` ทำจาก ${d.from}` : ' เป็นรุ่นแรก'} · ${d.why}`;
    case 'review.approve': return `${d.project}: ${d.version} · ${d.askedBy} ขอไว้${d.off?.length ? ` · เห็นแล้ว: ${d.off.join(', ')}` : ''}`;
    case 'review.send': return `${d.project}: ${d.version} · ${d.note}`;
    case 'review.return': return `${d.project}: ${d.version} · เหตุผล: ${d.reason}`;
    case 'person.add': return `${d.displayName} · ${ROLE_NAMES[d.role as Role] ?? d.role}`;
    case 'person.role': return `${person(row.target)}: จาก${ROLE_NAMES[d.from as Role] ?? d.from} เป็น${ROLE_NAMES[d.to as Role] ?? d.to}`;
    case 'project.member': return `${person(d.person)} ใน "${project(row.target)}" เป็น${ROLE_NAMES[d.role as Role] ?? d.role}`;
    case 'project.unmember': return `${person(d.person)} ออกจาก "${project(row.target)}"`;
    case 'project.owner': return `"${project(row.target)}" จาก ${person(d.from)} เป็น ${person(d.to)}`;
    case 'project.add': return `"${d.name}" · เจ้าของ ${person(d.owner)}`;
    case 'project.found': return `"${d.name}" มีคนวางโฟลเดอร์ ${row.target} ไว้ พักรอผู้ดูแลเปิด`;
    case 'project.remove': return `"${d.name}" · เหตุผล: ${d.why}`;
    case 'project.archive': case 'project.unarchive': return `"${d.name}"`;
    case 'project.delete': return `"${d.name}" (${row.target}) · ${Object.entries(d.numbers ?? {}).map(([k, n]) => `${k} ${n}`).join(' · ')}`;
    case 'project.restore': return `"${d.name}" กลับมาแบบพักไว้`;
    case 'script.allow': case 'script.end': return `${d.project}: ${d.name} · เจ้าของแอปเป็นคนกด${row.action === 'script.allow' ? ` สำหรับเนื้อหา ${d.print} เท่านั้น` : ''}`;
    case 'person.reader': return `งานที่รอ ${d.from} อ่าน ไปถึงเจ้าของ workflow แทน`;
    case 'file.write': case 'file.remove': case 'file.restore': return `${d.project}: ${d.what}`;
    case 'project.pause': case 'project.open': return `"${project(row.target)}"${d.emergency ? ` · ฉุกเฉิน${d.live ? ` ตอนใช้ ${d.live}` : ''} · เหตุผล: ${d.why ?? 'ไม่ได้บอก'}` : ''}`;
    case 'policy.set': return `จาก ${rule(d.from)} เป็น ${rule(d.to)} · เหตุผล: ${d.why}`;
    case 'front.set': return `${d.title ? `ชื่อ "${d.title}" · ` : ''}การ์ดที่เห็น ${d.open.join(', ') || 'ไม่มี'}${d.closed.length ? ` · ปิดไว้ ${d.closed.join(', ')}` : ''}`;
    case 'quota.set': return `${d.name} ต่อ${d.per === 'day' ? 'วัน' : 'เดือน'}: ${[d.jobs && `งาน ${d.jobs}`, d.calls && `เรียก AI ${d.calls} ครั้ง`, d.tokens && `${d.tokens} token`, d.apiUsd && `เงิน API $${d.apiUsd}`].filter(Boolean).join(' · ') || 'ไม่จำกัด'}`;
    case 'workflow.switch': return `${d.project}: ${d.name} · ${d.off ? 'ไม่ทำ' : 'ทำ'}`;
    case 'workflow.case': return `${d.project}: ${d.name}`;
    // ----- M5 -----
    case 'note.approve': case 'note.revoke': case 'skill.approve': case 'skill.revoke': return `${d.project}: "${d.name}" รุ่น ${d.version}${d.why ? ` · ${d.why}` : ''}`;
    case 'case.important': return `${d.project}: ${d.name} · ${({ change: 'สำคัญ แก้สิ่งที่ถาม', retire: 'เลิกใช้เคสสำคัญ', unmark: 'ไม่สำคัญแล้ว' } as Record<string, string>)[d.what] ?? (d.on ? 'สำคัญ' : 'ไม่สำคัญแล้ว')}${d.why ? ` · เหตุผล: ${d.why}` : ''}${d.outside ? ' · แก้นอกแอป' : ''}`;
    case 'holdout.set': return `${d.project}: ${d.on ? `กันไว้เพิ่ม ${d.n} เคส` : 'เลิกกันไว้ 1 เคส'} · รวม ${d.total} เคส`;
    case 'compare.run': return `${d.project}: ${d.live} กับ ${d.next} · ${d.cells} ช่อง · ${d.way}`;
    case 'note.propose': return `${d.project}: ${d.n} ข้อ`;
    case 'note.send': case 'note.decide': return `${d.project}: โน้ต "${d.note}"${d.answer ? ` · ${d.answer === 'taken' ? 'รับ' : 'ไม่รับ'}` : ''}${d.why ? ` · ${d.why}` : ''}`;
    case 'report.answer': return String(d.words ?? '');
    case 'wish.answer': return `${d.project}: ${d.words}`;
    case 'library.share': case 'library.take': case 'lab.take': return `${d.project}: ${d.what}`;
    case 'request.ask': return `${d.kind}${d.project ? ` "${project(d.project)}"` : ''}${d.words ? ` · ${d.words}` : ''}`;
    case 'request.answer': return `${d.answer === 'yes' ? 'อนุมัติ' : 'ไม่อนุมัติ'} · ${d.kind}${d.project ? ` "${project(d.project)}"` : ''} ของ ${d.askedBy}${d.why ? ` · ${d.why}` : ''}`;
    case 'mcp.make': case 'mcp.cancel': return `${row.target} · ของ ${d.person}${d.apps?.length ? ` · ใช้กับ ${d.apps.join(', ')}` : ''}`;
    case 'access.set': return `"${d.app}" · ${d.who}: ${d.doors}`;
    case 'person.department': return `${person(row.target)}: ${d.to === 'ไม่อยู่แผนกไหน' ? d.to : `แผนก${d.to}`}`;
    case 'app-agent.notes': return `"${d.name}" · ${d.on ? 'อ่านเนื้อหาโน้ตได้' : 'ไม่ให้อ่านเนื้อหาโน้ต'}`;
    case 'app-agent.set': return `"${d.name}" · ${d.on ? `เปิด${d.people ? ` ให้ ${d.people.join(', ')}` : ' ให้ทุกคนที่สร้าง'}` : 'ปิด'}`;
    case 'ai.settings': return aiChange(d);
    case 'system.add': case 'system.change': return `"${d.name}" · ${d.kind} · ${d.host}${d.project ? ` · เฉพาะ "${d.project}"` : ''} · รหัส: ${d.secret}`;
    case 'system.hostAllow': case 'system.hostEnd': return `${row.target} · เจ้าของแอปเป็นคนกด`;
    default: return row.action.startsWith('person.') ? person(row.target) : row.target;
  }
}

function aiChange(d: Detail): string {
  const said = (x: Detail | undefined) => `${(x?.allowed ?? []).map((b: string) => BRANDS[b as Brand] ?? b).join(', ') || 'ไม่เปิดยี่ห้อไหน'} · เพดาน $${x?.apiDailyCapUsd ?? 0} ต่อวัน${x?.employees ? ` · พนักงานได้ ${x.employees === 'claude-api' ? 'Claude API' : 'ตัวแทนในเครื่อง'}${x.key ? ' · มีรหัส API แล้ว' : ''}` : ''}`;
  return `จาก ${said(d.from)} เป็น ${said(d.to)}`;
}

function entries(context: AppContext, where: string, values: (string | number | null)[], limit: number) {
  const { db } = context;
  const rows = db.prepare(`
    SELECT audit_log.id, audit_log.action, audit_log.target, audit_log.detail, audit_log.at, users.display_name AS actor, users.id AS actorId, audit_log.really_by AS reallyBy
    FROM audit_log LEFT JOIN users ON users.id = audit_log.actor_id
    WHERE audit_log.company_id = ? ${where} ORDER BY audit_log.id DESC LIMIT ${limit}`).all(currentCompany(), ...values) as Entry[];
  const people = new Map((db.prepare('SELECT username, display_name AS name FROM users WHERE company_id = ?').all(currentCompany()) as { username: string; name: string }[]).map((p) => [p.username, p.name]));
  const projects = new Map(context.projects().map((p) => [p.id, p.name]));
  return rows.map(({ reallyBy, ...r }) => {
    const detail = JSON.parse(r.detail) as Detail;
    if (r.actor === null && /^(?:script|system)\./.test(r.action)) r.actor = 'เจ้าของแอป'; // no account of this company, and no name of one of the owner's
    return { ...r, ...(reallyBy ? { really: 'เจ้าของแอป' } : {}), what: ACTIONS[r.action] ?? r.action, about: about(r, detail, (u) => people.get(u) ?? u, (id) => projects.get(id) ?? id), detail };
  });
}

/** this company's log, newest first; filter by a person (actor id) or a kind of action ("person", "version", ...) */
export function readLog(context: AppContext, query: URLSearchParams) {
  const actor = Number(query.get('person')) || null;
  const kind = (query.get('kind') ?? '').replace(/[^a-z-]/g, '');
  const people = context.db.prepare('SELECT DISTINCT users.id, users.display_name AS name FROM audit_log JOIN users ON users.id = audit_log.actor_id WHERE audit_log.company_id = ? ORDER BY name').all(currentCompany());
  return { kinds: context.config.latest ? LATEST_KINDS : KINDS, people, limit: LOG_LIMIT, rows: entries(context, "AND (? IS NULL OR audit_log.actor_id = ?) AND (? = '' OR audit_log.action LIKE ? || '.%')", [actor, actor, kind, kind], LOG_LIMIT) };
}
const LOG_LIMIT = 200;

// ---------- read again by other pages of the latest app; nothing is kept twice ----------

/** the last times a version was put in use anywhere in this company, and what each stood on: for the page of the policy */
export function deliveriesOf(context: AppContext, limit: number) {
  return entries(context, "AND audit_log.action IN ('version.live', 'version.rollback')", [], limit).map(({ id, at, actor, action, detail: d }) => ({
    id, at, by: actor, project: d.project as string, from: (d.from || null) as string | null, to: d.to as string, back: action === 'version.rollback',
    as: (d.as ?? null) as string | null, why: (d.why ?? d.note ?? null) as string | null, askedBy: (d.askedBy ?? null) as string | null, approvedBy: (d.approvedBy ?? null) as string | null,
    risk: (d.risk ?? null) as string | null, reasons: (d.reasons ?? []) as string[], lost: (d.lost ?? null) as string[] | null, compared: d.compared !== false, needed: d.needed === true, evidence: (d.evidence?.kind ?? null) as string | null,
  }));
}

/** what an admin did to one project in an emergency, newest first: its workflow owner reads it on the page of versions */
export function emergenciesOf(context: AppContext, projectId: string, limit = 3) {
  return entries(context, "AND audit_log.action IN ('version.rollback', 'project.pause') AND (audit_log.target = ? OR audit_log.target LIKE ? || '/%') AND json_extract(audit_log.detail, '$.emergency') = 1", [projectId, projectId], limit)
    .map(({ id, at, actor, action, detail: d }) => ({ id, at, by: actor, pause: action === 'project.pause', from: (d.from ?? d.live ?? null) as string | null, to: (d.to ?? null) as string | null, why: (d.why ?? null) as string | null }));
}
