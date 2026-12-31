// Every API address in one table, each with the permission it needs.
// The router checks the permission before the handler runs, so no handler can forget it.
import path from 'node:path';
import type { User } from './auth.ts';
import type http from 'node:http';
import type { AppContext, Context } from './context.ts';
import * as engineer from './engineer.ts';
import { latestRows } from './dbView.ts';
import { readLog } from './audit.ts';
import * as projectAdmin from './projectAdmin.ts';
import * as projectStore from './projectStore.ts';
import * as builders from './builders.ts';
import * as people from './people.ts';
import * as reviews from './reviews.ts';
import * as deliver from './deliver.ts';
import { policyPage, savePolicy } from './releasePolicy.ts';
import { reviewEvidence } from './reviewEvidence.ts';
import { versionList } from './versionRecord.ts';
import { saveQuota } from './quota.ts';
import { usageView } from './usageTrend.ts';
import { projectCards } from './projectList.ts';
import * as jobs from './jobs.ts';
import { freshen } from './local/ready.ts';
import * as jobRead from './jobRead.ts';
import * as jobDecide from './jobDecide.ts';
import * as aiSettings from './aiSettings.ts';
import * as mcpKeys from './mcpKeys.ts';
import { M1_ROUTES } from './routes/m1-app.ts';
import { M3_ROUTES } from './routes/m3-own-ai.ts';
import { M2_OWNER_ROUTES, M2_ROUTES } from './routes/m2-local.ts';
import { M4_OWNER_ROUTES, M4_ROUTES } from './routes/m4-work.ts';
import { M5_ROUTES } from './routes/m5-quality.ts';
import { STUDIO_ROUTES } from './routes/studio.ts';
import { M6_OWNER_ROUTES } from './routes/m6-owner.ts';
import { M6_ROUTES } from './routes/m6-company.ts';
import { AGENT_OWNER_ROUTES, AGENT_ROUTES } from './routes/app-agents.ts';
import { AI_OWNER_ROUTES, AI_ROUTES } from './routes/ai-connection.ts';
import { MADE_OWNER_ROUTES, MADE_ROUTES } from './routes/made.ts';
import type { Action } from './permissions.ts';
import { decoded, Refusal } from './util.ts';

export type Request = { user: User; params: Record<string, string>; query: URLSearchParams; body: Record<string, unknown>;
  shoes?: string | null; stepInto?: (person: number | null) => void }; // only for the owner of the app: whose shoes of the test room they stand in, and how to change that (auth.ts)

export type Route = {
  method: 'GET' | 'POST' | 'PUT';
  path: string;          // ":id" parts become params
  needs: Action;
  ofJob?: true;          // about the one job ":id": also open to somebody outside its project whose department must read it (readers.ts jobToRead)
  whilePaused?: true;      // also open to the people of a paused project: reading one's own jobs. Everything else says it is paused
  needsWorkflow?: boolean; // refused plainly on a project that has only a Brain
  latestOnly?: true;       // only in the latest app (config.latest); in the other one the address does not exist
  inShoes?: true;          // of the owner of the app: also while they stand in the shoes of somebody of the test room (owner/lab.ts)
  onArchived?: true;       // also of a project its people put away (studio/archive.ts): the ways to bring it back or to delete it. Every other write to one is refused (app.ts)
  inPath?: true;           // the project is the ":project" of the address, not the one the page says it is on
  company?: true;          // about the company, not one project: the person's role in the company counts, and it works before the first project exists
  handle: (context: Context, request: Request) => unknown;
  raw?: (context: AppContext, params: Record<string, string>, res: http.ServerResponse, headers: Record<string, string>) => void; // of the owner of the app: the answer is a file, and takes the place of handle
};

export const ROUTES: Route[] = [
  // ----- jobs (User front end) -----
  { method: 'POST', path: '/api/jobs', needsWorkflow: true, needs: 'job.create', handle: async (c, r) => { await freshen(c); return jobs.createJob(c, r.user, r.body); } },
  { method: 'GET', path: '/api/jobs', whilePaused: true, needs: 'job.readOwn', handle: (c, r) => jobs.listJobs(c, r.user, r.query.get('mine') === 'true') },
  { method: 'GET', path: '/api/jobs/:id', ofJob: true, whilePaused: true, needs: 'job.readOwn', handle: (c, r) => jobs.jobStatus(c, r.user, r.params.id) },
  { method: 'GET', path: '/api/jobs/:id/draft', ofJob: true, whilePaused: true, needs: 'job.readOwn', handle: (c, r) => jobRead.jobDraft(c, r.user, r.params.id) },
  { method: 'POST', path: '/api/jobs/:id/decision', ofJob: true, needs: 'job.readOwn', handle: (c, r) => jobDecide.decide(c, r.user, r.params.id, r.body) },
  { method: 'POST', path: '/api/jobs/:id/answers', needs: 'job.answer', handle: (c, r) => jobDecide.answer(c, r.user, r.params.id, r.body) },
  { method: 'POST', path: '/api/jobs/:id/sent', needs: 'job.send', handle: (c, r) => jobDecide.markSent(c, r.user, r.params.id) },
  { method: 'POST', path: '/api/jobs/:id/retry', needs: 'job.retry', handle: (c, r) => jobDecide.retry(c, r.user, r.params.id) },

  // ----- the same pages with a draft version (builder and admin; a user is refused): trial jobs only -----

  // ----- looking back (Engineer) -----
  { method: 'GET', path: '/api/jobs/:id/trace', needs: 'job.readAll', handle: (c, r) => jobRead.jobTrace(c, r.user, r.params.id) },
  { method: 'GET', path: '/api/jobs/:id/rows', needs: 'job.readAll', handle: (c, r) => jobRead.jobRows(c, r.user, r.params.id) },

  // ----- the front page (หน้าบ้าน) and the projects page: everyone, each sees only theirs -----
  { method: 'GET', path: '/api/projects', company: true, needs: 'job.readOwn', handle: (c, r) => projectCards(c, r.user) },

  // ----- the latest app: what people write in a project is files of its folder (projectStore.ts); what was taken out can be brought back -----
  { method: 'GET', path: '/api/project-files/:project', inPath: true, latestOnly: true, needs: 'job.readOwn', handle: (c, r) => projectStore.openFiles(c, r.user) },
  { method: 'PUT', path: '/api/project-files/:project', inPath: true, latestOnly: true, needs: 'workflow.edit', handle: (c, r) => projectStore.saveSent(c, r.user, r.body) },
  { method: 'POST', path: '/api/project-files/:project/remove', inPath: true, latestOnly: true, needs: 'workflow.edit', handle: (c, r) => projectStore.removeFile(c, r.user, r.body) },
  { method: 'POST', path: '/api/projects', company: true, latestOnly: true, needs: 'project.createOwn', handle: (c, r) => projectAdmin.createOwn(c, r.user, r.body) },
  { method: 'POST', path: '/api/projects/:project/remove', company: true, latestOnly: true, needs: 'project.createOwn', handle: (c, r) => projectAdmin.removeOwn(c, r.user, r.params.project) },
  { method: 'POST', path: '/api/admin/projects/:project/remove', company: true, latestOnly: true, needs: 'project.manage', handle: (c, r) => projectAdmin.removeProject(c, r.user, r.params.project, r.body) },
  // an admin: the projects of the company · a builder: parts of the projects they build
  { method: 'GET', path: '/api/deleted', company: true, latestOnly: true, needs: 'engineer.read', handle: (c, r) => projectStore.deletedList(c, r.user) },
  { method: 'POST', path: '/api/deleted/restore', company: true, latestOnly: true, needs: 'engineer.read', handle: (c, r) => projectStore.restore(c, r.user, r.body.entry) },

  // ----- the company's back office (admin): its log, people and builders -----
  { method: 'GET', path: '/api/admin/usage', company: true, needs: 'quota.manage', handle: (c, r) => usageView(c, r.query) },
  { method: 'PUT', path: '/api/admin/usage', company: true, needs: 'quota.manage', handle: (c, r) => saveQuota(c, r.user, r.body) },
  { method: 'GET', path: '/api/admin/log', company: true, needs: 'audit.read', handle: (c, r) => readLog(c, r.query) },
  { method: 'GET', path: '/api/admin/people', company: true, needs: 'people.manage', handle: (c) => people.listPeople(c) },
  { method: 'POST', path: '/api/admin/people', company: true, needs: 'people.manage', handle: (c, r) => people.addPerson(c, r.user, r.body) },
  { method: 'POST', path: '/api/admin/people/:id/close', company: true, needs: 'people.manage', handle: (c, r) => people.closePerson(c, r.user, r.params.id) },
  { method: 'POST', path: '/api/admin/people/:id/role', company: true, needs: 'people.manage', handle: (c, r) => people.changeRole(c, r.user, r.params.id, r.body.role) },
  { method: 'POST', path: '/api/admin/people/:id/temp-password', company: true, needs: 'people.manage', handle: (c, r) => people.newTempPassword(c, r.user, r.params.id) },
  { method: 'GET', path: '/api/admin/projects', company: true, needs: 'project.manage', handle: (c) => projectAdmin.adminProjects(c) },
  { method: 'POST', path: '/api/admin/projects', company: true, needs: 'project.manage', handle: (c, r) => projectAdmin.createProject(c, r.user, r.body) },
  { method: 'POST', path: '/api/admin/projects/:project/owner', company: true, needs: 'project.manage', handle: (c, r) => projectAdmin.changeOwner(c, r.user, r.params.project, r.body) },
  { method: 'POST', path: '/api/admin/projects/:project/status', company: true, needs: 'project.manage', handle: (c, r) => projectAdmin.setStatus(c, r.user, r.params.project, r.body) },
  { method: 'POST', path: '/api/admin/projects/:project/members', company: true, needs: 'people.manage', handle: (c, r) => builders.setMember(c, r.user, r.params.project, r.body) },
  { method: 'POST', path: '/api/admin/projects/:project/members/:userId/remove', company: true, needs: 'people.manage', handle: (c, r) => builders.removeMember(c, r.user, r.params.project, r.params.userId, r.body) },

  // ----- the latest app: when a second person must look before a version goes live (the admin of the company sets it) -----
  { method: 'GET', path: '/api/release-policy', company: true, latestOnly: true, needs: 'project.manage', handle: (c) => policyPage(c) },
  { method: 'PUT', path: '/api/release-policy', company: true, latestOnly: true, needs: 'project.manage', handle: (c, r) => savePolicy(c, r.user, r.body) },

  // ----- the map: the engineer's first page, what to build next, and the changes made from it -----

  // ----- plan, workflow, tests, Brain, versions (Engineer) -----
  { method: 'GET', path: '/api/workflows/:id', needsWorkflow: true, needs: 'engineer.read', handle: (c, r) => { sameWorkflow(c, r); return engineer.workflowDetail(c); } },
  { method: 'PUT', path: '/api/workflows/:id', needsWorkflow: true, needs: 'workflow.edit', handle: (c, r) => { sameWorkflow(c, r); return engineer.newVersion(c, r.user, r.body); } },
  { method: 'POST', path: '/api/workflows/:id/try', needsWorkflow: true, needs: 'try.run', handle: (c, r) => { sameWorkflow(c, r); return engineer.tryVersion(c, r.user, r.body); } },
  { method: 'GET', path: '/api/evals', needsWorkflow: true, needs: 'engineer.read', handle: (c, r) => engineer.testsDetail(c, r.query.get('version')) },
  { method: 'POST', path: '/api/evals', needsWorkflow: true, needs: 'eval.run', handle: (c, r) => engineer.runTests(c, r.user, String(r.body.version ?? '')) },
  { method: 'POST', path: '/api/evals/cases', needsWorkflow: true, needs: 'workflow.edit', handle: (c, r) => engineer.addCase(c, r.user, r.body) },

  // ----- Brain: read and search the project's notes (by code), or the shared system notes -----
  // ----- asking the AI and practising, across projects: the admin; in the latest app a builder too, about the projects they are in (askingFor) -----

  // ----- which AI answers: the choices for the ask bar (and later each workflow step), and the admin's settings -----
  { method: 'GET', path: '/api/ai/options', company: true, needs: 'engineer.read', handle: (c) => aiSettings.aiOptions(c) },
  { method: 'GET', path: '/api/ai/settings', company: true, needs: 'ai.manage', handle: (c) => aiSettings.aiSettings(c) },
  { method: 'PUT', path: '/api/ai/settings', company: true, needs: 'ai.manage', handle: (c, r) => aiSettings.saveAiSettings(c, r.user, r.body) },

  // ----- keys for an AI outside the app, and what it read (admin) -----
  { method: 'GET', path: '/api/mcp-keys', company: true, needs: 'mcp.manage', handle: (c) => ({ ...mcpKeys.listKeys(c), connect: mcpKeys.connectInfo(c) }) },
  { method: 'POST', path: '/api/mcp-keys', company: true, needs: 'mcp.manage', handle: (c, r) => mcpKeys.createKey(c, r.user, r.body) },
  { method: 'POST', path: '/api/mcp-keys/:id/revoke', company: true, needs: 'mcp.manage', handle: (c, r) => mcpKeys.revokeKey(c, r.user, r.params.id) },

  // ----- the record of what differs between versions: read only -----
  { method: 'GET', path: '/api/versions', needsWorkflow: true, needs: 'engineer.read', handle: (c) => versionList(c) },

  // ----- versions: a builder sends one; the admin decides, or goes back to the one before -----
  // in the latest app the owner of the project sets it live and goes back themselves; a second reader looks first when they ask, or when the policy says so (releasePolicy.ts)
  { method: 'GET', path: '/api/versions/delivery', needsWorkflow: true, latestOnly: true, needs: 'engineer.read', handle: async (c, r) => { await freshen(c); return deliver.deliveryPage(c, r.user, r.query.get('version')); } },
  { method: 'POST', path: '/api/versions/live', needsWorkflow: true, latestOnly: true, needs: 'version.deliver', handle: (c, r) => deliver.deliver(c, r.user, r.body) },
  { method: 'POST', path: '/api/reviews', needsWorkflow: true, needs: 'review.send', handle: (c, r) => reviews.sendForReview(c, r.user, r.body) },
  // a second reader who is a builder of the project, in the latest app: only requests that ask them (reviews.ts readersOf)
  { method: 'GET', path: '/api/reviews', needsWorkflow: true, latestOnly: true, needs: 'review.second', handle: (c, r) => reviews.projectReviews(c, r.user) },
  { method: 'GET', path: '/api/reviews/:id/evidence', needsWorkflow: true, latestOnly: true, needs: 'review.second', handle: (c, r) => reviewEvidence(c, r.user, r.params.id, c.project.id) },
  { method: 'POST', path: '/api/reviews/:id/approve', needsWorkflow: true, latestOnly: true, needs: 'review.second', handle: (c, r) => reviews.approveReview(c, r.user, r.params.id, r.body, c.project.id) },
  { method: 'POST', path: '/api/reviews/:id/return', needsWorkflow: true, latestOnly: true, needs: 'review.second', handle: (c, r) => reviews.returnReview(c, r.user, r.params.id, r.body, c.project.id) },
  { method: 'GET', path: '/api/admin/reviews', company: true, needs: 'review.decide', handle: (c, r) => reviews.reviewsPage(c, r.user) },
  { method: 'GET', path: '/api/admin/reviews/:id/evidence', company: true, needs: 'review.decide', handle: (c, r) => reviewEvidence(c, r.user, r.params.id) },
  { method: 'POST', path: '/api/admin/reviews/:id/live', company: true, needs: 'review.decide', handle: (c, r) => reviews.acceptReview(c, r.user, r.params.id, r.body) },
  { method: 'POST', path: '/api/admin/reviews/:id/approve', company: true, latestOnly: true, needs: 'review.decide', handle: (c, r) => reviews.approveReview(c, r.user, r.params.id, r.body) },
  { method: 'POST', path: '/api/admin/reviews/:id/return', company: true, needs: 'review.decide', handle: (c, r) => reviews.returnReview(c, r.user, r.params.id, r.body) },
  { method: 'POST', path: '/api/versions/rollback', needsWorkflow: true, needs: 'version.setLive', handle: (c, r) => deliver.goBack(c, r.user, r.body) },

  // ----- M1 -----
  ...M1_ROUTES,
  // ----- M2 -----
  ...M2_ROUTES,
  // ----- M3 -----
  ...M3_ROUTES,

  // ----- M4 -----
  ...M4_ROUTES,
  // ----- M5 -----
  ...M5_ROUTES,
  ...STUDIO_ROUTES,
  // ----- M6 -----
  ...M6_ROUTES,
  // ----- the app's own agents -----
  ...AGENT_ROUTES,
  ...AI_ROUTES,
  // ----- made tools -----
  ...MADE_ROUTES,
];

/**
 * The owner's routes: the app's own back office. Only the owner reaches them (anyone else: 403), and the owner
 * reaches nothing else of a company (404, see app.ts). More come with the owner's pages.
 */
export const OWNER_ROUTES: Route[] = [
  { method: 'GET', path: '/api/owner/db/:table', needs: 'db.read', handle: (c, r) => latestRows(c, r.params.table) },
  // ----- M2 -----
  ...M2_OWNER_ROUTES,
  // ----- M4 -----
  ...M4_OWNER_ROUTES,
  // ----- M6 -----
  ...M6_OWNER_ROUTES,
  // ----- the app's own agents -----
  ...AGENT_OWNER_ROUTES,
  ...AI_OWNER_ROUTES,
  ...MADE_OWNER_ROUTES,
];

function sameWorkflow(context: Context, request: Request): void {
  // a project made on the pages has one workflow; the pages of versions ask for it by the name the reply workflow has
  if (request.params.id !== context.project.workflowId && !(context.project.made && request.params.id === 'draft')) throw new Refusal('ไม่พบ workflow นี้', 404);
}

/** finds the route for a method and path; params are decoded parts of the path */
export function matchRoute(method: string, pathname: string, routes: Route[] = ROUTES): { route: Route; params: Record<string, string> } | null {
  const parts = pathname.split('/').filter(Boolean);
  for (const route of routes) {
    if (route.method !== method) continue;
    const pattern = route.path.split('/').filter(Boolean);
    if (pattern.length !== parts.length) continue;
    const params: Record<string, string> = {};
    const matches = pattern.every((p, i) => {
      if (p.startsWith(':')) {
        params[p.slice(1)] = decoded(parts[i]);
        return true;
      }
      return p === parts[i];
    });
    if (matches) return { route, params };
  }
  return null;
}
