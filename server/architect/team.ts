// A draft by the team the app uses now, for a maker (../appAgents/team.ts). With no slot filled nothing here is asked, and draft.ts does what it always did. While a team works, the maker can read which part is
// being done and stop it; every question is counted and held against the limits of the company like any other.
import type { User } from '../auth.ts';
import { stopOf } from '../appAgents/door.ts';
import { setInUse } from '../appAgents/sets.ts';
import { helpersOf, readsNotes } from '../appAgents/subs.ts';
import type { Filled, Hands, Part, TeamDraft } from '../appAgents/team.ts';
import type { Context } from '../context.ts';

type Going = { part: string; by: string; done: number; of: number; stop: boolean };
const going = new Map<string, Going>(), keyOf = (context: Context, user: User): string => `${user.id} ${context.project.id}`;
/** who helps this company: the slots of the set in use, without the one that reads the notes when its admin has not said yes */
export function helpersFor(context: Context): Filled {
  const { db } = context, all = helpersOf(db, setInUse(db).set, stopOf);
  if (all.brain && !readsNotes(db, context.project.company)) delete all.brain;
  return all;
}
/** which part is being done now; null: nothing is on its way */
export const progress = (context: Context, user: User) => { const g = going.get(keyOf(context, user)); return { now: g ? { part: g.part, by: g.by, done: g.done, of: g.of } : null }; };
export function stopTeam(context: Context, user: User) { const g = going.get(keyOf(context, user)); if (g) g.stop = true; return { ok: Boolean(g) }; }

export type TeamSaid = { set: number; helpers: number; parts: { name: string; by: string; alone: boolean; why: string }[]; moved: string[]; findings: { step: string; what: string; why: string }[]; none: string[] };
/** what a maker is told of the team: who did which part, and what the main agent did in the place of a helper. No word that was sent */
const saidOf = (d: TeamDraft, set: number, helpers: number, main: string): TeamSaid => ({ set, helpers, parts: d.parts.filter((p: Part) => p.state !== 'nothing').map((p) => ({ name: p.name, by: p.by && p.state === 'done' ? p.by.name : main, alone: p.state === 'alone', why: p.state === 'alone' ? p.why : '' })), moved: d.moved, findings: d.findings, none: d.none });

/** what the maker's page reads while a team works (progress, stopTeam): the hands of one run, and done() when it ended */
export function watchTeam(context: Context, user: User, of: number): { hands: Pick<Hands, 'begin' | 'ended' | 'stopped'>; done: () => void } {
  const key = keyOf(context, user), g: Going = { part: '', by: '', done: 0, of, stop: false };
  going.set(key, g);
  return { hands: { begin: (p) => { g.part = p.name; g.by = p.by; }, ended: (p) => { g.done = p.length; }, stopped: () => g.stop }, done: () => { if (going.get(key) === g) going.delete(key); } };
}
export { saidOf };
