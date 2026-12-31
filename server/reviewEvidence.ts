// What stands behind a version somebody may set live (the admin's review page, and the owner's ส่งมอบ in the latest app):
// the two versions on the same test cases, one by one, and how many real jobs each version did. Counted from what is kept already (the last test of each version, jobs, decisions). Read only: nothing is run.
import type { AppContext, Context } from './context.ts';
import { latestEval, type CaseResult } from './evals.ts';
import { readCases } from './project.ts';
import type { User } from './auth.ts';
import { readableRequest } from './reviews.ts';
import { Refusal } from './util.ts';
import { getLive, VERSION_OF_JOB } from './versions.ts';

const side = (r: CaseResult) => ({ got: r.got, why: r.why, right: r.right });

/** a request that is this person's to answer, or stands on their page as their own; any other is "not found" */
export function reviewEvidence(context: AppContext, user: User, id: unknown, projectId?: string) {
  let found;
  try { found = readableRequest(context, user, id, projectId); } catch { throw new Refusal('ไม่พบคำขอนี้', 404); }
  return { id: found.row.id, ...versionEvidence(found.scoped, found.row.version) };
}

/** a version against the one in use */
export function versionEvidence(context: Context, version: string) {
  const { project } = context;
  const live = getLive(context.db, project.workflowDir).version || null;
  const asked = latestEval(context, version), now = live ? latestEval(context, live) : null;
  const messageOf = new Map(readCases(project).map((c) => [c.id, c.message])), important = new Set(readCases(project).filter((c) => c.important).map((c) => c.id));
  const before = new Map((now?.results ?? []).map((r) => [r.id, r]));
  const rows = (asked?.results ?? []).map((r) => {
    const was = before.get(r.id);
    const kind = !was ? 'only' : was.right === r.right ? (r.right ? 'right' : 'wrong') : r.right ? 'better' : 'worse';
    return { id: r.id, name: r.name, message: messageOf.get(r.id) ?? '', expect: r.expect, kind, ...(important.has(r.id) ? { important: true } : {}), before: was ? side(was) : null, after: side(r) };
  });
  // cases about a step the version in use has and this one does not: setting it live takes that step away.
  // A version that was never tested says nothing about its steps
  const gone = (asked ? now?.results ?? [] : []).filter((r) => !asked?.results.some((x) => x.id === r.id))
    .map((r) => ({ id: r.id, name: r.name, message: messageOf.get(r.id) ?? '', expect: r.expect, kind: 'gone', before: side(r), after: null }));
  const jobs = context.db.prepare(`SELECT version, COUNT(*) AS jobs, SUM(back) AS sentBack FROM (
      SELECT ${VERSION_OF_JOB} AS version, EXISTS (SELECT 1 FROM approvals WHERE approvals.job_id = jobs.id AND approvals.decision = 'return') AS back
      FROM jobs WHERE jobs.project = ? AND jobs.trial = 0) WHERE version IS NOT NULL GROUP BY version`).all(project.id) as { version: string; jobs: number; sentBack: number }[];
  const number = (v: string) => Number(v.slice(1));
  return {
    version, live,
    // fresh: false = the cases or the version changed after the live version was tested, so its side is an old result
    tested: now && { version: now.version, fresh: now.fresh, runAt: now.runAt },
    cases: [...rows, ...gone],
    jobs: [...new Set([version, ...(live ? [live] : []), ...jobs.map((j) => j.version)])].sort((a, b) => number(b) - number(a))
      .map((v) => ({ version: v, jobs: 0, sentBack: 0, ...jobs.find((j) => j.version === v) })),
  };
}
