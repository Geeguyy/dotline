// Run test: every case of the draft as it stands, one after another, step by step, on the server. The cases, their round and their verdict are those of evals.ts; here they are kept as they go (092), so a page finds the round again.
// Nothing goes on by itself where a person is needed: a step that a person approves waits for the press, and a round that was cut off or whose way to the AI is shut stands still, with all it did, until somebody presses Continue.
import { archivedOf, ownerIdOf } from '../access.ts';
import { shareLeft } from '../ai/realCalls.ts';
import { mustBeOperator } from '../ai/operator.ts';
import { choiceOf } from '../ai/choice.ts';
import { AiClosed } from '../ai/types.ts';
import { agentsAsked } from '../flowDiff.ts';
import { inJob } from '../appAgents/door.ts';
import { madeBy } from '../appAgents/trace.ts';
import { questionsOpen, written } from '../architect/studio.ts';
import { enter } from '../atWork.ts';
import type { User } from '../auth.ts';
import type { Context } from '../context.ts';
import { inTransaction, type Db } from '../db.ts';
import { caseRound, evalNeed, judgeCase } from '../evals.ts';
import { langOf } from '../queue.ts';
import type { AskRequest } from '../llm.ts';
import { draftOf, madeCases, readMadeCases, type MadeCase } from '../publish.ts';
import { withinLimits } from '../quota.ts';
import { newState, type RoundState } from '../steps/kinds.ts';
import { Stopped } from '../steps/made.ts';
import { counted } from '../usage.ts';
import { newId, nowIso, Refusal } from '../util.ts';
import { asksAi, END, executeSteps, messageOf, type StepOutcome } from '../workflow.ts';
import type { Version } from '../versions.ts';
import { hasUnrun, mustRunWhole, NOT_RUN, readCanvas } from './canvas.ts';
import { silentIn } from '../capability/fixes.ts';
import { toolsHere } from '../architect/draft.ts';
import { heldAt, versionLike } from './versions.ts';
import { seenAs } from '../clientName.ts';

type Row = { id: string; project: string; by_user: number; at: string; ended_at: string | null; state: 'running' | 'waiting' | 'held' | 'stopped' | 'done'; why: string | null; code: string | null; revision: string; print: string; version: string; most: number; saved: number | null; step: string | null; via: string | null };
type CaseRow = { run: string; n: number; held: string; state: string; at_step: string | null; now: string | null; kept: string | null; ms: number; got: string | null; ok: number | null; why: string | null; step: string | null; gave: string | null };
type StepRow = { id: number; n: number; step: string; name: string; kind: string; ok: number | null; failed: number; said: string; input: string; output: string; evidence: 'live' | 'simulated' | 'code' | 'person'; provider: string | null; model: string | null; effort: string | null; asked: number; tokens_in: number; tokens_out: number; ms: number; at: string; by_user: number | null };
const shut = (code: string, words: string, status = 409, more = {}) => new Refusal(words, status, { code, ...more });
export const WORDS = {
  cut: 'dotline was stopped in the middle of this round. What was done is kept. Press Continue to go on from there.',
  lacks: 'This draft still lacks something, so it cannot be tested. Overview and the step itself say what.',
  cases: 'There is no test case yet. Write one first.',
  owner: 'Only the owner of this project can run its tests.',
  going: 'A round of tests of this project is not finished. Finish it or stop it first.',
  gone: 'This project has no such round of tests.',
  moved: 'The draft changed since this page read it, so no test was started. Look at the draft as it is now, then run it again.',
  other: 'This version is not at the revision this page names, so nothing was started. Choose the version again.',
  over: 'This round of tests is over already.',
  notWaiting: 'This round does not wait for that press.',
  words: 'Say what is wrong when you send it back.',
  step: 'This workflow has no such step.',
  alone: 'This step cannot be tested alone here. Only an AI, a Code or a Validation step that dotline runs itself can; test the whole case instead.',
  given: 'Give this step something to work on: what goes in, or what the step before it gave.',
};
/** the rounds this process is working on now. One that says 'running' and is not here was cut off */
const active = new WeakMap<Db, Set<string>>();
const activeIn = (db: Db): Set<string> => active.get(db) ?? active.set(db, new Set()).get(db)!;
class Halted extends Error {}

const rowOf = ({ db, project }: Context, id: string): Row => {
  const r = db.prepare('SELECT * FROM studio_tests WHERE id = ? AND project = ?').get(id, project.id) as Row | undefined;
  if (!r) throw shut('test_gone', WORDS.gone, 404);
  return r;
};
/** a round that says it runs while nobody works on it was cut off with the app: it stands still from now on */
function settle({ db, project }: Pick<Context, 'db' | 'project'>): void {
  for (const { id } of db.prepare("SELECT id FROM studio_tests WHERE project = ? AND state = 'running'").all(project.id) as { id: string }[]) if (!activeIn(db).has(id)) db.prepare("UPDATE studio_tests SET state = 'held', why = ?, code = 'cut' WHERE id = ?").run(WORDS.cut, id);
}
/** what a round of the draft would be: the marks it is known by. null: the draft cannot run */
const nowOf = (context: Context): { revision: string; print: string } => ({ revision: written(context).print, print: draftOf(context).version.print ?? '' });

// ---------- reading ----------
const caseOf = (c: CaseRow) => { const held = JSON.parse(c.held) as MadeCase; return { n: c.n, id: held.id, name: held.name, critical: held.important === true, wants: { want: held.expect, must: held.must, not: held.not }, state: c.state, now: c.now, ms: c.ms, got: c.got, ok: c.ok === null ? null : c.ok === 1, why: c.why, step: c.step }; };
/** pass: only of a round that ended, with every case right and nobody pretend among those who answered */
function viewOf(context: Context, r: Row, now: { revision: string; print: string } | null) {
  const { db } = context, cases = (db.prepare('SELECT * FROM studio_test_cases WHERE run = ? ORDER BY n').all(r.id) as CaseRow[]).map(caseOf);
  const used = db.prepare("SELECT COUNT(*) FILTER (WHERE asked = 1) AS calls, COUNT(*) FILTER (WHERE asked = 1 AND tokens_in + tokens_out > 0) AS told, SUM(tokens_in) AS i, SUM(tokens_out) AS o, SUM(tokens_in + tokens_out) AS tokens, COUNT(*) FILTER (WHERE evidence = 'simulated') AS sham, COUNT(*) FILTER (WHERE evidence = 'live') AS live FROM studio_test_steps WHERE run = ?").get(r.id) as { calls: number; told: number; i: number | null; o: number | null; tokens: number | null; sham: number; live: number };
  const by = (db.prepare('SELECT display_name AS name FROM users WHERE id = ?').get(r.by_user) as { name: string }).name, asked = (db.prepare('SELECT DISTINCT provider, model, effort FROM studio_test_steps WHERE run = ? AND provider IS NOT NULL').all(r.id) as object[]).map((x) => ({ ...x }));
  const right = cases.filter((c) => c.ok).length, verdict = r.state !== 'done' ? null : right < cases.length ? 'fail' : used.sham ? 'simulated' : 'pass';
  return { id: r.id, at: r.at, by, endedAt: r.ended_at, state: r.state, why: r.why, code: r.code, revision: r.revision, old: now ? now.revision !== r.revision || now.print !== r.print : true, verdict, right, of: cases.length, most: r.most, saved: r.saved, version: r.saved ?? versionLike(context, r), only: r.step, via: seenAs(r.via), calls: used.calls, tokens: used.calls && !used.told ? null : used.tokens ?? 0, reported: used.told, tokensIn: used.i ?? 0, tokensOut: used.o ?? 0, live: used.live, simulated: used.sham, asked, ms: cases.reduce((n, c) => n + c.ms, 0), cases };
}
export type TestView = ReturnType<typeof viewOf>;
const roundsOf = ({ db, project }: Context): Row[] => db.prepare('SELECT * FROM studio_tests WHERE project = ? ORDER BY at DESC, rowid DESC LIMIT 50').all(project.id) as Row[];
export const safeNow = (context: Context) => { try { return nowOf(context); } catch { return null; } };
/** the rounds as the list of Runs and the numbers of Overview read them */
export function roundsSeen(context: Context) {
  settle(context); const now = safeNow(context);
  return roundsOf(context).map((r) => { const { cases, asked, ...v } = viewOf(context, r, now); return { ...v, asked, failed: cases.find((c) => c.ok === false)?.step ?? null }; });
}
/** the cases of one round that did not end as expected, for the Architect */
export const wrongIn = ({ db }: Context, id: string) => (db.prepare('SELECT * FROM studio_test_cases WHERE run = ? AND ok = 0 ORDER BY n').all(id) as CaseRow[]).map(caseOf);
/** before the press: what stops it, how many calls it makes at most (each: of one case alone), and how many are left of the one who would answer */
type Source = { version: Version; lacks: { step: string | null; words: string }[]; cases: MadeCase[]; canvas: Parameters<typeof hasUnrun>[0]; revision: string; print: string; saved: number | null };
/** what runs: the draft as it is applied, or a saved version with the cases it was saved with. A proposal that waits is neither */
function sourceOf(context: Context, saved: unknown, revision: unknown = null): Source {
  if (saved !== undefined && saved !== null && saved !== '' && saved !== 'draft') { const v = heldAt(context, String(saved).replace(/^v/i, '')); if (revision && !v.revision.startsWith(String(revision))) throw shut('version_other', WORDS.other); return { version: v.held.version, lacks: v.held.lacks, cases: madeCases(v.held.draft.cases, v.held.draft.fields), canvas: v.held.canvas, revision: v.revision, print: v.print, saved: v.n }; }
  // a name that no step gives when it runs would leave its place empty without a word: the one check of names, the same over MCP (capability/fixes.ts), stops the round before it starts
  const d = draftOf(context), w = written(context), silent = silentIn(w.draft, toolsHere(context)).filter((b) => !d.lacks.some((l) => l.code === b.code && (l.step ?? null) === b.step)); return { version: d.version, lacks: [...questionsOpen(context).map((words) => ({ step: null, words })), ...d.lacks.map((l) => ({ step: l.step ?? null, words: l.words })), ...silent.map((b) => ({ step: b.step as string | null, words: String(b.words) }))], cases: readMadeCases(context.project), canvas: readCanvas(context).canvas, revision: w.print, print: d.version.print ?? '', saved: null };
}
const ALONE = ['ai', 'check', 'tool', 'sort'];
/** the workflow of one step: the very step of the version, with nothing before or after it. null: a test here cannot run it alone */
function aloneOf(version: Version, id: string): Version | null {
  const s = version.flow!.steps.find((x) => x.id === id) as Record<string, any> | undefined; if (!s) throw shut('no_such_step', WORDS.step, 404);
  if (!ALONE.includes(s.kind) || s.where === 'client' || String(s.tool ?? '').startsWith('wanted:')) return null;
  const { outputs: _, ...flow } = version.flow as Version['flow'] & { outputs?: unknown }; return { ...version, flow: { ...flow, steps: [{ ...s, onlyWhen: undefined, onFail: { do: 'stop' } }] } as unknown as Version['flow'] };
}
/** one step with what a person gives it: the inputs of the form, and what the steps before it gave, by their ids */
function stepCase(version: Version, id: string, body: Record<string, unknown>): MadeCase & { given: Record<string, string> } {
  const words = (x: unknown): Record<string, string> => (x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).slice(0, 40).filter(([, v]) => ['string', 'number', 'boolean'].includes(typeof v)).map(([k, v]) => [k, String(v).slice(0, 20_000)])) : {}), many = (x: unknown): string[] => (Array.isArray(x) ? x.filter((y): y is string => typeof y === 'string' && y.trim() !== '').slice(0, 20) : []);
  const input = words(body.input), given = words(body.given), s = version.flow!.steps.find((x) => x.id === id)!; if (![...Object.values(input), ...Object.values(given)].some((x) => x.trim())) throw shut('no_fixture', WORDS.given, 400);
  return { id: 'step', name: `Step “${s.name}”`, message: Object.values(input).join('\n'), input, given, must: many(body.must), not: many(body.not), expect: body.expect === 'reject' ? 'reject' : 'pass' } as unknown as MadeCase & { given: Record<string, string> };
}
async function planOf(context: Context, user: User, src: Source | null = null, step: string | null = null) {
  const no = (code: string, why: string, lacks: { step: string | null; words: string }[] = []) => ({ ok: false, code, why, lacks, cases: 0, most: 0, each: {} as Record<string, number>, left: null, who: null });
  if (!step && hasUnrun(src?.canvas ?? readCanvas(context).canvas)) return no('canvas_not_connected', NOT_RUN);
  const d = src ?? sourceOf(context, null), lacks = step ? d.lacks.filter((l) => l.step === step) : d.lacks; if (lacks.length) return no('draft_lacks', WORDS.lacks, lacks);
  const cases = d.cases; if (!cases.length) return no('no_cases', WORDS.cases);
  if (ownerIdOf(context.db, context.project.id) !== user.id) return no('not_owner', WORDS.owner);
  const asks = asksAi(context.project, d.version), each = Object.fromEntries(cases.map((c) => [c.id, asks ? evalNeed({ ...context, llm: { ...context.llm, made: { brand: 'claude', way: 'account' } } }, d.version, [c]).calls : 0])), most = cases.reduce((n, c) => n + each[c.id], 0), choice = choiceOf(context.db, context.project.id, user.id);
  const left = (brand: 'claude' | 'codex') => { const l = shareLeft(context.config, brand); return l.ok ? l.left : 0; };
  return { ok: true, code: null, why: null, lacks: [], cases: cases.length, most, each, left: asks ? { claude: left('claude'), codex: left('codex') } : null, who: choice };
}
export async function testsOf(context: Context, user: User, saved: unknown = null, revision: unknown = null) {
  settle(context); const now = safeNow(context);
  return { plan: await planOf(context, user, sourceOfSafe(context, saved, revision)), runs: roundsOf(context).map((r) => viewOf(context, r, now)) };
}
/** a draft that cannot be read is said by the plan itself */
const sourceOfSafe = (context: Context, saved: unknown, revision: unknown): Source | null => (saved ? sourceOf(context, saved, revision) : null);
export function testOf(context: Context, id: string) {
  settle(context); const r = rowOf(context, id), steps = (JSON.parse(r.version) as Version).flow!.steps.filter((s) => !r.step || s.id === r.step).map((s) => ({ id: s.id, name: s.name, kind: s.kind })), nameOf = (u: number | null) => (u === null ? null : (context.db.prepare('SELECT display_name AS name FROM users WHERE id = ?').get(u) as { name: string }).name);
  const done = (context.db.prepare('SELECT * FROM studio_test_steps WHERE run = ? ORDER BY id').all(id) as StepRow[]).map((s) => ({ id: s.id, n: s.n, step: s.step, name: s.name, kind: s.kind, ok: s.ok === null ? null : s.ok === 1, failed: s.failed === 1, said: s.said, input: s.input, output: s.output, evidence: s.evidence, provider: s.provider, model: s.model, effort: s.effort, tokensIn: s.tokens_in, tokensOut: s.tokens_out, ms: s.ms, at: s.at, by: nameOf(s.by_user) }));
  // what a person is asked to approve: the words so far, and what the step says to look at
  const c = r.state === 'waiting' ? context.db.prepare("SELECT * FROM studio_test_cases WHERE run = ? AND state = 'waiting'").get(id) as CaseRow | undefined : undefined, kept = c?.kept ? JSON.parse(c.kept) as RoundState : null;
  const seen = viewOf(context, r, safeNow(context)), gave = new Map((context.db.prepare('SELECT n, gave FROM studio_test_cases WHERE run = ?').all(id) as { n: number; gave: string | null }[]).map((x) => [x.n, x.gave])); // the result that was judged; null: it was not kept (094)
  return { ...seen, workflow: context.project.name, cases: seen.cases.map((x) => ({ ...x, gave: gave.get(x.n) ?? null })), steps, done, waits: c && kept ? { n: c.n, step: c.at_step, name: steps.find((s) => s.id === c.at_step)?.name ?? '', does: kept.does, draft: kept.draft, facts: kept.facts.map((f) => ({ name: f.name, value: f.value })) } : null };
}

// ---------- pressing ----------
/** only: the ids of the cases to run; none named: all of them */
export async function startTest(context: Context, user: User, body: Record<string, unknown> = {}, via: string | null = null) {
  const { db, project } = context, step = typeof body.step === 'string' && body.step ? body.step : null; settle(context); const src = sourceOf(context, body.version, body.revision); if (src.saved === null && body.revision !== undefined && body.revision !== src.revision && body.revision !== written(context).seen) throw shut('draft_stale', WORDS.moved, 409, { stale: true, revision: src.revision }); if (src.saved === null && !step) mustRunWhole(context);
  const alone = step ? aloneOf(src.version, step) : null; if (step && !alone) throw shut('step_not_supported', WORDS.alone);
  const one = step ? stepCase(src.version, step, body) : null, planned = await planOf(context, user, one ? { ...src, version: alone!, cases: [one] } : src, step), plan = planned; if (!plan.ok) throw shut(plan.code!, plan.why!, plan.code === 'not_owner' ? 403 : 409, { lacks: plan.lacks });
  const version = src.version, now = { revision: src.revision, print: src.print }, all = one ? [one] : src.cases, only = body.only === undefined ? null : [body.only].flat().map(String), cases = only ? all.filter((c) => only.includes(String(c.id))) : all, id = newId('T');
  if (only && (!only.length || only.some((x) => !cases.some((c) => String(c.id) === x)))) throw shut('no_such_case', 'This test case is not in the draft any more.');
  const most = cases.reduce((n, c) => n + (plan.each[c.id] ?? 0), 0);
  if (body.max_calls !== undefined && most > Number(body.max_calls)) throw shut('over_budget', `This test may make up to ${most} calls to an AI, more than the ${Number(body.max_calls)} you allowed. Nothing was started.`, 409, { estimate: most });
  if (asksAi(project, alone ?? version)) await mayAsk(context, user);
  for (const a of agentsAsked(version)) { const { none } = inJob(context, version.config, a); if (none) throw shut('agent_stopped', none); }
  if (src.saved === null && nowOf(context).revision !== now.revision) throw shut('test_stale', 'The draft changed at this moment. Press again.');
  try {
    inTransaction(db, () => {
      db.prepare("INSERT INTO studio_tests (id, project, by_user, at, state, revision, print, version, most, saved, step, via) VALUES (?, ?, ?, ?, 'running', ?, ?, ?, ?, ?, ?, ?)").run(id, project.id, user.id, nowIso(), now.revision, now.print, JSON.stringify(version), most, src.saved, step, via);
      cases.forEach((c, n) => db.prepare('INSERT INTO studio_test_cases (run, n, held) VALUES (?, ?, ?)').run(id, n + 1, JSON.stringify(c)));
    });
  } catch (error) { if (/UNIQUE/.test(String((error as Error).message))) throw shut('test_going', WORDS.going); throw error; }
  go(context, user, id);
  return { id, most, cases: cases.length };
}
async function mayAsk(context: Context, user: User): Promise<void> { mustBeOperator(context, user); const s = await context.llm.status({ brand: 'claude', way: 'account' }); if (!s.ok) throw shut('ai_closed', s.reason); }

export async function pressTest(context: Context, user: User, id: string, body: Record<string, unknown>) {
  const { db, project } = context; settle(context);
  if (ownerIdOf(db, project.id) !== user.id) throw shut('not_owner', WORDS.owner, 403);
  const r = rowOf(context, id), what = body.what, move = (from: string, to: string, more = ''): void => { if (Number(db.prepare(`UPDATE studio_tests SET state = ?${more} WHERE id = ? AND state = ?`).run(to, id, from).changes) !== 1) throw shut('test_moved', WORDS.notWaiting); };
  if (['done', 'stopped'].includes(r.state)) throw shut('test_over', WORDS.over);
  if (what === 'stop') { db.prepare("UPDATE studio_tests SET state = 'stopped', ended_at = ? WHERE id = ?").run(nowIso(), id); return { ok: true }; } // a question that is out is waited for by nobody; its answer is still kept, for its call was made
  const version = JSON.parse(r.version) as Version;
  if (what === 'continue') { if (r.state !== 'held') throw shut('test_moved', WORDS.notWaiting); if (asksAi(project, version)) await mayAsk(context, user); if (activeIn(db).has(id)) throw shut('test_moved', WORDS.notWaiting); move('held', 'running', ', why = NULL, code = NULL'); go(context, user, id); return { ok: true }; }
  if (what !== 'approve' && what !== 'back') throw shut('no_such_press', 'There is no such press.', 400);
  const c = db.prepare("SELECT * FROM studio_test_cases WHERE run = ? AND state = 'waiting'").get(id) as CaseRow | undefined, words = typeof body.words === 'string' ? body.words.trim().slice(0, 2000) : '';
  // the page names the case and the step it saw: a press never falls on the next one
  if (r.state !== 'waiting' || !c || body.n !== c.n || body.step !== c.at_step || activeIn(db).has(id)) throw shut('test_moved', WORDS.notWaiting);
  if (what === 'back' && !words) throw shut('no_words', WORDS.words, 400);
  const { steps } = version.flow!, at = steps.findIndex((s) => s.id === c.at_step), step = steps[at], state = JSON.parse(c.kept!) as RoundState, held = JSON.parse(c.held) as MadeCase;
  inTransaction(db, () => {
    move('waiting', 'running');
    db.prepare("INSERT INTO studio_test_steps (run, n, step, name, kind, ok, said, input, output, evidence, ms, at, by_user) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'person', 0, ?, ?)").run(id, c.n, step.id, step.name, step.kind, what === 'approve' ? 1 : 0, what === 'approve' ? 'Approved' : 'Sent back', state.draft, words, nowIso(), user.id);
    if (what === 'back') { const ok = held.expect === 'reject'; close(db, c, { got: 'reject', right: ok, why: `Sent back at “${step.name}”: ${words}` }, ok ? null : step.id, state.draft); return; }
    // as a job goes on after a person (workflow.ts goOn)
    const next: RoundState = { ...state, read: { to: JSON.stringify(state.to ?? { who: 'sender' }), draft: state.draft }, to: null, does: '', list: false, prior: null };
    db.prepare("UPDATE studio_test_cases SET state = 'running', at_step = ?, kept = ? WHERE run = ? AND n = ?").run(steps[at + 1]?.id ?? END, JSON.stringify(next), id, c.n);
  });
  go(context, user, id);
  return { ok: true };
}

/** what a check step said of each of its rules (../steps/made.ts writes one line for each it looked at, in their order), or null when its output is not that. said '' and ok null: it was not looked at */
export function rulesTold<T extends { rule: string }>(rules: T[], output: string): { rule: T; ok: boolean | null; said: string }[] | null {
  const told = output.split(/^(?=(?:ผ่าน|ไม่ผ่าน|ยังไม่ได้ตัดสิน): )/m).map((x) => /^(ผ่าน|ไม่ผ่าน|ยังไม่ได้ตัดสิน): ([^]*)$/.exec(x)); if (!rules.length || told.some((m) => !m)) return null;
  let k = 0, no = false; const out = rules.map((rule) => { const m = rule.rule === 'ai-reads' && no ? null : told[k++], ok = !m || m[1] === 'ยังไม่ได้ตัดสิน' ? null : m[1] === 'ผ่าน'; no ||= ok === false; return { rule, ok, said: m?.[2].trim() ?? '' }; });
  return k === told.length ? out : null;
}
// ---------- the round ----------
const close = (db: Db, c: { run: string; n: number }, j: { got: string; right: boolean; why: string }, step: string | null, gave: string): void => void db.prepare("UPDATE studio_test_cases SET state = 'done', got = ?, ok = ?, why = ?, step = ?, gave = ?, at_step = NULL, now = NULL, kept = NULL WHERE run = ? AND n = ?").run(j.got, j.right ? 1 : 0, j.why, step, gave, c.run, c.n);
const NO_ANSWER = ['ai-timeout', 'ai-gave-nothing', 'system', 'too-long-for-the-ai', 'agent-stopped'];
/** the round goes on without the request that began it. Whatever happens in it ends in a state that says so */
function go(context: Context, user: User, id: string): void {
  const { db, project } = context, mine = activeIn(db); if (mine.has(id)) return; mine.add(id);
  const done = enter(db, [project.id], '/api/studio/projects/:project/tests'), hold = (why: string, code: string) => db.prepare("UPDATE studio_tests SET state = 'held', why = ?, code = ? WHERE id = ? AND state = 'running'").run(why, code, id);
  const version = JSON.parse(rowOf(context, id).version) as Version, cases = (db.prepare("SELECT held FROM studio_test_cases WHERE run = ? AND state <> 'done'").all(id) as { held: string }[]).map((c) => JSON.parse(c.held) as MadeCase); // what is still to run
  withinLimits(context, user, { project: project.id, need: evalNeed(context, runs1(context, id, version), cases), whole: true }, () => drive(context, user, id, version))
    .catch((error) => { if (error instanceof Halted) return; hold(error instanceof Refusal ? error.message : 'Something went wrong in dotline itself. What was done is kept.', error instanceof Refusal ? String(error.more.code ?? 'refused') : 'broke'); if (!(error instanceof Refusal)) console.error(`a round of tests stopped (${(error as Error)?.name ?? 'error'})`); })
    .catch((error) => console.error(`a round of tests could not be closed (${(error as Error)?.name ?? 'error'})`)) // its project is gone, or the app is closing
    .finally(() => { mine.delete(id); done(); });
}
async function drive(context: Context, user: User, id: string, version: Version): Promise<void> {
  const { db, project } = context;
  const goes = (): void => { const r = db.prepare('SELECT state FROM studio_tests WHERE id = ?').get(id) as { state: string } | undefined; if (r?.state !== 'running' || archivedOf(db, project.id)) throw new Halted(); };
  for (;;) {
    goes();
    const c = db.prepare("SELECT * FROM studio_test_cases WHERE run = ? AND state <> 'done' ORDER BY n LIMIT 1").get(id) as CaseRow | undefined;
    if (!c) { db.prepare("UPDATE studio_tests SET state = 'done', ended_at = ? WHERE id = ? AND state = 'running'").run(nowIso(), id); return; }
    if (await oneCase(context, user, version, c, goes)) return;
  }
}
const stepIn = ({ db }: Context, id: string): string | null => (db.prepare('SELECT step FROM studio_tests WHERE id = ?').get(id) as { step: string | null } | undefined)?.step ?? null;
const runs1 = (context: Context, id: string, version: Version): Version => { const s = stepIn(context, id); return s ? aloneOf(version, s)! : version; };
/** where a round of one step begins: at that step, with what the steps before it are said to have given */
function fixtureOf(version: Version, step: string, c: MadeCase & { given?: Record<string, string> }) {
  const given = Object.entries(c.given ?? {}), state: RoundState = { ...newState(), draft: given.at(-1)?.[1] ?? '', gave: given.map(([id, text]) => ({ step: id, name: id, text })), facts: given.map(([name, value]) => ({ from: 'fixture', name, value })) };
  return { message: c.message, input: c.input, version, from: { step, state, offsetMs: 0 } };
}
/** one case, from where it stands. → true: it waits for a person, and the round with it */
async function oneCase(context: Context, user: User, version: Version, c: CaseRow, goes: () => void): Promise<boolean> {
  const { db } = context, held = JSON.parse(c.held) as MadeCase & { given?: Record<string, string> }, only = stepIn(context, c.run), ready: Awaited<ReturnType<typeof caseRound>> = only ? fixtureOf(aloneOf(version, only)!, only, held) : await caseRound(context, version, held);
  if ('right' in ready) { close(db, c, ready, null, ''); return false; }
  type Who = { provider: string; model: string; effort: string };
  let who: Who | null = null, went = false, made: { s: StepOutcome; who: Who | null; went: boolean }[] = [];
  const base = counted(context, user.id, context.project.id, 'test');
  const llm = { ...base, ask: async (q: AskRequest) => { goes(); const r = await base.ask({ ...q, onWho: (w) => { who = w; went = true; } }); went = true; return r; } };
  const flush = (more?: () => void): void => inTransaction(db, () => {
    for (const { s, who: w, went: out } of made) {
      const mode = s.ask?.mode ?? null, evidence = !out ? 'code' : mode === 'recorded' || mode === 'stand-in' ? 'simulated' : madeBy(db, 'live');
      db.prepare('INSERT INTO studio_test_steps (run, n, step, name, kind, ok, failed, said, input, output, evidence, provider, model, effort, asked, tokens_in, tokens_out, ms, at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
        .run(c.run, c.n, s.step, s.name, s.kind, s.ok === null ? null : s.ok ? 1 : 0, s.failed ? 1 : 0, s.detail, s.input, s.output, evidence, w?.provider ?? null, w?.model ?? null, w?.effort ?? null, out && s.ask ? 1 : 0, s.ask?.tokensIn ?? 0, s.ask?.tokensOut ?? 0, Math.round(s.ms), nowIso());
      db.prepare('UPDATE studio_test_cases SET ms = ms + ? WHERE run = ? AND n = ?').run(Math.round(s.ms), c.run, c.n);
    }
    made = []; more?.();
  });
  const from = c.kept ? { step: c.at_step!, state: { ...newState(), ...JSON.parse(c.kept) as RoundState }, offsetMs: c.ms } : ready.from, steps = ready.version.flow!.steps;
  if (c.state === 'queued') db.prepare("UPDATE studio_test_cases SET state = 'running' WHERE run = ? AND n = ?").run(c.run, c.n);
  const waits = (step: string, state: RoundState): true => { made = made.filter((m) => m.s.step !== step || !['gate', 'person'].includes(m.s.kind)); flush(() => { db.prepare("UPDATE studio_test_cases SET state = 'waiting', at_step = ?, now = NULL, kept = ? WHERE run = ? AND n = ?").run(step, JSON.stringify(state), c.run, c.n); db.prepare("UPDATE studio_tests SET state = 'waiting' WHERE id = ? AND state = 'running'").run(c.run); }); return true; };
  let end: Parameters<typeof judgeCase>[1] | null = null, fault = '';
  try {
    const r = await executeSteps({ ...context, llm }, { ...ready, lang: langOf(db, user.id), ...(from ? { from } : {}),
      onStep: (name) => { goes(); who = null; went = false; db.prepare('UPDATE studio_test_cases SET now = ? WHERE run = ? AND n = ?').run(name, c.run, c.n); },
      onDone: (s) => { made.push({ s, who, went }); },
      onKept: (state, next) => flush(() => db.prepare('UPDATE studio_test_cases SET at_step = ?, kept = ? WHERE run = ? AND n = ?').run(next, JSON.stringify(state), c.run, c.n)) });
    if (r.waiting?.wait === 'person') return waits(r.waiting.step, r.state);
    if (r.waiting) fault = `“${steps.find((s) => s.id === r.waiting!.step)?.name}” is done on a machine or by another program, which a test here cannot do.`;
    // the last step is a person's: a job would end there and wait to be read, and so does the test
    const last = r.steps.at(-1); if (last && last.step === steps.at(-1)!.id && (['gate', 'person'].includes(last.kind) || last.path === 'person')) return waits(last.step, r.state);
    end = r;
  } catch (error) {
    flush();
    if (error instanceof AiClosed) throw error;
    if (error instanceof Halted) throw error;
    if (error instanceof Stopped && !NO_ANSWER.includes(error.kind)) end = error; else if (error instanceof Refusal && !(error instanceof Stopped)) throw error; else fault = messageOf(error);
  }
  flush(); goes();
  const rows = db.prepare('SELECT step, ok, failed, kind, output, evidence FROM studio_test_steps WHERE run = ? AND n = ? ORDER BY id').all(c.run, c.n) as { step: string; ok: number | null; failed: number; kind: string; output: string; evidence: string }[];
  // a check that failed before a person looked is of this round too, though it stands in rows and not in what came back now
  const open = rows.find((x) => x.kind === 'check' && x.evidence !== 'simulated' && /^ยังไม่ได้ตัดสิน: /m.test(x.output)); // a check nobody could judge says nothing for the case: it is not passed
  const said = fault || !end ? { got: 'error', right: false, why: fault } : judgeCase(held, end);
  // a check said no, a person let the answer go on, and the case failed for it: it says which check
  const no = said.right || said.why ? null : rows.findLast((x) => x.kind === 'check' && x.ok === 0 && x.evidence !== 'person' && /^ไม่ผ่าน: /m.test(x.output)), by = no ? { ...said, why: `ข้อตรวจไม่ผ่าน: ${[...no.output.matchAll(/^ไม่ผ่าน: (.*)$/gm)].map((m) => m[1]).join(' · ')}` } : said, judged = open && by.right && by.got === 'pass' ? { got: 'error', right: false, why: /^ยังไม่ได้ตัดสิน: .*$/m.exec(open.output)![0] } : by, bad = judged !== by ? open : rows.findLast((x) => x.failed || x.ok === 0) ?? rows.findLast((x) => ['ai', 'tool'].includes(x.kind)) ?? rows.at(-1);
  close(db, c, judged, judged.right ? null : bad?.step ?? null, fault || !end || end instanceof Stopped ? '' : end.draft);
  return false;
}
