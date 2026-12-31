// The writes that are about a company and yet may touch a project: they do not pass the check of one project (app.ts), so what they are about is said here, address by address. A project that was put away
// (studio/archive.ts) takes no change by any of them. An address that is not named here, with its projects or with why it has none, fails tests/studioArchive.test.ts.
import { away } from './deleted.ts';
import type { AppContext } from './context.ts';
import type { Route } from './routes.ts';

type Body = Record<string, unknown>;
type About = (context: AppContext, params: Record<string, string>, body: Body) => unknown[];
const inPath: About = (_, p) => [p.project];
const row = (sql: string): About => ({ db }, p) => [(db.prepare(sql).get(p.id ?? p.code) as { project: string | null } | undefined)?.project];
const PERSON = 'about a person of the company, not about a project', OWN = 'about the company or its settings';

export const COMPANY_WRITES: Record<string, About | string> = {
  '/api/projects': 'makes a new project',
  '/api/projects/:project/remove': inPath, '/api/admin/projects/:project/remove': inPath, '/api/admin/projects/:project/owner': inPath, '/api/admin/projects/:project/members': inPath, '/api/admin/projects/:project/members/:userId/remove': inPath,
  '/api/admin/projects/:project/status': 'the emergency stop of the admin, and their own way to open: it takes the place of the archive (projectAdmin.ts)',
  '/api/deleted/restore': (context, _, b) => [away(context.config).find((a) => a.entry === b.entry)?.project],
  '/api/admin/projects': 'makes a new project',
  '/api/admin/usage': (_, __, b) => (b.scope === 'project' ? [b.id] : []),
  '/api/admin/people': PERSON, '/api/admin/people/:id/close': PERSON, '/api/admin/people/:id/role': PERSON, '/api/admin/people/:id/temp-password': PERSON, '/api/admin/people/:id/department': PERSON,
  '/api/release-policy': OWN, '/api/ai/settings': OWN, '/api/admin/app-agents/:id': OWN, '/api/ai/runtime/check': OWN, '/api/ai/operator': OWN,
  '/api/mcp-keys': PERSON, '/api/mcp-keys/:id/revoke': 'a key is only closed', '/api/my/mcp-keys/:id/revoke': 'a key is only closed',
  '/api/my/mcp-keys': (_, __, b) => (Array.isArray(b.apps) ? b.apps : []), '/api/my/connections': (_, __, b) => (Array.isArray(b.projects) ? b.projects : []),
  '/api/admin/reviews/:id/live': row('SELECT project FROM version_reviews WHERE id = ?'), '/api/admin/reviews/:id/approve': row('SELECT project FROM version_reviews WHERE id = ?'), '/api/admin/reviews/:id/return': row('SELECT project FROM version_reviews WHERE id = ?'),
  '/api/admin/access/:project': inPath,
  '/api/admin/systems': (context, params, b) => [b.project, ...(b.code ? SYSTEM(context, { code: String(b.code) }, b) : [])], '/api/admin/systems/:code/test': (context, params, b) => SYSTEM(context, params, b),
};
/** a system of the company that is kept for one project. Of two companies with the same code both are meant: this only ever refuses more */
const SYSTEM: About = ({ db }, p) => (db.prepare('SELECT project FROM connectors WHERE code = ?').all(p.code) as { project: string | null }[]).map((x) => x.project);

/** the projects a write of the company is about, by their ids */
export function aboutProjects(context: AppContext, route: Pick<Route, 'path'>, params: Record<string, string>, body: Body): string[] {
  const about = Object.hasOwn(COMPANY_WRITES, route.path) ? COMPANY_WRITES[route.path] : null;
  return typeof about === 'function' ? [...new Set(about(context, params, body).filter((x): x is string => typeof x === 'string' && x !== ''))] : [];
}
