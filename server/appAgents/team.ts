// One draft by a team: code calls the positions of a plan (slots.ts TeamPlan) along its route, the main agent stands in the middle, and what a position gave goes on as data. The plan of today (defaultTeam) is the fixed order of before. With every slot empty the one question is
// the Architect's own, to the byte. A draft is never lost because of a subagent: one that does not answer, fills its form in wrong twice or is stopped is left out, the main agent does the part itself, and that is said.
import { architectAsk, BUILT_TOOLS, isSkill, readAnswer, type Drafted, type Said, type Shape, type ToolHere } from '../architect/draft.ts';
import { meansWords, type Means } from '../architect/means.ts';
import { wasAsked, type AskRequest, type AskResult } from '../llm.ts';
import { Refusal } from '../util.ts';
import { ofAgent } from './door.ts';
import type { Agent } from './shelf.ts';
import { defaultTeam, helpFor, KIND_OF, mendFor, orderOf, slotOf, teamBlock, whenHolds, type Finding, type Position, type PositionKind, type SlotId, type TeamPlan, type Work } from './slots.ts';

/** at most: one call for each part and one mend · with every slot corrected once · and then no more than this many minutes in all */
export const PLANNED = 8, CEILING = 12, MINUTES = 10;
const MOST_SAID = 6; // after so many answers nobody is asked again: the draft is made with what is known
export type Helper = { agent: Agent; name: string; stopped: string | null };
/** who stands in each position, by the id of the position; in the plan of today the id of a position is its slot */
export type Filled = Partial<Record<SlotId, Helper>> & Record<string, Helper | undefined>;
export type PartId = SlotId | 'main' | 'mend' | string;
/** one part of a draft. alone: the main agent did it because the subagent could not, and why · nothing: there was nothing to do for it in this brief */
export type Part = { id: PartId; kind?: PositionKind; name: string; by: { agent: string; name: string; version: number } | null; state: 'done' | 'alone' | 'nothing'; why: string; dropped: string[]; sent: AskResult['sent'] | null; form: Record<string, unknown> | null; got?: unknown; mode: string | null; calls: number; tokens: number; ms: number };
export type TeamDraft = (Drafted | { result: 'must-not'; why: string }) & { parts: Part[]; moved: string[]; findings: Finding[]; none: string[]; form?: Record<string, any> | null };
export type Hands = {
  ask: (agent: Agent, request: Omit<AskRequest, 'recordKey'> & { recordKey?: string }) => Promise<AskResult>;
  /** called when a part begins, so that whoever waits reads where it is */
  begin?: (part: { id: PartId; name: string; by: string }) => void;
  /** called when a part has ended, with all of them so far */
  ended?: (parts: Part[]) => void;
  stopped?: () => boolean;
  now?: () => number;
};
const MAIN: Record<'main' | 'mend', string> = { main: 'ร่างทั้งชิ้น', mend: 'แก้ตามที่ตรวจ' };
const message = (e: unknown): string => (e instanceof Error ? e.message : String(e));
class Halt extends Error {}

/** form: the last draft as the main agent filled it in, for whoever goes on from it */
/** which steps of a layout the main agent did not leave as they were, in words */
export function movedFrom(layout: Shape, draft: Shape): string[] {
  const key = (s: Record<string, unknown>) => `${s.kind}|${String(s.name).trim().toLowerCase()}`, rules = (s: Record<string, unknown>) => JSON.stringify([s.check ?? null, s.asks ?? null, s.sorts ?? null]), out: string[] = [];
  const left = draft.steps.filter((s) => !layout.steps.some((l) => key(l) === key(s))), gone = layout.steps.filter((l) => !draft.steps.some((s) => key(s) === key(l)));
  for (const l of gone) { const at = left.findIndex((s) => s.kind === l.kind || s.name === l.name); if (at < 0) { out.push(`ตัดขั้น "${l.name}"`); continue; } const [s] = left.splice(at, 1); out.push(s.kind === l.kind ? `เปลี่ยนชื่อขั้น "${l.name}" เป็น "${s.name}"` : `เปลี่ยนชนิดของขั้น "${l.name}"`); }
  for (const s of left) out.push(`เพิ่มขั้น "${s.name}"`);
  const both = layout.steps.filter((l) => draft.steps.some((s) => key(s) === key(l)));
  for (const l of both) if (rules(l) !== rules(draft.steps.find((s) => key(s) === key(l))!)) out.push(`แก้สิ่งที่ตรวจในขั้น "${l.name}"`);
  if (both.map(key).join() !== draft.steps.map(key).filter((k) => both.some((l) => key(l) === k)).join()) out.push('สลับลำดับขั้น');
  return out;
}

export async function runTeam(main: Agent, mainName: string, filled: Filled, team: number, given: { brief: string; said: Said[]; have: string[]; departments: string[]; notes: { name: string; text: string }[]; tools?: ToolHere[]; means?: Means | null }, hands: Hands, plan: TeamPlan = defaultTeam()): Promise<TeamDraft> {
  const now = hands.now ?? Date.now, ends = now() + MINUTES * 60_000, parts: Part[] = [], w: Work = { brief: given.brief, said: given.said, have: given.have, departments: given.departments, notes: given.notes, musts: [], found: [], layout: null, form: null, draft: null, ...(given.means ? { can: meansWords(given.means) } : {}) }, alone = !Object.keys(filled).filter((k) => filled[k]).length, tools = given.tools ?? BUILT_TOOLS;
  let calls = 0, none: string[] = [], findings: Finding[] = [];
  const left = () => Math.floor((ends - now()) / 1000), halted = () => { if (hands.stopped?.()) throw new Halt(); };
  const add = (p: Part, a: AskResult) => { p.calls += 1; p.tokens += a.tokensIn + a.tokensOut; p.ms += a.ms; p.sent = a.sent; p.form = a.answer; p.mode = a.mode; };
  // the route: a position is reached when one before it on the route was; it works when a route from one reached holds (slots.ts whenHolds). What each gave is kept by its id
  const order = orderOf(plan), reached = new Set<string>(), gave = new Map<string, unknown>(), side = (s: string) => order.filter((p) => KIND_OF[p.kind].side === s);
  const goes = (p: Position): string | null => {
    const ins = plan.route.filter((r) => r.to === p.id && reached.has(r.from));
    if (order[0]?.id !== p.id && !ins.length) return 'ไม่มีเส้นทางมาถึง';
    reached.add(p.id);
    return order[0]?.id === p.id || ins.some((r) => whenHolds(r.when, w, r.to === p.id && p.kind === 'mend' ? findings : gave.get(r.from) ?? null, isSkill)) ? null : `เงื่อนไขของเส้นทางไม่ผ่าน (${ins.map((r) => r.when).join(', ')})`;
  };
  /** a filled position the route does not take is said, with why; an empty one is the main agent's part, as it always was */
  const skip = (p: Position, why: string) => { const helper = filled[p.id]; if (helper) parts.push({ id: p.id, ...(p.kind !== p.id ? { kind: p.kind } : {}), name: p.name, by: { agent: helper.agent.id, name: helper.name, version: helper.agent.version }, state: 'nothing', why, dropped: [], sent: null, form: null, mode: null, calls: 0, tokens: 0, ms: 0 }); };

  async function slot(p: Position): Promise<any> { const why = goes(p); if (why) { skip(p, why); return null; } const n = parts.length, got = await part(p); gave.set(p.id, got); if (parts.length > n) hands.ended?.(parts); return got; }
  /** asks the subagent of a position; null: it is empty, there was nothing to do, or it could not. A wrong form is told once and asked again */
  async function part(at: Position): Promise<any> {
    const id = at.id, kind = KIND_OF[at.kind].slot!, helper = filled[id], s = slotOf(kind)!; if (!helper || s.closed) return null;
    const p: Part = { id, ...(kind !== id ? { kind: at.kind } : {}), name: kind !== id ? at.name || s.name : s.name, by: { agent: helper.agent.id, name: helper.name, version: helper.agent.version }, state: 'alone', why: '', dropped: [], sent: null, form: null, mode: null, calls: 0, tokens: 0, ms: 0 }; parts.push(p);
    if (helper.stopped) { p.why = `เจ้าของแอปหยุดไว้: ${helper.stopped}`; return null; }
    halted();
    const first = s.prompt(w); if (first === null) { p.state = 'nothing'; p.why = 'ไม่มีอะไรให้ทำในงานนี้'; return null; }
    hands.begin?.({ id, name: p.name, by: helper.name });
    for (let again = '', n = 0; n < 2; n++) {
      // what is left has to be enough for the main agent, whose own part always comes
      const keep = w.form ? 0 : (main.limits.seconds ?? 180), room = Math.min(s.seconds, helper.agent.limits.seconds ?? s.seconds, left() - keep);
      if (calls >= CEILING - (w.form ? 0 : 1) || room < 10) { p.why = calls >= CEILING - 1 ? `ครบ ${CEILING} ครั้งต่อหนึ่งร่างแล้ว` : `เวลาของทีมไม่พอ (${MINUTES} นาทีต่อหนึ่งร่าง)`; return null; }
      calls += 1;
      try {
        const a = await hands.ask(helper.agent, { purpose: `slot-${kind}` as AskRequest['purpose'], ...ofAgent(helper.agent), agent: { id: helper.agent.id, version: helper.agent.version, slot: kind, team, ...(kind !== id ? { position: id } : {}) } as AskRequest['agent'], timeoutMs: room * 1000, system: helper.agent.parts.system, prompt: again ? `${first}\n\n${teamBlock('again', again)}\n\nThe form you gave could not be used. What was wrong stands in <again>. Fill in the whole form again.` : first, schema: s.schema(w) });
        add(p, a); halted();
        const read = s.read(a.answer, w); p.dropped = read.dropped;
        if (!read.wrong) { p.state = 'done'; p.got = read.got; return read.got; }
        again = [read.wrong, ...read.dropped].join('\n'); p.why = 'กรอกแบบฟอร์มผิดสองครั้ง';
      } catch (error) {
        if (error instanceof Halt) throw error;
        if (p.calls <= n) p.calls += wasAsked(error) ? 1 : 0;
        p.why = `ไม่ได้คำตอบ (${message(error)})`; return null;
      }
    }
    return null;
  }
  async function whole(at: Position, more: string | null): Promise<{ form: Record<string, any>; read: Drafted }> {
    const id = at.id as 'main' | 'mend', p: Part = { id, ...(at.kind !== id ? { kind: at.kind } : {}), name: MAIN[id] ?? at.name, by: null, state: 'done', why: '', dropped: [], sent: null, form: null, mode: null, calls: 0, tokens: 0, ms: 0 }; if (!alone) { parts.push(p); hands.begin?.({ id, name: p.name, by: mainName }); }
    const q = architectAsk(main, w.brief, w.said, w.have, w.departments, tools, given.means ?? null); calls += 1;
    const a = await hands.ask(main, { ...ofAgent(main), ...(alone ? {} : { agent: { id: main.id, version: main.version, slot: at.kind, team, ...(at.kind !== id ? { position: id } : {}) } as AskRequest['agent'] }), ...q, prompt: more ? `${q.prompt}\n\n${more}` : q.prompt });
    add(p, a); const read = readAnswer(a.answer, tools); if (read.result === 'draft') p.dropped = read.dropped;
    if (!alone) hands.ended?.(parts);
    return { form: a.answer as Record<string, any>, read };
  }
  const out = (d: Drafted | { result: 'must-not'; why: string }): TeamDraft => ({ ...d, ...(alone ? {} : { form: w.form }), parts, moved: w.layout && d.result === 'draft' ? movedFrom(w.layout.shape, d) : [], findings, none });

  try {
    for (const at of side('before')) {
      const got = await slot(at); if (!got) continue;
      if (at.kind === 'ask') {
        if (got.result === 'must-not') return out({ result: 'must-not', why: got.mustNot });
        if (got.result === 'cannot') return out({ result: 'cannot', cannot: got.cannot });
        if (got.result === 'ask' && w.said.length < MOST_SAID) return out({ result: 'ask', questions: got.questions });
        w.musts = got.musts;
      } else if (at.kind === 'brain') w.found = [...w.found, ...got]; else { w.layout = got; none = got.none; }
    }
    halted();
  } catch (error) { if (error instanceof Halt) throw new Refusal('หยุดตามที่กด ยังไม่มีร่าง', 409); throw error; }

  // a change of a draft that is there is not made here: it is one question to the main agent (architect/runtime.ts)
  const mainAt = side('main')[0]; goes(mainAt);
  const help = helpFor(w), { form, read } = await whole(mainAt, help);
  if (read.result !== 'draft') return out(read);
  w.form = form; w.draft = read;
  const again = (next: Record<string, any>): void => { const r = readAnswer({ ...next, result: 'draft' }, tools); if (r.result === 'draft') { w.form = next; w.draft = r; } };
  const checks = async (): Promise<Finding[]> => { let all: Finding[] | null = null; for (const at of side('after').filter((x) => x.kind === 'check')) { const got = await slot(at) as Finding[] | null; if (got) all = [...(all ?? []), ...got]; } return all ?? []; };
  try {
    for (const at of side('after').filter((x) => x.kind !== 'check')) {
      if (at.kind === 'write') {
        const orders = await slot(at) as { id: string; orders: string; thai: string }[] | null;
        // an id is the place of a step in the form (shapeOf), also when others were thrown out
        if (orders) again({ ...w.form, steps: (w.form.steps as any[]).map((s, i) => { const o = orders.find((x) => x.id === `s${i + 1}`); return o ? { ...s, orders: o.orders, thai: o.thai } : s; }) });
      } else { const cases = await slot(at) as unknown[] | null; if (cases) again({ ...w.form, cases }); }
    }
    findings = await checks();
    // the checks send the draft back to the main agent: at most as many rounds as the plan says, while calls and time are left
    const mendAt = side('mend')[0];
    for (let round = 0; mendAt && round < plan.rounds; round++) {
      if (round) findings = await checks(); // a later round: the checks read the mended draft again
      if (!(findings.length && calls < CEILING && left() >= 10)) break;
      if (goes(mendAt)) break;
      halted();
      try { const mended = await whole(mendAt, [help, mendFor(w, findings)].filter(Boolean).join('\n\n')); if (mended.read.result === 'draft') { w.form = mended.form; w.draft = mended.read; } else { const p = parts.at(-1)!; p.state = 'alone'; p.why = 'ไม่ได้ร่างกลับมา จึงใช้ร่างก่อนแก้'; } }
      catch (error) { const p = parts.at(-1)!; p.state = 'alone'; p.why = `แก้ไม่สำเร็จ จึงใช้ร่างก่อนแก้ (${message(error)})`; break; }
    }
  } catch (error) { if (!(error instanceof Halt)) throw error; for (const at of side('after')) if (filled[at.id] && !parts.some((p) => p.id === at.id && p.state === 'done')) { const p = parts.find((x) => x.id === at.id), why = 'หยุดตามที่กด'; if (p) p.why = why; else parts.push({ id: at.id, ...(at.kind !== at.id ? { kind: at.kind } : {}), name: at.kind !== at.id ? at.name : slotOf(KIND_OF[at.kind].slot!)!.name, by: null, state: 'alone', why, dropped: [], sent: null, form: null, mode: null, calls: 0, tokens: 0, ms: 0 }); } }
  return out({ result: 'draft', ...w.draft });
}
