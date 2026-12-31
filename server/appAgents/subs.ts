// Subagents: agents the app never knew before. Each does one part of the work of a main agent, the slot it says it fits (slots.ts). They come by a package (inbox.ts) or from the hand of the owner, and lie in the
// database; which of them stands in which slot is part of the set (sets.ts).
import type { Db } from '../db.ts';
import { Refusal } from '../util.ts';
import { planOf, setInUse, type AgentSet } from './sets.ts';
import { aboutOf, isExample, knowOrders, partsOf, versionsOf, type Agent, type Evidence } from './shelf.ts';
import { KIND_OF, slotOf, type SlotId } from './slots.ts';
import type { Filled } from './team.ts';

export type Card = { name: string; does: string; reads: string };
export type Sub = Agent & { card: Card; slots: Partial<Record<SlotId, number>> };
type Row = { agent: string; version: number; card: string; slots: string; model: string; effort: string; limits: string; orders: string; changed: string; evidence: string; made: 'lab' | 'hand'; source: string; taken_at: string; taken_by: string };

export const SUB_ID = /^[a-z][a-z0-9-]{1,40}$/;
/** every version of one subagent, oldest first; [] = there is none */
export function subVersions(db: Db, id: string): Sub[] {
  const all = (db.prepare('SELECT app_subagents.*, users.display_name AS taken_by FROM app_subagents JOIN users ON users.id = app_subagents.taken_by WHERE agent = ? ORDER BY version').all(id) as Row[]).map((r): Sub => ({ id: r.agent, version: r.version, contract: 1, model: r.model, effort: r.effort, limits: JSON.parse(r.limits), parts: partsOf(r.orders), changed: r.changed, from: r.made, example: isExample(r.source), evidence: JSON.parse(r.evidence) as Evidence | null, takenAt: r.taken_at, takenBy: r.taken_by, card: JSON.parse(r.card) as Card, slots: JSON.parse(r.slots) }));
  for (const s of all) knowOrders(s.card.name, s);
  return all;
}
/** all of them, each with its newest version last */
export const subsHere = (db: Db): { id: string; card: Card; versions: Sub[] }[] => (db.prepare('SELECT agent, MIN(taken_at) AS at FROM app_subagents GROUP BY agent ORDER BY at, agent').all() as { agent: string }[]).map((r) => { const versions = subVersions(db, r.agent); return { id: r.agent, card: versions.at(-1)!.card, versions }; });
export function subAt(db: Db, id: string, version: number): Sub { const s = subVersions(db, id).find((x) => x.version === version); if (!s) throw new Refusal(`ไม่มี agent "${id}" รุ่น ${version}`, 404); return s; }
/** the versions of any agent, one of the code or one that came */
export const anyVersions = (db: Db, id: string): Agent[] => (aboutOf(id) ? versionsOf(db, id) : subVersions(db, id));
/** may this version stand in this slot? null = yes. The number of the contract ties its orders to the form the code reads */
export function whyNotSlot(s: Sub, slot: string): string | null {
  const here = slotOf(slot); if (!here) return 'ไม่มีช่องนี้'; if (here.closed) return here.closed;
  const fits = s.slots[here.id]; return fits === undefined ? `${s.card.name} ทำช่อง "${here.name}" ไม่ได้` : fits !== here.contract ? `${s.card.name} ทำมาสำหรับข้อตกลงรุ่น ${fits} ของช่อง "${here.name}" แต่แอปนี้ใช้รุ่น ${here.contract}` : null;
}
export const nameHere = (db: Db, id: string): string => aboutOf(id)?.name ?? subVersions(db, id).at(-1)?.card.name ?? id;
/** who helps in this set, ready to be asked. stop: why a version may not be used now */
export function helpersOf(db: Db, set: AgentSet, stop: (db: Db, id: string, version: number) => { why: string } | null): Filled {
  // every filled position of the team, by its own id; a set without a plan has the team of today, whose positions are its slots (sets.ts planOf)
  return Object.fromEntries(planOf(set).positions.flatMap((p) => { const slot = KIND_OF[p.kind]?.slot; if (!slot || !p.agent || !p.version || p.off) return []; const agent = subVersions(db, p.agent).find((x) => x.version === p.version); return agent && !whyNotSlot(agent, slot) ? [[p.id, { agent, name: agent.card.name, stopped: stop(db, p.agent, p.version)?.why ?? null }]] : []; }));
}
export const countHelpers = (db: Db, set: AgentSet = setInUse(db).set): number => Object.keys(helpersOf(db, set, () => null)).length;
/** did the admin of this company say that a team may read what stands in its notes? */
export const readsNotes = (db: Db, company: string): boolean => Boolean(db.prepare('SELECT 1 FROM company_reads_notes WHERE company_id = ?').get(company));
export const wantsNotes = (db: Db): boolean => Boolean(helpersOf(db, setInUse(db).set, () => null).brain);
