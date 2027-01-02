// Runs a workflow's steps in the order its flow lists them, and writes one SQL row per step.
// The runner knows no kind of step and no project by name: what a step does is in steps/kinds.ts.
// A round can stop at any step (a person, a client's AI, a long task) and go on from it, also after the app was closed: what the steps made is kept after each one, and a step that passed never runs again.
import { hideOrders } from './appAgents/shelf.ts';
import { inWords } from './forms.ts';
import type { Context } from './context.ts';
import type { Db } from './db.ts';
import { inTransaction } from './db.ts';
import { currentFollow } from './follow.ts';
import type { AskRequest, AskResult, Llm } from './llm.ts';
import { routeId, wasAsked } from './llm.ts';
import { move } from './jobState.ts';
import { clientAsk, ClientTurn, type Given } from './capability/turn.ts';
import { flowOf, type FlowStep, type Project } from './project.ts';
import { costOf, priceForAnswer } from './settings.ts';
import { newId, nowIso, Refusal, sha16 } from './util.ts';
import { aiFor, stepOn, type Version } from './versions.ts';
import type { CitedSentence } from './steps/cite.ts';
import { withAnswers, type Answer } from './steps/info.ts';
import { KINDS, newState, type RoundState, type Said, type Wait } from './steps/kinds.ts';
import { Stopped, type Lang, type MadeStep, type To } from './steps/made.ts';
import { ordersToAi, type Risk } from './steps/risk.ts';
import { valueOf, type Source } from './steps/tool.ts';

export type StepOutcome = {
  step: string;
  name: string;
  kind: FlowStep['kind'];
  ok: boolean | null; // null = not a pass/fail step (drafting, sorting, the gate)
  detail: string;
  input: string;    // what the step looked at: the prompt for an AI step, the draft and the rule for a code check
  output: string;   // what came out: the AI's answer, or the check's finding
  offsetMs: number; // when the step started, counted from the start of the round without the time it waited (for the timeline)
  ms: number;
  ask?: AskResult;
  path?: string;    // the way it took when it failed (onFail)
  failed?: true;    // the step the round stopped at; its ask, when the AI was really asked, has no answer and no known tokens
  heldUsd?: number; // failed, on an API way: the money held for the call, which is what it counts as (apiMoney.ts)
};

export type Execution = {
  draft: string; passed: boolean; steps: StepOutcome[];
  asking: string[];          // questions back to the customer: when there are any, the round stops before drafting
  risk: Risk | null;         // null = this version does not sort
  sentences: CitedSentence[] | null; // null = this version does not cite
  to: To | null;             // whom the answer goes to when a person must read it; null: whoever sent the job
  waiting: { step: string; wait: Wait } | null; // it stands at this step, with others after it. A gate that is the last step ends the round instead
  state: RoundState;
};

export type RoundInput = {
  message: string; version: Version;
  input?: Record<string, string>;              // what was filled in, by the id of the field; none for a job that is one message
  answers?: Answer[];                          // what the customer answered when asked
  feedback?: string | null; before?: string | null; // a second round: what the person asked to change, and the draft they read
  knownRisk?: Risk | null;                     // decided in an earlier round of the same job: not asked again
  from?: { step: string; state: RoundState; offsetMs: number }; // a round that goes on: the step it begins with, what the ones before it made
  lang?: Lang;                                 // of whoever receives the answer; none: Thai
  mostTries?: number;                          // how often one question may be asked at all
  passWaits?: true;                            // a trial with nobody there: what waits for a person goes on by itself
  job?: string;                                // the job it is for; none: a try
  files?: Record<string, string>;              // a try or a test: the file of a file field by its id, where the app keeps it (a try's upload, a case's file); a job reads its own uploads
  held?: unknown;                              // a test: the case as it is kept
  onStep?: (name: string) => void;             // tells the job page which step is running
  onDone?: (step: StepOutcome) => void;        // each step as it ends, the one that failed too, so none is lost when the round stops
  onKept?: (state: RoundState, next: string) => void; // after a step ended well: what is known now, and the step that comes
};

/** does this version run this step? onlyWhen: something the version turns on, or a mark an earlier step has set */
const runs = (step: FlowStep, version: Version, state: RoundState): boolean => !step.onlyWhen || Boolean((version.config as Record<string, unknown>)[step.onlyWhen]) || state.marks.includes(step.onlyWhen);

/** runs every step without touching SQL; used by real jobs, the Workflow playground and the recorder */
export async function executeSteps(base: Context, input: RoundInput): Promise<Execution> {
  const { version } = input, { config } = version, made = version.formatVersion === 2 ? base.llm.made : undefined, all = flowOf(base.project, version).steps, steps: StepOutcome[] = [];
  const keep = (step: StepOutcome) => { steps.push(step); input.onDone?.(step); };
  let asked: AskRequest | null = null; // what this step asked the AI last
  let heldUsd = 0;                     // and the API money held for that call
  let byClient: ReturnType<typeof clientAsk> | null = null; // a job from somebody's own AI: that one is asked, never the company's
  const llm: Llm = { ...base.llm, ask: (question) => { const request = { ...question, route: question.route ?? made }; asked = request; heldUsd = 0; return byClient ? byClient(request) : base.llm.ask({ ...request, onHold: (usd) => { heldUsd = usd; request.onHold?.(usd); } }); } };
  const context: Context = { ...base, llm }, answers = input.answers ?? [], message = withAnswers(input.message, answers);
  const state: RoundState = { ...newState(), ...input.from?.state }, began = Date.now() - (input.from?.offsetMs ?? 0);
  const at = { context, version, message, input: inWords(version.form, input.input ?? {}), answers, feedback: input.feedback, before: input.before, knownRisk: input.knownRisk, lang: input.lang ?? 'th', mostTries: input.mostTries ?? 1, job: input.job, files: input.files, held: input.held, codes: input.input ?? {} };
  const ended = (waiting: Execution['waiting'] = null): Execution => ({ draft: state.draft, passed: !state.asking.length && !waiting && state.failed === 0, steps, asking: state.asking, risk: state.risk, sentences: state.sentences, to: state.to, waiting, state });
  // What the workflow says it gives out (flow.json outputs) is what the last person reads and what the job gives. Without this a person approved the short answer of the last step and never saw the report it had made (real run J-MX8KTRUT)
  const declared = ((flowOf(base.project, version) as { outputs?: { id: string; name: string; from: string; must?: boolean }[] }).outputs ?? []), outputs = declared.filter((o) => !o.from.startsWith('file:'));
  let gaveOut = false;
  const giveOut = (): void => {
    // one that is declared, not marked as free (must: false), and empty is named, never left out in silence. An answer set beforehand takes the place of them all
    if (!gaveOut && !state.set) { const lost = declared.filter((o) => o.must !== false && (o.from.startsWith('file:') ? state.skipped?.includes(o.from.slice(5).split('.')[0]) : !valueOf(o.from as Source, at, state).trim())).map((o) => o.name || o.id); state.lost = lost.length ? lost : undefined; }
    // outputs that are only inputs are given out too when nothing else made an answer; one that is there is never replaced by what was sent in
    if (gaveOut || state.set || !outputs.length || (state.draft.trim() && !outputs.some((o) => /^(?:fact|answer):/.test(o.from)))) return; gaveOut = true;
    const rows = outputs.map((o) => ({ id: o.id, name: o.name, value: valueOf(o.from as Source, at, state).trim() })).filter((o) => o.value);
    state.outs = rows.length > 1 ? rows : undefined;
    if (rows.length) state.draft = rows.length === 1 ? rows[0].value : rows.map((o) => `${o.name}:\n${o.value}`).join('\n\n');
  };
  const start = !input.from ? 0 : input.from.step === END ? all.length : all.findIndex((s) => s.id === input.from!.step);
  if (start < 0) throw new Error(`ขั้น ${input.from!.step} ที่งานนี้ค้างอยู่ไม่มีใน workflow ของรุ่นนี้แล้ว`);
  if (state.read && !all.slice(start).some((x) => runs(x, version, state) && (!x.mapStep || stepOn(config, x.mapStep)))) gaveOut = true; // nothing runs after the last person, who has read it put together already: it goes out as they read it
  for (let i = start; i < all.length; i++) {
    const step = all[i];
    if (!runs(step, version, state)) { state.skipped = [...(state.skipped ?? []), step.id]; continue; }
    if (state.again) { if (step.id === state.again.gate) state.again = null; else if (!['local-script', 'gate'].includes(step.kind)) continue; } // one part made again: only the machine and the gates on the way have to do with it
    if (step.mapStep && !stepOn(config, step.mapStep)) {
      // a step this version does not turn on; but orders to the AI are looked for in every message, whatever the version
      const orders = step.kind === 'risk-sort' ? ordersToAi(message) : null;
      if (orders) {
        state.risk = orders;
        keep({ step: step.id, name: 'ตรวจข้อความสั่ง AI', kind: step.kind, ok: null, detail: `ทางเข้ม (โค้ดตัดสิน): ${orders.why}`, input: `ข้อความ:\n${message}`, output: orders.why, offsetMs: Date.now() - began, ms: 0 });
      }
      continue;
    }
    if (['gate', 'person'].includes(step.kind) && !all.slice(i + 1).some((x) => runs(x, version, state) && (!x.mapStep || stepOn(config, x.mapStep)))) giveOut();
    input.onStep?.(step.name);
    const started = Date.now(), offsetMs = started - began;
    const done = (ok: boolean | null, detail: string, { name = step.name, called, ...said }: Said) => {
      if (called && asked) said.ask = noAnswer(asked, llm, Date.now() - started);
      if (ok === false && said.path !== 'answer') state.failed += 1; // an answer set beforehand has taken the place of the bad one
      keep({ step: step.id, name, kind: step.kind, ok, detail, ...said, offsetMs, ms: said.ask?.ms ?? Date.now() - started });
    };
    asked = null;
    const given: Given[] = state.client?.step === step.id ? state.client.given : [], before = base.door === 'mcp' ? structuredClone(state) : null;
    if (before) { state.client = null; byClient = clientAsk(given); }
    try {
      const run = KINDS[step.kind];
      if (!run) throw new Refusal(`แอปนี้ไม่รู้จักขั้นชนิด "${step.kind}" (ขั้น ${step.name})`, 409);
      const stop = (await run({ ...at, done }, step, state) ?? {}) as { wait?: Wait; ask?: string[]; goto?: string };
      if (stop.ask) { state.asking = stop.ask; return ended(); }
      if (stop.goto) {
        const to = all.findIndex((s) => s.id === stop.goto);
        if (to <= i) throw new Refusal(`ขั้น ${step.name} ส่งต่อไปขั้นที่ไม่มี หรืออยู่ก่อนหน้า`, 409); // forward only: a round always comes to an end
        input.onKept?.(state, all[to].id); i = to - 1; continue;
      }
      const next = all.slice(i + 1).find((s) => runs(s, version, state) && (!s.mapStep || stepOn(config, s.mapStep))) ?? null;
      if (stop.wait && next && !(input.passWaits && stop.wait === 'person')) return ended({ step: step.id, wait: stop.wait });
      if (stop.wait && !next && stop.wait !== 'person') return ended({ step: step.id, wait: stop.wait }); // whoever does it is not done yet: the round is not over
      input.onKept?.(state, all[i + 1]?.id ?? END);
    } catch (error) {
      if (error instanceof ClientTurn && before) {
        // the step has done nothing yet: the round stands before it, with the question it asked
        Object.assign(state, before, { client: { step: step.id, given, open: { turn: newId('T'), no: error.no, of: step.id, system: error.request.system, prompt: error.request.prompt, schema: error.request.schema, since: nowIso() } } });
        return ended({ step: step.id, wait: 'client' });
      }
      if (error && typeof error === 'object') (error as { atStep?: string }).atStep ??= step.id; // for the log, which holds no words of the error (logs.ts)
      if (error instanceof Stopped) error.unseen = state.unseen;
      if (error instanceof Stopped && error.said) throw error; // its row says why already
      keep({ ...failedStep(step, error, asked, llm, offsetMs, Date.now() - started), ...(asked && heldUsd ? { heldUsd } : {}) });
      throw error;
    }
  }
  giveOut();
  return ended();
}

/** the step a round stopped at, as it is kept: what was sent and what went wrong */
function failedStep(step: FlowStep, error: unknown, asked: AskRequest | null, llm: Llm, offsetMs: number, ms: number): StepOutcome {
  const why = messageOf(error);
  const ask = asked && wasAsked(error) ? noAnswer(asked, llm, ms) : undefined;
  return { step: step.id, name: step.name, kind: step.kind, ok: null, failed: true, detail: `หยุดที่ขั้นนี้: ${why}`, input: asked ? hideOrders(`คำสั่งระบบ:\n${asked.system}\n\nข้อความที่ส่ง:\n${asked.prompt}`) : '', output: `ไม่ได้คำตอบ: ${why}`, offsetMs, ms, ask, ...(error instanceof Stopped ? { path: 'stop' } : {}) };
}
/** a call that was made and brought nothing: it has its way and model, and no tokens, for they are not known */
function noAnswer(asked: AskRequest, llm: Llm, ms: number): AskResult {
  const route = asked.route ?? llm.route;
  return { answer: {}, tokensIn: 0, tokensOut: 0, ms, mode: routeId(route), brand: route.brand, effort: asked.effort, model: asked.model, note: '', command: '', sent: { system: asked.system, prompt: asked.prompt } };
}

/** the AI calls one round of a version may make, and whether any goes a way paid per use: what a limit holds for a job (quota.ts) */
export type Need = { calls: number; api: boolean };
export function roundNeed(context: { llm: Llm; door?: 'mcp' }, project: Project, version: Version): Need {
  if (context.door === 'mcp') return { calls: 0, api: false }; // the person's own AI answers: nothing of the company's is used
  const { config } = version;
  const need: Need = { calls: 0, api: false }, made = version.formatVersion === 2 ? context.llm.made : context.llm.route;
  for (const step of flowOf(project, version).steps) {
    const calls = askedBy(step);
    if (calls) { if (made.way !== 'stand-in') need.calls += calls; if (made.way === 'api') need.api = true; continue; }
    const part = step.kind === 'llm-judge' ? 'judge' : step.kind === 'llm-draft' || step.kind === 'risk-sort' ? 'draft' : null;
    if (!part || (step.onlyWhen && !(config as Record<string, unknown>)[step.onlyWhen]) || (step.mapStep && !stepOn(config, step.mapStep))) continue;
    need.calls += 1;
    if ((aiFor(config, part).route ?? made).way === 'api') need.api = true;
  }
  if (made.way === 'stand-in') need.calls = 0; // it is no AI: no limit is about it
  return need;
}
/** the calls one step of a made workflow makes: a check asks an AI only for the rule that says so */
const askedBy = (step: FlowStep): number => { const s = step as MadeStep; return s.kind === 'ai' ? 1 : s.kind === 'check' ? (s.rules ?? []).filter((r) => r.rule === 'ai-reads').length : ['sort', 'ask'].includes(s.kind) && s.by === 'ai' ? 1 : 0; };
/** does any step of this version ask an AI? Then only answers of a real one show how good it is */
export const asksAi = (project: Project, version: Version): boolean => flowOf(project, version).steps.some((s) => askedBy(s) > 0 || ['llm-draft', 'llm-judge', 'risk-sort'].includes(s.kind));

// ---------- a round of a job, in SQL ----------

type JobOfRound = { id: string; message: string; input?: Record<string, string> };
type Extra = { lang?: Lang; mostTries?: number; answers?: Answer[]; feedback?: string | null; before?: string | null; knownRisk?: Risk | null };
export type RoundEnd = { runId: string; passed: boolean; asking: string[]; waiting: Execution['waiting']; to: To | null };
type OpenRun = { id: string; at_step: string; wait: Wait | null; kept: string; version: string; feedback: string | null };

/** the round of a job that has begun and not ended, and kept what it did: it goes on, a new one is not begun */
export const openRun = (db: Db, jobId: string): OpenRun | undefined =>
  db.prepare("SELECT id, at_step, wait, kept, version, feedback FROM runs WHERE job_id = ? AND state = 'running' AND at_step IS NOT NULL AND kept IS NOT NULL ORDER BY round DESC LIMIT 1").get(jobId) as OpenRun | undefined;

/**
 * one round of a job: a runs row, then a steps row for each step, then the result. A round that stopped goes on where it stood (openRun).
 * The round also keeps what a person asked to change (feedback), the sources of the sentences, the questions back, and the risk.
 */
export async function runJobRound(context: Context, job: JobOfRound, version: Version, round: number, extra: Extra = {}): Promise<RoundEnd> {
  const { db } = context, open = openRun(db, job.id), runId = open?.id ?? newId('R'), follow = currentFollow();
  if (!open) {
    const notesUsed = Object.entries(version.notes).map(([name, note]) => ({ name, hash: note.hash }));
    db.prepare(`INSERT INTO runs (id, job_id, round, workflow, version, notes_used, llm_mode, state, started_at, feedback, follow)
                VALUES (?, ?, ?, ?, ?, ?, ?, 'running', ?, ?, ?)`)
      .run(runId, job.id, round, context.project.workflowId, version.id, JSON.stringify(notesUsed), modeOf(context, version), nowIso(), extra.feedback ?? null, follow);
  }
  const last = db.prepare('SELECT COUNT(*) AS n, MAX(offset_ms + ms) AS ms FROM steps WHERE run_id = ?').get(runId) as { n: number; ms: number | null };
  try {
    const onStep = (name: string) => { db.prepare('UPDATE jobs SET step_now = ? WHERE id = ?').run(name, job.id); };
    const write = stepWriter(context, runId, last.n, follow);
    // kept with the row of the step, so a stop between the two cannot run a step twice
    let made: StepOutcome[] = [];
    const flush = (state?: RoundState, next: string = END) => {
      if (!made.length && !state) return;
      inTransaction(db, () => { made.forEach(write); if (state) db.prepare('UPDATE runs SET at_step = ?, wait = NULL, kept = ?, draft = COALESCE(?, draft) WHERE id = ?').run(next, JSON.stringify(state), state.draft || null, runId); });
      made = [];
    };
    let result: Execution;
    try {
      result = await executeSteps(context, { message: job.message, input: job.input, version, job: job.id, ...extra, ...(open && !open.feedback ? { feedback: null, before: null } : {}), ...(open ? { from: { step: open.at_step, state: JSON.parse(open.kept) as RoundState, offsetMs: last.ms ?? 0 } } : {}), onStep, onDone: (s) => made.push(s), onKept: flush });
    } catch (error) { flush(); throw error; }
    if (result.risk) db.prepare('UPDATE jobs SET risk = ?, risk_why = ?, risk_by = ? WHERE id = ?').run(result.risk.level, result.risk.why, result.risk.by, job.id);
    if (result.waiting) {
      flush();
      db.prepare('UPDATE runs SET at_step = ?, wait = ?, kept = ?, draft = ?, passed = ?, citations = ? WHERE id = ?')
        .run(result.waiting.step, result.waiting.wait, JSON.stringify(result.state), result.draft || null, result.state.failed ? 0 : 1, result.sentences ? JSON.stringify(result.sentences) : null, runId);
      return { runId, passed: false, asking: [], waiting: result.waiting, to: result.to };
    }
    flush();
    if (result.asking.length) {
      // no draft this round: the queue keeps the questions and moves the job to "asking" in one transaction
      db.prepare(`UPDATE runs SET state = 'done', ended_at = ?, at_step = NULL, wait = NULL, kept = NULL WHERE id = ?`).run(nowIso(), runId);
      return { runId, passed: false, asking: result.asking, waiting: null, to: null };
    }
    db.prepare(`UPDATE runs SET state = 'done', draft = ?, passed = ?, citations = ?, ended_at = ?, at_step = NULL, wait = NULL, kept = ? WHERE id = ?`)
      .run(result.draft, result.passed ? 1 : 0, result.sentences ? JSON.stringify(result.sentences) : null, nowIso(), result.state.machine ? JSON.stringify(result.state) : null, runId); // kept: one part of it may be asked for again (local/again.ts)
    return { runId, passed: result.passed, asking: [], waiting: null, to: result.to };
  } catch (error) {
    db.prepare(`UPDATE runs SET state = 'failed', error = ?, ended_at = ?, at_step = NULL, wait = NULL, kept = NULL WHERE id = ?`).run(messageOf(error), nowIso(), runId);
    throw error;
  }
}

/** one row per step. The price is copied into each row, so changing the price later does not rewrite history */
function stepWriter({ db }: Pick<Context, 'db'>, runId: string, from: number, follow: string | null): (s: StepOutcome) => void {
  let position = from;
  const insert = db.prepare(`INSERT INTO steps (run_id, position, step, name, kind, ok, detail, input_text, output_text, offset_ms, ms,
                               tokens_in, tokens_out, price_in_per_mtok, price_out_per_mtok, cost_usd, llm_mode, model, brand, effort, failed, path, follow)
                             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
  return (s) => {
    const tokensIn = s.ask?.tokensIn ?? 0, tokensOut = s.ask?.tokensOut ?? 0, price = s.ask ? priceForAnswer(db, s.ask) : null;
    insert.run(runId, position++, s.step, s.name, s.kind, s.ok === null ? null : s.ok ? 1 : 0, s.detail, s.input, s.output, s.offsetMs, s.ms,
      tokensIn, tokensOut, price?.input ?? null, price?.output ?? null, s.heldUsd ?? costOf(price, tokensIn, tokensOut), s.ask?.mode ?? null, s.ask?.model ?? null, s.ask?.brand ?? null, s.ask?.effort ?? null, s.failed ? 1 : 0, s.path ?? null, follow);
  };
}

/**
 * What a round waited for is there: the job goes back in line, and its round goes on with the step after. Called by whoever did the part:
 *   a person    what they decided (jobDecide.ts); change: their own words in the place of the draft
 *   client, task   the result of the step itself, which gets its row now: { ok, detail, output, ms }
 * from: the state the job stands in ('waiting' for a person, 'running' for a task that ran beside the worker)
 */
export function goOn(context: Pick<Context, 'db' | 'queue'> & { project: Project; config?: Context['config'] }, jobId: string, version: Version, part: { draft?: string; marks?: string[]; row?: { ok: boolean | null; detail: string; input?: string; output: string; ms?: number } }, from: 'waiting' | 'running' = 'waiting'): void {
  const { db } = context, open = openRun(db, jobId);
  if (!open?.wait) throw new Refusal('งานนี้ไม่ได้หยุดรออยู่ที่ขั้นไหนแล้ว', 409);
  const steps = flowOf(context.project, version).steps, at = steps.findIndex((s) => s.id === open.at_step), here = steps[at], next = steps[at + 1]?.id ?? null, state = { ...newState(), ...JSON.parse(open.kept) as RoundState };
  if (part.draft !== undefined) { state.draft = part.draft; state.failed = 0; state.set = false; } // a person's own words, which code has checked (jobDecide.ts)
  if (open.wait === 'person') state.read = state.machine ? null : { to: JSON.stringify(state.to ?? { who: 'sender' }), draft: state.draft };
  state.to = null; state.does = ''; state.list = false; state.prior = null;
  if (part.marks) state.marks = [...new Set([...state.marks, ...part.marks])];
  if (part.row?.ok === false) state.failed += 1;
  if (part.row && here) {
    const last = db.prepare('SELECT COUNT(*) AS n, MAX(offset_ms + ms) AS ms FROM steps WHERE run_id = ?').get(open.id) as { n: number; ms: number | null };
    stepWriter(context, open.id, last.n, currentFollow())({ step: here.id, name: here.name, kind: here.kind, input: '', ...part.row, offsetMs: last.ms ?? 0, ms: part.row.ms ?? 0 });
  }
  // the last step: the round has nothing more to run, and ends as every round does, the next time the worker takes the job
  db.prepare('UPDATE runs SET at_step = ?, wait = NULL, kept = ?, draft = ? WHERE id = ?').run(next ?? END, JSON.stringify(state), state.draft || null, open.id);
  move(db, jobId, [from], 'queued', { queued_at: nowIso() });
}
/** at_step of a round whose steps are all done and that only has to be closed */
export const END = '(end)';

export const draftHash = (draft: string): string => sha16(draft);

export const messageOf = (error: unknown): string => (error instanceof Error ? error.message : String(error)).slice(0, 300);

/** the way the draft step of this version asks: the one chosen on the map, or the machine's default */
function modeOf(context: Context, version: Version): string {
  if (context.door === 'mcp') return 'client';
  const chosen = aiFor(version.config, 'draft').route;
  return chosen ? routeId(chosen) : version.formatVersion === 2 ? routeId(context.llm.made) : context.llm.mode;
}
