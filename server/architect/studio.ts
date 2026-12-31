// The maker's door to the Architect, on the pages of a project that is being made: a first draft from a brief, and a change of the draft by chat. Both go through the one runtime (runtime.ts), as the
// Playground does; this door only says which version, which helpers, which mode and how many calls, and asks every question on the limits of the company (ask.ts askOnce).
import type { User } from '../auth.ts';
import { agentForRole, building, identityOf } from '../appAgents/door.ts';
import { planOf, setInUse } from '../appAgents/sets.ts';
import { aboutOf } from '../appAgents/shelf.ts';
import type { AskResult } from '../ai/types.ts';
import { listNotes, noteBody } from '../brain.ts';
import type { Context } from '../context.ts';
import { departmentsOf } from '../departments.ts';
import { Refusal } from '../util.ts';
import { askOnce } from './ask.ts';
import { failuresOf, layOps, reqsOf, type Changed, type Draft, type Talked } from './change.ts';
import { readFile, type Read } from '../projectParts.ts';
import { mendHalf, saveFile } from '../projectStore.ts';
import { sha16 } from '../util.ts';
import { testDraft } from '../draftRun.ts';
import type { CaseResult } from '../evals.ts';
import type { StepOutcome } from '../workflow.ts';
import { architectRoute, MOST_ASKED, noNotes, toolsHere, wantedOf, wantedTool } from './draft.ts';
import { meansOf } from './means.ts';
import { briefOf } from './skill.ts';
import { modeOfRoute, MOST_REPAIRS, runArchitect, type Run, type RunHands } from './runtime.ts';
import { placeReader } from './standIn.ts';
import { brokenBy, isBare, readCanvas, type Canvas } from '../studio/canvas.ts';
import { helpersFor, saidOf, watchTeam } from './team.ts';
import { callsAtMost } from '../appAgents/whole.ts';
import { keep, keptOf, laterOn, openRun, setTests, type Opened } from '../appAgents/trace.ts';

const str = (x: unknown, most = 4000): string => (typeof x === 'string' ? x.trim().slice(0, most) : ''), list = (x: unknown): any[] => (Array.isArray(x) ? x : []);
const NAME = (): string => aboutOf('architect')!.name;
/** what every answer to the maker says of how it was made */
const madeBy = (asks: AskResult[]) => { const last = asks.at(-1); return { mode: last?.mode ?? 'stand-in', model: !last || last.mode === 'stand-in' ? null : last.model, tokens: asks.reduce((n, a) => n + a.tokensIn + a.tokensOut, 0) }; };
const hands = (context: Context, user: User, more: Partial<RunHands> = {}): RunHands => ({ ask: (agent, request) => askOnce(context, user, 'try', agent, request), ...more });
/** the trace of one run of this door: a maker's project, whose words its makers read (GET /api/architect/runs/<id>) */
const traced = (context: Context, user: User, run: Run, kept?: unknown): Opened => openRun(context.db, { place: 'studio', company: context.project.company, project: context.project.id, by: user.id, agent: run.agent.id, version: run.agent.version, team: Object.keys(run.filled).length ? run.set : null, set: run.set, evidence: run.mode, kept });
/** runs the work and ends its trace whatever happens */
async function inRun<T>(open: Opened, work: () => Promise<T>): Promise<T> {
  try { const got = await work(); open.finish('done'); return got; } catch (error) { open.finish(/หยุดตามที่กด/.test(String((error as Error)?.message)) ? 'stopped' : 'failed', String((error as Error)?.message ?? error).slice(0, 500)); throw error; }
}

/** the run as this door names it: the version the app uses, the helpers this company may use, the mode the person chose */
async function runOf(context: Context, user: User, body: { simulated?: unknown }, more: Partial<Run>): Promise<Run> {
  // whether this person may use it is said first (building); the agent is the one the set in use seats in the role, also when its id is another (door.ts agentForRole, CONTRACT.md 9)
  const allowed = building(context, user, 'architect'), seated = agentForRole(context.db, 'architect'), agent = seated && seated.id !== allowed.id ? seated : allowed, mode = modeOfRoute(await architectRoute(context, body.simulated)), means = meansOf(context); // whether the admin let this person use it is said first
  // which agent fills the role, as the set in use says it (door.ts identityOf), written first in the trace of the run
  const identity = identityOf(context.db, 'architect', { model: agent.model || null, effort: agent.effort, evidence: mode === 'live' ? 'live' : 'simulated' });
  // the build team of the set in use, its positions and route (sets.ts planOf); a set without a plan of its own is the team of today
  const inUse = setInUse(context.db);
  return { mode, agent, name: NAME(), set: inUse.version, plan: planOf(inUse.set), filled: {}, calls: 1, draft: null, brief: '', said: [], have: [], departments: [], notes: [], tools: means.tools, means, identity, ...more };
}

export async function draftWorkflow(context: Context, user: User, body: { brief?: unknown; skill?: unknown; said?: unknown; simulated?: unknown }) {
  // a brief, and a skill with it, is read whole or refused with the limit: never cut without a word (skill.ts)
  const { brief, skill } = briefOf(body.brief, body.skill), said = list(body.said).map((s) => ({ q: str(s?.q, 300), a: str(s?.a, 1000) })).filter((s) => s.q && s.a).slice(0, MOST_ASKED);
  if (!brief) throw new Refusal('เขียนก่อนว่าอยากได้อะไร');
  const filled = helpersFor(context), n = Object.keys(filled).length, all = listNotes(context.project.brainDir), departments = departmentsOf(context, context.project.company);
  // the engineer's door: blockers the Architect can mend go back to it, at most MOST_REPAIRS rounds, each one call more (runtime.ts)
  const run = await runOf(context, user, body, { filled, calls: callsAtMost(n) + MOST_REPAIRS, repairs: MOST_REPAIRS, brief, said, have: all.map((x) => x.name), departments: departments.map((d) => d.name), notes: filled.brain ? all.map((x) => ({ name: x.name, text: noteBody(x.text).trim() })) : [] });
  const watch = watchTeam(context, user, n + 1), open = traced(context, user, run);
  try {
    const ran = await inRun(open, () => runArchitect(run, hands(context, user, { ...watch.hands, trace: open.trace })));
    if (ran.kind !== 'draft') throw new Refusal('Architect ตอบไม่ตรงกับที่ถาม', 502);
    const { parts: _p, moved: _m, findings: _f, none: _n, form: _o, ...draft } = ran.drafted, last = ran.asks.at(-1);
    // the stand-in names a reader as a department; a real Architect has no place for it in its form yet
    const read = !n && last?.mode === 'stand-in' ? placeReader(draft, last.answer, departments) : draft, own = last?.mode === 'stand-in' ? read : noNotes(read as { steps?: Item[]; notes?: unknown[] }, run.have) as typeof read; // the stand-in cannot tell whether a note is needed, so its draft waits for one
    return { ...own, ...(n ? { team: saidOf(ran.drafted, run.set, n, run.name) } : {}), ...madeBy(ran.asks), runId: open.id, ...(skill ? { skill } : {}) };
  } finally { watch.done(); }
}

// ---------- the draft and its talk, as the files of the project keep them: a change, Apply, back, Discard are done here, never by the page ----------
type Item = Record<string, any>;
export const FILES = { steps: 'draft/flow.json', fields: 'draft/form.json', cases: 'draft/cases.json' } as const, TALK = 'draft/talk.json'; export { TALK as TALK_FILE };
export const bare = (v: unknown): Item => { const { formatVersion: _, ...rest } = (v && typeof v === 'object' ? v : {}) as Item; return rest; };
/** what is written now: the draft, its print, and the talk */
export function written(context: Context) {
  mendHalf(context);
  const read = Object.fromEntries(Object.entries(FILES).map(([k, f]) => [k, readFile(context.project, f)])) as Record<keyof typeof FILES, Read | null>, talk = readFile(context.project, TALK);
  const outputs = list(bare(read.steps?.value).outputs), draft: Draft = { steps: list(bare(read.steps?.value).steps), fields: list(bare(read.fields?.value).fields), cases: list(bare(read.cases?.value).cases), ...(outputs.length ? { outputs } : {}) };
  const kept = readCanvas(context); // what was drawn beside the steps is of the same revision
  return { draft, canvas: kept.canvas, canvasRev: kept.rev, print: printOf(draft, kept.canvas), seen: seenOf(draft, kept.canvas), read, talk: bare(talk?.value), talkRev: talk?.rev ?? null };
}
/** the questions of the Architect that only a person can answer and nobody has: the design is not whole, so nothing of it is tested (docs/missing/CONTRACT.md) */
export const questionsOpen = (context: Context): string[] => (written(context).talk.decide ?? []).map((q: { what: string }) => q.what);
/** the print of a draft: what Apply names, so that what was asked about is what is changed */
export const printOf = (d: Draft, canvas?: Canvas): string => sha16(JSON.stringify([d.steps, d.fields, d.cases, ...(d.outputs?.length ? [d.outputs] : []), ...(canvas && !isBare(canvas) ? [{ canvas: workOf(canvas) }] : [])]));
const workOf = ({ places: _, ...work }: Canvas): Canvas => work;
/** what a person saw: the print, and where the steps stood. A save of the page names this one, so that a move made elsewhere is not written over; a proposal names the print, so that a move does not close it */
export const seenOf = (d: Draft, canvas: Canvas): string => { const print = printOf(d, canvas); return canvas.places && Object.keys(canvas.places).length ? sha16(JSON.stringify([print, canvas.places])) : print; };
export function writeDraft(context: Context, user: User, now: ReturnType<typeof written>, d: Draft): void {
  // what was drawn on the canvas is never dropped by a change of the steps: a change that would leave it pointing at nothing is refused whole
  const broken = brokenBy(now.canvas, now.draft, d); if (broken.length) throw new Refusal(broken.map((b) => b.words).join(' '), 409, { code: 'canvas_holds' });
  // the outputs of the workflow stand in draft/flow.json beside its steps (publish.ts draftOf reads them there)
  for (const k of Object.keys(FILES) as (keyof typeof FILES)[]) if (JSON.stringify(now.draft[k]) !== JSON.stringify(d[k]) || (k === 'steps' && JSON.stringify(now.draft.outputs ?? []) !== JSON.stringify(d.outputs ?? []))) saveFile(context, user, { path: FILES[k], base: now.read[k]?.rev ?? null, value: { ...bare(now.read[k]?.value), [k]: d[k], ...(k === 'steps' ? { outputs: d.outputs ?? [] } : {}) } });
}
export const writeTalk = (context: Context, user: User, now: { talkRev: string | null }, talk: Item): void => void saveFile(context, user, { path: TALK, base: now.talkRev, value: talk });
/** what was said about this draft since it was built: the change talk, in the words the Architect is asked with */
const saidSince = (thread: Item[]): Talked[] => { const from = thread.findLastIndex((x) => x.kind === 'built'); return thread.slice(from + 1).flatMap((x): Talked[] => (x.who === 'me' && x.text && !x.failed ? [{ who: 'me', text: String(x.text) }] : x.kind === 'change' && x.say ? [{ who: 'agent', text: String(x.say) }] : [])).slice(-12); };

/** one question to the Architect about a change of the draft as it is written; the answer stands in the talk with its lines, and nothing of the draft is written until Apply */
export async function changeDraft(context: Context, user: User, body: Record<string, any>, more: { said?: Talked[]; facts?: string; auto?: boolean; /** what an answer leaves broken, in words for the agent: it is asked once more */ broken?: (c: Changed) => string | null; /** why a proposal is asked about before it is shown (studio/meant.ts) */ hold?: (c: Changed, agreed: string | null) => { say: string; question: string; yes: string; why: string } | null } = {}) {
  const words = str(body.words, 2000), now = written(context);
  if (!words) throw new Refusal('เขียนก่อนว่าอยากให้แก้อะไร');
  if (!now.draft.steps.length) throw new Refusal('ยังไม่มีร่างให้แก้ เล่างานก่อน');
  const thread = list(now.talk.thread), tested = body.repair ? thread.findLast((x) => x.kind === 'tested' && x.runId === String(body.repair)) : null;
  if (body.repair && !tested?.failed?.length) throw new Refusal('ไม่มีเคสที่ไม่ผ่านให้แก้ รันเคสก่อน', 409);
  // a repair goes the way of every change, from the failures the server itself kept: what a case expects is never changed on that way (change.ts layOps, fromFailure)
  const failures = tested ? failuresOf(tested.failed) : failuresOf(body.failures);
  const run = await runOf(context, user, body, { draft: now.draft, change: { words, ...(more.facts ? { facts: more.facts } : {}), ...(more.auto ? { auto: true } : {}), said: more.said ?? saidSince(thread), step: str(body.step, 40) || null, failures, fromFailure: failures.length > 0, requirements: reqsOf(now.talk.requirements) } });
  const open = traced(context, user, run), own = hands(context, user, { trace: open.trace }), ran = await inRun(open, async () => {
    const one = await runArchitect(run, own), why = one.kind === 'change' && run.mode === 'live' ? more.broken?.(one.changed) : null; if (!why || one.kind !== 'change') return one;
    open.trace.add({ kind: 'check', name: 'mend', evidence: 'code', state: 'refused', output: why });
    try { // once, and only a better one is taken: what still does not hold stays refused by its reason
      const two = await runArchitect({ ...run, identity: undefined, change: { ...run.change!, facts: `${more.facts ?? ''}\n\nWHAT THE APP REFUSED: your answer to this same message leaves this broken, so it cannot be applied. Give the whole answer again with it mended, or say plainly that it cannot be done and which part needs it.\n${why}` } }, own), left = two.kind === 'change' ? more.broken?.(two.changed) : why, asks = [...one.asks, ...two.asks];
      return two.kind === 'change' && (left ?? '').split('\n').filter(Boolean).length < why.split('\n').length ? { ...two, asks } : { ...one, asks };
    } catch { return one; }
  });
  if (ran.kind !== 'change') throw new Refusal('Architect ตอบไม่ตรงกับที่ถาม', 502);
  const was = thread.findLast((x) => x.who !== 'me'), held = ran.changed.result === 'change' ? more.hold?.(ran.changed, was?.held?.yes ?? null) ?? null : null;
  if (held) { open.trace.add({ kind: 'check', name: 'meant', evidence: 'code', state: 'refused', output: `${held.why}: the person is asked first` }); ran.changed = { ...ran.changed, result: 'ask', say: held.say, questions: [held.question], cannot: [], wanted: [], ops: [], rows: [], lacks: [], blockers: [], draft: now.draft }; }
  else if (more.auto && ran.changed.questions.length > 1) ran.changed = { ...ran.changed, questions: ran.changed.questions.slice(0, 1) }; // one question at a time: the next answer may settle the other
  // an answer is no change: it stands with the questions (studio/ask.ts), and no file of the project is written
  if (ran.changed.result === 'answer') return { ...ran.changed, ...madeBy(ran.asks), runId: open.id, print: now.print };
  const c = ran.changed, made = madeBy(ran.asks), state = c.result === 'change' && c.rows.some((r) => !r.refused) ? 'open' : 'done', at = new Date().toISOString();
  keep(context.db, open.id, { print: now.print, ops: c.ops, fromFailure: c.fromFailure, requirements: reqsOf(now.talk.requirements), wanted: c.wanted });
  const item = { at, who: 'agent', kind: 'change', runId: open.id, print: now.print, result: c.result, say: c.say, questions: c.questions, cannot: c.cannot, wanted: c.wanted, rows: c.rows, lacks: c.lacks, fromFailure: c.fromFailure, state, mode: made.mode, model: made.model, ...(held ? { held: { yes: held.yes } } : {}) };
  writeTalk(context, user, now, { ...now.talk, thread: [...thread, { at, who: 'me', text: words }, item] });
  return { ...c, ...made, runId: open.id, print: now.print };
}
/** the run of a change of this project, and its line in the talk */
function changeAt(context: Context, run: unknown) {
  const id = String(run ?? ''), k = keptOf(context.db, id), now = written(context), thread = list(now.talk.thread), i = thread.findIndex((x) => x.kind === 'change' && x.runId === id);
  if (!k || k.project !== context.project.id || !k.kept?.ops || i < 0) throw new Refusal('ไม่พบการแก้นี้ในโปรเจกต์นี้', 404);
  return { id, kept: k.kept, now, thread, i };
}
export const decided = (context: Context, run: string, name: string, user: User, words: { input?: string; output?: string }) => laterOn(context.db, run).add({ kind: 'decision', name, evidence: 'code', state: 'done', by: user.displayName, ...words });

/** Apply: the operations of the run, the guarded ones only as ticked, laid on the draft it was asked about. An old print is refused, and nothing is written */
export function applyChange(context: Context, user: User, body: Record<string, any>) {
  const { id, kept, now, thread, i } = changeAt(context, body.run), item = thread[i], ticked = list(body.ticked).map(Number).filter(Number.isInteger);
  if (item.state !== 'open') throw new Refusal(item.state === 'applied' ? 'แก้ไปแล้ว' : 'การแก้นี้ปิดไปแล้ว ส่งคำขอใหม่ได้', 409);
  if (str(body.print, 40) !== kept.print || now.print !== kept.print) throw new Refusal('ร่างเปลี่ยนไปหลังจากที่ถาม จึงยังไม่แก้อะไร ส่งคำขอเดิมอีกครั้งเพื่อให้ดูร่างล่าสุด', 409, { stale: true });
  const laid = layOps(now.draft, kept.ops, { fromFailure: kept.fromFailure === true, ticked, tools: [...toolsHere(context), ...wantedOf(kept.wanted).map(wantedTool)], requirements: reqsOf(kept.requirements) });
  writeDraft(context, user, now, laid.draft);
  const after = written(context), done = thread.map((x, n) => (n === i ? { ...x, state: 'applied', ticked, rows: laid.rows, lacks: laid.lacks, by: user.displayName, revision: after.print } : x));
  writeTalk(context, user, after, { ...after.talk, ...(laid.requirements ? { requirements: laid.requirements } : {}), thread: done, undo: { run: id, print: after.print, draft: now.draft } });
  decided(context, id, 'Apply', user, { input: ticked.length ? `ติ๊ก: ${ticked.map((n) => n + 1).join(', ')}` : 'ไม่ได้ติ๊กแถวที่เปลี่ยนคำตอบที่คาด', output: laid.rows.map((r) => `${r.n + 1}. ${r.words}${r.refused ? ` · ไม่แก้: ${r.refused}` : r.guard && !ticked.includes(r.n) ? ' · ไม่ได้ติ๊ก จึงไม่แก้' : ''}`).join('\n') + `\nrevision ${kept.print} → ${after.print}` });
  return { draft: laid.draft, rows: laid.rows, lacks: laid.lacks, print: after.print };
}
/** one press back: the draft before the last Apply, once, while nobody changed the draft since */
export function undoChange(context: Context, user: User, body: Record<string, any>) {
  const { id, now, thread, i } = changeAt(context, body.run), undo = now.talk.undo;
  if (!undo || undo.run !== id) throw new Refusal('เอาคืนได้ครั้งเดียว และเฉพาะการแก้ล่าสุด', 409);
  if (undo.print !== now.print) throw new Refusal('ร่างเปลี่ยนไปหลังจากแก้ จึงเอาคืนไม่ได้แล้ว', 409, { stale: true });
  writeDraft(context, user, now, undo.draft);
  const after = written(context);
  writeTalk(context, user, after, { ...after.talk, undo: null, thread: thread.map((x, n) => (n === i ? { ...x, state: 'undone' } : x)) });
  decided(context, id, 'Undo', user, {});
  return { draft: undo.draft, print: after.print };
}
/** Discard: nothing is written of the draft; the talk says so */
export function discardChange(context: Context, user: User, body: Record<string, any>) {
  const { id, now, thread, i } = changeAt(context, body.run);
  if (thread[i].state !== 'open') throw new Refusal('การแก้นี้ปิดไปแล้ว', 409);
  writeTalk(context, user, now, { ...now.talk, thread: thread.map((x, n) => (n === i ? { ...x, state: 'discarded', by: user.displayName } : x)) });
  decided(context, id, 'Discard', user, {});
  return { ok: true };
}

/** after a change, the cases are run by a press: the result stands in the talk and in the trace. Steps of code alone ask no AI */
export async function testChange(context: Context, user: User, body: Record<string, any>) {
  const { id } = changeAt(context, body.run), nodes: { of: string; s: StepOutcome }[] = [], t = await testDraft(context, user, (of, s) => { nodes.push({ of, s }); }), results = t.results as CaseResult[];
  const cases = results.map((r) => ({ id: r.id, name: r.name, expected: String(r.expect ?? ''), got: String(r.got ?? '').slice(0, 2000), passed: r.right, why: r.why }));
  const ways = [...new Set(results.flatMap((r) => r.asked ?? []))], evidence = !ways.length ? 'code' : ways.includes('stand-in') ? 'simulated' : ways.every((w) => w === 'recorded') ? 'recorded' : 'live';
  const passed = cases.filter((c) => c.passed).length, failed = cases.filter((c) => !c.passed).map((c) => ({ id: c.id, name: c.name, why: c.why }));
  setTests(context.db, id, { passed, of: cases.length, cases: cases.map(({ name, expected, got, passed: ok }) => ({ name, expected, got, passed: ok })) });
  const trace = laterOn(context.db, id), seq = trace.add({ kind: 'decision', name: 'Retest', evidence: 'code', state: 'done', by: user.displayName });
  const all = trace.add({ parent: seq, kind: 'check', name: 'cases', evidence: evidence as 'code', state: 'done', output: cases.map((c) => `${c.passed ? 'PASS' : 'FAIL'} ${c.id} ${c.name}`).join('\n'), error: failed.map((f) => `${f.id} ${f.name}: ${f.why}`).join('\n') || null });
  // each node of each case: what went in, what came out, how long. A case keeps its place in the list above; at most 200, so that a long exam does not fill the table
  const flow = written(context).draft.steps;
  for (const { of, s } of nodes.slice(0, 200)) {
    const tool = flow.find((x) => x.id === s.step)?.tool;
    trace.add({ parent: all, kind: s.ask ? 'agent' : 'tool', name: `${of} · ${s.name}${tool ? ` · ${tool}` : ''}`, model: s.ask?.model ?? null, evidence: !s.ask ? 'code' : s.ask.mode === 'stand-in' ? 'simulated' : s.ask.mode === 'recorded' ? 'recorded' : 'live', state: s.failed ? 'failed' : 'done', ms: s.ms, tokensIn: s.ask?.tokensIn, tokensOut: s.ask?.tokensOut, input: s.input, output: s.output || s.detail, error: s.failed ? s.detail : null });
  }
  const now = written(context);
  writeTalk(context, user, now, { ...now.talk, thread: [...list(now.talk.thread), { at: new Date().toISOString(), who: 'agent', kind: 'tested', runId: id, passed, of: cases.length, failed, ai: evidence !== 'code', evidence }] });
  return { passed, of: cases.length, cases, failed, evidence };
}

/** the mend of one press of a lack (publish.ts Lack.mend): a step reads a field of the form. Only a field that is there, only a step that is there */
export function mendLack(context: Context, user: User, body: Record<string, any>) {
  const now = written(context), step = str(body.step, 40), input = str(body.input, 40), from = str(body.from, 80), at = now.draft.steps.findIndex((x) => x.id === step);
  if (at < 0) throw new Refusal('ไม่มีขั้นนี้ในร่าง', 404);
  if (!/^field:/.test(from) || !now.draft.fields.some((f) => `field:${f.id}` === from)) throw new Refusal('เลือกช่องของฟอร์มที่มีอยู่');
  const s = now.draft.steps[at], next = input === 'from' ? { ...s, from } : { ...s, with: { ...(s.with ?? {}), [input]: from } };
  writeDraft(context, user, now, { ...now.draft, steps: now.draft.steps.map((x, i) => (i === at ? next : x)) });
  return { ok: true, print: written(context).print };
}
