// What stands behind a good word of the Engineering pages: which record says that an agent is in use, and which that a tool was approved. Where there is no record, that is what is said.
// An Active Set is a set the owner made (app_agent_sets) and put in use (the newest row of app_agent_set_uses). Set 1 is no row: it is what comes with the code, also when somebody went back to it.
import { companyOf } from '../access.ts';
import { holderOf, stopOf } from '../appAgents/door.ts';
import { seatOf, setAt, setInUse } from '../appAgents/sets.ts';
import type { ToolHere } from '../architect/draft.ts';
import type { Context } from '../context.ts';
import type { Db } from '../db.ts';

/** set: the Active Set, or null · since, by, back: the press that put it there; with no set, the press that went back to what comes with the code, if there was one */
export type Standing = { agent: string; version: number; builtIn: boolean; set: number | null; since: string | null; by: string | null; back: boolean; empty: boolean; stopped: boolean };

export const setIsKept = (db: Db, version: number): boolean => db.prepare('SELECT 1 FROM app_agent_sets WHERE version = ?').get(version) !== undefined;
/** a version of an agent that no row was taken in for came with the code */
const withTheCode = (db: Db, agent: string, version: number): boolean => db.prepare('SELECT 1 FROM app_agent_versions WHERE agent = ? AND version = ?').get(agent, version) === undefined;

export function standingOf(db: Db, role: string): Standing {
  const use = db.prepare('SELECT u.version, u.back, u.at, users.display_name AS by FROM app_agent_set_uses AS u LEFT JOIN users ON users.id = u.by_user ORDER BY u.id DESC LIMIT 1').get() as { version: number; back: number; at: string; by: string | null } | undefined;
  const set = use && setIsKept(db, use.version) ? use.version : null, what = (set === null ? null : setAt(db, set)) ?? setInUse(db).set, held = holderOf(db, role, what)!, seat = seatOf(what, role);
  return { ...held, builtIn: withTheCode(db, held.agent, held.version), set, since: use?.at ?? null, by: use?.by ?? null, back: use?.back === 1, empty: Boolean(seat.off || seat.gone), stopped: stopOf(db, held.agent, held.version) !== null };
}
/** the name of who answered a run, and whether the set it ran in is one the owner made */
export const ranAs = (db: Db, run: { agent: string; version: number; set: number | null }) => ({ builtIn: withTheCode(db, run.agent, run.version), kept: run.set === null ? null : setIsKept(db, run.set) });

/** what lets a step name this tool. approved: a person registered it, or allowed the script; nobody approved what comes with the code, and of a system only its being switched on is known */
export type ToolStanding = { kind: 'code' } | { kind: 'system' } | { kind: 'unknown' } | { kind: 'registered' | 'allowed'; by: string | null; at: string };
export function toolStanding(context: Context, t: ToolHere): ToolStanding {
  const { db, project } = context, who = (sql: string, ...at: (string | number)[]) => db.prepare(sql).get(...at) as { by: string | null; at: string } | undefined;
  if (t.sort === 'system') return { kind: 'system' };
  const made = /^made:(.+)@(\d+)$/.exec(t.id), script = /^script:(.+)$/.exec(t.id);
  if (made) { const r = who("SELECT users.display_name AS by, m.registered_at AS at FROM made_versions AS m LEFT JOIN users ON users.id = m.registered_by WHERE m.company_id = ? AND m.tool = ? AND m.version = ? AND m.state = 'registered' AND m.registered_at IS NOT NULL", companyOf(db, project.id) ?? '', made[1], Number(made[2])); if (r) return { kind: 'registered', ...r }; }
  if (script) { const r = who('SELECT users.display_name AS by, approved_at AS at FROM local_approvals LEFT JOIN users ON users.id = approved_by WHERE project = ? AND entry = ? AND ended_at IS NULL', project.id, script[1]); if (r) return { kind: 'allowed', ...r }; }
  return { kind: t.sort === 'built' || t.builtIn ? 'code' : 'unknown' };
}
