// Where a fault came from: for each question of a press, the rows that lacked before it, what was refused or left out of its answer and why, the rows that still lack after it, and why the asking ended. What was sent and the raw
// answer stand in the step of the question itself; this stands under it as one more step of the run (kind check, name report), so there is no table of its own.
// The harness is read from outside: its answers are read again by its own code (architect/draft.ts, change.ts), and what it kept of its repairs says which were taken. Nothing here changes what was proposed.
import { rowWords, lackWords } from '../../studio/live/english.js';
import { REASONS } from '../ai/connection.ts';
import { realCallsMade } from '../ai/realCalls.ts';
import type { Trace } from '../appAgents/trace.ts';
import { ended, laterOn } from '../appAgents/trace.ts';
import { layOps, type Draft, type Row } from '../architect/change.ts';
import { modeOf } from '../../studio/mode.js';
import { bind, byClient, checkOf, noNotes, readAnswer, ruleOf, stepOf, toolsHere, wantedOf, wantedTool, type ToolHere } from '../architect/draft.ts';
import { written } from '../architect/studio.ts';
import type { User } from '../auth.ts';
import { listNotes } from '../brain.ts';
import type { Context } from '../context.ts';
import { graphBlockers, type Blocker } from '../steps/bindings.ts';
import type { Lacking } from './lacks.ts';
import { EMPTY, isFirst, leftOf, sidesOf, type Fill, type Now } from './proposal.ts';

type Item = Record<string, any>;
/** one thing of an answer that was not taken. own: the words of the harness as it wrote them, where it wrote some. rule: the answer could be read and held, and a rule of the app refused it */
export type LeftOut = { by: 'app' | 'harness'; what: string; row?: string; why: string; own?: string; rule?: true };
/** a row the agent could still fill, and whose doing it is that it stands there yet */
export type Stay = { row: string; from: 'app' | 'harness' | 'agent'; why: string };
export type Failed = { from: 'app' | 'connection' | 'agent'; why: string };
/** before, after: ids of rows; null where only the harness could tell (unseen says why). found: what the harness found wrong in what it did take. person: rows after it that wait for a person */
export type Report = { question: 'draft' | 'repair' | 'change' | 'fill' | 'helper'; round: number; before: string[] | null; asked: string[]; refused: LeftOut[]; found: { row: string | null; why: string; own: string }[]; after: string[] | null; stays: Stay[]; person: string[]; failed: Failed | null; unseen?: string };
export type Stop = 'nothing-left' | 'no-place' | 'no-row-went' | 'most-rounds' | 'most-calls' | 'questions' | 'cannot' | 'failed';
const list = (x: unknown): any[] => (Array.isArray(x) ? x : []), thai = (x: string): boolean => /[\u0E00-\u0E7F]/.test(x), idsOf = (rows: Lacking[]): string[] => rows.map((r) => r.id);
export const tell = (trace: Trace, call: number | null, r: Partial<Report> & Pick<Report, 'question'>): number => trace.add({ parent: call, kind: 'check', name: 'report', evidence: 'code', state: r.failed ? 'failed' : 'done', output: JSON.stringify({ round: 1, before: [], asked: [], refused: [], found: [], after: [], stays: [], person: [], failed: null, ...r }) });
const WHY: Record<Stop, string> = {
  'nothing-left': 'No row is left that the agent can fill.', 'no-place': 'The rows that are left have no place in the form of the fill, so the agent was not asked again.', 'no-row-went': 'The last round took no row away, so the agent was not asked again.', 'most-rounds': 'Two rounds were asked, and there is no third.',
  'most-calls': 'All calls that one press may make are used.', questions: 'The Architect asks the person something first.', cannot: 'The Architect says this cannot be done.', failed: 'A question failed.',
};
export const tellEnd = (context: Context, run: string, stop: Stop, left: Lacking[], failed: Failed | null = null): void => void laterOn(context.db, run).add({ kind: 'check', name: 'ended', evidence: 'code', state: failed ? 'failed' : 'done', output: JSON.stringify({ stop, why: failed?.why ?? WHY[stop], from: failed?.from ?? null, left: idsOf(left) }) });
/** the real calls of this app that went out; the same number after a question that failed says that it was refused before it was asked */
const NOT_SENT = new Set(Object.entries(REASONS).filter(([k]) => k !== 'signin_refused').map(([, words]) => words)); // a reason of the app itself: nothing went out
export const sentOut = (context: Context): number | null => { const n = (['claude', 'codex'] as const).map((p) => realCallsMade(context.config, p)); return n.includes(null) ? null : n[0]! + n[1]!; };
export const failedBy = (went: boolean, words: string): Failed => (went && !NOT_SENT.has(words) ? { from: 'connection', why: `The question went out and no answer that can be read came back. ${thai(words) ? 'The words of the connection stand in the step.' : words}`.trim() } : { from: 'app', why: `The question was refused before it went out. ${thai(words) ? 'The words of the refusal stand in the step.' : words}`.trim() });

// ---------- what the harness did with an answer ----------
const REFUSED: [RegExp, string][] = [[/ไม่มีการแก้ชนิดนี้/, 'The app has no change of this kind.'], [/^ไม่มีขั้นนี้/, 'There is no such step in the draft.'], [/^ไม่มีช่องนี้/, 'There is no such input in the draft.'], [/^ไม่มีเคสนี้/, 'There is no such test case.'], [/แก้ทางแชตไม่ได้/, 'A step of this kind cannot be changed by the agent.'], [/^เคสต้องมีชื่อ/, 'A test case needs a name and words that the answer must have.'], [/จึงไม่แก้หรือเอาออก/, 'What a test case expects is not changed to make it pass.']];
const GIVES_NO_REASON = 'The harness left it out and gives no reason in English; its own words stand beside it.';
const wrongOf = (b: Blocker, d: Draft) => ({ row: [b.code, b.step, b.field].filter(Boolean).join(':'), why: lackWords(b, d) as string, own: b.words }), key = (b: Blocker): string => `${b.code} ${b.step} ${b.field}`;
/** blockers: what a part that was blocked says of itself, or a list that was cut, was refused; the rest was only found lacking */
function sorted(d: Draft, blockers: Blocker[], requirements: unknown, tools: ToolHere[]): Pick<Report, 'refused' | 'found'> {
  const open = new Set(graphBlockers({ steps: d.steps, fields: d.fields, cases: d.cases, requirements, outputs: d.outputs ?? null } as never, tools, { withBlocked: false }).map(key)), nameOf = (b: Blocker): string => [...d.steps, ...d.fields].find((x) => x.id === b.step || x.id === b.field)?.name ?? 'the answer';
  const refused = blockers.filter((b) => b.code === 'too-many' || b.code === 'case-blocked' || !open.has(key(b)));
  return { refused: refused.map((b) => { const w = wrongOf(b, d); return { by: 'harness', what: `“${nameOf(b)}”`, row: w.row, why: w.why, own: w.own }; }), found: blockers.filter((b) => !refused.includes(b)).map((b) => wrongOf(b, d)) };
}
/** what stood in a list of the answer and stands in none of what was read of it, and that the harness did not speak of */
function silent(answer: Item, read: Item, told: LeftOut[]): LeftOut[] {
  const nameOf = (x: any): string => String((typeof x === 'string' ? x : x?.name ?? x?.what ?? x?.id) ?? '').trim(), words = JSON.stringify(told);
  return ['steps', 'fields', 'cases', 'outputs', 'notes', 'wanted', 'left', 'cannot', 'questions'].flatMap((part) => {
    const had = list(answer[part]), kept = list(read[part]), names = kept.map((x) => nameOf(x).toLowerCase()); if (had.length <= kept.length) return [];
    return had.map((x, i): string => nameOf(x) || `${part} ${i + 1}`).filter((n) => !names.includes(n.toLowerCase()) && !words.includes(JSON.stringify(n).slice(1, -1))).map((n): LeftOut => ({ by: 'harness', what: `“${n.slice(0, 120)}” (${part})`, why: 'The harness did not take it and gives no reason.' }));
  });
}
/** the checks that stand right after a step: the rules an "ai" step was given stand there */
export const checksAfter = (steps: Item[], id: unknown): Item[] => { const i = steps.findIndex((x) => x.id === id), rest = i < 0 ? [] : steps.slice(i + 1), end = rest.findIndex((x) => x.kind !== 'check'); return end < 0 ? rest : rest.slice(0, end); };
/** the parts of one step of an answer that the step the harness made of it does not hold: it takes some only in steps of some kinds, and says nothing. Empty values, and those the form has to be filled with, are no part. after: the checks behind it, for the rules of an "ai" step. The raw answer stands in the step of the question */
export function lostIn(raw: Item | undefined, made: Item, fields: Item[] = [], after: Item[] = []): LeftOut[] {
  if (!raw || typeof raw !== 'object') return [];
  const s = (x: unknown): string => (typeof x === 'string' ? x.trim() : ''), kind = s(raw.kind), out: LeftOut[] = [], tool = kind === 'tool', set = (made.set ?? {}) as Item, given = raw.settings ?? {}, withs = (made.with ?? {}) as Item, name = s(made.name) || s(raw.name) || 'a step';
  const lost = (what: string, takes: boolean, many = false): void => void out.push({ by: 'harness', what: `${what} of “${name}”`, why: `${many ? 'They were' : 'It was'} not kept: ${!takes ? `this kind of step${kind ? ` (“${kind.slice(0, 20)}”)` : ''} takes none.` : made.blocked ? 'the step is blocked, and only what the agent wrote is kept beside it.' : 'the harness could not use it here, and gives no reason.'}` });
  const counted = (part: unknown, kept: unknown, one: string, takes: boolean, of: (x: any) => string = () => ''): void => { const had = list(part), n = had.length - list(kept).length; if (n > 0) { const names = n === had.length ? had.map(of).filter(Boolean).join(', ').slice(0, 200) : ''; lost(`${n} ${one}${n > 1 ? 's' : ''}${names ? ` (${names})` : ''}`, takes, n > 1); } };
  const there = after.flatMap((x) => list(x.check)).map((r) => JSON.stringify(r)), rules = kind === 'ai' ? list(raw.rules).filter((r) => there.includes(JSON.stringify(ruleOf(r)))) : made.check;
  counted(raw.rules, rules, 'rule', ['ai', 'check'].includes(kind), (r) => s(r?.rule)); counted(raw.asks, made.asks, 'question', kind === 'ask'); counted(raw.sorts, made.sorts, 'sort', kind === 'sort', (r) => s(r?.mark)); counted(raw.outputs, made.outputs, 'output', kind === 'ai' && s(raw.where) === 'client', (r) => s(r?.name) || s(r?.id));
  if (s(raw.tool) && !made.tool && !made.script) lost(`the tool “${s(raw.tool).slice(0, 80)}”`, tool);
  const wired = list(raw.with).filter((w) => s(w?.input) && s(w?.from)), gone = wired.filter((w) => !(s(w.input) in withs)); if (gone.length) lost(`the source of ${gone.map((w) => `“${s(w.input).slice(0, 40)}”`).join(', ')}`, tool);
  const from = s(raw.from), first = Object.keys(withs)[0]; // a tool that is given no source for its first input reads this one
  if (from && from !== 'answer' && !made.from && !Object.values(withs).includes(bind(from, fields)) && !(first && !wired.some((w) => s(w.input) === first) && withs[first] !== 'message')) lost(`the source “${from.slice(0, 80)}”`, ['check', 'tool'].includes(kind));
  // numbers, yes or no, and the way to compare have no empty value in the form: only what is no usual filling is told
  const takes = (k: string): boolean => tool && k in set, own = [...(['least', 'most'] as const).filter((k) => Number(given[k]) && given[k] !== { least: 1, most: 60 }[k] && set[k] !== given[k]), ...(['table', 'key'] as const).filter((k) => s(given[k]) && s(given[k]) !== set[k]), ...(list(given.notEnd).filter(s).length > list(set.notEnd).length ? ['notEnd'] : [])];
  if (own.length) lost(`the setting${own.length > 1 ? 's' : ''} ${own.map((k) => `“${k}”`).join(', ')}`, tool && own.some(takes), own.length > 1);
  // put on a step that is no tool, and a person who takes over from an approval, are what the form is filled with by habit: such a step does that anyway
  if (tool && raw.put === 'facts' && made.put !== 'facts') lost('“put: facts”', true); if (raw.where === 'client' && made.where !== 'client') lost('“where: client”', ['ai', 'tool'].includes(kind));
  const fails = ['ai', 'check', 'tool'].includes(kind), answer = s(raw.answer); if (['answer', 'person'].includes(raw.fails) && !(kind === 'gate' && raw.fails === 'person') && made.onFail?.do !== raw.fails) lost(`“fails: ${raw.fails}”`, fails);
  if (answer && made.onFail?.text !== answer) lost(made.onFail?.text ? 'the end of the set answer' : 'the set answer', fails);
  return out;
}
const rowsLeft = (rows: Row[]): LeftOut[] => rows.flatMap((r): LeftOut[] => (r.refused ? [{ by: 'harness', what: rowWords(r) as string, why: REFUSED.find(([re]) => re.test(r.refused!))?.[1] ?? (thai(r.refused) ? GIVES_NO_REASON : r.refused), own: r.refused }] : r.guard ? [{ by: 'harness', what: rowWords(r) as string, why: 'It changes what a test case expects, so it is laid only when a person ticks it.' }] : []));

// ---------- the questions of the harness ----------
type Step = { seq: number; name: string; state: string; output: string | null; error: string | null };
const stepsOf = (context: Context, run: string, kind: string): Step[] => context.db.prepare('SELECT seq, name, state, output, error FROM agent_run_steps WHERE run_id = ? AND kind = ? ORDER BY seq').all(run, kind) as Step[], parsed = (s: Step): Item | null => { try { const x = JSON.parse(s.output ?? ''); return x && typeof x === 'object' ? x : null; } catch { return null; } };
/** goal: may the goal the Architect wrote be taken; null, or why not */
type On = { context: Context; user: User; run: string; item: Item; now: Now; goal: (words: string) => string | null };
/** why a row the agent could fill stands there after an answer of the harness's own form */
const staysAfter = (rows: Lacking[], d: Draft, had: string[] | null): Stay[] => rows.filter((r) => r.group === 'agent').map((r): Stay => {
  if (had?.includes(r.id)) return { row: r.id, from: 'app', why: 'It lacked before this question, which was about something else.' };
  if (['noEvidence', 'noCapability', 'noRuleCheck'].includes(r.kind) || (r.kind === 'noPurpose' && !d.fields.some((f) => f.id === r.step || `in-${f.id}` === r.step))) return { row: r.id, from: 'harness', why: 'The form of the harness has no place for it. The fill asks for it.' };
  return { row: r.id, from: 'agent', why: 'The answer does not give it.' };
});
/** one report for each question the harness asked, written after its last one. The rows after the last of them are those the proposal stands on */
export function tellHarness({ context, user, run, item, now, goal }: On): void {
  const trace = laterOn(context.db, run), asked = stepsOf(context, run, 'agent'), checks = stepsOf(context, run, 'check'), here = toolsHere(context), first = isFirst(item), own = sidesOf(context, item, now)!, want = ((own.requirements?.goal ?? '') as string).trim();
  const bare = { ...own, said: null, after: own.before, canvas: { ...own.canvas, after: own.canvas.before } }, start = leftOf(context, user, bare, now, null), hadGoal = !start.some((r) => r.kind === 'goal');
  const goalOf = (words: string): { fill: Fill | null; refused: LeftOut[] } => { const w = words.trim(); if (hadGoal || !w) return { fill: null, refused: [] }; const why = goal(w); return why === null ? { fill: { state: 'going', why: null, goal: w, patch: {}, asked: {}, words: [], base: { goal: '' } }, refused: [] } : { fill: null, refused: [{ by: 'app', what: 'the goal', row: 'goal', why }] }; };
  if (!first) {
    const g = goalOf(want), left = leftOf(context, user, own, now, g.fill), call = asked.at(-1), a = call ? parsed(call) ?? {} : {}, before = new Set(layOps(own.before, [], { tools: own.tools, requirements: own.requirements }).blockers.map(key)), s = sorted(own.drawn, own.laid!.blockers.filter((b) => !before.has(key(b))), own.laid!.requirements, own.tools), ops = list(a.ops), refused = [...rowsLeft(own.rows), ...ops.slice(0, 20).flatMap((o, n) => (['add-step', 'change-step'].includes(o?.op) && !own.rows.some((r) => r.n === n && r.refused) ? [stepOf(o.step, 's0', own.drawn.fields, own.tools, [])[0]].flatMap((m) => lostIn(o.step, m, own.drawn.fields, checkOf(o.step, m, [], [], own.drawn.fields, own.tools, []))) : [])), ...s.refused];
    tell(trace, call?.seq ?? null, { question: 'change', before: idsOf(start), refused: [...refused, ...(ops.length > 20 ? [{ by: 'harness' as const, what: `the changes from the 21st to the ${ops.length}th`, why: 'The harness reads at most 20 changes of one answer.' }] : []), ...g.refused], found: s.found, after: idsOf(left), stays: staysAfter(left, own.drawn, idsOf(start)), person: idsOf(left.filter((r) => r.group === 'person')) }); return;
  }
  const helpers = asked.some((s) => !['architect', 'repair'].includes(s.name)); let rows: Lacking[] | null = start, drawn: Draft = EMPTY, round = 0;
  for (const [i, s] of asked.entries()) {
    const before = rows && idsOf(rows), question = s.name === 'repair' ? 'repair' : s.name === 'architect' ? 'draft' : 'helper', base = { question, round: question === 'repair' ? round += 1 : 1, before } as const, still = { after: before, stays: rows ? staysAfter(rows, drawn, null) : [], person: rows ? idsOf(rows.filter((r) => r.group === 'person')) : [] };
    if (s.state !== 'done') { tell(trace, s.seq, { ...base, ...still, failed: failedBy(s.state !== 'refused', s.error ?? '') }); continue; }
    if (helpers && question !== 'repair') { rows = i < asked.length - 1 ? null : leftOf(context, user, own, now, goalOf(want).fill); tell(trace, s.seq, { ...base, before: i ? null : before, after: rows && idsOf(rows), stays: rows ? staysAfter(rows, own.drawn, null) : [], person: rows ? idsOf(rows.filter((r) => r.group === 'person')) : [], unseen: 'Helpers of the team worked on this draft. The harness puts their answers together inside itself, so the rows between them, and what it left out of each, cannot be told from outside.' }); continue; }
    const answer = parsed(s) ?? {}, verdict = question === 'repair' ? checks.find((c) => c.seq > s.seq && c.name === 'repair') : null; let read: Item;
    try { read = noNotes(readAnswer(modeOf({ mode: context.project.kind }).contract ? byClient(answer) : answer, here) as Item, listNotes(context.project.brainDir).map((n) => n.name)); } catch (error) { read = { result: 'none', why: String((error as Error)?.message ?? error) }; }
    if (verdict && verdict.state !== 'done') { tell(trace, s.seq, { ...base, ...still, refused: [{ by: 'harness', what: 'the whole answer', why: read.result === 'draft' ? 'It took away no more faults than it left, so the draft before it was kept.' : 'There was no draft in it, so the draft before it was kept.', own: verdict.output ?? verdict.error ?? '' }], ...(read.result === 'draft' ? { found: list(read.blockers).map((b) => wrongOf(b, read as never)) } : {}) }); continue; }
    if (read.result !== 'draft') { tell(trace, s.seq, { ...base, ...still, refused: [{ by: 'harness', what: 'the whole answer', why: 'There was no draft in it.', own: read.why }] }); continue; }
    drawn = { steps: read.steps, fields: read.fields, cases: read.cases, ...(read.outputs?.length ? { outputs: read.outputs } : {}) }; const g = goalOf(String(read.requirements?.goal ?? '')), sides = sidesOf(context, item, now, { kept: { ...own.kept, fill: undefined, first: { ...own.kept.first, ...drawn, outputs: list(read.outputs), requirements: read.requirements, wanted: read.wanted } } })!;
    rows = leftOf(context, user, sides, now, g.fill); const wrong = sorted(drawn, read.blockers, read.requirements, [...here, ...wantedOf(answer.wanted).map(wantedTool)]);
    tell(trace, s.seq, { ...base, refused: [...wrong.refused, ...silent(answer, read, wrong.refused), ...list(answer.steps).flatMap((raw, i) => { const x = drawn.steps.find((y) => y.id === `s${i + 1}`); return x ? lostIn(raw, x, drawn.fields, checksAfter(drawn.steps, x.id)) : []; }), ...g.refused], found: wrong.found, after: idsOf(rows), stays: staysAfter(rows, drawn, null), person: idsOf(rows.filter((r) => r.group === 'person')) });
  }
}

/** a press that gave no proposal: the Architect asked back, says it cannot be done, or it failed. The project stands as it stood */
export function tellNone(context: Context, user: User, run: string, how: { stop: 'questions' | 'cannot' } | { error: unknown; went: boolean }): void {
  if (ended(context.db, run)) return;
  const now = written(context), trace = laterOn(context.db, run), empty = !now.draft.steps.length, tools = [...toolsHere(context), ...wantedOf(now.talk.wanted).map(wantedTool)], asked = stepsOf(context, run, 'agent'), told = new Set((context.db.prepare("SELECT parent FROM agent_run_steps WHERE run_id = ? AND name = 'report'").all(run) as { parent: number }[]).map((x) => x.parent));
  const rows = leftOf(context, user, { after: now.draft, canvas: { before: now.canvas, after: now.canvas }, tools, requirements: null, laid: null, fill: null } as never, now, null), before = idsOf(rows), words = 'error' in how ? String((how.error as Error)?.message ?? how.error) : ''; let failed: Failed | null = null, round = 0;
  for (const s of asked) {
    if (told.has(s.seq)) continue; const question = !empty ? 'change' : s.name === 'repair' ? 'repair' : s.name === 'architect' ? 'draft' : 'helper', answer = parsed(s) ?? {}, base: Partial<Report> & Pick<Report, 'question'> = { question, round: question === 'repair' ? round += 1 : 1, before, after: before, stays: rows.filter((r) => r.group === 'agent').map((r) => ({ row: r.id, from: 'agent', why: 'No proposal came of this question.' })), person: idsOf(rows.filter((r) => r.group === 'person')) };
    if (s.state !== 'done') { failed = failedBy('went' in how ? how.went : true, s.error ?? words); tell(trace, s.seq, { ...base, failed }); continue; }
    if ('error' in how) { failed = { from: 'agent', why: 'The harness could read no proposal in the answer.' }; tell(trace, s.seq, { ...base, refused: [{ by: 'harness', what: 'the whole answer', why: failed.why, own: words }] }); continue; }
    const most = empty ? 3 : 2, over = how.stop === 'questions' ? list(answer.questions).slice(most) : []; tell(trace, s.seq, { ...base, refused: over.map((q) => ({ by: 'harness', what: `the question “${String(q).slice(0, 200)}”`, why: `The harness asks at most ${most} questions at once.` })) });
  }
  if ('error' in how) tellEnd(context, run, 'failed', rows, failed ?? { from: 'app', why: 'The app stopped before any question was asked.' }); else tellEnd(context, run, how.stop, rows);
}
/** a report that cannot be made never takes the proposal with it: the run says that the app could not make it */
export function telling(context: Context, run: string, work: () => void): void {
  try { work(); } catch (error) { laterOn(context.db, run).add({ kind: 'check', name: 'report failed', evidence: 'code', state: 'failed', error: `The app could not work out what became of the answers of this press: ${String((error as Error)?.message ?? error).slice(0, 300)}` }); }
}
