// Reading one job: the draft a person decides on, every round step by step, and the raw SQL rows.
import { hideOrders } from './appAgents/shelf.ts';
import type { User } from './auth.ts';
import type { Context } from './context.ts';
import { pathOf } from './jobBoard.ts';
import { pinOf } from './appAgents/door.ts';
import { aboutOf } from './appAgents/shelf.ts';
import { flowOf } from './project.ts';
import { builtIn } from './steps/builtIn.ts';
import { getJobFor, proofOf, proofOfRound, publicJob, riskOf } from './jobs.ts';
import { isForAnother } from './ai/recorded.ts';
import { can } from './permissions.ts';
import { DEFAULT_MAX_ROUNDS, getVersion, maxRoundsOf } from './versions.ts';
import { asksAi, draftHash } from './workflow.ts';

export type RunRow = { id: string; job_id: string; round: number; workflow: string; version: string; notes_used: string; llm_mode: string; state: string; draft: string | null; passed: number | null; started_at: string; ended_at: string | null; error: string | null; feedback: string | null; citations: string | null; wait: string | null; at_step: string | null };
export type StepRow = {
  id: number; position: number; step: string; name: string; kind: string; ok: number | null; detail: string;
  input_text: string | null; output_text: string | null; offset_ms: number; ms: number;
  tokens_in: number; tokens_out: number; price_in_per_mtok: number | null; price_out_per_mtok: number | null;
  cost_usd: number; llm_mode: string | null; model: string | null; brand: string | null; effort: string | null; failed: 0 | 1; path: string | null;
};

/**
 * The latest draft and what the person needs to decide on it: the checks, which policy each sentence came from,
 * the way it went (normal or strict) and why, and every earlier draft of this job with what was asked to change.
 * A user is never sent the version, the way to the AI or the model: only someone who may see every job gets those.
 */
export function jobDraft(context: Context, user: User, id: string) {
  const job = getJobFor(context, user, id);
  const builder = can(user.role, 'job.readAll');
  const run = latestRun(context, id);
  // a round that stands in the middle and waits for a person has something to read too, also when no step has written anything yet
  const middle = run?.state === 'running' && run.wait === 'person';
  if (!run || !(middle || (run.state === 'done' && run.draft !== null))) return { ready: false, draft: null, checks: [], ...(builder ? { version: run?.version ?? null } : {}) };
  const steps = context.db.prepare(`SELECT * FROM steps WHERE run_id = ? AND ok IS NOT NULL ORDER BY position`).all(run.id) as StepRow[];
  const draftStep = context.db.prepare(`SELECT * FROM steps WHERE run_id = ? AND kind IN ('llm-draft', 'ai') ORDER BY position DESC LIMIT 1`).get(run.id) as StepRow | undefined;
  const rounds = draftRounds(context, id);
  const limit = roundLimit(context, run.version);
  return {
    ready: true,
    runId: run.id,
    draft: run.draft ?? '',
    // the page sends this back with the decision, so the server knows which text was read
    draftHash: draftHash(run.draft ?? ''),
    passed: run.passed === 1,
    sentences: run.citations ? JSON.parse(run.citations) : null,
    // proof (latest app): how each verdict came to be. An AI check that had no answer to give asked nobody: 'none'
    checks: steps.map((s) => ({ name: s.name, ok: s.ok === 1, detail: s.detail, ...(context.config.latest ? { proof: s.kind === 'llm-judge' ? proofOf(s.llm_mode) ?? 'none' : s.kind === 'check' ? proofOf(s.llm_mode) ?? 'code' : 'code', ...(s.path ? { path: s.path } : {}) } : {}) })),
    ...(context.config.latest ? sayOf(context, run, steps, middle) : {}),
    risk: riskOf(context, job),
    notesUsed: (JSON.parse(run.notes_used) as { name: string }[]).map((n) => ({ name: n.name })),
    rounds,
    roundLimit: limit,
    // the last round may still be sent back only while the limit is not reached; "approve" and "edit it yourself" always stay
    canReturn: rounds.length < limit,
    ...(context.config.latest && run.llm_mode !== 'client' && !asksAi(context.project, getVersion(context.project.workflowDir, run.version)) ? { noAi: true, canReturn: false } : {}), // no AI would read what is asked to be changed: the same steps give the same words
    // a recorded draft is not written for this message: the page must say so
    recorded: run.llm_mode === 'recorded',
    ...(context.config.latest && isForAnother(draftStep?.detail) ? { forAnother: true } : {}), // and one that was recorded for another message shows only how the app works
    // the note on a real answer can name the AI program; a user gets only the note on a recorded one
    draftNote: builder || run.llm_mode === 'recorded' ? draftStep?.detail ?? '' : '',
    ...(builder ? { version: run.version, llmMode: run.llm_mode, notesUsed: JSON.parse(run.notes_used) } : {}),
  };
}

/** of a workflow made on the pages: the notes the answer came from, whether it is one set beforehand, what no AI has judged, and how the answer came to be ('stand-in' is said on the page) */
function sayOf(context: Context, run: RunRow, _checked: StepRow[], middle: boolean) {
  const all = context.db.prepare('SELECT * FROM steps WHERE run_id = ? ORDER BY position').all(run.id) as StepRow[], ai = all.filter((s) => s.kind === 'ai' && !s.failed), last = ai.at(-1), set = all.findLast((s) => s.path === 'answer');
  const from = set ? [] : [...(/\n\nโน้ตที่ใช้: (.+)$/.exec(last?.output_text ?? '')?.[1] ?? '').split(', ')].filter(Boolean);
  // only a note the version holds can be a source; a name the AI made up is said to be one
  const held = new Set((JSON.parse(run.notes_used) as { name: string }[]).map((n) => n.name));
  return { proof: proofOfRound(context.db, run.id, run.llm_mode), from: from.filter((n) => held.has(n)), notHeld: from.filter((n) => !held.has(n)), setAnswer: set ? set.detail : null, notJudged: all.filter((s) => s.kind === 'check' && s.ok === null && /ยังไม่ได้ตัดสิน/.test(s.output_text ?? '')).map((s) => s.name), handed: all.find((s) => s.path === 'person')?.detail ?? null, middle };
}

/** every round that made a draft, oldest first, with what the person asked to change in it */
export function draftRounds(context: Context, jobId: string) {
  const runs = context.db.prepare(`SELECT id, round, draft, passed, llm_mode AS mode FROM runs WHERE job_id = ? AND state = 'done' AND draft IS NOT NULL ORDER BY round`)
    .all(jobId) as { id: string; round: number; draft: string; passed: number; mode: string }[];
  const reasonOf = context.db.prepare(`SELECT reason FROM approvals WHERE run_id = ? AND decision = 'return' ORDER BY id DESC LIMIT 1`);
  return runs.map((r, i) => ({ n: i + 1, round: r.round, draft: r.draft, passed: r.passed === 1, ...(context.config.latest ? { proof: proofOfRound(context.db, r.id, r.mode) } : {}), changeAsked: (reasonOf.get(r.id) as { reason: string } | undefined)?.reason ?? null }));
}

/** the version's limit on drafts per job; a version whose file cannot be read has the usual one */
export function roundLimit(context: Context, versionId: string): number {
  try {
    return maxRoundsOf(getVersion(context.project.workflowDir, versionId).config);
  } catch {
    return DEFAULT_MAX_ROUNDS;
  }
}

export const latestRun = (context: Context, jobId: string) =>
  context.db.prepare(`SELECT * FROM runs WHERE job_id = ? ORDER BY round DESC LIMIT 1`).get(jobId) as RunRow | undefined;

/** rows from before the orders of the app's own agents were hidden still quote them (appAgents/shelf.ts) */
const withoutOrders = (s: StepRow): StepRow => ({ ...s, input_text: hideOrders(s.input_text) });

/** every round, every step: time, tokens, estimated money, the version and the notes that were used */
export function jobTrace(context: Context, user: User, id: string) {
  const job = publicJob(getJobFor(context, user, id));
  const runs = context.db.prepare(`SELECT * FROM runs WHERE job_id = ? ORDER BY round`).all(id) as RunRow[];
  const stepsOf = context.db.prepare(`SELECT * FROM steps WHERE run_id = ? ORDER BY position`);
  const approvals = context.db.prepare(`
    SELECT approvals.*, users.display_name AS by_name FROM approvals JOIN users ON users.id = approvals.decided_by
    WHERE job_id = ? ORDER BY decided_at`).all(id) as { run_id: string; decision: string; reason: string | null; by_name: string; decided_at: string; edited_text: string | null }[];
  return {
    job,
    runs: runs.map((run) => {
      const rows = (stepsOf.all(run.id) as StepRow[]).map(withoutOrders), did = didOf(context, run);
      const steps = rows.map((s) => ({
        id: s.id, name: s.name, kind: s.kind, ok: s.ok === null ? null : s.ok === 1, failed: s.failed === 1, detail: s.detail,
        input: s.input_text, output: s.output_text, offsetMs: s.offset_ms, ms: s.ms,
        tokensIn: s.tokens_in, tokensOut: s.tokens_out, priceInPerMTok: s.price_in_per_mtok, priceOutPerMTok: s.price_out_per_mtok,
        costUsd: s.cost_usd, llmMode: s.llm_mode, model: s.model, brand: s.brand, effort: s.effort, path: s.path, ...did(s),
        raw: s, // the SQL row as it is, for "ดูข้อมูลดิบ (JSON)"
      }));
      return {
        id: run.id, round: run.round, version: run.version, notesUsed: JSON.parse(run.notes_used), llmMode: run.llm_mode,
        state: run.state, wait: run.wait, draft: run.draft, passed: run.passed === null ? null : run.passed === 1,
        startedAt: run.started_at, endedAt: run.ended_at, error: run.error,
        totals: {
          ms: steps.reduce((sum, s) => sum + s.ms, 0),
          tokens: steps.reduce((sum, s) => sum + s.tokensIn + s.tokensOut, 0),
        },
        steps,
        path: pathOf(context, run, rows), // every step of the workflow, those this round did not do too
        decisions: approvals.filter((a) => a.run_id === run.id).map((a) => ({ decision: a.decision, reason: a.reason, by: a.by_name, at: a.decided_at, edited: Boolean(a.edited_text) })),
        feedback: run.feedback,
      };
    }),
  };
}

type Did = { tool?: { id: string; name: string }; agent?: { id: string; name: string; version: string; of: 'app' | 'workflow' } };
/** who did a step: the tool it calls, or the agent that was asked with its version. An agent of the app has a version of its own, pinned in the version of the workflow; one of the workflow is as that version wrote it */
function didOf(context: Context, run: RunRow): (row: StepRow) => Did {
  let version: ReturnType<typeof getVersion>, steps: { id: string; name: string; kind: string; tool?: string; script?: string }[];
  try { version = getVersion(context.project.workflowDir, run.version); steps = flowOf(context.project, version).steps; } catch { return () => ({}); } // its file is gone: nothing is guessed
  return (row) => {
    const step = steps.find((s) => s.id === row.step);
    if (row.llm_mode === 'client') return {}; // the person's own AI: this app knows no version of it
    if (row.llm_mode) {
      const ours = row.kind === 'llm-judge' || row.kind === 'check' ? 'judge' : row.kind === 'risk-sort' ? 'risk' : null;
      return { agent: ours ? { id: ours, name: aboutOf(ours)?.name ?? ours, version: String(pinOf(version.config, ours)), of: 'app' } : { id: row.step, name: step?.name ?? row.name, version: run.version, of: 'workflow' } };
    }
    if (step?.kind === 'tool' && step.tool) return { tool: { id: step.tool, name: builtIn(step.tool)?.name ?? step.tool } };
    return step?.kind === 'local-script' && step.script ? { tool: { id: `script:${step.script}`, name: step.script } } : {};
  };
}

/** the raw SQL rows behind one job, so an engineer can see nothing is made up */
export function jobRows(context: Context, user: User, id: string) {
  getJobFor(context, user, id);
  const { db } = context;
  const runs = (db.prepare(`SELECT * FROM runs WHERE job_id = ? ORDER BY round`).all(id) as { id: string; kept: string | null }[]).map((r) => ({ ...r, kept: hideOrders(r.kept) }));
  const runIds = runs.map((r) => r.id);
  const steps = runIds.flatMap((runId) => db.prepare(`SELECT * FROM steps WHERE run_id = ? ORDER BY position`).all(runId) as StepRow[]).map(withoutOrders);
  return {
    jobs: db.prepare(`SELECT * FROM jobs WHERE id = ?`).all(id),
    runs,
    steps,
    approvals: db.prepare(`SELECT * FROM approvals WHERE job_id = ? ORDER BY decided_at`).all(id),
  };
}

