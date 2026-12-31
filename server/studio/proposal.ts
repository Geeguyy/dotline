// A proposal as it stands on the draft it was asked about: what the Architect drew, what the fill (fill.ts) put into it, and what still lacks. Nothing here writes and no AI is asked.
// The fill is kept beside the answer in the run (agent_runs.kept.fill) and laid over it here, so the first answer is never lost, and a fill that was cut off leaves it as it was.
import { ownerIdOf } from '../access.ts';
import { keptOf } from '../appAgents/trace.ts';
import type { User } from '../auth.ts';
import { listNotes } from '../brain.ts';
import { layOps, reqsOf, type Draft } from '../architect/change.ts';
import { toolsHere, wantedOf, wantedTool } from '../architect/draft.ts';
import type { written } from '../architect/studio.ts';
import type { Context } from '../context.ts';
import { readFile } from '../projectParts.ts';
import { thingsIn } from '../quality/library.ts';
import { wholeRows, wholeSides } from './whole.ts';
import { bareCanvas, brokenBy, cleanCanvas, type Canvas } from './canvas.ts';
import { lacksOf, saidAfter, type Lacking, type Said } from './lacks.ts';
import { langIn } from './say.ts';
import { toolStanding } from './standing.ts';
import { wordRows } from './words.ts';

type Item = Record<string, any>;
export type Now = ReturnType<typeof written>;
export type Wrong = { step: string | null; field: string | null; code: string; words: string };
/** a note or a Skill the request asked for: a draft until a person approves it. steps: the AI steps that will read it */
export type Word = { kind: 'note' | 'skill'; id: string; name: string; content: string; steps: string[] };
/** what the fill put in. steps, fields: the whole rows that were mended · owes: what stands beside a step on the canvas · checks: the checks a mended step brought, right after it, by its id · asked: rows that wait for a person now, each with its question */
export type Patch = { steps?: Record<string, Item>; fields?: Record<string, Item>; outputs?: Item[] | null; cases?: Item[]; owes?: Record<string, Item>; checks?: Record<string, Item[]> };
export type Fill = { state: 'going' | 'done' | 'stopped'; why: string | null; goal: string | null; patch: Patch; asked: Record<string, string>; words: Word[]; base: { goal: string }; left?: Lacking[]; tried?: Said['tried'] };

const list = (x: unknown): any[] => (Array.isArray(x) ? x : []), same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);
export const EMPTY: Draft = { steps: [], fields: [], cases: [] };
export const isFirst = (x: Item): boolean => x.kind === 'draft' || (x.kind === 'built' && x.first === true);
export const isProposal = (x: Item): boolean => isFirst(x) || (x.kind === 'change' && x.result === 'change');
export const isOpen = (x: Item): boolean => (isFirst(x) ? x.kind === 'draft' && (x.state ?? 'open') === 'open' : x.state === 'open');
export const goalOf = (context: Pick<Context, 'project'>): string => String((readFile(context.project, 'project.json')?.value as Item | null)?.goal ?? '');
export const toolRows = (context: Context) => toolsHere(context).map((t) => ({ id: t.id, name: t.name, sort: t.sort ?? null, in: t.in.map((q) => q.name), ins: t.in.map((q) => ({ id: q.id, name: q.name })), outs: list(t.outs).map((q) => q.name), standing: toolStanding(context, t) }));

/** the canvas without what goes with a step that goes: its lines and its own place, and what the agent itself wrote of it, only while nobody touched it since (talk.filled holds it as it was written) */
export function freed(drawn: Canvas, filled: Item, before: Draft, after: Draft): Canvas {
  const stays = new Set([...after.steps, ...after.fields, ...list(after.outputs)].map((x) => String(x.id))), goes = new Set([...before.steps, ...before.fields, ...list(before.outputs)].map((x) => String(x.id)).filter((id) => !stays.has(id))), off = (id: string) => goes.has(id);
  const canvas = !goes.size ? drawn : { ...drawn, lines: drawn.lines.filter((l) => !off(l.from) && !off(l.to)), loose: drawn.loose.filter((id) => !off(id)), ...(drawn.hand ? { hand: drawn.hand.filter((id) => !off(id)) } : {}) } as Canvas;
  const left = new Set([...after.steps, ...after.fields, ...list(after.outputs)].map((x) => x.id)), gone = [...before.steps, ...before.fields, ...list(before.outputs)].map((x) => x.id).filter((id) => !left.has(id) && canvas.steps[id] && same(canvas.steps[id], filled[id]));
  return gone.length ? { ...canvas, steps: Object.fromEntries(Object.entries(canvas.steps).filter(([id]) => !gone.includes(id))) } : canvas;
}
/** the fill laid over what the Architect drew. you: the approvals a person took on with the press */
function lay(context: Context, drawn: Draft, canvas: Canvas, fill: Pick<Fill, 'patch' | 'words'> | null, you: { user: number; steps: string[] } | null): { draft: Draft; canvas: Canvas } {
  if (!fill && !you?.steps.length) return { draft: drawn, canvas };
  const p = fill?.patch ?? {}, words = fill?.words ?? [], ids = new Set(drawn.cases.map((c) => c.id)), free = (id: string): string => { let n = Number(/\d+$/.exec(id)?.[0] ?? 1), x = id; while (ids.has(x)) x = `C-${++n}`; ids.add(x); return x; };
  const owes: Record<string, Item> = structuredClone(canvas.steps); for (const [id, x] of Object.entries(p.owes ?? {})) owes[id] = { ...owes[id], ...x };
  const steps = drawn.steps.flatMap((s0) => {
    let s = p.steps?.[s0.id] ?? s0;
    for (const x of words) if (x.steps.includes(s.id)) {
      if (x.kind === 'note') { owes[s.id] = { ...owes[s.id], brain: [...list(owes[s.id]?.brain).filter((r) => r.id !== x.id), { kind: 'brain', id: x.id, version: '1' }] }; if (!list(s.notes).includes('*') && !list(s.notes).includes(x.name)) s = { ...s, notes: [...list(s.notes), x.name] }; }
      else if (!owes[s.id]?.skill) { owes[s.id] = { ...owes[s.id], skill: { kind: 'skill', id: x.id, version: '1' } }; s = { ...s, skills: [...list(s.skills), `${x.id}@1`] }; }
    }
    return [s, ...(p.checks?.[s0.id] ?? []).map((c) => p.steps?.[c.id] ?? c)];
  });
  for (const id of you?.steps ?? []) owes[id] = { ...owes[id], who: you!.user };
  const outputs = p.outputs ?? drawn.outputs, draft: Draft = { steps, fields: drawn.fields.map((f) => p.fields?.[f.id] ?? f), cases: [...drawn.cases, ...(p.cases ?? []).map((c) => ({ ...c, id: free(String(c.id)) }))], ...(outputs?.length ? { outputs } : {}) };
  if (same(owes, canvas.steps)) return { draft, canvas };
  const here = new Set([...draft.steps, ...draft.fields, ...list(draft.outputs)].map((x) => String(x.id))), next = { ...canvas, steps: Object.fromEntries(Object.entries(owes).filter(([id]) => canvas.steps[id] || here.has(id.replace(/^(?:(?:in|out)-)+/, '')) || here.has(id) || canvas.branches.some((b) => b.id === id))) };
  const owner = ownerIdOf(context.db, context.project.id), members = [...(context.db.prepare('SELECT user_id AS id FROM project_members WHERE project_id = ?').all(context.project.id) as { id: number }[]).map((x) => x.id), ...(owner === null ? [] : [owner]), ...Object.values(canvas.steps).flatMap((s) => (typeof s.who === 'number' ? [s.who] : []))];
  try { return { draft, canvas: cleanCanvas(next, draft, members) }; } catch { return { draft, canvas: next }; } // what the canvas stands on goes away: said as such by brokenBy, and Apply is closed
}

export type Sides = { before: Draft; after: Draft; drawn: Draft; rows: Item[]; wrong: Wrong[]; canvas: { before: Canvas; after: Canvas }; tools: ReturnType<typeof toolsHere>; requirements: ReturnType<typeof reqsOf>; laid: ReturnType<typeof layOps> | null; fill: Fill | null; kept: Item; said?: (Said & { first: boolean }) | null };
/** both sides of a proposal. fill, kept: another one than is kept, to try it. ticked: the changed expectations a person takes */
export function sidesOf(context: Context, x: Item, now: Now, { fill, kept, ticked = list(x.ticked), you = null }: { fill?: Fill; kept?: Item; ticked?: number[]; you?: { user: number; steps: string[] } | null } = {}): Sides | null {
  const k = kept ?? keptOf(context.db, String(x.runId))?.kept as Item | undefined, first = isFirst(x); if (!k || (first ? !k.first : !k.ops || !k.before)) return null;
  const tools = [...toolsHere(context), ...wantedOf(k.first?.wanted ?? k.wanted).map(wantedTool)], f = fill ?? (k.fill as Fill | undefined) ?? null, before: Draft = first ? EMPTY : k.before, requirements = reqsOf(first ? k.first.requirements : k.requirements);
  const whole = !first && k.whole ? wholeSides(k.before, k.whole, ticked) : null, laid = first ? null : layOps(whole?.draft ?? k.before, k.ops, { fromFailure: k.fromFailure === true, ticked, tools, requirements }), drawn: Draft = laid?.draft ?? { steps: k.first.steps, fields: k.first.fields, cases: k.first.cases, ...(k.first.outputs?.length ? { outputs: k.first.outputs } : {}) };
  // an open one stands on the canvas as it is now (a step may have been moved since); one that was decided, on the canvas it was asked beside
  const base: Canvas = isOpen(x) && x.print === now.print ? now.canvas : k.canvas ?? now.canvas, free = isOpen(x) ? freed(base, now.talk.filled ?? {}, before, drawn) : base, to0 = whole ? { draft: drawn, canvas: whole.canvas } : lay(context, drawn, free, f, you), to = k.places ? { ...to0, canvas: { ...to0.canvas, places: { ...to0.canvas.places, ...k.places } } } : to0;
  const waits = Object.keys(f?.asked ?? {}), asks = (w: Wrong): boolean => Boolean(w.step) && waits.some((id) => id.split(':')[1] === w.step && [w.code, 'unbound', 'noCheck'].includes(id.split(':')[0]));
  const wrong = [...wrongOf(before, to.draft, tools, first ? null : requirements).filter((w) => !asks(w)), ...(isOpen(x) && !whole ? brokenBy(free, before, drawn).map((b) => ({ step: b.step, field: null, code: 'canvas-holds', words: b.words })) : [])];
  return { before, after: to.draft, drawn, rows: whole ? wholeRows(k.before, k.whole.draft, ticked) : laid?.rows ?? [], wrong, canvas: { before: base, after: to.canvas }, tools, requirements, laid, fill: f, kept: k, said: { first, answered: list(k.answered), cannot: list(x.cannot), wants: first ? list(k.first.notes) : [], decide: first ? list(k.first.decide) : [] } };
}
/** the same of an answer that stands in no talk yet: what it leaves without what it reads, or takes from under the canvas. Only of an answer that takes something away: what is merely not filled in yet is the fill's (fill.ts) */
export function brokenIn(context: Context, now: Now, c: { ops: unknown[]; draft: Draft; wanted: unknown }): Wrong[] {
  if (!list(c.ops).some((o) => /^remove-(?:step|field)$|^outputs$/.test(String(o?.op)))) return [];
  const tools = [...toolsHere(context), ...wantedOf(c.wanted).map(wantedTool)];
  return [...wrongOf(now.draft, c.draft, tools, reqsOf(now.talk.requirements)), ...brokenBy(freed(now.canvas, now.talk.filled ?? {}, now.draft, c.draft), now.draft, c.draft).map((b) => ({ step: b.step, field: null, code: 'canvas-holds', words: b.words }))];
}
/** what the proposal itself breaks: a step or an input that does not hold together, and did before. What waits for a person (a tool to make, a case to write) stops no Apply: the draft says it afterwards */
function wrongOf(before: Draft, after: Draft, tools: ReturnType<typeof toolsHere>, requirements: ReturnType<typeof reqsOf>): Wrong[] {
  const of = (d: Draft) => layOps(d, [], { tools, requirements }).blockers.filter((b) => b.for === 'agent' && (b.step || b.field) && !['tool-wanted', 'missing-tool-definition'].includes(b.code)), was = new Set(of(before).map((b) => `${b.code} ${b.step} ${b.field}`));
  return of(after).filter((b) => !was.has(`${b.code} ${b.step} ${b.field}`)).map(({ step, field, code, words }) => ({ step, field, code, words }));
}
/** the questions to a person that wait still, without those a proposal answers */
export const unanswered = (asked: Record<string, string> | undefined, ids: string[] | undefined): Record<string, string> => Object.fromEntries(Object.entries(asked ?? {}).filter(([id]) => !ids?.includes(id)));
/** the one list (lacks.ts) of the project as it would be once the proposal stands */
export function leftOf(context: Context, user: User, s: Sides, now: Now, fill: Fill | null = s.fill): Lacking[] {
  const { project } = context, found = s.after.steps.length ? layOps(s.after, [], { tools: s.tools, requirements: s.laid?.requirements ?? s.requirements }).blockers.map((b) => ({ step: b.step, field: b.field, code: b.code, words: b.words, person: b.for === 'person' })) : [];
  const x = { id: project.id, name: project.name, about: project.about ?? '', goal: fill?.goal || goalOf(context), kind: project.kind, role: 'owner', owner: user.id, ownerName: user.displayName, createdAt: '', approvers: {}, draft: s.after, canvas: s.canvas.after, tools: toolRows(context) };
  return lacksOf(context, user, x, found, { asked: { ...unanswered(now.talk.asked, s.said?.answered), ...fill?.asked }, tried: { ...now.talk.tried, ...fill?.tried }, lang: langIn(now.talk), drafts: [...wordRows(context), ...(fill?.words ?? [])], said: saidAfter(now.talk, s.said) });
}
/** is this word there already: a draft of it, or a note or a Skill of that name. Then the agent writes none */
export function taken(context: Context, x: Pick<Word, 'kind' | 'id' | 'name'>): boolean {
  const name = x.name.toLowerCase(); if (wordRows(context).some((r) => r.kind === x.kind && (r.id === x.id || r.name.toLowerCase() === name))) return true;
  return x.kind === 'note' ? listNotes(context.project.brainDir).some((n) => n.name.toLowerCase() === name) || thingsIn(context.project, ['source']).some((t) => t.id === x.id) : thingsIn(context.project, ['skill']).some((t) => t.id === x.id || String(t.name).toLowerCase() === name);
}
/** why an open proposal is of yesterday. null: everything it writes is still as it was seen */
export function staleWhy(context: Context, x: Item, now: Now): string | null {
  const f = keptOf(context.db, String(x.runId))?.kept?.fill as Fill | undefined;
  if (x.print !== now.print) return 'The draft changed after this proposal was made, so nothing was changed. Propose again to work from the draft as it is now.';
  if (f?.goal && goalOf(context) !== f.base.goal) return 'The goal was changed after this proposal was made, and the proposal writes one too, so nothing was changed. Propose again to work from the goal as it is now.';
  const w = f?.words.find((y) => taken(context, y)); return w ? `There is ${w.kind === 'note' ? 'a note' : 'a Skill'} “${w.name}” now that was not there when this proposal was made, so nothing was changed. Propose again.` : null;
}
export { bareCanvas };
