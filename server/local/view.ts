// What the pages read of work on this machine: one job (its steps, parts, how far, what is left of the time, the files), the sessions of a project, and the lane of the whole app for its owner.
// Whoever sent the job reads what is made and how far it is; what a script wrote, its hash and why it broke is for those who build it.
import type { User } from '../auth.ts';
import type { AppContext, Context } from '../context.ts';
import { flowOf } from '../project.ts';
import { can } from '../permissions.ts';
import { getJobFor } from '../jobs.ts';
import { uploadsOf } from '../uploads.ts';
import { getVersion } from '../versions.ts';
import { asksAi } from '../workflow.ts';
import { againOf, type Compared } from './again.ts';
import { listAt } from './lists.ts';
import { listBehind } from './rows.ts';
import { stoppedByPerson } from './person.ts';
import { FIRST, gateOf, madeOf, progressOf, tasksOfRun, type Task } from './tasks.ts';
import { drawnStepOf } from '../steps/drawn.ts';

const SILENT = 120_000; // a script that says nothing for two minutes
type RunRow = { id: string; version: string; state: string; at_step: string | null; wait: string | null };
const runOf = ({ db }: Pick<AppContext, 'db'>, job: string): RunRow | undefined => db.prepare("SELECT id, version, state, at_step, wait FROM runs WHERE job_id = ? AND (wait = 'task' OR EXISTS (SELECT 1 FROM job_tasks WHERE run_id = runs.id)) ORDER BY round DESC LIMIT 1").get(job) as RunRow | undefined;
const unitsOf = (t: Task) => ({ done: t.unit_done - t.unit_from + 1, of: t.unit_to - t.unit_from + 1 });

/** what a finished job gives: the files of the last step that made any */
export function lastFiles(db: Context['db'], job: string): { name: string; kind: string; bytes: number }[] {
  const all = (db.prepare("SELECT * FROM job_tasks WHERE job_id = ? AND state = 'done' AND made IS NOT NULL AND made <> '[]' ORDER BY id").all(job) as Task[]).filter((t) => madeOf(t).some((f) => !['check', 'look'].includes(f.kind))), step = all.at(-1)?.step;
  return all.filter((t) => t.step === step).sort((a, b) => a.seq - b.seq).flatMap(madeOf).map(({ name, kind, bytes }) => ({ name, kind, bytes }));
}

function partOf(t: Task, builder: boolean) {
  return { id: t.id, part: t.part, name: t.part_name, state: t.state, unit: t.unit_name, ...unitsOf(t), ms: t.worked_ms, waitedMs: t.waited_ms, at: t.started_at, silent: t.state === 'running' && Date.now() - Date.parse(t.beat_at ?? t.queued_at) > SILENT,
    files: madeOf(t), again: t.asked !== null, ...(builder ? { why: t.why, log: t.log_tail, exit: t.exit_code, tries: t.tries, restarts: t.restarts, stops: t.stops, print: t.sha256.slice(0, 16), tree: t.tree?.slice(0, 16) ?? null, bytes: t.bytes } : {}) };
}

/** what the pictures of a job were drawn from, by the names of the template; photo: the id of the picture that was given */
function drawnFrom(input: string | null, slots: Record<string, string>, given: { id: string; field: string }[]) { const filled = JSON.parse(input ?? '{}') as Record<string, string>, at = (slot: string) => (slots[slot] ?? '').replace(/^field:/, ''); return { values: Object.fromEntries(Object.keys(slots).filter((k) => k !== 'photo').map((k) => [k, filled[at(k)] ?? ''])), photo: given.find((g) => g.field === at('photo'))?.id ?? null }; }
/** one job on the machine; null when none of its steps has come there yet */
export function machineOf(context: Context, user: User, id: string) {
  const { db } = context, job = getJobFor(context, user, id) as ReturnType<typeof getJobFor> & { mark: string | null }, run = runOf(context, id), builder = can(user.role, 'job.readAll');
  const given = uploadsOf(db, id).map((u) => ({ id: u.id, name: u.name, kind: u.kind, bytes: u.bytes, field: u.field }));
  const at = job.state === 'waiting' ? listAt(context, id) : null, list = at && { heads: at.heads, rows: at.rows, ...(at.prior ? { prior: at.prior } : {}) }, canGoBack = job.state === 'waiting' && job.created_by === user.id && !at && listBehind(context, id) !== null;
  if (!run) return { machine: null, given, mark: job.mark, list };
  const tasks = tasksOfRun(db, run.id), flow = flowOf(context.project, getVersion(context.project.workflowDir, run.version)).steps, gate = gateOf(db, run);
  const steps = flow.filter((s) => tasks.some((t) => t.step === s.id)).map((s) => { const mine = tasks.filter((t) => t.step === s.id); return { id: s.id, name: s.name, ...progressOf(mine), ms: mine.reduce((n, t) => n + t.worked_ms, 0), parts: mine.map((t) => partOf(t, builder)) }; });
  const now = tasks.find((t) => t.state === 'running' || t.state === 'stopping'), again = againOf(db, run.id), mine = job.created_by === user.id;
  const kept = again ? db.prepare("SELECT more, at FROM job_events WHERE job_id = ? AND kind = 'kept' AND id > ? ORDER BY id DESC LIMIT 1").get(id, again.id) as { more: string; at: string } | undefined : undefined, compared = kept && JSON.parse(kept.more) as Compared;
  const busy = tasks.some((t) => ['queued', 'running'].includes(t.state));
  // what a person at a gate looks at: the newest thing the machine made before it. Its parts can each be made again
  const shows = flow.slice(0, flow.findIndex((s) => s.id === gate) + 1).filter((s) => tasks.some((t) => t.step === s.id && madeOf(t).some((f) => f.kind !== 'check'))), marked = shows.findLast((s) => tasks.some((t) => t.step === s.id && madeOf(t).some((f) => f.kind === 'look'))), before = marked ?? shows.at(-1), shown = steps.find((s) => s.id === before?.id) ?? null;
  const many = steps.filter((s) => s.parts.length > 1 && flow.findIndex((x) => x.id === s.id) <= flow.findIndex((x) => x.id === gate)).at(-1);
  const draws = job.state === 'waiting' ? drawnStepOf(flow, steps.map((s) => s.id)) : null;
  return {
    given, mark: job.mark, ...(draws ? { draws: { template: draws.step.template, tone: draws.step.tone ?? null, with: draws.step.with ?? {}, step: draws.step.id, parts: draws.parts, ...drawnFrom(job.input_json, draws.step.with ?? {}, given) } } : {}), signs: flowOf(context.project, getVersion(context.project.workflowDir, run.version)).mark?.includes('{by}') === true, list, canGoBack,
    machine: {
      ai: asksAi(context.project, getVersion(context.project.workflowDir, run.version)), ...progressOf(tasks), steps, state: now ? now.state : busy ? 'queued' : tasks.some((t) => t.state === 'stopped') ? 'stopped' : tasks.some((t) => t.state === 'held') || job.state === 'held' ? 'held' : tasks.length ? 'done' : 'queued',
      ahead: now || !busy ? 0 : aheadOf(context, id), now: now ? { step: steps.find((s) => s.id === now.step)?.name ?? '', part: now.part_name, ...unitsOf(now), unit: now.unit_name } : null,
      canStop: busy && job.state === 'running' && (mine || builder), canGoOn: job.state === 'held' && (builder ? can(user.role, 'job.retry') : mine && stoppedByPerson(context, id)), stoppedByPerson: job.state === 'held' && stoppedByPerson(context, id),
      looksAt: job.state === 'waiting' && shown ? { step: shown.id, name: shown.name, files: shown.parts.flatMap((p) => p.files.map((f) => ({ ...f, part: p.part, partName: p.name, again: p.again }))) } : null,
      // the parts somebody may ask for again at this gate
      parts: draws ? draws.parts.map((p) => ({ part: p.id, name: p.name })) : job.state === 'waiting' && many ? many.parts.map((p) => ({ part: p.part, name: p.name })) : [],
      again: again ? { part: again.part, name: tasks.find((t) => t.part === again.part)?.part_name ?? again.part, compared: compared ? { same: compared.same, at: kept!.at, files: compared.files.filter((f, i, all) => all.findIndex((x) => x.part === f.part) === i).map((f) => ({ part: f.part, name: f.name, same: compared.files.filter((x) => x.part === f.part).every((x) => x.before === x.after), ...(builder ? { before: f.before.slice(0, 16), after: f.after.slice(0, 16) } : {}) })) } : null } : null,
    },
  };
}
/** the jobs of the same company that stand in the lane before this one: another company's are not told, only that the machine is busy */
function aheadOf(context: Context, job: string): number {
  return (context.db.prepare(`SELECT COUNT(DISTINCT job_tasks.job_id) AS n FROM job_tasks JOIN jobs ON jobs.id = job_tasks.job_id JOIN projects ON projects.id = jobs.project WHERE job_tasks.state IN ('queued', 'running') AND job_tasks.job_id <> ? AND projects.company_id = (SELECT company_id FROM projects WHERE id = ?)
    AND (job_tasks.state = 'running' OR ${FIRST} < (SELECT MIN(id) FROM job_tasks WHERE job_id = ?))`).get(job, context.project.id, job) as { n: number }).n;
}

// ---------- the owner of the app: counts and times, and whose company; no message, no name of a person. The test room is in none of them ----------
