// The one runtime of the Architect, behind both doors: the maker's (studio.ts, the pages of a project) and the owner's Playground (../appAgents/tries.ts, whole.ts). In go the version of the agent, the version of
// the set and its filled slots, the draft (or none), what was said, the mode and how many calls it may use; out come the answer, the operations checked by code, and the trace of what happened (../appAgents/trace.ts).
// The same words with the same version are the same question, to the byte, whoever asks. The mode is named by the caller, always: live (the owner's account) or simulated (the stand-in, by a press). Without one it refuses.
// A first draft goes through the team (../appAgents/team.ts), which with every slot empty asks the Architect alone. A change of a draft is one question to the Architect itself (change.ts): helpers make first drafts, not changes.
import type { AskRequest, AskResult, Route } from '../ai/types.ts';
import { ofAgent } from '../appAgents/door.ts';
import type { Agent } from '../appAgents/shelf.ts';
import { runTeam, type Filled, type Hands as TeamHands, type TeamDraft } from '../appAgents/team.ts';
import type { TeamPlan } from '../appAgents/slots.ts';
import { noTrace, type Trace } from '../appAgents/trace.ts';
import { Refusal } from '../util.ts';
import { changeAsk, readChange, type ChangeOn, type Changed } from './change.ts';
import { wantedIn } from './draft.ts';
import { architectAsk, BUILT_TOOLS, byClient, readAnswer, repairFor, type Said, type ToolHere } from './draft.ts';
import type { Means } from './means.ts';

export type Mode = 'live' | 'simulated';
export const ROUTE: Record<Mode, Route> = { live: { brand: 'claude', way: 'account' }, simulated: { brand: 'claude', way: 'stand-in' } };
/** the mode as a caller names it; nothing named is refused, never read as one or the other */
export function modeOf(x: unknown): Mode {
  if (x === 'live' || x === 'simulated') return x;
  throw new Refusal('ยังไม่ได้บอกว่าจะถาม AI จริง หรือใช้ตัวแทนในเครื่อง (Simulated, not AI)', 400);
}
export const modeOfRoute = (route: Route): Mode => (route.way === 'stand-in' ? 'simulated' : 'live');
export const evidenceOf = (mode: string): 'live' | 'recorded' | 'simulated' => (mode === 'stand-in' ? 'simulated' : mode === 'recorded' ? 'recorded' : 'live');

export type Run = {
  mode: Mode; agent: Agent; name: string; set: number; filled: Filled; calls: number;
  /** null: a first draft, from the brief and what was answered to its questions */
  draft: ChangeOn['draft'] | null;
  brief: string; said: Said[]; have: string[]; departments: string[]; notes: { name: string; text: string }[]; tools?: ToolHere[];
  /** what this project's workflows may be made of (means.ts); the question carries it, generated, whenever the caller has it */
  means?: Means | null;
  /** for a change of the draft */
  change?: Omit<ChangeOn, 'draft'>;
  /** who answers, as CONTRACT.md 9 says it (appAgents/door.ts identityOf): written first in the trace of every run, so that two products compare the same thing */
  identity?: unknown;
  /** the positions of the build team and the route between them (appAgents/slots.ts); none: the team of today */
  plan?: TeamPlan;
  /** rounds in which blockers for the agent go back to it (at most MOST_REPAIRS), inside calls; none: 0, the run of before */
  repairs?: number;
};
export const MOST_REPAIRS = 2;
export type RunHands = { ask: (agent: Agent, request: AskRequest) => Promise<AskResult>; trace?: Trace } & Pick<TeamHands, 'begin' | 'ended' | 'stopped'>;
export type Ran = ({ kind: 'draft'; drafted: TeamDraft } | { kind: 'change'; changed: Changed }) & { asks: AskResult[] };

/** the identity of who answers, as the first line of a trace (CONTRACT.md 9); the same words in every door */
export const writeIdentity = (trace: Trace, agent: Pick<Agent, 'id' | 'version'>, identity: unknown): number => trace.add({ kind: 'check', name: 'identity', agent: agent.id, version: agent.version, evidence: 'code', state: 'done', output: JSON.stringify(identity) });
const message = (e: unknown): string => (e instanceof Error ? e.message : String(e)).slice(0, 500);

export async function runArchitect(run: Run, hands: RunHands): Promise<Ran> {
  const mode = modeOf(run.mode), route = ROUTE[mode], trace = hands.trace ?? noTrace(), asks: AskResult[] = [], tools = run.tools ?? BUILT_TOOLS;
  if (!Number.isInteger(run.calls) || run.calls < 1) throw new Refusal('ยังไม่ได้บอกว่าใช้ AI ได้กี่ครั้ง', 400);
  /** every question, said in the trace as it goes: what was sent, what came back */
  const ask = async (agent: Agent, request: AskRequest): Promise<AskResult> => {
    if (asks.length >= run.calls) throw new Refusal(`ครบ ${run.calls} ครั้งที่ถาม AI ได้ในข้อความนี้แล้ว`, 409);
    const slot = (request.agent as { position?: string } | undefined)?.position ?? request.agent?.slot, seq = trace.add({ kind: 'agent', name: slot ? String(slot) : request.purpose, agent: agent.id, version: agent.version, model: request.model || agent.model || null, evidence: mode === 'live' ? 'live' : 'simulated', state: 'running', input: `${request.system}\n\n${request.prompt}` });
    try {
      const raw = await hands.ask(agent, { ...request, route }), got = run.means?.by === 'client' && agent.id === run.agent.id ? { ...raw, answer: byClient(raw.answer, wantedIn(run.draft?.steps ?? [])) } : raw; // the trace keeps what was answered
      asks.push(got);
      trace.end(seq, { state: 'done', output: JSON.stringify(raw.answer), model: got.mode === 'stand-in' ? null : got.model, evidence: evidenceOf(got.mode), ms: Math.round(got.ms), tokensIn: got.tokensIn, tokensOut: got.tokensOut });
      return got;
    } catch (error) { trace.end(seq, { state: 'failed', error: message(error) }); throw error; }
  };

  if (run.identity) writeIdentity(trace, run.agent, run.identity);
  if (run.draft && run.change) {
    const on: ChangeOn = { ...run.change, draft: run.draft }, got = await ask(run.agent, { ...ofAgent(run.agent), ...changeAsk(run.agent, on, tools, run.means ?? null), recordKey: '' } as AskRequest), changed = readChange(got.answer, on, tools);
    const seq = trace.add({ kind: 'check', name: 'ตรวจการแก้ทีละข้อ', evidence: 'code', state: 'done', output: changed.rows.map((r) => `${r.n + 1}. ${r.words}${r.refused ? ` · ไม่แก้: ${r.refused}` : r.guard ? ' · รอติ๊ก' : ''}`).join('\n') || 'ไม่มีการแก้', error: changed.blockers.map((b) => `${b.code}: ${b.words}`).join('\n') || null });
    for (const r of changed.rows.filter((x) => x.refused)) trace.add({ parent: seq, kind: 'check', name: r.words, evidence: 'code', state: 'refused', error: r.refused });
    return { kind: 'change', changed, asks };
  }
  if (run.draft) throw new Refusal('เขียนก่อนว่าอยากให้แก้อะไร');

  // four parts, apart in code and in the trace: talk (the questions that change the graph), generate (the team), validate (code), repair (back to the agent)
  if (!Object.keys(run.filled).length) trace.add({ kind: 'check', name: 'ผู้ช่วย', evidence: 'code', state: 'skipped', output: 'ทุกช่องของชุดว่าง Architect ทำคนเดียว' });
  let drafted = await runTeam(run.agent, run.name, run.filled, run.set, { brief: run.brief, said: run.said, have: run.have, departments: run.departments, notes: run.notes, tools, means: run.means ?? null }, { ask, begin: hands.begin, ended: hands.ended, stopped: hands.stopped }, run.plan);
  // every blocker by its code: what does not fit stays in the draft, blocked, and a draft with one is blocked, never ready
  const lacks = drafted.result === 'draft' ? drafted.blockers.map((b) => `${b.code}: ${b.words}`) : [];
  trace.add({ kind: 'check', name: 'อ่านแบบฟอร์มเป็นร่าง', evidence: 'code', state: 'done', output: drafted.result === 'draft' ? `${drafted.steps.length} ขั้น · ${drafted.fields.length} ช่อง · ${drafted.cases.length} เคส · ${drafted.state === 'blocked' ? 'ติดอยู่' : 'พร้อม'}` : drafted.result, error: lacks.join('\n') || null });
  if (drafted.result === 'ask') trace.add({ kind: 'check', name: 'talk', evidence: 'code', state: 'done', output: `ถามกลับ ${drafted.questions.length} ข้อ${drafted.notAsked?.length ? ` · ยังไม่ได้ถาม ${drafted.notAsked.length} ข้อ` : ''}` });
  // repair: what the agent itself can mend goes back to it with its own draft, at most so many rounds and never past the calls of this run; a round that makes it worse is not taken
  const rounds = Math.min(MOST_REPAIRS, Math.max(0, run.repairs ?? 0)), repaired: { round: number; before: number; after: number; taken: boolean }[] = [];
  for (let round = 1; round <= rounds && drafted.result === 'draft'; round++) {
    const mine = drafted.blockers.filter((b) => b.for === 'agent');
    if (!mine.length) break;
    if (mode === 'simulated') { trace.add({ kind: 'check', name: 'repair', evidence: 'code', state: 'skipped', output: `ตัวแทนในเครื่องแก้ร่างไม่ได้ จึงไม่ได้ส่งกลับไปแก้ ${mine.length} ข้อ` }); break; }
    if (asks.length >= run.calls) { trace.add({ kind: 'check', name: 'repair', evidence: 'code', state: 'skipped', output: `ครบ ${run.calls} ครั้งที่ถาม AI ได้ จึงไม่ได้ส่งกลับไปแก้ ${mine.length} ข้อ` }); break; }
    const form = (drafted as { form?: unknown }).form ?? asks.at(-1)?.answer, q = architectAsk(run.agent, run.brief, run.said, run.have, run.departments, tools, run.means ?? null);
    let read: ReturnType<typeof readAnswer>;
    try { const got = await ask(run.agent, { ...ofAgent(run.agent), agent: { id: run.agent.id, version: run.agent.version, slot: 'repair' }, ...q, prompt: `${q.prompt}\n\n${repairFor(form, mine)}`, recordKey: '' } as AskRequest); read = readAnswer(got.answer, tools); }
    catch (error) { if (error instanceof Refusal && /ครบ/.test(error.message)) break; trace.add({ kind: 'check', name: 'repair', evidence: 'code', state: 'failed', error: message(error) }); break; }
    const after = read.result === 'draft' ? read.blockers.filter((b) => b.for === 'agent').length : Infinity, taken = read.result === 'draft' && after < mine.length;
    repaired.push({ round, before: mine.length, after: Number.isFinite(after) ? after : -1, taken });
    trace.add({ kind: 'check', name: 'repair', evidence: 'code', state: taken ? 'done' : 'refused', output: `รอบ ${round}: ส่งกลับไปแก้ ${mine.length} ข้อ เหลือ ${Number.isFinite(after) ? after : 'ไม่มีร่าง'}${taken ? '' : ' ไม่น้อยลง จึงใช้ร่างก่อนแก้'}`, error: read.result === 'draft' ? read.blockers.map((b) => `${b.code}: ${b.words}`).join('\n') || null : null });
    if (!taken) break;
    drafted = { ...drafted, ...read, ...(read.result === 'draft' && !read.decide.length && drafted.result === 'draft' ? { decide: drafted.decide } : {}), form: asks.at(-1)?.answer as Record<string, any> } as TeamDraft;
  }
  if (repaired.length) (drafted as TeamDraft & { repaired?: unknown }).repaired = repaired;
  return { kind: 'draft', drafted, asks };
}
