// What the owner of the app reads about the load of the app (GET /api/owner/load): who waits now and for how long, how long the longest wait of each of 14 days was, how many rounds broke, and the
// app's own failures. Counts and times only: no message, no draft, no error text, no name of a person or a project is in it. Reading only; failures are written by keepFailure, where the server answers 500.
import type { Db } from './db.ts';
import { matchRoute, OWNER_ROUTES, ROUTES } from './routes.ts';
import { nowIso } from './util.ts';

/** an address as it is written in routes.ts, never as it was asked: nothing of a request is in it */
export function addressOf(method: string, pathname: string): string {
  let route = null;
  try { route = matchRoute(method, pathname, pathname.startsWith('/api/owner/') ? OWNER_ROUTES : ROUTES)?.route.path; } catch { /* badly written: it is refused, and is no address of ours */ }
  return route ?? (/^\/api\/[a-z-]+/.exec(pathname)?.[0] ?? '') + '/…';
}

/**
 * One failure of the app itself, kept where the server answers 500: when, which address (as it is written in routes.ts, so nothing of a request is in it), the follow code of the request (follow.ts), and whose company.
 * Gives the code, which the person is told, or null when even this could not be written: a failure never makes a second one.
 */
export function keepFailure(db: Db, { method, pathname, company, code }: { method: string; pathname: string; company: string | null; code: string }): string | null {
  try {
    const address = addressOf(method, pathname);
    db.prepare('INSERT INTO app_failures (at, method, address, code, company_id) VALUES (?, ?, ?, ?, ?)').run(nowIso(), method, address, code, company);
    return code;
  } catch { return null; }
}
