// A job of the company done by a person's own AI, one step at a time: what each tool does (the tools themselves, and what they are called, are in tools.ts).
// Touchstone hands out only the step that is due, checks what comes back with code, and keeps the record. What a client sends is data: it is never run, and never a decision. A person decides in Touchstone.
import { isForAnother } from '../ai/recorded.ts';
import { isPaused, PAUSED, visibleProjects } from '../access.ts';
import type { User } from '../auth.ts';
import type { AppContext, Context } from '../context.ts';
import { createJob, getJobFor, waitsForOf, type JobRow } from '../jobs.ts';
import { answer as answerQuestions } from '../jobDecide.ts';
import { move, stoppedBy } from '../jobState.ts';
import { dropUpload } from '../uploads.ts';
import { freshen, notReady } from '../local/ready.ts';
import { checked, inEnglish } from './english.ts';
import { listOutputs } from '../outputs.ts';
import { lastFiles } from '../local/view.ts';
import { inTransaction } from '../db.ts';
import { VERSION_OF_JOB } from '../versions.ts';
import { flowOf } from '../project.ts';
import { getVersion } from '../versions.ts';
import { openRun } from '../workflow.ts';
import type { RoundState } from '../steps/kinds.ts';
import { nowIso } from '../util.ts';
import { mayByMcp } from './grants.ts';
import { capabilityOf, capabilitiesFor, opens } from './list.ts';
import { handedOf, takeHanded, wrongGiven } from './handed.ts';
import { McpRefusal } from './refuse.ts';
import { pageOf, provedAt, rulesAt, sessionAt, sessionCapability, sessionOf } from './session.ts';
import type { SaidOf } from '../studio/proof.ts';
import { misfit, MOST_ANSWER, type ClientState } from './turn.ts';

/** who calls: the person of the key, what the key opens, and the program, as it says itself */
export type Caller = { keyId: string; user: User; scopes: string[]; client: string };
const SETTLES = 20_000; // how long a call waits for the steps that code does after an answer; what takes longer is asked for with job_status

/** the project of an app, seen by this person through this key: their company's, open to them at this door, and in the key */
export function appFor(context: AppContext, who: Caller, app: unknown): Context {
  const s = sessionOf(context.db, who.keyId); if (s) return sessionAt(context, who, s, app); // the key of a test session: that one draft
  const project = context.projects().find((p) => p.id === app);
  if (!project) throw new McpRefusal('not_found', 'This app was not found.');
  if (isPaused(context.db, project.id) && opens(who.scopes, project.id)) throw new McpRefusal('app_paused', PAUSED);
  if (!visibleProjects(context.db, who.user, [project]).length) throw new McpRefusal('not_found', 'This app was not found.');
  if (!mayByMcp(context.db, who.user, project.id)) throw new McpRefusal('door_closed', `“${project.name}” is not open for use from your own AI yet. You can still use it in dotline.`);
  if (!opens(who.scopes, project.id)) throw new McpRefusal('no_scope', `This key does not open “${project.name}”. Make a new key that includes it.`);
  return { ...context, project, door: 'mcp', keyId: who.keyId };
}
/** a job this person began by MCP; anything else is not found, so that nothing is told of it */
function jobFor(context: AppContext, who: Caller, id: unknown): { at: Context; job: JobRow } {
  if (sessionOf(context.db, who.keyId)) { const own = context.db.prepare('SELECT project FROM jobs WHERE id = ? AND key_id = ? AND trial = 1').get(String(id ?? ''), who.keyId) as { project: string } | undefined; if (!own) throw new McpRefusal('not_found', 'This job was not found.'); const at = appFor(context, who, own.project); return { at, job: getJobFor(at, who.user, String(id)) }; }
  const row = context.db.prepare('SELECT project FROM jobs WHERE id = ? AND created_by = ? AND trial = 0').get(String(id ?? ''), who.user.id) as { project: string } | undefined;
  if (!row) throw new McpRefusal('not_found', 'This job was not found.');
  const at = appFor(context, who, row.project);
  return { at, job: getJobFor(at, who.user, String(id)) };
}

const openedBy = (context: AppContext, who: Caller) => { const s = sessionOf(context.db, who.keyId); return s ? [sessionCapability(sessionAt(context, who, s, s.project), s)] : capabilitiesFor(context, who.user).filter((c) => opens(who.scopes, c.id)); };
export const appsList = (context: AppContext, who: Caller) => ({
  apps: openedBy(context, who).map((c) => ({ app: c.id, name: c.name, about: c.about, release: c.releaseId, schema_version: c.schemaVersion, ...(c.trial ? { on_trial: true } : {}), inputs: c.inputs })),
});

export async function jobStart(context: AppContext, who: Caller, args: Record<string, unknown>) {
  const at = appFor(context, who, args.app), session = sessionOf(at.db, who.keyId), now = session ? sessionCapability(at, session) : capabilityOf(at, at.project);
  if (!now) throw new McpRefusal('app_closed', `“${at.project.name}” takes no new jobs now.`);
  await freshen(at); // a script that was changed since it was allowed is found now, not after the job was taken
  if (notReady(at, at.project, now.releaseId)) throw new McpRefusal('app_closed', `“${at.project.name}” takes no jobs yet: a script of it cannot run on this computer.`);
  if (args.schema_version !== now.schemaVersion) throw new McpRefusal('schema_old', `The form of “${at.project.name}” has changed. Ask your AI to read the list of apps again.`);
  const inputs = (args.inputs && typeof args.inputs === 'object' && !Array.isArray(args.inputs) ? args.inputs : {}) as Record<string, unknown>, strange = Object.keys(inputs).find((k) => !Object.hasOwn((now.inputs as { properties: object }).properties, k));
  if (strange) throw new McpRefusal('bad_input', `The form has no input “${strange.slice(0, 40)}”.`, `There is no input "${strange.slice(0, 40)}". Use only those apps_list gives.`);
  const given = takeHanded(at, who.user.id, getVersion(at.project.workflowDir, now.releaseId), inputs, session !== null); let id: string;
  try { ({ id } = createJob(at, who.user, { ...(at.project.made ? { app: 'main', input: given.inputs } : { message: inputs.message }), requestId: args.request_id }, session?.id ?? null)); }
  finally { for (const x of given.made) dropUpload(at, x); } // what went into no job (refused, or the same request again) is not kept; what is in one stays
  return settled(at, who, id);
}

/** the step that is due, with everything the client needs for it and nothing of the ones after it */
export async function stepNext(context: AppContext, who: Caller, args: Record<string, unknown>) {
  const { at } = jobFor(context, who, args.job), now = await settled(at, who, String(args.job)), open = turnOf(at, String(args.job));
  if (!open) return now;
  const files = handedOf(at, String(args.job)).map(({ field, file }) => ({ field, ...file }));
  const s = sessionOf(at.db, who.keyId), rules = s ? rulesAt(at, s, open.of).map((r) => r.rule) : [];
  return { ...now, ...(files.length ? { files } : {}), ...(rules.length ? { rules } : {}), turn: open.turn, instructions: open.system, content: open.prompt, answer_schema: open.schema, submit: 'Do this step yourself, then call step_submit with this turn and an answer that fits answer_schema. Do nothing else.' };
}

export async function stepSubmit(context: AppContext, who: Caller, args: Record<string, unknown>) {
  const { at, job } = jobFor(context, who, args.job), { db } = at, open = openRun(db, job.id), state = job.state === 'running' && open?.wait === 'client' ? JSON.parse(open.kept) as RoundState : null, due = state?.client?.open ?? null, turn = String(args.turn ?? '');
  if (!due || due.turn !== turn) {
    const before = db.prepare("SELECT 1 FROM mcp_calls WHERE job_id = ? AND tool = 'step_submit' AND result = 'ok' AND json_extract(arguments, '$.turn') = ?").get(job.id, turn);
    if (before || takenIn(db).has(turn)) throw new McpRefusal('already_submitted', 'This step was answered already; it takes no second answer.');
    throw due ? new McpRefusal('out_of_order', 'The answer was for another step than the one that is due.') : new McpRefusal('not_waiting', 'This job is not waiting for your AI.');
  }
  if (Buffer.byteLength(JSON.stringify(args.answer ?? null)) > MOST_ANSWER) throw new McpRefusal('too_big', 'The answer is larger than 256 KB.', undefined, 413);
  const bad = misfit(args.answer, due.schema) ?? wrongGiven(due.schema, args.answer);
  if (bad) throw new McpRefusal('bad_answer', 'Your AI answered in another shape than was asked for.', `${bad}. Correct it and submit the same turn again.`);
  const said = saidIn(args.said), s = sessionOf(db, who.keyId), proof = s ? provedAt(at, s, due.of, args.answer as Record<string, unknown>, said) : null; // a test session: the word of the AI and the check, kept together (../studio/sessions.ts shows them)
  const client: ClientState = { step: due.of, given: [...state!.client!.given, { answer: args.answer as Record<string, unknown>, ms: Math.max(0, Date.now() - Date.parse(due.since)), by: who.client }], open: null };
  inTransaction(db, () => {
    const { changes } = db.prepare("UPDATE runs SET wait = NULL, kept = ? WHERE id = ? AND wait = 'client'").run(JSON.stringify({ ...state, client }), open!.id);
    if (Number(changes) !== 1) throw new McpRefusal('already_submitted', 'This step was answered already; it takes no second answer.');
    if (proof) db.prepare("INSERT INTO job_events (job_id, task_id, at, kind, user_id, unit, ms, more) VALUES (?, NULL, ?, 'proof', ?, NULL, NULL, ?)").run(job.id, nowIso(), who.user.id, JSON.stringify({ run: open!.id, step: due.of, proof }));
    move(db, job.id, ['running'], 'queued', { queued_at: nowIso(), step_now: null });
  });
  const taken = takenIn(db); taken.add(turn); if (taken.size > 500) taken.delete(taken.values().next().value as string);
  at.queue.kick();
  return settled(at, who, job.id);
}
/** what the AI says of the rules it was given. It is its own word: kept, shown apart, and never a pass */
function saidIn(x: unknown): SaidOf[] {
  if (x === undefined || x === null) return [];
  const ok = Array.isArray(x) && x.length <= 100 && x.every((o) => o && typeof o === 'object' && typeof o.rule === 'string' && typeof o.holds === 'boolean' && typeof o.words === 'string');
  if (!ok) throw new McpRefusal('bad_answer', 'Your AI answered in another shape than was asked for.', '"said" is a list of { rule, holds, words }: the rule in the words step_next gave, true or false, and one short sentence. Correct it and submit the same turn again.');
  return (x as SaidOf[]).map(({ rule, holds, words }) => ({ rule, holds, words: words.slice(0, 500) }));
}
/** the turns handed in a moment ago: the row of a call is written when the call ends, and a second one may come before that */
const lately = new WeakMap<object, Set<string>>();
const takenIn = (db: object): Set<string> => lately.get(db) ?? lately.set(db, new Set()).get(db) as Set<string>;

/** what the person said to the questions back: { id of the question: their words } */
export async function jobAnswer(context: AppContext, who: Caller, args: Record<string, unknown>) {
  const { at, job } = jobFor(context, who, args.job);
  if (job.state !== 'asking') throw new McpRefusal('not_waiting', 'This job no longer waits for an answer.');
  answerQuestions(at, who.user, job.id, { answers: args.answers });
  return settled(at, who, job.id);
}
export const jobStatus = (context: AppContext, who: Caller, args: Record<string, unknown>) => { const { at, job } = jobFor(context, who, args.job); return statusOf(at, who, job.id); };

export function jobResult(context: AppContext, who: Caller, args: Record<string, unknown>) {
  const { at, job } = jobFor(context, who, args.job);
  if (!['approved', 'sent'].includes(job.state)) throw new McpRefusal('not_decided', 'There is no result yet: a person has to read it and decide in dotline first.');
  const last = at.db.prepare(`SELECT approvals.run_id AS run, approvals.edited_text AS edited, approvals.decided_at AS at, users.display_name AS by, runs.draft, runs.version FROM approvals JOIN runs ON runs.id = approvals.run_id JOIN users ON users.id = approvals.decided_by
    WHERE approvals.job_id = ? AND decision = 'approve' ORDER BY approvals.id DESC LIMIT 1`).get(job.id) as { run: string; edited: string | null; at: string; by: string; draft: string | null; version: string };
  const kept = last.edited === null ? notFresh(at, last.run) : null, words = last.edited ?? last.draft ?? '', files = givenBy(at, job.id).length;
  return { job: job.id, release: last.version, result: words ? (kept ? `[${kept.mark}]\n\n${words}` : words) : null, ...(words ? {} : { note: 'This job gives files and no words. Call job_files.' }), edited_by_a_person: last.edited !== null, decided_by: last.by, decided_at: last.at, files, ...(job.mark ? { mark: job.mark } : {}), ...(kept ? { warning: kept.english, tell_the_person: kept.person } : {}) };
}
/** words that no AI wrote for this job just now: recorded earlier, or from the stand-in of this machine. They never leave as if they were; and what was recorded for another message does not leave at all.
 *  Of a round whose words a person wrote themselves nothing is said: those are theirs */
function notFresh({ db }: AppContext, run: string): { mark: string; english: string; person: string } | null {
  const steps = db.prepare("SELECT detail, llm_mode AS mode FROM steps WHERE id IN (SELECT MAX(id) FROM steps WHERE run_id = ? AND kind IN ('llm-draft', 'ai') AND failed = 0 AND llm_mode IS NOT NULL GROUP BY step)").all(run) as { detail: string | null; mode: string }[]; // of a step that was done twice, what it said last
  if (steps.some((s) => isForAnother(s.detail))) throw new McpRefusal('not_this_answer', 'The answer of this job was recorded for another message, not for yours, so it was not given to your AI. Do not use it.');
  if (steps.some((s) => s.mode === 'stand-in')) return { mark: 'Words of a stand-in on this computer, not of a real AI. Not for use', english: 'These words come from the stand-in of dotline, not from an AI. They only show how the app works. Do not use them as an answer, and say so.', person: 'The words of this job come from a stand-in on this computer, not from a real AI. They only show how the app works.' };
  return steps.some((s) => s.mode === 'recorded') ? { mark: 'A recorded answer. No AI was asked', english: 'These words were recorded earlier and replayed; no AI was asked for this job. Say so when you pass them on.', person: 'The words of this job were recorded earlier; no AI was asked. Read them before you use them.' } : null;
}
/** what the job gives: of a job of this machine the files of its last step, not what was made on the way or made again since */
const givenBy = ({ config, db }: AppContext, id: string) => { const last = lastFiles(db, id).map((f) => f.name), all = listOutputs(config, id); return last.length ? all.filter((f) => last.includes(f.name)) : all; };
export function filesOf(context: AppContext, who: Caller, args: Record<string, unknown>) {
  const { at, job } = jobFor(context, who, args.job);
  if (!['approved', 'sent'].includes(job.state)) throw new McpRefusal('not_decided', 'There are no files yet: a person has to look and decide in dotline first.');
  const last = at.db.prepare("SELECT run_id AS run, edited_text AS edited FROM approvals WHERE job_id = ? AND decision = 'approve' ORDER BY id DESC LIMIT 1").get(job.id) as { run: string; edited: string | null } | undefined, kept = last && last.edited === null ? notFresh(at, last.run) : null;
  return { at, job, files: givenBy(at, job.id), ...(kept ? { warning: kept.english, tell_the_person: kept.person } : {}) };
}

// ---------- where a job stands ----------
const STOPPED = 'This job has stopped. Its page says why.';
const turnOf = ({ db }: AppContext, id: string) => { const open = openRun(db, id), { state } = db.prepare('SELECT state FROM jobs WHERE id = ?').get(id) as { state: string }; return state === 'running' && open?.wait === 'client' ? (JSON.parse(open.kept) as RoundState).client?.open ?? null : null; };
const busy = ({ db }: AppContext, id: string): boolean => { const row = db.prepare("SELECT state, (SELECT wait FROM runs WHERE job_id = jobs.id AND state = 'running' ORDER BY round DESC LIMIT 1) AS wait FROM jobs WHERE id = ?").get(id) as { state: string; wait: string | null }; return row.state === 'queued' || (row.state === 'running' && !row.wait); };

/** waits a little until code has done what comes next, so that one call says what the client has to do now */
async function settled(at: Context, who: Caller, id: string) {
  for (const until = Date.now() + SETTLES; busy(at, id) && Date.now() < until;) await new Promise((r) => { setTimeout(r, 25); });
  return statusOf(at, who, id);
}
function statusOf(at: Context, who: Caller, id: string) {
  const { db, config } = at, job = getJobFor(at, who.user, id), turn = turnOf(at, id), open = openRun(db, id), release = (db.prepare(`SELECT COALESCE(${VERSION_OF_JOB}, (SELECT runs.version FROM runs WHERE runs.job_id = jobs.id ORDER BY runs.round DESC LIMIT 1)) AS version FROM jobs WHERE id = ?`).get(id) as { version: string | null }).version;
  const session = at.trial ? sessionOf(db, who.keyId) : null, page = session ? pageOf(config, at.project.company, session) : null, base = { job: id, app: job.project, release, ...(page ? { page } : {}) }; // only a test session has a page of today
  const say = (state: string, next: string, more: object = {}) => ({ ...base, state, ...more, next });
  if (turn) { const steps = flowOf(at.project, getVersion(at.project.workflowDir, release!)).steps, n = steps.findIndex((s) => s.id === turn.of); return say('step_due', 'Call step_next to get the step, do it, and submit it.', { step: n + 1, of_steps: steps.length }); }
  switch (job.state) {
    case 'running': return open?.wait === 'task' ? say('machine_working', 'The company\'s machine is working on it. This can take long. Tell the person, and call job_status later; do not wait in a loop.') : say('working', 'Code is working on it. Call job_status in a moment.');
    case 'queued': return say('working', 'It is in line. Call job_status in a moment.');
    case 'asking': return say('needs_answers', 'Ask the person these questions, word for word, and send what they say with job_answer. Do not answer for them.', { questions: db.prepare('SELECT id, question FROM job_questions WHERE job_id = ? AND answer IS NULL ORDER BY position').all(id).map((q) => ({ ...q })) });
    case 'waiting': { const other = waitsForOf(at, at.project.company, job); return say('waits_for_a_person', other ? `${other} must read it in dotline. Tell the person that; nobody else can decide.` : `${page ? 'Tell the person to open the page, read it and decide there.' : 'Tell the person that it waits for their yes in dotline.'} You cannot decide for them. When they have, call job_result.`, { waits_for: other ?? 'the person who sent it' }); }
    case 'approved': case 'sent': return say('done', 'A person has approved it. Call job_result, and job_files when there are files.');
    default: return say('stopped', 'It stopped and will not go on by itself. Tell the person why.', { tell_the_person: stoppedBy(job) === 'sender' ? 'You stopped this job. You can continue it on its page.' : stoppedBy(job) === 'team' ? 'The team that looks after it stopped this job.' : inEnglish(checked(job.told) || STOPPED, STOPPED) });
  }
}
