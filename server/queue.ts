// The queue is the jobs table itself: state 'queued' rows, taken oldest first by one worker.
// One worker means two jobs never draft at the same time, so they cannot fight over the AI.
// An AI that does not answer in time: the job goes to the end of the line and is tried again, at most 2 more times;
// then it is set aside ("held") for an engineer, and the next job goes on. Any other failure is set aside at once (trying again would not help).
import type { AppContext, Context } from './context.ts';
import { forTrial, getLive, getVersion, VERSION_OF_JOB } from './versions.ts';
import { messageOf, openRun, runJobRound } from './workflow.ts';
import { companyOf, ownerIdOf } from './access.ts';
import { inCompany } from './companyScope.ts';
import { inTransaction, type Db } from './db.ts';
import { COMPANY_RESTS } from './access.ts';
import { feedBatches } from './batch.ts';
import { withCompanyAi } from './companyAi.ts';
import { Stopped, type Lang, type To } from './steps/made.ts';
import { move } from './jobState.ts';
import { following, newFollow } from './follow.ts';
import { writeLine } from './logs.ts';
import { AiTimeout, forRecordings, NoRecording, type Llm } from './llm.ts';
import { shareOf } from './ai/realCalls.ts';
import { RouteUnavailable } from './ai/types.ts';
import { nowIso, Refusal } from './util.ts';

type QueuedJob = { id: string; message: string; input_json: string | null; follow: string | null; door: 'web' | 'mcp'; created_by: number; project: string; attempts: number; version: string | null };

export const MAX_TRIES = 3;
/** a call on the account of this machine is counted against a share somebody gave (ai/realCalls.ts): it is never made again by itself */
export const triesOf = (context: Pick<AppContext, 'config' | 'llm'>): number => (context.llm.once || (context.llm.mode === 'claude-local' && shareOf(context.config, 'claude') !== null) || (context.llm.made.way === 'account' && shareOf(context.config, context.llm.made.brand) !== null) ? 1 : MAX_TRIES);

/** every AI call of a job may take aiTimeoutMs at most; after that it counts as a try that ran out of time */
function withTimeout(llm: Llm, usual: number): Llm {
  return {
    ...llm,
    ask: (request) => {
      let timer: ReturnType<typeof setTimeout> | undefined;
      const ms = request.timeoutMs ?? usual; // a step that was given its own limit
      const late = new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new AiTimeout(`AI ไม่ตอบใน ${Math.round(ms / 1000)} วินาที (หมดเวลา)`)), ms); });
      return Promise.race([llm.ask({ ...request, timeoutMs: ms }), late]).finally(() => clearTimeout(timer));
    },
  };
}

const isRunning = (context: Context, id: string): boolean =>
  (context.db.prepare('SELECT state FROM jobs WHERE id = ?').get(id) as { state: string } | undefined)?.state === 'running';

/** what an engineer reads when recorded answers have nothing for a job, and what to do about it */
function missingRecording(context: Context, error: NoRecording): string {
  return `ไม่มีคำตอบที่อัดไว้สำหรับข้อความนี้ในโปรเจกต์ "${context.project.name}" (ขั้น ${error.purpose}) แอปนี้ตั้งให้ใช้คำตอบที่อัดไว้ ทำต่อได้ 2 ทาง: ผู้ดูแลเลือก AI จริงที่หน้า "AI ที่ใช้ได้" หรืออัดคำตอบของข้อความนี้เพิ่มในโฟลเดอร์ recorded ของโปรเจกต์ แล้วกดลองใหม่`;
}

/** whom a job waits for, as its row keeps it: nobody named = whoever sent it */
function waitsOf({ db, project }: Context, to: To | null): { waits_user: number | null; waits_dept: string | null; waits_from: number | null } {
  const reader = to?.who === 'person' ? db.prepare('SELECT id, active FROM users WHERE username = ?').get(to.user) as { id: number; active: number } | undefined : undefined, gone = Boolean(reader && !reader.active); // somebody who has left: it goes to the owner of the workflow (readers.ts)
  return { waits_user: gone ? ownerIdOf(db, project.id) : reader?.id ?? null, waits_dept: to?.who === 'department' ? to.id : null, waits_from: gone ? reader!.id : null };
}
/** the language somebody reads, once a person may choose one (users.lang); Thai until then */
export function langOf(db: Db, userId: number): Lang {
  try { return (db.prepare('SELECT lang FROM users WHERE id = ?').get(userId) as { lang: string } | undefined)?.lang === 'en' ? 'en' : 'th'; } catch { return 'th'; }
}

/** what stopped a round, in a word for the log: never the words of the error, which may quote the message or the draft */
const whyOf = (error: unknown): string => (error instanceof Stopped ? error.kind : ranOutOfTime(error) ? 'ai-timeout' : error instanceof NoRecording ? 'no-recording' : error instanceof RouteUnavailable ? 'no-way-to-the-ai' : error instanceof Refusal ? 'refused' : 'error');
const ranOutOfTime = (error: unknown): boolean =>
  !(error instanceof Stopped) && (error instanceof AiTimeout || (error instanceof Error && (error.name === 'TimeoutError' || /หมดเวลา/.test(error.message))));

const breath = (): Promise<void> => new Promise((r) => { setImmediate(r); });

export function createQueue(getContext: () => AppContext) {
  let running: Promise<void> | null = null, again = false;

  const takeNext = (context: AppContext): QueuedJob | null => {
    feedBatches(context); // a batch puts one row at a time into the line
    // a job of a paused project stays in line until the project is opened again (projectAdmin.ts).
    // oldest in line first; a job put back (sent back to change, or trying again) goes to the end of the line
    const job = context.db.prepare(`SELECT id, message, input_json, follow, door, created_by, project, attempts, ${VERSION_OF_JOB} AS version FROM jobs WHERE state = 'queued'
      AND NOT EXISTS (SELECT 1 FROM projects WHERE projects.id = jobs.project AND (projects.status = 'archived' OR ${COMPANY_RESTS})) ORDER BY queued_at, rowid LIMIT 1`).get() as QueuedJob | undefined;
    if (!job) return null;
    move(context.db, job.id, ['queued'], 'running');
    return job;
  };

  const work = async (): Promise<void> => {
    const base = getContext();
    // between two jobs the app answers whoever waits: rows of code alone never leave the loop by themselves, and 500 of them kept everybody waiting
    for (let job = takeNext(base); job; await breath(), job = takeNext(base)) {
      // a job runs only with its own project's workflow and files, and its own company's AI settings.
      // When either cannot be found it is set aside: running it with another project would answer from the wrong Brain
      const found = base.projects().find((p) => p.id === job.project), project = found && forTrial(found, job.version);
      const company = companyOf(base.db, job.project);
      if (!project || !company) {
        move(base.db, job.id, ['running'], 'held', { error: `ไม่พบโปรเจกต์ "${job.project}" ของงานนี้ในเครื่อง จึงพักไว้ ไม่ได้ทำด้วยโปรเจกต์อื่น นำโฟลเดอร์ของโปรเจกต์กลับมาแล้วกดลองใหม่`, step_now: null });
        continue;
      }
      // the job's own project: its workflow, its files and its recorded answers
      const context: Context = { ...base, project, llm: withTimeout(withCompanyAi(base, forRecordings(base.llm, project.recordedDir), company), base.config.aiTimeoutMs), ...(job.door === 'mcp' ? { door: 'mcp' as const } : {}) };
      try {
        // a job keeps the version of its first finished round to the end; before that, the one in use when the round starts
        const version = getVersion(context.project.workflowDir, job.version ?? getLive(context.db, context.project.workflowDir).version);
        const open = openRun(context.db, job.id), round = 1 + (context.db.prepare(`SELECT COUNT(*) AS n FROM runs WHERE job_id = ?`).get(job.id) as { n: number }).n;
        // the job's company: its brands and API money limit apply to the AI calls of this round
        const input = job.input_json ? JSON.parse(job.input_json) as Record<string, string> : undefined, code = job.follow ?? newFollow(), began = Date.now();
        const log = (result: string, error?: unknown) => writeLine(base.config, { company, what: open ? 'round goes on' : 'round', result, ms: Date.now() - began, follow: code, job: job.id, ...(error ? { step: (error as { atStep?: string }).atStep, why: whyOf(error) } : {}) });
        const result = await following(code, () => inCompany(company, () => runJobRound(context, { id: job.id, message: job.message, input }, version, round, { ...roundInput(context, job.id), lang: langOf(context.db, job.created_by), mostTries: triesOf(context) })))
          .then((r) => { log(r.waiting ? `waits for ${r.waiting.wait}` : r.asking.length ? 'asks back' : r.passed ? 'done' : 'done, a check did not pass'); return r; }, (error) => { log('failed', error); throw error; });
        // a long task goes on beside the worker: the job stays as it is until it is done (workflow.ts goOn), and the worker takes the next one
        if (result.waiting?.wait === 'task') { base.lane.begin(job.id); continue; }
        // the AI of the person does the step: the job stays as it is until the client hands in its answer (capability/run.ts)
        if (result.waiting?.wait === 'client') { context.db.prepare('UPDATE jobs SET error = NULL, attempts = 0 WHERE id = ?').run(job.id); continue; }
        // a round that finished starts the count of tries again: each round gets its 3 tries.
        // Questions back and the move to "asking" are kept together or not at all.
        inTransaction(context.db, () => {
          const insert = context.db.prepare('INSERT INTO job_questions (job_id, run_id, position, question) VALUES (?, ?, ?, ?)');
          result.asking.forEach((q, i) => insert.run(job.id, result.runId, i + 1, q));
          move(context.db, job.id, ['running'], result.asking.length ? 'asking' : 'waiting', { error: null, told: null, step_now: null, attempts: 0, ...waitsOf(context, result.asking.length ? null : result.to) });
        });
      } catch (error) {
        if (!isRunning(context, job.id)) continue; // someone else moved it meanwhile: leave it as they left it
        const tries = job.attempts + 1;
        if (ranOutOfTime(error) && tries < triesOf(context)) {
          move(context.db, job.id, ['running'], 'queued', { attempts: tries, queued_at: nowIso(), error: `ลองครั้งที่ ${tries} หมดเวลา จะลองใหม่`, step_now: null });
        } else {
          const why = ranOutOfTime(error) ? `ลอง ${tries} ครั้ง AI ไม่ตอบทุกครั้ง พักไว้ให้ทีมสร้างกดลองใหม่`
            : error instanceof NoRecording ? missingRecording(context, error) : messageOf(error);
          move(context.db, job.id, ['running'], 'held', { attempts: tries, error: why, told: error instanceof Stopped ? error.told : null, step_now: null });
        }
      }
    }
  };

  return {
    kick(): void {
      getContext().lane.kick(); // the machine has a line of its own (local/lane.ts)
      // one worker, always. It begins a moment later, when it is written down that there is one: a job that is laid in line while the first is being taken would start a second beside it
      if (running) { again = true; return; }
      again = false;
      // a failure in the worker is written down and the worker stops; it never takes the whole app with it
      running = Promise.resolve().then(work).catch((error) => { console.error('ตัวทำงานหยุดเพราะ:', error); }).finally(() => { running = null; if (again) this.kick(); }); // laid in line after the last look
    },
    /** for tests and shutdown: resolves when nothing is being worked on */
    async idle(): Promise<void> {
      while (running) await running;
    },
  };
}

/**
 * What a new round of a job needs from the rounds before it: the customer's answers to questions back,
 * and, when a person sent the last draft back, their reason and the draft they read.
 */
export function roundInput(context: Context, jobId: string) {
  const { db } = context;
  const answers = db.prepare("SELECT question, answer FROM job_questions WHERE job_id = ? AND answer <> '' ORDER BY id")
    .all(jobId) as { question: string; answer: string }[];
  const lastDraft = db.prepare(`SELECT id, draft FROM runs WHERE job_id = ? AND state = 'done' AND draft IS NOT NULL ORDER BY round DESC LIMIT 1`)
    .get(jobId) as { id: string; draft: string } | undefined;
  const returned = lastDraft ? db.prepare(`SELECT reason FROM approvals WHERE run_id = ? AND decision = 'return' ORDER BY id DESC LIMIT 1`)
    .get(lastDraft.id) as { reason: string } | undefined : undefined;
  const job = db.prepare('SELECT risk, risk_why, risk_by FROM jobs WHERE id = ?').get(jobId) as { risk: 'normal' | 'high' | null; risk_why: string | null; risk_by: 'code' | 'ai' | null };
  const knownRisk = job.risk ? { level: job.risk, why: job.risk_why ?? '', by: job.risk_by ?? 'code' } : null;
  return { answers, feedback: returned?.reason ?? null, before: returned ? lastDraft?.draft ?? null : null, knownRisk };
}

/** after a crash, a job left "running" is put back in line. Its round goes on after the last step that ended (workflow.ts openRun); one that kept nothing is marked failed, and begins again. One that waits for a long task or for the AI of a person stays: whoever does that part says when it is done */
export function recoverInterrupted(context: AppContext): number {
  const at = nowIso();
  context.db.prepare(`UPDATE runs SET state = 'failed', error = 'แอปปิดกลางทาง', ended_at = ? WHERE state = 'running' AND at_step IS NULL`).run(at);
  // running → queued is in the state table (server/jobState.ts); done for every such job at once
  return Number(context.db.prepare(`UPDATE jobs SET state = 'queued', queued_at = ?, step_now = NULL, updated_at = ? WHERE state = 'running' AND NOT EXISTS (SELECT 1 FROM runs WHERE runs.job_id = jobs.id AND runs.state = 'running' AND runs.wait IN ('task', 'client'))`).run(at, at).changes);
}
