// The addresses M1 brings. They stand in ROUTES (../routes.ts) like every other: the permission is checked there, before the handler runs.
import type { Route } from '../routes.ts';
import * as draft from '../draftRun.ts';
import { draftFrom, publish } from '../publish.ts';

const here = { latestOnly: true } as const;
export const M1_ROUTES: Route[] = [
  // ----- the draft of a project made on the pages: what it lacks, a try, its cases, keeping it as a version (publish.ts) -----
  { method: 'GET', path: '/api/draft', ...here, needs: 'engineer.read', handle: (c, r) => draft.draftPage(c, r.user) },
  { method: 'POST', path: '/api/draft/try', ...here, needs: 'workflow.edit', handle: (c, r) => draft.tryDraft(c, r.user, r.body) },
  { method: 'POST', path: '/api/draft/test', ...here, needs: 'workflow.edit', handle: (c, r) => draft.testDraft(c, r.user) },
  { method: 'POST', path: '/api/draft/publish', ...here, needs: 'workflow.edit', handle: (c, r) => publish(c, r.user, r.body) },
  { method: 'POST', path: '/api/draft/from', ...here, needsWorkflow: true, needs: 'workflow.edit', handle: (c, r) => draftFrom(c, r.user, r.body.version) },
  // ----- two versions of the reply workflow write to the same messages (draftCompare.ts) -----
  // ----- the app of an employee: its form, in the version in use -----
  // ----- what people ask the admin for -----
];
