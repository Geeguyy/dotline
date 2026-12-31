// What was pressed on the link to a Lab and on the set of agents in use: who, when, which Lab, which bytes, which set, done or refused and why. The Audit of the Platform Admin reads it. Never a key.
import type { User } from '../../auth.ts';
import type { AppContext } from '../../context.ts';
import type { Db } from '../../db.ts';
import { nowIso, Refusal } from '../../util.ts';
import { setInUse } from '../sets.ts';

export type What = 'connect' | 'replace' | 'switch' | 'forget' | 'sync' | 'import' | 'team' | 'activate' | 'back';
export type Of = { base?: string | null; lab?: string | null; kind?: string; id?: string; version?: number; sha?: string | null; set?: number | null; why?: string };
/** base and lab: of the link as it stands, when none is named */
export function event(db: Db, user: Pick<User, 'id'>, what: What, done: boolean, of: Of = {}): void {
  const link = db.prepare("SELECT base, json_extract(lab, '$.name') AS lab FROM lab_link WHERE id = 1").get() as { base: string; lab: string | null } | undefined;
  db.prepare('INSERT INTO lab_link_events (at, by_user, what, ok, base, lab, kind, agent, version, sha256, set_version, why) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
    .run(nowIso(), user.id, what, done ? 1 : 0, of.base === undefined ? link?.base ?? null : of.base, of.lab === undefined ? link?.lab ?? null : of.lab, of.kind ?? null, of.id ?? null, of.version ?? null, of.sha ?? null, of.set ?? null, (of.why ?? '').slice(0, 600));
}
/** the press that puts the draft in use, or an earlier set back: written down with the set, whether it was done or refused */
export function written<T>(context: Pick<AppContext, 'db'>, user: User, what: 'activate' | 'back', asked: number | null, press: () => T): T {
  let done: T;
  try { done = press(); } catch (e) { if (e instanceof Refusal) event(context.db, user, what, false, { set: Number.isInteger(asked) ? asked : null, why: e.message }); throw e; }
  event(context.db, user, what, true, { set: setInUse(context.db).version }); return done;
}
export const eventsOf = (db: Db) => (db.prepare('SELECT e.id, at, users.display_name AS by, what, ok, base, lab, kind, agent, version, sha256, set_version AS "set", why FROM lab_link_events e JOIN users ON users.id = by_user ORDER BY e.id DESC LIMIT 100').all() as { ok: number }[]).map((e) => ({ ...e, ok: e.ok === 1 }));
