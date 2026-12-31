// A test session: a person's own AI (Claude Code, Codex) does the draft of a project over MCP before it is released. Opening one keeps a copy of the draft, which its jobs are pinned to as trial jobs, and makes one key that opens
// that copy and nothing else. The key is told once, in the answer to the press. What needs a person is decided here on the page; the client can only wait for it.
import fs from 'node:fs';
import path from 'node:path';
import { ownerIdOf } from '../access.ts';
import type { User } from '../auth.ts';
import type { Context } from '../context.ts';
import { inTransaction, type Db } from '../db.ts';
import { handedOf, readHere } from '../capability/handed.ts';
import { READ, standing, type Row } from '../capability/session.ts';
import { decide } from '../jobDecide.ts';
import { jobDraft } from '../jobRead.ts';
import { connectInfo, sessionKey } from '../mcpKeys.ts';
import { readMadeCases } from '../publish.ts';
import { draftOf } from '../publish.ts';
import { questionsOpen, written } from '../architect/studio.ts';
import type { RoundState } from '../steps/kinds.ts';
import type { Proof } from './missing.ts';
import { newId, nowIso, Refusal } from '../util.ts';
import { clientName } from '../clientName.ts';
import { forTrial, getVersion, trialFile, type Version } from '../versions.ts';
import { openRun } from '../workflow.ts';
import { mustRunWhole, type Canvas } from './canvas.ts';
import { safeNow } from './tests.ts';

export const LASTS = 2 * 3_600_000;
type StepRow = { step: string; name: string; kind: string; ok: number | null; failed: number; detail: string; input_text: string; output_text: string; ms: number; llm_mode: string | null; model: string | null };
const no = (code: string, words: string, status = 409, more = {}) => new Refusal(words, status, { code, ...more });
const WORDS = { asks: (q: string) => `A question about this workflow is still open, so it cannot be tested: “${q}” Answer it on Overview.`, owner: 'Only the owner of this project can open a test session.', open: 'A test session of this project is still open. End it first.', gone: 'This project has no such test session.', over: 'This test session is over.', files: 'A step of dotline itself works on the file this draft asks for, and a test session takes no file. Test it with Run all cases, or let your AI do that step.', lacks: 'This draft still lacks something, so it cannot be tested. Overview and the step itself say what.' };

/** the draft as the client does it: each step that owes evidence asks for it as a typed value, and what a person approves comes to the one who tests */
function asSession(version: Version, canvas: Canvas, id: string): Version {
  const steps = version.flow!.steps.map((s) => {
    const { to: _, ...step } = s as typeof s & { to?: unknown; where?: string; outputs?: { id: string }[]; onFail?: { to?: unknown } }, owes = canvas.steps[s.id]?.evidence, rows = (Array.isArray(owes) ? owes : []) as { id?: string; name?: string; type?: string; required?: boolean }[];
    if (step.onFail?.to) { const { to: __, ...way } = step.onFail; step.onFail = way as typeof step.onFail; }
    if (step.kind !== 'ai') return step;
    const outs = step.outputs?.length ? step.outputs : rows.filter((e) => e.required !== false && e.name).map((e, i) => ({ id: `e${i + 1}`, name: `${e.name}${e.type && e.type !== 'output' ? ` (${e.type})` : ''}`, kind: e.type === 'number' ? 'number' : 'text' }));
    return { ...step, where: 'client', ...(outs.length ? { outputs: outs } : {}) };
  });
  return { ...version, id, flow: { ...version.flow!, steps: steps as never } };
}

// ---------- the page ----------
const rowOf = ({ db, project }: Context, id: string): Row => { const r = db.prepare(`${READ} WHERE s.id = ? AND s.project = ?`).get(id, project.id) as Row | undefined; if (!r) throw no('session_gone', WORDS.gone, 404); return r; };
const clientsOf = (db: Db, key: string): string[] => (db.prepare("SELECT client, MAX(client_version) AS v FROM mcp_calls WHERE key_id = ? GROUP BY client ORDER BY MIN(id)").all(key) as { client: string; v: string | null }[]).map((c) => clientName(c.client, c.v));
function briefOf({ db }: Context, r: Row, now: { revision: string } | null) {
  const jobs = db.prepare("SELECT COUNT(*) AS n, COUNT(*) FILTER (WHERE state = 'waiting') AS waits, COUNT(*) FILTER (WHERE state = 'approved') AS approved FROM jobs WHERE key_id = ? AND trial = 1").get(r.key_id) as { n: number; waits: number; approved: number };
  return { id: r.id, at: r.at, until: r.until, endedAt: r.ended_at ?? r.revoked ?? (r.until <= nowIso() ? r.until : null), state: standing(r), by: r.by, revision: r.revision, old: now?.revision !== r.revision, clients: clientsOf(db, r.key_id), jobs: jobs.n, waits: jobs.waits, approved: jobs.approved };
}
export function sessionsSeen(context: Context) { const now = safeNow(context); return (context.db.prepare(`${READ} WHERE s.project = ? ORDER BY s.at DESC, s.rowid DESC LIMIT 50`).all(context.project.id) as Row[]).map((r) => briefOf(context, r, now)); }
/** what stops a new one, in words, or null */
function stops(context: Context, user: User): Refusal | null {
  try { mustRunWhole(context); } catch (error) { return error as Refusal; }
  const d = draftOf(context);
  const asks = questionsOpen(context); if (asks.length) return no('draft_lacks', WORDS.asks(asks[0]!), 409, { lacks: asks.map((words) => ({ step: null, words })) });
  if (d.lacks.length) return no('draft_lacks', WORDS.lacks, 409, { lacks: d.lacks.map((l) => ({ step: l.step ?? null, words: l.words })) });
  if (d.version.form?.fields.some((f) => f.kind === 'file' && f.must && readHere(d.version, f))) return no('needs_files', WORDS.files);
  if (ownerIdOf(context.db, context.project.id) !== user.id) return no('not_owner', WORDS.owner, 403);
  return sessionsSeen(context).some((s) => s.state === 'open') ? no('session_open', WORDS.open) : null;
}
export function sessionsOf(context: Context, user: User) {
  const why = stops(context, user), { steps } = draftOf(context).version.flow ?? { steps: [] };
  return { plan: { revision: written(context).print, ok: !why, code: why?.more.code ?? null, why: why?.message ?? null, lacks: why?.more.lacks ?? [], hours: LASTS / 3_600_000, client: steps.filter((s) => s.kind === 'ai').map((s) => s.name), person: [...steps.filter((s) => ['gate', 'person'].includes(String(s.kind))).map((s) => s.name), ...(steps.at(-1)?.kind === 'gate' ? [] : ['The result at the end'])] }, sessions: sessionsSeen(context) };
}
export function openSession(context: Context, user: User, body: Record<string, unknown> = {}) {
  const { db, project } = context, why = stops(context, user), w = written(context); if (why) throw why;
  if (body.revision !== undefined && body.revision !== w.print && body.revision !== w.seen) throw no('draft_stale', 'The draft changed since this page read it, so no session was started. Look at the draft as it is now, then start again.', 409, { stale: true });
  const { version } = draftOf(context), id = newId('S'), until = new Date(Date.now() + LASTS).toISOString(), file = trialFile(forTrial(project, id).workflowDir, id);
  fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, JSON.stringify(asSession(version, w.canvas, id), null, 2), { flag: 'wx' });
  try {
    const key = inTransaction(db, () => { const k = sessionKey(db, user, { name: `Test session ${id}`, session: id, until }); db.prepare('INSERT INTO studio_sessions (id, project, by_user, at, until, revision, key_id) VALUES (?, ?, ?, ?, ?, ?, ?)').run(id, project.id, user.id, nowIso(), until, w.print, k.id); return k.key; });
    return { id, key, until, ...connectInfo(context) }; // the one time the key is told
  } catch (error) { fs.rmSync(file, { force: true }); throw error; }
}
/** what was handed in for each step of the last round, held against its rules (../capability/run.ts keeps it): the newest of a step that was done again, with the step by its name */
function proofOfRun(db: Db, job: string, run: string | undefined, nameOf: (step: string) => string): Proof[] {
  const rows = (db.prepare("SELECT more FROM job_events WHERE job_id = ? AND kind = 'proof' ORDER BY id").all(job) as { more: string }[]).map((x) => JSON.parse(x.more) as { run: string; step: string; proof: Proof[] }).filter((x) => x.run === run);
  return [...new Map(rows.map((x) => [x.step, x.proof])).values()].flat().map((p) => ({ ...p, step: nameOf(p.step) }));
}
/** what was done in it, job by job and step by step: by the client, by code, by a person */
export function sessionView(context: Context, id: string) {
  const { db } = context, r = rowOf(context, id), at: Context = { ...context, project: forTrial(context.project, id), trial: true }, who = asUser(r), version = getVersion(at.project.workflowDir, id);
  const jobs = (db.prepare('SELECT id, state, input_json AS input, created_at AS at, error FROM jobs WHERE key_id = ? AND trial = 1 ORDER BY created_at, rowid').all(r.key_id) as { id: string; state: string; input: string | null; at: string; error: string | null }[]).map((j) => {
    const runs = db.prepare('SELECT id, round, draft FROM runs WHERE job_id = ? ORDER BY round').all(j.id) as { id: string; round: number; draft: string | null }[], open = openRun(db, j.id), draft = j.state === 'waiting' ? jobDraft(at, who, j.id) : null, kept = open ? JSON.parse(open.kept) as RoundState : null, last = runs.at(-1);
    const due = kept?.client?.open?.of ?? (j.state === 'waiting' ? open?.at_step : null) ?? null;
    return { id: j.id, at: j.at, state: j.state, error: j.error, input: j.input ? JSON.parse(j.input) as object : {}, handed: handedOf(context, j.id).map((x) => ({ field: x.field, name: version.form?.fields.find((f) => f.id === x.field)?.name ?? x.field, file: x.file })), due, dueFrom: kept?.client?.open ? 'client' : j.state === 'waiting' ? 'person' : null,
      steps: runs.flatMap((run) => (db.prepare('SELECT * FROM steps WHERE run_id = ? ORDER BY position').all(run.id) as StepRow[]).map((x) => ({ round: run.round, step: x.step, name: x.name, kind: x.kind, ok: x.ok === null ? null : x.ok === 1, failed: x.failed === 1, said: x.detail, input: x.input_text, output: x.output_text, ms: x.ms, by: x.llm_mode === 'client' ? 'client' : ['gate', 'person'].includes(x.kind) ? 'person' : 'code', client: x.llm_mode === 'client' ? x.model : null }))),
      decisions: db.prepare('SELECT decision, reason, decided_at AS at, users.display_name AS by, runs.round FROM approvals JOIN users ON users.id = approvals.decided_by JOIN runs ON runs.id = approvals.run_id WHERE approvals.job_id = ? ORDER BY approvals.id').all(j.id).map((x) => ({ ...x })),
      proof: proofOfRun(db, j.id, last?.id, (step) => version.flow?.steps.find((x) => x.id === step)?.name ?? step),
      waits: draft?.ready ? { draft: draft.draft, hash: draft.draftHash, mayReturn: draft.canReturn, does: kept?.does ?? '', facts: (kept?.facts ?? []).map((f) => ({ name: f.name, value: f.value })) } : null, result: j.state === 'approved' ? last?.draft ?? null : null };
  });
  const calls = db.prepare('SELECT client, tool, result, rule, created_at AS at, ms FROM mcp_calls WHERE key_id = ? ORDER BY id DESC LIMIT 100').all(r.key_id).map((c) => ({ ...c })).reverse();
  return { ...briefOf(context, r, safeNow(context)), ...(standing(r) === 'open' ? connectInfo(context) : {}), steps: version.flow!.steps.map((s) => ({ id: s.id, name: s.name, kind: s.kind, gives: (s as { outputs?: { id: string; name: string }[] }).outputs ?? [] })), work: jobs, calls, tries: readMadeCases(context.project).slice(0, 20).map((c) => ({ id: c.id, name: c.name, input: c.input ?? {} })) };
}
const asUser = (r: Row): User => ({ id: r.by_user, role: 'user' }) as User;
/** end · approve · back. The one who tests decides here; nothing the client can call comes to this */
export function pressSession(context: Context, user: User, id: string, body: Record<string, unknown>) {
  const { db } = context, r = rowOf(context, id);
  if (r.by_user !== user.id || ownerIdOf(db, context.project.id) !== user.id) throw no('not_owner', WORDS.owner, 403);
  if (standing(r) !== 'open') throw no('session_over', WORDS.over);
  if (body.what === 'end') { const now = nowIso(); inTransaction(db, () => { db.prepare('UPDATE mcp_keys SET revoked_at = ?, revoked_by = ? WHERE id = ? AND revoked_at IS NULL').run(now, user.id, r.key_id); db.prepare('UPDATE studio_sessions SET ended_at = ? WHERE id = ?').run(now, id); }); return { ok: true }; }
  if (body.what !== 'approve' && body.what !== 'back') throw no('no_such_press', 'There is no such press.', 400);
  const job = db.prepare('SELECT id FROM jobs WHERE id = ? AND key_id = ? AND trial = 1').get(String(body.job ?? ''), r.key_id) as { id: string } | undefined; if (!job) throw no('session_gone', 'This test session has no such job.', 404);
  if (body.what === 'back' && !(typeof body.words === 'string' && body.words.trim())) throw no('no_words', 'Say what is wrong when you send it back.', 400);
  decide({ ...context, project: forTrial(context.project, id), trial: true }, { ...user, role: 'user' }, job.id, body.what === 'approve' ? { decision: 'approve', draftHash: body.hash } : { decision: 'return', reason: body.words, draftHash: body.hash });
  return { ok: true };
}
