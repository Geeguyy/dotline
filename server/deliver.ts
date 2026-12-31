// ส่งมอบ, in the latest app only (routes.ts latestOnly): the owner of a project (the workflow owner) sets their own version live and goes back.
// The conditions are the ones a request to the admin has: tested and passed on exactly what it is now, a reason, the log.
// Before pressing, the page says what changes for whom (deliveryPage). An admin can still go back when something is wrong, and pause a project.
import { ownerIdOf } from './access.ts';
import type { User } from './auth.ts';
import type { Context } from './context.ts';
import { inTransaction } from './db.ts';
import { latestEval } from './evals.ts';
import { importantLost, keepMarks } from './important.ts';
import { evidenceEnough, evidenceOf, needsOf, ownerMayDeliver, releaseFacts, releaseView } from './releasePolicy.ts';
import { rollback, setLive, testedAndPassed, testOf } from './engineer.ts';
import { whyNotOpen } from './front.ts';
import type { PlanMap } from './plan.ts';
import { readMap } from './project.ts';
import { versionEvidence } from './reviewEvidence.ts';
import { approvalOf, lastReview, readersOf, sameLive, sentence, settledByOwner } from './reviews.ts';
import { whoReads } from './readers.ts';
import { Refusal } from './util.ts';
import { named } from './connectors/names.ts';
import { versionDiff } from './versionDiff.ts';
import { getLive, getVersion, VERSION_OF_JOB } from './versions.ts';

/** why it cannot be set live now, in the words the press itself would answer; null = it can */
function whyNot(context: Context, version: string): string | null {
  try { testedAndPassed(context, version, 'ตั้งใช้จริงไม่ได้'); evidenceEnough(context, version); return null; } catch (error) { if (error instanceof Refusal) return error.message; throw error; }
}

/** who and which jobs a change of version touches: counted, never guessed */
export function reach({ db, project }: Context) {
  const people = db.prepare(`SELECT project_members.role, COUNT(*) AS n FROM project_members JOIN users ON users.id = project_members.user_id
    WHERE project_members.project_id = ? AND users.active = 1 GROUP BY project_members.role`).all(project.id) as { role: string; n: number }[];
  const month = new Date(Date.now() - 30 * 86_400_000).toISOString();
  const lately = db.prepare('SELECT COUNT(*) AS jobs, COUNT(DISTINCT created_by) AS people FROM jobs WHERE project = ? AND trial = 0 AND created_at >= ?').get(project.id, month) as { jobs: number; people: number };
  // a job that has drafted once keeps its version to the end; one that has not takes the version in use when its turn comes
  const open = db.prepare(`SELECT SUM(version IS NOT NULL) AS keeps, SUM(version IS NULL) AS takes FROM (SELECT ${VERSION_OF_JOB} AS version FROM jobs
    WHERE jobs.project = ? AND jobs.trial = 0 AND jobs.state IN ('queued', 'running', 'asking', 'waiting', 'held'))`).get(project.id) as { keeps: number | null; takes: number | null };
  const { n: byDept } = db.prepare(`SELECT COUNT(DISTINCT users.id) AS n FROM users JOIN app_grants ON app_grants.dept = users.department AND users.department <> '' AND app_grants.door = 'web' WHERE app_grants.project = ? AND users.company_id = app_grants.company_id AND users.active = 1 AND users.role <> 'admin'
    AND NOT EXISTS (SELECT 1 FROM project_members WHERE project_id = app_grants.project AND user_id = users.id)`).get(project.id) as { n: number };
  const of = (role: string) => (people.find((p) => p.role === role)?.n ?? 0) + (role === 'user' ? byDept : 0);
  return { users: of('user'), builders: of('builder'), jobs30: lately.jobs, people30: lately.people, keeps: open.keeps ?? 0, takes: open.takes ?? 0, closed: whyNotOpen(db, project) };
}

/** what the page says before anyone presses */
export function deliveryPage(context: Context, user: User, versionId: string | null) {
  const { db, project } = context;
  const version = getVersion(project.workflowDir, versionId ?? '');
  const live = getLive(db, project.workflowDir);
  const owner = db.prepare('SELECT display_name AS name FROM users WHERE id = ?').get(ownerIdOf(db, project.id)) as { name: string } | undefined;
  return {
    version: version.id, why: version.why, live: live.version, previous: live.previous, setBy: live.setBy, setAt: live.setAt, owner: owner?.name ?? null,
    second: readersOf(context, project, user.id, version.id).map((r) => r.name), ...releaseView(context, version.id), // who would look at it if this person asked; empty = the admin
    cannot: whyNot(context, version.id), test: testOf(context, version.id), review: lastReview(context, version.id), reach: reach(context), ...(project.made ? { readers: whoReads(context, version) } : {}),
    changes: named(context, project, versionDiff(live.version ? getVersion(project.workflowDir, live.version) : null, version, readMap(project) as PlanMap | null, true)),
    evidence: versionEvidence(context, version.id),
  };
}

/** going back is always allowed, and the log says so when no test of today stands behind it, and which important case it lets go */
function proofOfBack(context: Context, version: string): { unproven?: true; letGo?: string[] } {
  const test = latestEval(context, version), letGo = context.config.latest ? importantLost(context, version).filter((l) => l.verdict === 'wrong').map((l) => l.name) : [];
  return { ...(test?.fresh && test.passed ? {} : { unproven: true as const }), ...(letGo.length ? { letGo } : {}) };
}
const WHY = 'เขียนเหตุผลก่อน ข้อความนี้ลงบันทึกของบริษัท';

/** against: the version in use the page compared with. The check, the new version and the end of an open request are one transaction */
export function deliver(context: Context, owner: User, body: { version?: unknown; reason?: unknown; against?: unknown }) {
  const version = getVersion(context.project.workflowDir, String(body.version ?? '')).id, why = sentence(body.reason, WHY);
  keepMarks(context, null);
  return inTransaction(context.db, () => {
    sameLive(context, body.against);
    testedAndPassed(context, version, 'ตั้งใช้จริงไม่ได้');
    ownerMayDeliver(context, owner, version);
    const yes = approvalOf(context, version), now = setLive(context, owner, version, null, { as: 'owner', why, ...releaseFacts(context, version), ...(yes ? { approvedBy: yes.by, note: yes.note } : {}) });
    settledByOwner(context, owner, version, why, Boolean(yes));
    return now;
  });
}

/**
 * Back to the version before: the owner's, and the admin's in an emergency, when something is wrong and nobody else is there. In the latest app both
 * say why and name the version they saw, so a second press does not swap it back, and both only go back: after going back the version before is
 * the newer one, and putting that in use again is handing it over, with a test that holds today. No second person: it was trusted when it was in use.
 * In the app on 8982 the admin's way is as it always was.
 */
export function goBack(context: Context, user: User, body: { reason?: unknown; against?: unknown }) {
  const admin = user.role === 'admin', { latest } = context.config;
  const why = admin && !latest ? '' : sentence(body.reason, WHY);
  return inTransaction(context.db, () => {
    if (latest || body.against !== undefined) sameLive(context, body.against);
    if (admin && !latest) return rollback(context, user);
    const live = getLive(context.db, context.project.workflowDir);
    if (live.previous && Number(live.previous.slice(1)) > Number(live.version.slice(1))) throw new Refusal(`${live.previous} ใหม่กว่า ${live.version} ที่ใช้อยู่ ถ้าจะใช้อีกครั้ง ${admin ? 'ให้เจ้าของ workflow ส่งมอบ' : `กด "ส่งมอบ ${live.previous}" ที่หน้ารุ่น`}`, 409);
    // what the version before does not have: the checks that go away with it, named in the log
    const facts = live.previous ? { lost: needsOf(context, live.previous).risk.reasons, evidence: evidenceOf(context, live.previous), environment: context.config.environment, ...proofOfBack(context, live.previous) } : {};
    if (admin) return rollback(context, user, { as: 'admin', emergency: true, why, ...facts });
    const now = rollback(context, user, { as: 'owner', why, ...facts });
    settledByOwner(context, user, now.version, why);
    return now;
  });
}
