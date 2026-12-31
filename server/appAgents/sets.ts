// Which of the app's own agents work, and in which version: one set for the whole app. No company has another. The owner gathers changes in a draft, tries the draft, and puts it in use with one press; every
// such press is a version of the whole set, and going back brings a whole set back. Set 1 comes with the code: every agent in version 1.
import type { Db } from '../db.ts';
import { agentsHere } from './shelf.ts';
import { defaultTeam, KIND_OF, type Position, type TeamPlan } from './slots.ts';

/** agent: the agent that fills this role, when it is not the one of the same id (one trained in Lab under its own id); a set written before this names none · off: nobody uses it for now · gone: taken out of the app, kept where it can be brought back from; work that was approved with it goes on */
export type Seat = { agent?: string; version: number; off?: true; gone?: true };
/** slots: which subagent stands in which slot of the main agent; one that is not named is empty, and the main one does that part itself */
export type SlotSeat = { agent: string; version: number };
/** team: the positions of the build team and the route between them (slots.ts TeamPlan, lab-link SCOPE-MAP.md); none: the team of today, made from slots · teamOut: positions taken out, kept so they can be brought back */
export type AgentSet = { agents: Record<string, Seat>; slots?: Record<string, SlotSeat>; team?: TeamPlan; teamOut?: Position[] };
export type SlotMoved = { slot: string; was: SlotSeat | null; now: SlotSeat | null };
export type Moved = { agent: string; was: Seat; now: Seat };
export const FIRST: AgentSet = { agents: {} };
export const seatOf = (set: AgentSet, id: string): Seat => set.agents[id] ?? { version: 1 };
/** the agent of a seat: the one of the same id as the role when it names none, so that a set written before this reads as it did */
export const agentOfSeat = (role: string, seat: Seat): string => seat.agent ?? role;
const same = (role: string, a: Seat, b: Seat): boolean => agentOfSeat(role, a) === agentOfSeat(role, b) && a.version === b.version && !a.off === !b.off && !a.gone === !b.gone;
/** only what is not as it comes with the code is written down, so that two sets that are the same read the same */
/** the build team of a set: its own plan, or the team of today with the seats of its slots, as every set before plans had */
export const planOf = (set: AgentSet): TeamPlan => set.team ?? defaultTeam(set.slots ?? {});
/** the seats of the slots that a plan holds, for every reader that knows only slots: each position whose id is its kind */
export const slotsOfPlan = (plan: TeamPlan): Record<string, SlotSeat> => Object.fromEntries(plan.positions.filter((p) => p.agent && p.version && KIND_OF[p.kind]?.slot === p.id && !p.off).map((p) => [p.id, { agent: p.agent!, version: p.version! }]));
/** a plan that is the team of today with these seats is no plan of its own, so that a set without changes to the team reads as before */
const ownPlan = (set: AgentSet): TeamPlan | null => (set.team && JSON.stringify(set.team) !== JSON.stringify(defaultTeam(slotsOfPlan(set.team))) ? set.team : null);
/** the plan beside the seats of its slots, which slotsMoved says already */
const shapeOf = (set: AgentSet): string => { const p = planOf(set); return JSON.stringify({ ...p, positions: p.positions.map((x) => (KIND_OF[x.kind]?.slot === x.id ? { ...x, agent: null, version: null } : x)) }); }; // what lies in the store of taken-out positions changes nothing that works
/** did the team change beyond who sits in its slots: a position added, taken out, moved, named, switched, or when it works */
export const teamMoved = (a: AgentSet, b: AgentSet): boolean => shapeOf(a) !== shapeOf(b);
export const tidy = (set: AgentSet): AgentSet => ({ ...(ownPlan(set) ? { team: set.team } : {}), ...(set.teamOut?.length ? { teamOut: set.teamOut } : {}), ...(Object.keys(set.slots ?? {}).length ? { slots: Object.fromEntries(Object.entries(set.slots!).sort(([a], [b]) => (a < b ? -1 : 1))) } : {}), agents: Object.fromEntries(agentsHere().flatMap((a): [string, Seat][] => { const s = seatOf(set, a.id); return same(a.id, s, { version: 1 }) ? [] : [[a.id, { ...(agentOfSeat(a.id, s) !== a.id ? { agent: s.agent } : {}), version: s.version, ...(s.off ? { off: true as const } : {}), ...(s.gone ? { gone: true as const } : {}) }]]; })) });
export const movedBetween = (a: AgentSet, b: AgentSet): Moved[] => agentsHere().map((x) => ({ agent: x.id, was: seatOf(a, x.id), now: seatOf(b, x.id) })).filter((m) => !same(m.agent, m.was, m.now));

export const slotsMoved = (a: AgentSet, b: AgentSet): SlotMoved[] => [...new Set([...Object.keys(a.slots ?? {}), ...Object.keys(b.slots ?? {})])].map((slot) => ({ slot, was: a.slots?.[slot] ?? null, now: b.slots?.[slot] ?? null })).filter((m) => JSON.stringify(m.was) !== JSON.stringify(m.now));

export const setAt = (db: Db, version: number): AgentSet | null => { if (version === 1) return FIRST; const r = db.prepare('SELECT what FROM app_agent_sets WHERE version = ?').get(version) as { what: string } | undefined; return r ? JSON.parse(r.what) as AgentSet : null; };
export type Use = { id: number; version: number; back: number; moved: Moved[]; slots: SlotMoved[]; by: string; at: string };
export function setInUse(db: Db): { version: number; set: AgentSet } { const last = db.prepare('SELECT version FROM app_agent_set_uses ORDER BY id DESC LIMIT 1').get() as { version: number } | undefined, version = last?.version ?? 1; return { version, set: setAt(db, version) ?? FIRST }; }
/** every press that put a set in use, newest first */
export const usesOf = (db: Db): Use[] => (db.prepare('SELECT app_agent_set_uses.id, version, back, moved, users.display_name AS by, at FROM app_agent_set_uses JOIN users ON users.id = by_user ORDER BY app_agent_set_uses.id DESC').all() as (Omit<Use, 'moved' | 'slots'> & { moved: string })[]).map((u) => { const all = JSON.parse(u.moved) as (Moved | SlotMoved)[]; return { ...u, moved: all.filter((m): m is Moved => 'agent' in m), slots: all.filter((m): m is SlotMoved => 'slot' in m) }; });
/** the changes that wait, or null. base: the set they were begun from */
export const draftOf = (db: Db): { set: AgentSet; base: number; by: string; at: string } | null => { const r = db.prepare('SELECT what, base, users.display_name AS by, at FROM app_agent_set_draft JOIN users ON users.id = by_user').get() as { what: string; base: number; by: string; at: string } | undefined; return r ? { set: JSON.parse(r.what) as AgentSet, base: r.base, by: r.by, at: r.at } : null; };
/** what the owner sees and tries: the draft when there is one, else what is in use */
export const setSeen = (db: Db): AgentSet => draftOf(db)?.set ?? setInUse(db).set;
