// The parts of long steps, as rows: job_tasks says how far each came, job_events what happened, in order. Which process runs and when is lane.ts; this file holds what is true in SQL.
import { COMPANY_RESTS } from '../access.ts';
import type { Db } from '../db.ts';
import { nowIso } from '../util.ts';

export type TaskState = 'queued' | 'running' | 'stopping' | 'stopped' | 'held' | 'done' | 'replaced';
export type Task = {
  id: number; job_id: string; run_id: string; step: string; entry: string; part: string; part_name: string; seq: number; unit_name: string; unit_from: number; unit_to: number; unit_done: number;
  state: TaskState; pid: number | null; born: string | null; queued_at: string; started_at: string | null; ended_at: string | null; beat_at: string | null;
  tries: number; restarts: number; stops: number; waited_ms: number; worked_ms: number; exit_code: number | null; why: string | null; log_tail: string | null; sha256: string; made: string | null; tree: string | null; bytes: number; asked: number | null;
};
/** a file a part made, as it is kept with the job (outputs.ts) */
export type Made = { name: string; kind: string; bytes: number; sha256: string };
export const madeOf = (t: Pick<Task, 'made'>): Made[] => (t.made ? JSON.parse(t.made) as Made[] : []);

/**
 * begun: a script of the job starts · unit: one unit is done (ms) · fail: it broke (more.why) · restart: it goes on after the app or the script was gone · stop · go-on · hold · part: a part is done
 * list: a person answered every row of a list (more: how many yes, no, edit)
 * again: a person asked for one part again (more: part, step, before) · kept: the others compared after it (more: same, files)
 */
 /** looked: a person said yes to each picture of a set, for what code does not see (set.ts; more: parts, words) */
export type EventKind = 'looked' | 'rows' | 'begun' | 'unit' | 'fail' | 'restart' | 'stop' | 'go-on' | 'hold' | 'part' | 'again' | 'kept' | 'list';
export function note(db: Db, job: string, kind: EventKind, x: { task?: number; user?: number | null; unit?: number; ms?: number; more?: object } = {}): void {
  db.prepare('INSERT INTO job_events (job_id, task_id, at, kind, user_id, unit, ms, more) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
    .run(job, x.task ?? null, nowIso(), kind, x.user ?? null, x.unit ?? null, x.ms === undefined ? null : Math.round(x.ms), x.more ? JSON.stringify(x.more) : null);
}

const plain = (rows: unknown): Task[] => (rows as Task[]).map((r) => ({ ...r }));
/** the parts of a step as they count now, in their order: one made again takes the place of the one before */
export const partsOf = (db: Db, run: string, step: string): Task[] => plain(db.prepare("SELECT * FROM job_tasks WHERE run_id = ? AND step = ? AND state <> 'replaced' ORDER BY seq").all(run, step));
export const tasksOfRun = (db: Db, run: string): Task[] => plain(db.prepare("SELECT * FROM job_tasks WHERE run_id = ? AND state <> 'replaced' ORDER BY step, seq").all(run));
/** the gate a round stands at, or ended at: the last step it really came to, as a flow may have steps for another sort of job after it */
export const gateOf = (db: Db, run: { id: string; state: string; at_step: string | null }): string => (run.state === 'running' && run.at_step ? run.at_step : (db.prepare('SELECT step FROM steps WHERE run_id = ? ORDER BY position DESC LIMIT 1').get(run.id) as { step: string } | undefined)?.step ?? '');
export const taskNow = (db: Db, id: number): Task => ({ ...(db.prepare('SELECT * FROM job_tasks WHERE id = ?').get(id) as Task) });
export function set(db: Db, id: number, values: Partial<Omit<Task, 'id'>>): void {
  const names = Object.keys(values) as (keyof typeof values)[];
  db.prepare(`UPDATE job_tasks SET ${names.map((n) => `${n} = ?`).join(', ')} WHERE id = ?`).run(...names.map((n) => values[n] ?? null), id);
}

export type NewTask = { job: string; run: string; step: string; entry: string; sha: string; unitName: string; seq: number; asked: number | null; part: { id: string; name: string; units: number; first?: number } };
export function addTask(db: Db, t: NewTask): number {
  const from = t.part.first ?? 1;
  return Number(db.prepare(`INSERT INTO job_tasks (job_id, run_id, step, entry, part, part_name, seq, unit_name, unit_from, unit_to, unit_done, state, queued_at, sha256, asked)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'queued', ?, ?, ?)`).run(t.job, t.run, t.step, t.entry, t.part.id, t.part.name, t.seq, t.unitName, from, from + t.part.units - 1, from - 1, nowIso(), t.sha, t.asked).lastInsertRowid);
}

/** where a job stands in the lane: by when it first came to the machine. One that was stopped, or comes back from a person, keeps its place, and its parts go in their order; queued_at only says since when a part waits */
export const FIRST = '(SELECT MIN(f.id) FROM job_tasks f WHERE f.job_id = job_tasks.job_id)';
/** the next part of the lane; a paused project rests */
export const nextTask = (db: Db): Task | undefined => plain(db.prepare(`SELECT job_tasks.* FROM job_tasks JOIN jobs ON jobs.id = job_tasks.job_id JOIN projects ON projects.id = jobs.project
  WHERE job_tasks.state = 'queued' AND jobs.state = 'running' AND projects.status = 'active' AND NOT ${COMPANY_RESTS} ORDER BY ${FIRST}, job_tasks.seq, job_tasks.id LIMIT 1`).all())[0];

/** when a part of this job was last over. The waiting of a job is the time on the clock in which it stood in line and nothing of it ran, counted once: each part adds what passed since then, so the parts add up to it */
export const lastRan = (db: Db, job: string): string | null => (db.prepare('SELECT MAX(ended_at) AS at FROM job_tasks WHERE job_id = ?').get(job) as { at: string | null }).at;
/** how far a job is on the machine: units of all its parts together, and how long the rest takes by the pace so far (null: nothing to go by yet) */
export function progressOf(tasks: Task[]): { done: number; of: number; leftMs: number | null } {
  const done = tasks.reduce((n, t) => n + t.unit_done - t.unit_from + 1, 0), of = tasks.reduce((n, t) => n + t.unit_to - t.unit_from + 1, 0);
  // each step has a pace of its own; one that has none yet makes the whole unknown
  let left: number | null = 0;
  for (const step of new Set(tasks.map((t) => t.step))) {
    const mine = tasks.filter((t) => t.step === step), n = mine.reduce((s, t) => s + t.unit_done - t.unit_from + 1, 0), all = mine.reduce((s, t) => s + t.unit_to - t.unit_from + 1, 0), ms = mine.reduce((s, t) => s + t.worked_ms, 0);
    if (n < all) left = !n || left === null ? null : left + (ms / n) * (all - n);
  }
  return { done, of, leftMs: left === null ? null : Math.round(left) };
}
