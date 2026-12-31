// The addresses of made tools (CONTRACT-TOOLS.md): all inside a project; the paths are fixed, fields may be added.
// Rights: propose, build, code, repair = who may edit the workflow · register, off = the admin of the company, who answers what is released there (review.decide). A registered tool
// serves every project of the company, so the owner of one project does not register it alone: the smaller, safer reading of "who may release in that company".
import type { Route } from '../routes.ts';
import { build, code, listMade, madePage, off, propose, register, repair } from '../made/registry.ts';

// latestOnly: the app on 8982 has no page of made tools, and no address of them either (tests/deliver.test.ts)
export const MADE_ROUTES: Route[] = [
  { method: 'GET', latestOnly: true, path: '/api/made', needs: 'engineer.read', handle: (c, r) => listMade(c, r.user) },
  { method: 'GET', latestOnly: true, path: '/api/made/:id', needs: 'engineer.read', handle: (c, r) => madePage(c, r.user, r.params.id, r.query.get('version')) },
  { method: 'POST', latestOnly: true, path: '/api/made/propose', needs: 'workflow.edit', handle: (c, r) => propose(c, r.user, r.body) },
  { method: 'POST', latestOnly: true, path: '/api/made/:id/build', needs: 'workflow.edit', handle: (c, r) => build(c, r.user, r.params.id, r.body) },
  { method: 'POST', latestOnly: true, path: '/api/made/:id/code', needs: 'workflow.edit', handle: (c, r) => code(c, r.user, r.params.id, r.body) },
  { method: 'POST', latestOnly: true, path: '/api/made/:id/repair', needs: 'workflow.edit', handle: (c, r) => repair(c, r.user, r.params.id, r.body) },
  { method: 'POST', latestOnly: true, path: '/api/made/:id/register', needs: 'review.decide', handle: (c, r) => register(c, r.user, r.params.id, r.body) },
  { method: 'POST', latestOnly: true, path: '/api/made/:id/off', needs: 'review.decide', handle: (c, r) => off(c, r.user, r.params.id, r.body) },
];
/** the owner of the app: counts by company and state, never a name, code or value */
export const MADE_OWNER_ROUTES: Route[] = [
];
