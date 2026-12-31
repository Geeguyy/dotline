// The one way a version becomes the one real jobs use: a builder sends it with a note, and an admin of the company
// looks at what changed and either sets it live or sends it back with a reason. The person who built it never releases it.
// In the latest app the owner of the project sets a version live themselves (deliver.ts), and a request is a choice: "let a second person look first".
// There the second person approves and turns nothing on (approveReview): the owner does, also when the risk is high and their own press waited for it.
// If the owner does not wait for the answer, the request ends there (settledByOwner): nobody is left with something to decide that is already decided.
// A request is about exactly what was tested when it was sent (version_hash): when the version's cases, flow or the
// deciding code change after that, the request has expired and the builder tests and sends again. So does an approval, and one given against another version in use.
import { isPaused, ownerIdOf } from './access.ts';
import { record } from './audit.ts';
import type { User } from './auth.ts';
import { currentCompany } from './companyScope.ts';
import type { AppContext, Context } from './context.ts';
import { inTransaction } from './db.ts';
import { setLive, testOf, testedAndPassed } from './engineer.ts';
import type { PlanMap } from './plan.ts';
import { evidenceEnough, releaseView } from './releasePolicy.ts';
import { keepMarks, offWords, toBeSeen } from './important.ts';
import { GAVE, latestEval } from './evals.ts';
import { isJson, readCases, readMap, type Project } from './project.ts';
import { whoReads } from './readers.ts';
import { nowIso, Refusal } from './util.ts';
import { named } from './connectors/names.ts';
import { versionDiff } from './versionDiff.ts';
import { getLive, getVersion, listVersions, printNow } from './versions.ts';

type Row = { id: number; sent_by: number; project: string; workflow: string; version: string; version_hash: string; note: string; sent_at: string; sent_by_name: string;
  result: 'live' | 'returned' | 'expired' | null; reason: string | null; decided_at: string | null; decided_by_name: string | null;
  approved_at: string | null; approved_by_name: string | null; approved_against: string | null; approved_off: string | null };
export type ReviewState = 'waiting' | 'approved' | Exclude<Row['result'], null>;

const SELECT = `SELECT version_reviews.*, sender.display_name AS sent_by_name, decider.display_name AS decided_by_name, approver.display_name AS approved_by_name FROM version_reviews
  JOIN users AS sender ON sender.id = version_reviews.sent_by LEFT JOIN users AS decider ON decider.id = version_reviews.decided_by LEFT JOIN users AS approver ON approver.id = version_reviews.approved_by`;

// an admin's yes carries no reason (acceptReview); the owner's always does, so this tells the two apart without another column. Not one that was approved first
const byOwner = (row: Row) => row.result === 'live' && row.reason !== null && !row.approved_at;

const EXPIRED = 'เคสทดสอบ ขั้นตอน หรือโค้ดตรวจเปลี่ยนหลังส่ง คำขอนี้จึงหมดอายุ ผู้สร้างต้องทดสอบแล้วส่งใหม่';
const hashNow = (project: Project, version: string) => printNow(project, getVersion(project.workflowDir, version));
const stateOf = (context: AppContext, project: Project, row: Row): ReviewState => row.result ?? (row.version_hash !== hashNow(project, row.version) ? 'expired'
  : !row.approved_at ? 'waiting' : row.approved_against === getLive(context.db, project.workflowDir).version && sawAll(context, project, row) ? 'approved' : 'expired');
/** an important case that was taken off after the yes, or that has another last result since, was not before whoever said it */
const sawAll = (context: AppContext, project: Project, row: Row): boolean => { const seen = (row.approved_off ?? '').split(' '); return toBeSeen({ ...context, project }, row.version).every((t) => seen.includes(t.key)); };
/** can what a request is about be read? While somebody's edit by hand has a file broken it waits out of sight, and the requests of the other projects stay in sight */
const readable = (context: AppContext, project: Project, row: Row): boolean => {
  const ids = listVersions(project.workflowDir).map((v) => v.id), live = getLive(context.db, project.workflowDir).version;
  return isJson(project.casesFile) && ids.includes(row.version) && (!live || ids.includes(live));
};

export const sentence = (value: unknown, missing: string): string => {
  const said = String(value ?? '').trim();
  if (!said) throw new Refusal(missing);
  if (said.length > 1000) throw new Refusal('ยาวเกินไป เขียนไม่เกิน 1,000 ตัวอักษร');
  return said;
};

/** who made a version: the log knows the account; a version from before the log has only a name in its file */
export function authorOf(context: AppContext & { project: Project }, version: string): { id: number | null; name: string } {
  const row = context.db.prepare(`SELECT audit_log.actor_id AS id, users.display_name AS name FROM audit_log JOIN users ON users.id = audit_log.actor_id
    WHERE audit_log.company_id = ? AND audit_log.action = 'version.draft' AND audit_log.target = ? ORDER BY audit_log.id DESC LIMIT 1`).get(context.project.company, `${context.project.id}/${version}`) as { id: number; name: string } | undefined;
  return row ? { ...row } : { id: null, name: getVersion(context.project.workflowDir, version).createdBy };
}

/**
 * Who looks at a request, in the latest app: somebody who knows the work, did not ask, and did not make the version. The owner asked → every other
 * builder of the project. Another builder asked → the owner, because only they hand the project over; when the owner made that version, the other
 * builders. Nobody like that → nobody here, and it is the admin's. version left out: who it would be for a version of the asker's own.
 * Worked out when it is read, never kept: a builder who leaves takes no request with them, it goes to whoever can answer now.
 */
export function readersOf(context: AppContext, project: Project, sentBy: number, version: string | null = null): { id: number; name: string }[] {
  if (!context.config.latest) return [];
  const author = version ? authorOf({ ...context, project }, version).id : null;
  const builders = (context.db.prepare(`SELECT users.id, users.display_name AS name FROM project_members JOIN users ON users.id = project_members.user_id
    WHERE project_members.project_id = ? AND project_members.role = 'builder' AND users.role = 'builder' AND users.active = 1 AND users.id <> ? ORDER BY users.display_name`).all(project.id, sentBy) as { id: number; name: string }[]).filter((b) => b.id !== author);
  const owner = ownerIdOf(context.db, project.id);
  return sentBy !== owner && builders.some((b) => b.id === owner) ? builders.filter((b) => b.id === owner) : builders;
}
/** may this person answer this request: the admin when no builder can, else one of its readers */
const answers = (context: AppContext, user: User, project: Project, row: Row): boolean => {
  const readers = readersOf(context, project, row.sent_by, row.version);
  if (context.config.latest && [row.sent_by, authorOf({ ...context, project }, row.version).id].includes(user.id)) return false; // an admin too, who was a builder when they made it
  return user.role === 'admin' ? !readers.length : readers.some((r) => r.id === user.id);
};
/** the names a request waits for, for a page of the latest app */
const waitsFor = (context: AppContext, project: Project, row: Row) => (context.config.latest && !row.result ? { waitsFor: readersOf(context, project, row.sent_by, row.version).map((r) => r.name) } : {});

/** what a page needs to say about one request */
const view = (context: AppContext, project: Project, row: Row) => ({
  id: row.id, version: row.version, state: stateOf(context, project, row), note: row.note, sentBy: row.sent_by_name, sentAt: row.sent_at,
  reason: row.reason, decidedBy: row.decided_by_name, decidedAt: row.decided_at, ...(byOwner(row) ? { byOwner: true } : {}),
  ...(row.approved_at ? { approved: { by: row.approved_by_name, at: row.approved_at } } : {}),
});

/** a builder sends a version that is tested and passed; one request of a version waits at a time */
export function sendForReview(context: Context, user: User, body: { version?: unknown; note?: unknown }) {
  const { project, db } = context;
  const version = getVersion(project.workflowDir, String(body.version ?? ''));
  const { latest } = context.config; // there the request goes to whoever can look, not always to the admin
  testedAndPassed(context, version.id, latest ? 'ขอให้คนที่สองดูไม่ได้' : 'ส่งให้ผู้ดูแลไม่ได้');
  const note = sentence(body.note, latest ? 'บอกคนที่สองก่อนว่าเปลี่ยนอะไร และทำไม' : 'บอกผู้ดูแลก่อนว่าเปลี่ยนอะไร และทำไม');
  const waiting = db.prepare(`${SELECT} WHERE project = ? AND workflow = ? AND version = ? AND result IS NULL`).get(project.id, project.workflowId, version.id) as Row | undefined;
  const now = waiting && stateOf(context, project, waiting);
  if (now === 'approved') throw new Refusal(`${version.id} อนุมัติแล้ว เจ้าของ workflow กดเปิดใช้ได้เลย`, 409);
  if (now === 'waiting') throw new Refusal(latest ? `${version.id} ขอไปแล้ว รอคนที่สองดูอยู่` : `${version.id} ส่งไปแล้ว รอผู้ดูแลตรวจอยู่`, 409);
  inTransaction(db, () => {
    if (waiting) db.prepare("UPDATE version_reviews SET result = 'expired', decided_at = ? WHERE id = ?").run(nowIso(), waiting.id);
    db.prepare('INSERT INTO version_reviews (project, workflow, version, version_hash, note, sent_by, sent_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .run(project.id, project.workflowId, version.id, hashNow(project, version.id), note, user.id, nowIso());
    record(db, user, 'review.send', `${project.id}/${version.id}`, { project: project.name, version: version.id, note });
  });
  return lastReview(context, version.id);
}

/** the newest request about a version, or null; for the builder's pages */
export function lastReview(context: Context, version: string) {
  const { project, db } = context;
  const row = db.prepare(`${SELECT} WHERE project = ? AND workflow = ? AND version = ? ORDER BY version_reviews.id DESC LIMIT 1`).get(project.id, project.workflowId, version) as Row | undefined;
  return row && readable(context, project, row) ? { ...view(context, project, row), ...waitsFor(context, project, row) } : null;
}

// ---------- the admin's side: requests of every project of the company ----------

const COMPANY_ROWS = 'version_reviews.project IN (SELECT id FROM projects WHERE company_id = ?)';

/** every request nobody has decided and that is the admin's to answer, of projects that are here: { project, row, state } */
export function undecided(context: AppContext) {
  const rows = context.db.prepare(`${SELECT} WHERE ${COMPANY_ROWS} AND result IS NULL ORDER BY sent_at`).all(currentCompany()) as Row[];
  return rows.flatMap((row) => {
    const project = context.projects().find((p) => p.id === row.project && p.hasWorkflow);
    return project && readable(context, project, row) && !readersOf(context, project, row.sent_by, row.version).length ? [{ project, row, state: stateOf(context, project, row) }] : [];
  });
}

/** one answer the version really gave in its last test, so that whoever decides reads what employees will get, not what the maker wrote of the app */
function answerOf(context: Context, version: string): { name: string; asked: string; answer: string; way: string } | null {
  const run = latestEval(context, version), hit = run?.results.find((r) => r.right && r.expect === 'pass' && r.why.startsWith(GAVE)), asked = hit && readCases(context.project).find((c) => c.id === hit.id)?.message;
  return run && hit && asked ? { name: hit.name, asked, answer: hit.why.slice(GAVE.length), way: run.llmMode } : null;
}
/** what whoever decides reads first: what changed against the version in use, the test result, and what was decided before */
const openPage = (context: AppContext, { project, row }: { project: Project; row: Row }) => {
  const scoped: Context = { ...context, project };
  const live = getLive(context.db, project.workflowDir).version;
  const version = getVersion(project.workflowDir, row.version);
  return {
    ...view(context, project, row), ...waitsFor(context, project, row), paused: isPaused(context.db, project.id), project: { id: project.id, name: project.name, ...(project.made ? { app: 'main', about: project.about } : {}) }, live, why: version.why,
    changes: named(context, project, versionDiff(live ? getVersion(project.workflowDir, live) : null, version, readMap(project) as PlanMap | null, context.config.latest)),
    ...(project.made && context.config.latest ? { readers: whoReads(scoped, version), answer: answerOf(scoped, row.version) } : {}), test: testOf(scoped, row.version), ...(context.config.latest ? releaseView(scoped, row.version) : {}),
  };
};
const decidedPage = (context: AppContext, where: string, value: string) => {
  const nameOf = (id: string) => context.projects().find((p) => p.id === id)?.name ?? id;
  return (context.db.prepare(`${SELECT} WHERE ${where} AND result IN ('live', 'returned') ORDER BY decided_at DESC LIMIT 20`).all(value) as Row[])
    .map((row) => ({ id: row.id, project: nameOf(row.project), version: row.version, state: row.result, reason: row.reason, note: row.note, sentBy: row.sent_by_name, decidedBy: row.decided_by_name, decidedAt: row.decided_at, ...(byOwner(row) ? { byOwner: true } : {}), ...(row.approved_at ? { approved: { by: row.approved_by_name, at: row.approved_at } } : {}) }));
};

/** why this person, who would be the one to answer, may not: they asked, or they made the version; null = they may (the latest app) */
export const ownOf = (context: AppContext, user: User, project: Project, row: Row): string | null => (!context.config.latest ? null
  : row.sent_by === user.id ? 'คุณเป็นคนขอเอง' : authorOf({ ...context, project }, row.version).id === user.id ? 'คุณเป็นคนทำรุ่นนี้' : null);

/** nothing came of it yet: it waits for an answer, or was approved and waits for the owner to turn it on */
const isOpen = (state: ReviewState) => state === 'waiting' || state === 'approved';

export function reviewsPage(context: AppContext, user: User) {
  const open = undecided(context).map((r) => { const own = ownOf(context, user, r.project, r.row); return { ...openPage(context, r), ...(own ? { own } : {}) }; });
  return { waiting: open.filter((r) => isOpen(r.state)), expired: open.filter((r) => r.state === 'expired'), decided: decidedPage(context, COMPANY_ROWS, currentCompany()) };
}

/** the same for a builder, about one project: what asks them, and what somebody else has to answer (asked) */
export function projectReviews(context: Context, user: User) {
  const { project } = context;
  const all = (context.db.prepare(`${SELECT} WHERE project = ? AND workflow = ? AND result IS NULL ORDER BY sent_at`).all(project.id, project.workflowId) as Row[]).map((row) => ({ project, row, state: stateOf(context, project, row) }));
  const mine = (r: { row: Row }) => answers(context, user, project, r.row);
  return {
    waiting: all.filter((r) => isOpen(r.state) && mine(r)).map((r) => openPage(context, r)),
    asked: all.filter((r) => isOpen(r.state) && !mine(r)).map((r) => ({ ...view(context, project, r.row), ...waitsFor(context, project, r.row), mine: r.row.sent_by === user.id, made: authorOf(context, r.row.version).id === user.id })),
    expired: all.filter((r) => r.state === 'expired').map((r) => openPage(context, r)),
    decided: decidedPage(context, 'project = ?', project.id),
  };
}

/** a request of this company, undecided, that is this person's to answer; projectId: the one a builder works in. Any other is "not found" */
export function openRequest(context: AppContext, user: User, id: unknown, projectId?: string): { scoped: Context; row: Row } {
  const row = context.db.prepare(`${SELECT} WHERE version_reviews.id = ? AND ${COMPANY_ROWS}`).get(Number(id) || 0, currentCompany()) as Row | undefined;
  const project = row && context.projects().find((p) => p.id === row.project && p.hasWorkflow);
  if (!row || !project || (projectId && project.id !== projectId)) throw new Refusal('ไม่พบคำขอนี้', 404);
  if (row.result) throw new Refusal(byOwner(row) ? `${row.decided_by_name} เจ้าของ workflow ตั้ง ${row.version} ใช้จริงเองแล้ว คำขอนี้จึงปิดไป` : 'คำขอนี้ตัดสินไปแล้ว', 409);
  if (!answers(context, user, project, row)) {
    const own = row.sent_by === user.id ? 'คุณเป็นคนขอเอง' : ownOf(context, user, project, row);
    const names = readersOf(context, project, row.sent_by, row.version).map((r) => r.name).join(', ') || (own && user.role === 'admin' ? 'ผู้ดูแลอีกคนของบริษัท' : 'ผู้ดูแลของบริษัท');
    throw new Refusal(own ? `${own} จึงตอบเองไม่ได้ คำขอนี้รอ ${names}` : `คำขอนี้รอ ${names} ไม่ใช่คุณ`, 403);
  }
  return { scoped: { ...context, project }, row };
}
/** may this person read what stands behind a request: whoever answers it, and in the latest app an admin whose page shows it though it is their own */
export function readableRequest(context: AppContext, user: User, id: unknown, projectId?: string): { scoped: Context; row: Row } {
  try { return openRequest(context, user, id, projectId); } catch (error) {
    const found = context.config.latest && user.role === 'admin' ? undecided(context).find((r) => r.row.id === (Number(id) || 0)) : undefined;
    if (!found) throw error;
    return { scoped: { ...context, project: found.project }, row: found.row };
  }
}
/** and it still holds: what was sent is what would go live */
function waitingRequest(context: AppContext, user: User, id: unknown, projectId?: string) {
  const found = openRequest(context, user, id, projectId);
  if (stateOf(context, found.scoped.project, found.row) === 'expired') throw new Refusal(EXPIRED, 409);
  return found;
}

const decide = (context: AppContext, admin: User, row: Row, result: 'live' | 'returned', reason: string | null) =>
  context.db.prepare('UPDATE version_reviews SET result = ?, reason = ?, decided_by = ?, decided_at = ? WHERE id = ?').run(result, reason, admin.id, nowIso(), row.id);

/** what the person read was against this version in use; if another was set meanwhile, it is no longer true and nothing changes */
export function sameLive(context: Context, against: unknown): void {
  const live = getLive(context.db, context.project.workflowDir).version;
  if (against !== live) throw new Refusal(`รุ่นที่ใช้จริงเปลี่ยนเป็น ${live || '(ยังไม่มี)'} แล้ว เปิดหน้านี้ใหม่เพื่อดูส่วนต่างก่อนตัดสิน`, 409);
}

/**
 * The owner put this version in use without waiting for the second reader: its open request ends here, in the same transaction.
 * One about something older (expired) ends as expired, and so does one whose approval no longer held when they pressed (approved: it did; after the press nobody can tell). Requests about other versions stay: they are still a question.
 */
export function settledByOwner(context: Context, owner: User, version: string, why: string, approved = false): void {
  const { project, db } = context;
  const open = db.prepare(`${SELECT} WHERE project = ? AND workflow = ? AND version = ? AND result IS NULL`).get(project.id, project.workflowId, version) as Row | undefined;
  if (!open) return;
  if (open.version_hash === hashNow(project, version) && approved === Boolean(open.approved_at)) decide(context, owner, open, 'live', why);
  else db.prepare("UPDATE version_reviews SET result = 'expired', decided_at = ? WHERE id = ?").run(nowIso(), open.id);
}

/** the approval a version has now, given by somebody who neither asked nor made it, for exactly this content and this version in use; null = none that counts */
export function approvalOf(context: Context, version: string): { by: string; at: string; note: string; askedBy: string } | null {
  const row = context.db.prepare(`${SELECT} WHERE project = ? AND workflow = ? AND version = ? AND result IS NULL`).get(context.project.id, context.project.workflowId, version) as Row | undefined;
  return row && stateOf(context, context.project, row) === 'approved' ? { by: row.approved_by_name!, at: row.approved_at!, note: row.note, askedBy: row.sent_by_name } : null;
}

/** the latest app: whoever answers says yes. Nothing is turned on: the owner does that (deliver.ts), and may from now on · against: the version in use they compared with */
export function approveReview(context: AppContext, user: User, id: unknown, body: { against?: unknown; off?: unknown }, projectId?: string) {
  const { scoped, row } = waitingRequest(context, user, id, projectId);
  if (row.approved_at) throw new Refusal('อนุมัติไปแล้ว รอเจ้าของ workflow กดเปิดใช้', 409);
  sameLive(scoped, body.against);
  keepMarks(scoped, null);
  // off: the important cases that were taken off, as the page showed them with their last results
  const off = toBeSeen(scoped, row.version), shown = Array.isArray(body.off) ? body.off.map(String) : [], unseen = off.filter((t) => !shown.includes(t.key));
  if (unseen.length) throw new Refusal(`ยังไม่ได้อนุมัติ มีเคสสำคัญที่ถูกเอาออกซึ่งหน้านี้ยังไม่ได้แสดง: ${unseen.map((t) => `"${t.name}"`).join(', ')} เปิดหน้านี้ใหม่ อ่านผลล่าสุดของเคสก่อน`, 409);
  return inTransaction(context.db, () => {
    evidenceEnough(scoped, row.version);
    context.db.prepare('UPDATE version_reviews SET approved_by = ?, approved_at = ?, approved_against = ?, approved_off = ? WHERE id = ?').run(user.id, nowIso(), String(body.against ?? ''), off.map((t) => t.key).join(' '), row.id);
    record(context.db, user, 'review.approve', `${row.project}/${row.version}`, { project: scoped.project.name, version: row.version, askedBy: row.sent_by_name, note: row.note, ...(off.length ? { off: off.map((t) => offWords(t, row.version)) } : {}) });
    return lastReview(scoped, row.version);
  });
}

/** the app on 8982 only: an admin's yes sets the version live · against: the version in use they compared with */
export function acceptReview(context: AppContext, admin: User, id: unknown, body: { against?: unknown }) {
  const { scoped, row } = waitingRequest(context, admin, id);
  if (context.config.latest) throw new Refusal('อนุมัติไม่ใช่เปิดใช้ เจ้าของ workflow เป็นคนกดเปิดใช้หลังมีคนอนุมัติ', 403);
  sameLive(scoped, body.against);
  return inTransaction(context.db, () => {
    const now = setLive(scoped, admin, row.version, row.id);
    decide(context, admin, row, 'live', null);
    return now;
  });
}

export function returnReview(context: AppContext, admin: User, id: unknown, body: { reason?: unknown }, projectId?: string) {
  const { scoped, row } = waitingRequest(context, admin, id, projectId);
  const reason = sentence(body.reason, 'บอกผู้สร้างก่อนว่าต้องแก้อะไร');
  inTransaction(context.db, () => {
    decide(context, admin, row, 'returned', reason);
    record(context.db, admin, 'review.return', `${row.project}/${row.version}`, { project: scoped.project.name, version: row.version, reason });
  });
  return { ok: true };
}
