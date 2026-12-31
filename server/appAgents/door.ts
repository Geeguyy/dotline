// The one door to the app's own agents. Whoever needs one asks here, and gets its orders, its model and its limits in the version that is meant for them, or a refusal in words:
//   building agents (building): the one version the app uses, from the next press on; the admin of a company may switch it off for the company, or name who may use it
//   agents in jobs (inJob): the version the workflow was approved with, whatever the app uses since. An update of ours never changes approved work
// A question is sent with ofAgent(), so that every call says which agent asked and in which version (countAgent, from the door to the AI: llm.ts).
import type { AskRequest, AskResult } from '../ai/types.ts';
import type { User } from '../auth.ts';
import { companyInHand } from '../companyScope.ts';
import type { AppContext, Context } from '../context.ts';
import type { Db } from '../db.ts';
import { routeId, type Route } from '../ai/types.ts';
import { costOf, priceForAnswer } from '../settings.ts';
import { nowIso, Refusal } from '../util.ts';
import type { WorkflowConfig } from '../versions.ts';
import { harnessHere } from './link/harness.ts';
import { seatOf, setInUse, type AgentSet } from './sets.ts';
import { aboutOf, printOf, versionsOf, withCode, type Agent } from './shelf.ts';
import { slotOf } from './slots.ts';
import { subAt } from './subs.ts';
import { madeBy } from './trace.ts';

/** what a question of an agent carries beside its words. chosen: the model and effort of the workflow or the person, when the agent leaves that open */
export const ofAgent = (agent: Agent, chosen: { model?: string; effort?: string } = {}): Pick<AskRequest, 'agent' | 'model' | 'effort'> & { timeoutMs?: number } => ({
  agent: { id: agent.id, version: agent.version }, model: chosen.model ?? agent.model ?? '', effort: chosen.effort ?? agent.effort, ...(agent.limits.seconds ? { timeoutMs: agent.limits.seconds * 1000 } : {}),
});
export { withCode };

/** a version on the shelf; one that is not there is a mistake of whoever asks */
export function agentAt(db: Db, id: string, version: number): Agent {
  if (!aboutOf(id)) return subAt(db, id, version);
  const found = version === 1 ? withCode(id) : versionsOf(db, id).find((a) => a.version === version);
  if (!found) throw new Refusal(`ไม่มี agent "${aboutOf(id)?.name ?? id}" รุ่น ${version}`, 404);
  return found;
}
// ---------- a role and what fills it (docs/lab-link/CONTRACT.md 2 and 9) ----------
// A role is a place that needs an agent: the id of an app agent (agents/<id>/about.json), or slot:<id> for a slot of the Architect (slots.ts). The set decides which agent, in which version, fills it;
// that agent's id may differ from the role. Every caller asks by role here, and never guesses the id from the role.

export type Holder = { agent: string; version: number };
/** what is said of the agent behind a role in every run, so that Lab and this app can compare the two. evidence: how the run that writes it is answered, said by whoever runs it; null when nothing runs */
export type Identity = { role: string; agent: string; version: number; print: string; package_sha256: string | null; contract: number; harness_digest: string; model: string | null; effort: string; evidence: 'live' | 'recorded' | 'simulated' | null };
const SLOT = 'slot:';
export const isRole = (role: string): boolean => (role.startsWith(SLOT) ? slotOf(role.slice(SLOT.length)) !== null : aboutOf(role) !== null);
function mustBeRole(role: string): void { if (!isRole(role)) throw new Refusal(`ไม่มีบทบาท "${role}" ในแอปนี้`, 404); }
/** which agent and version fill a role in this set (the one in use when none is given). null: a slot nobody fills, so the main agent does that part itself. An app agent's seat that names no agent is filled by the agent of the same id, as every set written before this */
export function holderOf(db: Db, role: string, set: AgentSet = setInUse(db).set): Holder | null {
  mustBeRole(role);
  if (role.startsWith(SLOT)) { const at = set.slots?.[role.slice(SLOT.length)]; return at ? { agent: at.agent, version: at.version } : null; }
  const seat = seatOf(set, role);
  return { agent: seat.agent ?? role, version: seat.version };
}
/** the agent itself behind a holder of a role */
export function agentIn(db: Db, role: string, held: Holder): Agent {
  if (role.startsWith(SLOT)) return subAt(db, held.agent, held.version);
  if (held.agent === role) return agentAt(db, role, held.version);
  const found = versionsOf(db, held.agent).find((a) => a.version === held.version);
  if (!found) throw new Refusal(`ไม่มี agent "${held.agent}" รุ่น ${held.version} สำหรับบทบาท "${aboutOf(role)?.name ?? role}"`, 404);
  return found;
}
/** the agent that fills a role in this set; null: an empty slot */
export const agentForRole = (db: Db, role: string, set: AgentSet = setInUse(db).set): Agent | null => { const held = holderOf(db, role, set); return held ? agentIn(db, role, held) : null; };
/** CONTRACT.md 9, for the set in use. how: the model and effort the run really asks on, when the agent leaves them open, and how it is answered. null: an empty slot. package_sha256 is null for a version that came with the code, and for one taken in before packages were hashed */
export function identityOf(db: Db, role: string, how: { model?: string | null; effort?: string; evidence?: Identity['evidence']; set?: AgentSet } = {}): Identity | null {
  const held = holderOf(db, role, how.set);
  if (!held) return null;
  const agent = agentIn(db, role, held), slot = role.startsWith(SLOT) ? slotOf(role.slice(SLOT.length))! : null;
  const contract = slot ? ((agent as Agent & { slots?: Record<string, number> }).slots?.[slot.id] ?? slot.contract) : agent.contract;
  return { role, agent: held.agent, version: held.version, print: printOf(agent), package_sha256: packageShaOf(db, held, slot !== null), contract, harness_digest: harnessHere(), model: how.model ?? agent.model, effort: how.effort ?? agent.effort, evidence: madeBy(db, how.evidence ?? null) };
}
/** the sha256 of the package a version was taken in from, when the app kept it */
function packageShaOf(db: Db, held: Holder, sub: boolean): string | null {
  const columns = (db.prepare(`PRAGMA table_info(${sub ? 'app_subagents' : 'app_agent_versions'})`).all() as { name: string }[]).map((c) => c.name);
  if (!columns.includes('package_sha256')) return null;
  const row = db.prepare(`SELECT package_sha256 AS sha FROM ${sub ? 'app_subagents' : 'app_agent_versions'} WHERE agent = ? AND version = ?`).get(held.agent, held.version) as { sha: string | null } | undefined;
  return row?.sha ?? null;
}

/** the version the whole app uses now (sets.ts) */
export const versionFor = (db: Db, id: string): number => seatOf(setInUse(db).set, id).version;
/** the agent that fills an app agent's role now; never an empty slot */
const filling = (db: Db, role: string): Agent => agentForRole(db, role)!;
/** the owner of the app stopped this version, for safety: why and since when; null = it may be used */
export function stopOf(db: Db, id: string, version: number): { why: string; at: string } | null {
  const last = db.prepare('SELECT stopped, why, at FROM app_agent_stops WHERE agent = ? AND version = ? ORDER BY id DESC LIMIT 1').get(id, version) as { stopped: number; why: string; at: string } | undefined;
  return last?.stopped ? { why: last.why, at: last.at } : null;
}
export type Switch = { on: boolean; people: number[] | null };
/** what the admin of a company says of an agent; nothing said: on, for everybody who builds */
export function switchOf(db: Db, id: string, company: string): Switch {
  const row = db.prepare('SELECT is_on, people FROM company_agents WHERE company_id = ? AND agent = ?').get(company, id) as { is_on: number; people: string | null } | undefined;
  return { on: row?.is_on !== 0, people: row?.people ? JSON.parse(row.people) as number[] : null };
}

/** why this person cannot use this agent now, in words that say who can change it; null = they can */
export function whyNot(db: Db, id: string, user: Pick<User, 'id' | 'role'>, company: string): string | null {
  const name = aboutOf(id)?.name ?? id, sw = switchOf(db, id, company), seat = seatOf(setInUse(db).set, id), stop = stopOf(db, seat.agent ?? id, seat.version);
  if (seat.gone) return `เจ้าของแอปเอา "${name}" ออกแล้ว`;
  if (seat.off) return `เจ้าของแอปปิด "${name}" ไว้ชั่วคราว`;
  if (!sw.on) return `ผู้ดูแลปิด "${name}" ไว้ ขอให้ผู้ดูแลของบริษัทเปิดได้`;
  if (stop) return `เจ้าของแอปหยุด "${name}" ไว้ก่อน: ${stop.why}`;
  if (sw.people && user.role !== 'admin' && !sw.people.includes(user.id)) return `ผู้ดูแลเปิด "${name}" ให้เฉพาะบางคน ขอให้ผู้ดูแลของบริษัทเพิ่มคุณได้`;
  return null;
}
/** the agent a page of this company speaks of, also while it may not be used */
export const agentNow = (context: Pick<Context, 'db' | 'project'>, id: string): Agent => filling(context.db, id);
/** an agent that helps this person now. What it made before stays as it is, whatever its version is tomorrow */
export function building(context: Pick<AppContext, 'db'>, user: User, id: string): Agent {
  const company = companyInHand() ?? user.companyId;
  if (!company) return withCode(id);
  const no = whyNot(context.db, id, user, company);
  if (no) throw new Refusal(no, 409);
  return filling(context.db, id);
}

/** the version of an agent in jobs that a version of a workflow holds. One from before there were others says nothing, and that is version 1 */
export const pinOf = (config: Pick<WorkflowConfig, 'agents'> | undefined, id: string): number => heldPin(config, id).version;
/** the agent and version a version of a workflow holds for a role in jobs: a number as before (the agent of the same id), or { agent, version } for one of another id */
export function heldPin(config: Pick<WorkflowConfig, 'agents'> | undefined, role: string): Holder {
  const x = (config?.agents as Record<string, number | Holder> | undefined)?.[role];
  return x && typeof x === 'object' ? { agent: String(x.agent), version: Number(x.version) } : { agent: role, version: typeof x === 'number' ? x : 1 };
}
/** what a new version of a workflow pins for a role: who fills it in the set in use, written as a number when that is the agent of the same id, so that older readers read it as before */
export function pinFor(db: Db, role: string): number | Holder { const held = holderOf(db, role)!; return held.agent === role ? held.version : held; }
/** may a new version of a workflow be made with this version of an agent? had: an earlier version of the same workflow has it already */
export function whyNotPin(db: Db, id: string, version: number, company: string, had: boolean): string | null {
  const about = aboutOf(id), name = `agent "${about?.name ?? id}"`;
  if (about?.kind !== 'job') return `${name} ไม่ใช่ agent ที่ทำงานในขั้น`;
  if (!switchOf(db, id, company).on) return `ผู้ดูแลปิด ${name} ไว้ ขอให้ผู้ดูแลเปิด หรือเอาขั้นที่ใช้ออก`;
  if (stopOf(db, id, version)) return `เจ้าของแอปหยุด ${name} รุ่น ${version} ไว้ เลือกรุ่นอื่น`;
  const seat = seatOf(setInUse(db).set, id);
  if (seat.off) return `เจ้าของแอปปิด ${name} ไว้ชั่วคราว`;
  if (had) return null;
  if (seat.gone) return `เจ้าของแอปเอา ${name} ออกแล้ว`;
  return version !== 1 && version !== seat.version ? `${name} รุ่น ${version} ไม่ใช่รุ่นที่แอปใช้อยู่` : null;
}
/** the agent a step of a job asks, or why it may not be asked now: then the step hands the job to a person, and nobody guesses in its place */
export function inJob(context: Context, config: Pick<WorkflowConfig, 'agents'>, id: string): { agent: Agent; none?: undefined } | { agent?: undefined; none: string } {
  if (context.door === 'mcp') return { agent: withCode(id) }; // the AI of the person themselves reads the words: only those of version 1, which went out this way before; what we train later stays here
  const { db } = context, held = heldPin(config, id), version = held.version, stop = stopOf(db, held.agent, version);
  // taken out of the app, it still does the work that was approved with it; switched off, it does none
  if (seatOf(setInUse(db).set, id).off) return { none: `เจ้าของแอปปิด agent "${aboutOf(id)?.name ?? id}" ไว้ชั่วคราว จึงต้องให้คนอ่านเอง` };
  if (stop) return { none: `เจ้าของแอปหยุด agent "${aboutOf(id)?.name ?? id}" รุ่น ${version} ไว้ จึงต้องให้คนอ่านเอง` };
  if (!switchOf(db, id, context.project.company).on) return { none: `ผู้ดูแลปิด agent "${aboutOf(id)?.name ?? id}" ไว้ จึงต้องให้คนอ่านเอง` };
  return { agent: agentIn(db, id, held) };
}

/** every call of an agent, once it ended: who asked and what it cost, never a word of it */
export function countAgent(db: Db, request: AskRequest, route: Route, result: Omit<AskResult, 'sent'> | null, ms: number): void {
  if (!request.agent) return;
  const cost = result ? costOf(priceForAnswer(db, result), result.tokensIn, result.tokensOut) : 0;
  db.prepare('INSERT INTO app_agent_calls (agent, version, slot, team, company_id, at, mode, model, ok, tokens_in, tokens_out, cost_usd, ms) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
    .run(request.agent.id, request.agent.version, request.agent.slot ?? null, request.agent.team ?? null, companyInHand(), nowIso(), result?.mode ?? routeId(route), result?.model ?? request.model ?? null, result ? 1 : 0, result?.tokensIn ?? 0, result?.tokensOut ?? 0, ['recorded', 'stand-in'].includes(result?.mode ?? '') ? 0 : cost, Math.round(result?.ms ?? ms));
}
