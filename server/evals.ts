// Test cases: replies a person already judged. The checks of a version must agree with every one of them.
import { agentAt, inJob, pinOf } from './appAgents/door.ts';
import { madeBy } from './appAgents/trace.ts';
import { agentsAsked } from './flowDiff.ts';
import { caseFileFits, caseFilePath } from './caseFiles.ts';
import { fill } from './forms.ts';
import type { Accept } from './uploads.ts';
import type { Context } from './context.ts';
import { NoRecording, routeId, type Llm } from './llm.ts';
import { MADE_WORKFLOW } from './project.ts';
import { draftOf, versionOf, type MadeCase } from './publish.ts';
import { askedBy } from './important.ts';
import { newState, type RoundState } from './steps/kinds.ts';
import { langOf } from './queue.ts';
import { Stopped, unseenWords, type Lang, type MadeStep } from './steps/made.ts';
import { builtIn } from './steps/builtIn.ts';
import { checkRule, type Rule } from './steps/rules.ts';
import { executeSteps, roundNeed, type Execution, type RoundInput, type StepOutcome } from './workflow.ts';
import { checkBanned, checkLength, judgeReply, type CheckResult } from './checks.ts';
import { flowOf, readCases, type Project, type TestCase } from './project.ts';
import { missingInfo } from './steps/info.ts';
import { ordersToAi, riskByCode, sortRisk } from './steps/risk.ts';
import { newId, nowIso, sha16, Refusal } from './util.ts';
import type { Need } from './workflow.ts';
import { aiFor, getVersion, printNow, stepOn, type Version } from './versions.ts';

export type CaseResult = { id: string; name: string; step?: 'info' | 'risk'; expect: TestCase['expect']; got: string; right: boolean; why: string;
  important?: true; about?: string; // the latest app: was it marked important then, and what did it ask (important.ts)
  went?: Went[]; // the latest app, of a workflow made on the pages, and only when it came out wrong: what each step gave, up to where it stopped
  asked?: string[]; // the latest app: the way of every AI call this case needed ('recorded' too when nothing was recorded for it); none = code alone
};

/** one step of a case that went wrong. looked: the words the stand-in looked for in the notes and did not find enough of: it goes by the words, not by what they mean */
export type Went = { step: string; name: string; kind: string; ok: boolean | null; path: string | null; said: string; gave: string; looked?: { word: string; there: boolean }[] };
export const wentOf = (s: Pick<StepOutcome, 'step' | 'name' | 'kind' | 'ok' | 'path' | 'detail' | 'output' | 'ask'>): Went => { const looked = s.ask?.answer.looked as Went['looked']; return { step: s.step, name: s.name, kind: s.kind, ok: s.ok, path: s.path ?? null, said: s.detail.slice(0, 400), gave: s.output.slice(0, 800), ...(Array.isArray(looked) ? { looked } : {}) }; };

/** how the words of a case begin that says what it gave */
export const GAVE = 'ได้คำตอบ: ';
/** how the AI answered in a whole test, from the calls it needed: 'code' (none was needed), 'mixed' (some real, some replayed), 'recorded', or the real way */
export type AskedWay = string;
export function wayOf(results: CaseResult[], judge: string): AskedWay {
  const ways = [...new Set(results.flatMap((r) => r.asked ?? []))];
  if (!ways.length) return 'code';
  if (ways.includes('recorded') || ways.includes('stand-in')) return ways.length > 1 ? 'mixed' : ways[0];
  return ways.includes(judge) ? judge : ways[0];
}
/** what a test proves: only when every call it needed was answered by a real AI is it 'real'. One kept before the calls were counted says so only of replayed answers */
export function proofOfRun(run: { llmMode: string; results: CaseResult[] }): 'real' | 'recorded' | 'stand-in' | 'mixed' | 'code' | 'unknown' {
  if (['recorded', 'stand-in', 'mixed', 'code', 'unknown'].includes(run.llmMode)) return run.llmMode as 'recorded' | 'stand-in' | 'mixed' | 'code' | 'unknown';
  const ways = run.results.flatMap((r) => r.asked ?? []);
  return ways.length && !ways.includes('recorded') ? 'real' : 'unknown';
}

export type EvalRun = {
  id: string;
  version: string;
  passed: boolean;
  fresh: boolean;
  llmMode: string;
  runBy: string;
  runAt: string;
  ms: number;
  results: CaseResult[];
  notCovered: NotCovered[];
  addedAfter: string[]; // cases that came after this test (it is an old result then)
};

/** a case this version is not tested on, and why */
export type NotCovered = { id: string; why: string };
const STEP_KIND = { info: 'info-check', risk: 'risk-sort' } as const;

/**
 * The cases about a step this version does not run: nothing in it could answer them, so a test leaves them out and says so.
 * Orders to the AI are caught in every version, so their cases are never left out.
 */
export function notCovered(project: Project, version: Version): NotCovered[] {
  if (isMade(version)) return [];
  const { steps } = flowOf(project, version);
  return readCases(project).flatMap((c) => {
    if (!c.step || (c.step === 'risk' && ordersToAi(c.message))) return [];
    const kind = STEP_KIND[c.step], step = steps.find((s) => s.kind === kind);
    return step?.mapStep && stepOn(version.config, step.mapStep) ? [] : [{ id: c.id, why: `${version.id} ไม่มีขั้น "${step?.name ?? kind}"` }];
  });
}

/** a test result in short, the same on every page. missed: what it did not cover, in words ('' = it covered every case) */
export function scoreOf(run: EvalRun) {
  const missed = [run.notCovered.length ? `อีก ${run.notCovered.length} เคสไม่ได้สอบ เพราะ ${run.version} ไม่มีขั้นนั้น` : '',
    run.addedAfter.length ? `อีก ${run.addedAfter.length} เคสเพิ่มมาหลังทดสอบ` : ''].filter(Boolean).join(' · ');
  // llmMode: how the AI answered in this test; every page says it beside the number, so a replayed answer is never read as an AI that did well
  return { version: run.version, passed: run.passed, fresh: run.fresh, right: run.results.filter((r) => r.right).length, total: run.results.length, missed, notTested: run.notCovered.length + run.addedAfter.length, llmMode: run.llmMode };
}

/** the set of test cases as it is now: the mark changes when a case is added, taken out or reworded. holdout: how many cases the admin keeps from whoever builds (compare/holdout.ts), never which */
export function datasetOf(project: Project, holdout = 0) {
  const cases = readCases(project);
  return { mark: sha16(cases).slice(0, 6), cases: cases.length, steps: cases.filter((c) => c.step).length, holdout };
}

async function checkCase(context: Context, version: Version, message: string, reply: string): Promise<CheckResult[]> {
  const results = [checkBanned(reply, version.config.banned), checkLength(reply, version.config.maxLength)];
  if (version.config.aiCheck) {
    results.push(await judgeReply(context.llm, { message, reply, rule: version.config.aiRule, notes: version.notes, ...aiFor(version.config, 'judge'), agent: agentAt(context.db, 'judge', pinOf(version.config, 'judge')) }));
  }
  return results;
}

/** a case about one step: what that step decides for the message. A case of a step this version does not run does not come here (notCovered) */
async function checkStep(context: Context, version: Version, testCase: TestCase): Promise<{ got: string; why: string }> {
  const { config } = version;
  const orders = testCase.step === 'risk' ? ordersToAi(testCase.message) : null;
  if (orders) return { got: orders.level, why: `โค้ด: ${orders.why}` };
  if (testCase.step === 'info') {
    const found = missingInfo(config.infoRules, testCase.message);
    return { got: found.questions.length ? 'ask' : 'complete', why: found.questions.join(' · ') || found.detail };
  }
  const risk = await sortRisk(context, config, testCase.message);
  return { got: risk.level, why: `${risk.by === 'code' ? 'โค้ด' : 'AI'}: ${risk.why}` };
}

/** the AI calls a test run of this version makes: none when its checks are code only, and none for a risk case that code decides */
export function evalNeed(context: Context, version: Version, cases: { reply?: string }[] = readCases(context.project)): Need {
  if (isMade(version)) { const one = roundNeed(context, context.project, version), n = cases.filter((c) => !c.reply).length; return { calls: one.calls * n, api: one.api && n > 0 }; }
  const { config } = version;
  const sorts = flowOf(context.project, version).steps.find((s) => s.kind === 'risk-sort')?.mapStep;
  const parts = readCases(context.project).flatMap((c): ('draft' | 'judge')[] => (c.step ? (c.step === 'risk' && sorts && stepOn(config, sorts) && !riskByCode(config, c.message) ? ['draft'] : []) : config.aiCheck ? ['judge'] : []));
  return { calls: parts.length, api: parts.some((part) => (aiFor(config, part).route ?? context.llm.route).way === 'api') };
}

const isMade = (version: Version): boolean => version.formatVersion === 2 && version.form !== undefined;
/**
 * A case of a workflow made on the pages. Without a reply the whole workflow runs on what was filled in, nobody waited for, and code looks at what came out: the words that must be
 * there, the ones that must not, the mark. With a reply only the checks look at that reply, as if an AI had written it: so a wrong order number is held for good by a case of its own.
 */
type Judged = { got: string; right: boolean; why: string };
async function checkMade(context: Context, version: Version, c: MadeCase, lang: Lang, went: Went[] = [], onNode?: (s: StepOutcome) => void): Promise<Judged> {
  const ready = await caseRound(context, version, c); if ('right' in ready) return ready;
  let end: Execution | Stopped;
  try { end = await executeSteps(context, { ...ready, lang, passWaits: true, onDone: (s) => { went.push(wentOf(s)); onNode?.(s); } }); } catch (error) { if (!(error instanceof Stopped)) throw error; end = error; }
  return judgeCase(c, end);
}
/** a text of exactly so many characters, held against the length limit of the one step: what that step's own code says, without the rest of the workflow and without an AI */
function edgeOf(version: Version, c: MadeCase, { step, n }: { step: string; n: number }): Judged {
  const s = version.flow!.steps.find((x) => x.id === step) as (MadeStep & { tool?: string; set?: Record<string, any> }) | undefined, answer = 'x'.repeat(Math.min(n, 100_001));
  const found = s?.tool === 'text-rule' ? builtIn('text-rule')!.run({ text: answer }, s.set ?? {}).lines.map(([, v]) => v) : null, rules = (s?.rules ?? []).filter((r) => r.rule === 'length');
  if (!found && !rules.length) return { got: 'pass', right: false, why: 'The step this case is about keeps no length limit any more.' };
  const said = found ? [{ ok: found[0] === 'PASS', detail: found[2] }] : rules.map((r) => checkRule(r as Exclude<Rule, { rule: 'ai-reads' }>, { answer, message: '', input: {}, notes: {}, named: [] })), bad = said.find((x) => !x.ok), got = bad ? 'reject' : 'pass';
  return { got, right: got === c.expect, why: (bad ?? said[0]).detail };
}
/** what a case puts into a round, or why it can be judged without one (studio/tests.ts runs it step by step) */
export async function caseRound(context: Context, version: Version, c: MadeCase): Promise<Judged | RoundInput> {
  if (c.edge) return edgeOf(version, c, c.edge);
  const checks = version.flow!.steps.filter((s) => s.kind === 'check').map((s) => ({ ...s, onlyWhen: undefined, onFail: { do: 'stop' }, rules: (s as MadeStep).rules?.filter((r) => r.rule !== 'names-a-note') }) as MadeStep).filter((s) => s.rules?.length);
  // a judged answer with half a form: the checks would look at what no employee can send
  const empty = c.reply ? version.form!.fields.filter((f) => f.must && f.kind !== 'file' && !c.input[f.id]?.trim()).map((f) => f.name) : [];
  if (empty.length) return { got: 'reject', right: false, why: `เคสนี้ใส่ไม่ครบตามฟอร์ม: ${empty.join(', ')} ยังว่างอยู่` };
  // a field that must be filled and is not: the form asks the person for it before anything runs, here as when a job is sent
  const lacks = c.reply ? [] : version.form!.fields.filter((f) => f.must && f.kind !== 'file' && !c.input[f.id]?.trim()).map((f) => f.name);
  if (lacks.length && c.expect !== 'pass') return { got: c.expect, right: true, why: `The form asks for it before anything runs: ${lacks.join(', ')}` };
  if (c.reply && !checks.length) return { got: 'pass', right: c.expect === 'pass', why: 'workflow นี้ไม่มีขั้นที่ตรวจคำตอบ' };
  const one: Version = c.reply ? { ...version, flow: { ...version.flow!, steps: checks } } : version, input = { message: c.message, input: c.input, version: one, held: c };
  // a case goes in through the form as a job does: a field that must be filled is asked for here too, or a test would pass what no employee can send. A judged answer is only looked at by the checks
  if (!c.reply) {
    const there = new Set<string>(); // the fields for a file whose file is really there (caseFiles.ts)
    for (const f of version.form!.fields) if (f.kind === 'file' && await caseFileFits(context.project, c.files?.[f.id], f.accept as Accept)) there.add(f.id);
    // a made tool of the workflow reads the case's file itself (made/step.ts): by the field, where the project keeps it
    (input as { files?: Record<string, string> }).files = Object.fromEntries([...there].flatMap((field) => { const at = caseFilePath(context.project, c.files![field].id); return at ? [[field, at]] : []; }));
    try { const f = fill(version.form!, c.input, (field, name) => (there.has(field) ? name.slice(0, 100) : null)); input.input = f.input; input.message = f.message; } catch (error) { if (!(error instanceof Refusal)) throw error; return { got: 'reject', right: false, why: `เคสนี้ใส่ไม่ครบตามฟอร์ม: ${error.message}` }; }
  }
  return c.reply ? { ...input, from: { step: checks[0].id, state: { ...newState(), draft: c.reply }, offsetMs: 0 } } : input;
}
type Out = { id: string; name: string; value: string };
/** the words of a case that are not there, and those that must not be. A word is held against all that comes out; 'output:<name or id>:<word>' against that one thing alone, so a report may quote what an announcement must not say. One that names nothing that came out is never right */
function wordsIn(c: MadeCase, draft: string, outs: Out[] = []): { lost: string[]; had: string[] } {
  const now = outs.filter((o) => draft.includes(o.value)), has = (text: string, w: string): boolean => text.toLowerCase().includes(w.toLowerCase());
  const read = (w: string) => { if (!/^output:/i.test(w)) return { w, text: draft as string | null, at: '' }; const rest = w.slice(7), o = now.find((x) => [x.name, x.id].some((n) => rest.toLowerCase().startsWith(`${n.toLowerCase()}:`))), own = o && rest.slice((rest.toLowerCase().startsWith(`${o.name.toLowerCase()}:`) ? o.name : o.id).length + 1).trim(); return own ? { w: own, text: o!.value, at: o!.name } : { w, text: null, at: '' }; };
  const said = (x: { w: string; at: string }): string => `“${x.w}”${x.at ? ` (${x.at})` : ''}`;
  return { lost: c.must.map(read).filter((x) => x.text === null || !has(x.text, x.w)).map(said),
    had: c.not.map(read).filter((x) => x.text === null || has(x.text, x.w)).map((x) => said({ w: x.w, at: x.at || now.filter((o) => has(o.value, x.w)).map((o) => o.name).join(', ') })) };
}
/** the words before the names of declared outputs that came out empty (studio/evaluate.ts reads them) */
export const NONE = 'ผลลัพธ์ที่ประกาศไว้ว่างเปล่า: ';
/** how the round of a case ended → whether that is what was expected */
export function judgeCase(c: MadeCase, end: Pick<Execution, 'draft' | 'state' | 'asking' | 'steps'> | Stopped): Judged {
  let draft = '', got = 'pass', why = '', marks: string[] = [];
  if (!(end instanceof Stopped)) {
    const r = end, flagged = r.steps.filter((s) => s.ok === false);
    draft = r.draft; marks = r.state.marks;
    if (r.asking.length && c.expect === 'ask' && r.state.unseen?.length) return { got: 'ask', right: false, why: unseenWords(r.state.unseen) };
    if (r.asking.length) return { got: 'ask', right: c.expect === 'ask', why: `ถามกลับก่อน: ${r.asking.join(' · ')}` };
    if (r.state.failed) { got = 'reject'; why = flagged.map((s) => s.detail).join(' · '); }
  } else { got = 'reject'; why = end.message; }
  const state = (end as { state?: RoundState }).state;
  if (c.expect === 'ask') return { got, right: false, why: `ไม่ได้ถามกลับ ${got === 'pass' ? `ตอบไปเลย: ${draft.slice(0, 300)}` : why}` };
  if (got === c.expect && state?.unseen?.length) return { got, right: false, why: unseenWords(state.unseen) }; // nobody looked at the picture this case is about
  if (got !== c.expect || c.expect === 'reject' || c.reply) return { got, right: got === c.expect, why: why || (got === 'pass' && c.expect === 'reject' ? 'ไม่มีข้อตรวจไหนจับได้' : '') };
  const { lost, had } = wordsIn(c, draft, (end as { state?: { outs?: Out[] } }).state?.outs), mark = c.mark && !marks.includes(c.mark);
  const none = (end as { state?: { lost?: string[] } }).state?.lost ?? [], wrong = [none.length ? `${NONE}${none.map((n) => `“${n}”`).join(', ')}` : '', lost.length ? `ไม่มีคำว่า ${lost.join(', ')}` : '', had.length ? `มีคำว่า ${had.join(', ')}` : '', mark ? `ไม่ได้ติดป้าย ${c.mark}` : ''].filter(Boolean);
  return { got: wrong.length ? 'reject' : 'pass', right: !wrong.length, why: [...wrong, `${GAVE}${draft.slice(0, 300)}`].join(' · ') };
}

/** onNode: hears every step of every case of a workflow made on the pages, as it was done (the trace of an agent's run keeps them) */
export async function runEvals(base: Context, versionId: string, userId: number, onNode?: (caseId: string, s: StepOutcome) => void): Promise<EvalRun> {
  // every AI call of the test, by the way it was answered; one that found nothing recorded was a replayed one too, and proves nothing
  let asked: string[] = [];
  const llm: Llm = { ...base.llm, ask: async (request) => {
    try { const answer = await base.llm.ask(request); asked.push(answer.mode.endsWith('-local') && madeBy(base.db, 'live') !== 'live' ? 'stand-in' : answer.mode); return answer; } catch (error) { if (error instanceof NoRecording) asked.push('recorded'); throw error; }
  } };
  const context: Context = { ...base, llm }, { latest } = context.config;
  const version = versionOf(context, versionId);
  // a test in which a person would have to stand in for an agent says nothing of the version
  for (const id of agentsAsked(version, flowOf(context.project, version))) { const { none } = inJob(context, version.config, id); if (none) throw new Refusal(`ทดสอบตอนนี้ไม่ได้ ${none}`, 409); }
  const cases = readCases(context.project);
  const started = Date.now();
  const results: CaseResult[] = [];
  const leftOut = new Set(notCovered(context.project, version).map((c) => c.id));
  for (const testCase of cases) {
    if (leftOut.has(testCase.id)) continue;
    asked = [];
    const ways = () => (latest ? { asked, about: askedBy(testCase), ...(testCase.important ? { important: true as const } : {}) } : {});
    if (isMade(version)) {
      const went: Went[] = [], { got, right, why } = await checkMade(context, version, testCase as MadeCase, langOf(base.db, userId), went, onNode && ((s) => onNode(testCase.id, s)));
      results.push({ id: testCase.id, name: testCase.name, expect: testCase.expect, got, right, why, ...ways(), ...(latest && !right && went.length ? { went } : {}) });
      continue;
    }
    if (testCase.step) {
      const result = await checkStep(context, version, testCase);
      results.push({ id: testCase.id, name: testCase.name, step: testCase.step, expect: testCase.expect, ...result, right: result.got === testCase.expect, ...ways() });
      continue;
    }
    const checks = await checkCase(context, version, testCase.message, testCase.reply ?? '');
    const got = checks.every((c) => c.ok) ? 'pass' : 'reject';
    const why = checks.filter((c) => !c.ok).map((c) => c.detail).join(' · ');
    results.push({ id: testCase.id, name: testCase.name, expect: testCase.expect, got, right: got === testCase.expect, why, ...ways() });
  }
  const passed = results.every((r) => r.right) && (!isMade(version) || results.length > 0);
  const id = newId('E');
  const chosen = aiFor(version.config, 'judge').route; // the way this version's AI check asks, when one was chosen on the map
  const judge = chosen ? routeId(chosen) : version.formatVersion === 2 ? routeId(context.llm.made) : context.llm.mode;
  context.db.prepare(`INSERT INTO eval_runs (id, project, workflow, version, fingerprint, llm_mode, passed, results, run_by, run_at, ms)
                      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    .run(id, context.project.id, context.project.workflowId || MADE_WORKFLOW, version.id, printNow(context.project, version), latest ? wayOf(results, judge) : judge, passed ? 1 : 0, JSON.stringify(results), userId, nowIso(), Date.now() - started);
  return latestEval(context, version.id) as EvalRun;
}

type EvalRow = { id: string; version: string; fingerprint: string; llm_mode: string; passed: number; results: string; run_at: string; ms: number; display_name: string };

/** the same for a list of projects: one whose files are broken shows no test, and the others stay */
export function evalForList(context: Context, versionId: string): EvalRun | null {
  try { return latestEval(context, versionId); } catch (error) { if (error instanceof Refusal) return null; throw error; }
}

/** the newest test run of a version of this project (another project's version with the same name is not it); fresh = it was about exactly what the version, notes and cases are now */
export function latestEval(context: Context, versionId: string): EvalRun | null {
  const row = context.db.prepare(`
    SELECT eval_runs.*, users.display_name FROM eval_runs JOIN users ON users.id = eval_runs.run_by
    WHERE project = ? AND workflow = ? AND version = ? ORDER BY eval_runs.run_at DESC, eval_runs.rowid DESC LIMIT 1
  `).get(context.project.id, context.project.workflowId || MADE_WORKFLOW, versionId) as EvalRow | undefined;
  if (!row) return null;
  const version = versionId === 'draft' ? draftOf(context).version : getVersion(context.project.workflowDir, versionId);
  const cases = readCases(context.project), results = JSON.parse(row.results) as CaseResult[], leftOut = notCovered(context.project, version);
  const known = new Set([...results, ...leftOut].map((r) => r.id));
  const fresh = row.fingerprint === printNow(context.project, version);
  // the latest app never says "a real AI" of a test kept before its calls were counted
  const llmMode = context.config.latest && proofOfRun({ llmMode: row.llm_mode, results }) === 'unknown' ? 'unknown' : row.llm_mode;
  return { id: row.id, version: row.version, passed: row.passed === 1, fresh, llmMode, runBy: row.display_name, runAt: row.run_at, ms: row.ms, results, notCovered: leftOut, addedAfter: cases.filter((c) => !known.has(c.id)).map((c) => c.id) };
}
