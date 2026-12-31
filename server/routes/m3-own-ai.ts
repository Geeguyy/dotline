// The addresses M3 brings: a person's own keys, who may use which app through which door, and what came by MCP. What an AI reaches with a key is not here (../mcpTools.ts, ../capability/slots.ts).
import type { Route } from '../routes.ts';
import { accessPage, setAccess } from '../capability/grants.ts';
import { setDepartment } from '../departments.ts';
import { backToList } from '../jobDecide.ts';
import * as keys from '../mcpKeys.ts';

const all = { company: true, latestOnly: true } as const;
export const M3_ROUTES: Route[] = [
  { method: 'GET', path: '/api/my/mcp', ...all, needs: 'job.readOwn', handle: (c, r) => ({ ...keys.myMcp(c, r.user), connect: keys.connectInfo(c) }) },
  { method: 'GET', path: '/api/my/connections', company: true, latestOnly: true, needs: 'job.readOwn', handle: (c, r) => keys.connections(c, r.user) },
  { method: 'POST', path: '/api/my/connections', company: true, latestOnly: true, needs: 'job.readOwn', handle: (c, r) => keys.createConnection(c, r.user, r.body) },
  { method: 'POST', path: '/api/my/mcp-keys', ...all, needs: 'job.readOwn', handle: (c, r) => keys.createOwnKey(c, r.user, r.body) },
  { method: 'POST', path: '/api/my/mcp-keys/:id/revoke', ...all, needs: 'job.readOwn', handle: (c, r) => keys.revokeOwnKey(c, r.user, r.params.id) },
  { method: 'POST', path: '/api/jobs/:id/rows', latestOnly: true, needs: 'job.readOwn', handle: (c, r) => backToList(c, r.user, r.params.id) },
  { method: 'GET', path: '/api/admin/access', ...all, needs: 'people.manage', handle: (c) => accessPage(c) },
  { method: 'POST', path: '/api/admin/access/:project', ...all, needs: 'people.manage', handle: (c, r) => setAccess(c, r.user, r.params.project, r.body) },
  { method: 'POST', path: '/api/admin/people/:id/department', ...all, needs: 'people.manage', handle: (c, r) => setDepartment(c, r.user, r.params.id, r.body.department) },
];
