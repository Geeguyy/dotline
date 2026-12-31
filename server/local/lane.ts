// The lane of the machine, beside the lane of the AI (queue.ts): one script at a time, so that two long jobs do not fight over the processor and an answer of an AI never waits for a render.
// A step that needs the machine leaves its job 'running' and its round waiting for a task (workflow.ts); begin() lays its parts in the line, and when the last one is done the round goes on.
// Stop: SIGTERM to the whole group, SIGKILL when it is still there a little later. What a unit had finished stays; at most the unit in hand is made again.
import fs from 'node:fs';
import path from 'node:path';
import { ownerIdOf } from '../access.ts';
import type { AppContext } from '../context.ts';
import { inTransaction } from '../db.ts';
import { following, newFollow } from '../follow.ts';
import { move, STOPPED } from '../jobState.ts';
import { writeLine } from '../logs.ts';
import { freeName, keepFile } from '../outputs.ts';
import { flowOf, markOf, type Project } from '../project.ts';
import { nowIso, Refusal } from '../util.ts';
import { getVersion, type Version } from '../versions.ts';
import { goOn, messageOf, openRun } from '../workflow.ts';
import { givenTo, type GivenFile } from '../uploads.ts';
import { againOf, compareOthers } from './again.ts';
import { approvalFor, entriesOf, fileName, inputsFor, localDirOf, printOf, runnerPath, shaOfFile, whyNotAllowed, type Entry } from './allow.ts';
import { whyOff } from './box.ts';
import { bornOf, clearAfter, copyLocal, fingerOf, FULL, isFull, leftIn, logOf, outOf, readLog, signal, start, unitThere, wordsOf, workOf } from './run.ts';
import { addTask, lastRan, madeOf, nextTask, note, partsOf, set, taskNow, type Made, type Task } from './tasks.ts';

/** a step of the flow that runs a script: script is its id in local/steps.json */
export type LocalStep = { id: string; name: string; kind: string; script?: string };
export const LOCAL_KIND = 'local-script';
export const GRACE = 8000, POLL = 400;
const DISK_EVERY = 15_000;
type Why = 'person' | 'paused' | 'ended' | 'late' | 'full';
type Now = { task: Task; stop: (why: Why) => void };
type Job = { id: string; project: string; input: Record<string, string>; follow: string | null; created_by: number; trial: number };

/** why a job was set aside, in the words of the code: this and nothing else goes into the app's own log (logs.ts) */
type Code = 'scripts are off' | 'no such script' | 'no such part' | 'not allowed' | 'script changed' | 'no program for it' | 'disk is full' | 'a field does not fit' | 'a given file changed' | 'other parts changed' | 'out of time' | 'left no file' | 'ended by itself' | 'app closed' | 'refused' | 'broke';
const no = (words: string, code: Code): Refusal => Object.assign(new Refusal(words, 409), { code });
const codeOf = (error: unknown): Code => (error instanceof Refusal ? (error as { code?: Code }).code ?? 'refused' : 'broke');

const alive = new Set<number>();
/** when the app is closed by hand, what it started ends with it; the parts go on at the next start (recover) */
export function endAll(): void { for (const pid of alive) signal(pid, 'SIGKILL'); }

export type Lane = ReturnType<typeof createLane>;
export function createLane(getContext: () => AppContext) {
  let working: Promise<void> | null = null, now: Now | null = null, closed = false;
  const begins = new Set<Promise<void>>();

  const jobOf = (context: AppContext, id: string): Job => { const r = context.db.prepare('SELECT id, project, input_json AS input, follow, created_by, trial FROM jobs WHERE id = ?').get(id) as Job & { input: unknown }; return { ...r, input: r.input ? JSON.parse(String(r.input)) as Record<string, string> : {} }; };
  const projectOf = (context: AppContext, id: string): Project => { const p = context.projects().find((x) => x.id === id); if (!p) throw new Refusal(`ไม่พบโปรเจกต์ "${id}" ในเครื่อง`, 409); return p; };
  const log = (context: AppContext, job: Job, result: string, more: { ms?: number; step?: string; why?: string } = {}) => writeLine(context.config, { company: (context.db.prepare('SELECT company_id AS c FROM projects WHERE id = ?').get(job.project) as { c: string } | undefined)?.c ?? null, what: 'machine', result, ...more, follow: job.follow, job: job.id }); // why: a word of the code (Code); the reason in words quotes names of the project, and stands with the job

  /** the step a job stands at, with the round and the version it has */
  function standing(context: AppContext, job: Job): { project: Project; version: Version; run: string; step: LocalStep } | null {
    const open = openRun(context.db, job.id);
    if (open?.wait !== 'task') return null;
    const project = projectOf(context, job.project), version = getVersion(project.workflowDir, open.version), step = flowOf(project, version).steps.find((s) => s.id === open.at_step) as LocalStep | undefined;
    return step?.kind === LOCAL_KIND ? { project, version, run: open.id, step } : null;
  }

  /** the job can not go on by itself. The reason is for those who build it; whoever sent it reads who has it now, and that is told at once */
  function hold(context: AppContext, job: string, why: string, code: Code): void {
    const { db } = context;
    const done = (db.prepare("SELECT COUNT(*) AS n FROM job_tasks WHERE job_id = ? AND state <> 'replaced' AND unit_done >= unit_from").get(job) as { n: number }).n, at = db.prepare("SELECT at_step FROM runs WHERE job_id = ? AND state = 'running'").get(job) as { at_step: string | null } | undefined;
    inTransaction(db, () => {
      db.prepare("UPDATE job_tasks SET state = 'held', why = ?, ended_at = ? WHERE job_id = ? AND state IN ('queued', 'running', 'stopping')").run(why, nowIso(), job);
      const { state } = db.prepare('SELECT state FROM jobs WHERE id = ?').get(job) as { state: string };
      if (state !== 'running') return;
      note(db, job, 'hold', { more: { why } });
      move(db, job, ['running'], 'held', { error: why, told: `เครื่องทำงานนี้ต่อเองไม่ได้ แอปแจ้งทีมที่ดูแลแล้ว${done ? ' ส่วนที่ทำเสร็จยังอยู่ครบ' : ''}`, step_now: null });
    });
    log(context, jobOf(context, job), 'held', { step: at?.at_step ?? undefined, why: code });
  }

  /** the entry a step names, allowed as it is now, and its program; else why not */
  async function ready(context: AppContext, project: Project, script: string | undefined): Promise<{ entry: Entry; sha: string; runner: string }> {
    const off = whyOff(context.config);
    if (off) throw no(off, 'scripts are off');
    const { entries, wrong } = entriesOf(project), found = entries.find((e) => e.id === script);
    if (wrong || !found?.entry) throw no(wrong ?? (found?.wrong ? `สคริปต์ "${script}" ใช้ไม่ได้: ${found.wrong}` : `ไม่พบสคริปต์ "${script ?? ''}" ใน local/steps.json`), 'no such script');
    const sha = await printOf(found.entry, localDirOf(project)), runner = runnerPath(context.config, found.entry.runner);
    if (!approvalFor(context.db, project.id, found.entry.id, sha)) throw no(`${whyNotAllowed(context.db, project.id, found.entry.id)}: ${found.entry.name}`, 'not allowed');
    if ('why' in runner) throw no(runner.why, 'no program for it');
    return { entry: found.entry, sha, runner: runner.path };
  }

  /** the round has come to a step for the machine: its scripts are copied, its parts laid in the line. Again after a stop or a hold: only what is not done */
  async function lay(context: AppContext, id: string): Promise<void> {
    const { db, config } = context, job = jobOf(context, id), at = standing(context, job);
    if (!at) return;
    try {
      const { entry, sha } = await ready(context, at.project, at.step.script), work = workOf(config, id);
      if (isFull(config)) throw no(FULL, 'disk is full');
      try { inputsFor(entry, job.input); } catch (error) { throw no(messageOf(error), 'a field does not fit'); } // said now, not after an hour
      // the copy of the job is the one that was allowed: made once, and again only when another content has been allowed since
      if (!fs.existsSync(work.local) || await printOf(entry, work.local) !== sha) { copyLocal(localDirOf(at.project), work); if (await printOf(entry, work.local) !== sha) throw no('ไฟล์ใน local/ เปลี่ยนระหว่างคัดลอก กดทำต่ออีกครั้ง', 'script changed'); }
      const kept = partsOf(db, at.run, at.step.id), again = againOf(db, at.run), remade = new Set<string>();
      if (closed || (db.prepare('SELECT state FROM jobs WHERE id = ?').get(id) as { state: string }).state !== 'running') return; // stopped meanwhile
      inTransaction(db, () => {
        const add = (part: Entry['parts'][number], seq: number) => { remade.add(part.id); addTask(db, { job: id, run: at.run, step: at.step.id, entry: entry.id, sha, unitName: entry.units, seq, part, asked: again?.id ?? null }); };
        if (!kept.length) entry.parts.forEach(add);
        else {
          // one part made again: that part, and a step that joins all parts into one. The others are not looked at
          if (again && !kept.some((t) => t.asked === again.id)) {
            for (const t of kept.filter((k) => kept.length === 1 || k.part === again.part)) {
              const part = entry.parts.find((p) => p.id === t.part);
              if (!part) throw no(`สคริปต์ "${entry.name}" ไม่มีส่วน "${t.part_name}" แล้ว`, 'no such part');
              set(db, t.id, { state: 'replaced' });
              add(part, t.seq);
            }
          }
          for (const t of partsOf(db, at.run, at.step.id)) if (['stopped', 'held'].includes(t.state)) set(db, t.id, { state: 'queued', queued_at: nowIso(), tries: 0, why: null, ended_at: null, sha256: sha });
        }
        db.prepare('UPDATE jobs SET step_now = ?, mark = ? WHERE id = ?').run(at.step.name, markOf(flowOf(at.project, at.version)), id);
      });
      for (const part of remade) fs.rmSync(outOf(work, at.step.id, part), { recursive: true, force: true });
      if (partsOf(db, at.run, at.step.id).every((t) => t.state === 'done')) finish(context, job);
    } catch (error) {
      if (!(error instanceof Refusal)) console.error(error);
      hold(context, id, messageOf(error), codeOf(error));
    }
  }

  /** every part of the step is done: its row is written, and the round goes on with the step after */
  function finish(context: AppContext, job: Job): void {
    const { db } = context, at = standing(context, job);
    if (!at) return;
    const parts = partsOf(db, at.run, at.step.id);
    if (!parts.length || parts.some((t) => t.state !== 'done')) return;
    const files = parts.flatMap(madeOf), units = parts.reduce((n, t) => n + t.unit_to - t.unit_from + 1, 0), ms = parts.reduce((n, t) => n + t.worked_ms, 0);
    const row = { ok: true, ms, detail: `ทำในเครื่องนี้ครบ ${units} ${parts[0].unit_name || 'หน่วย'}${parts.length > 1 ? ` ใน ${parts.length} ส่วน` : ''} ได้ ${files.length} ไฟล์ ไม่ใช้ AI`, input: `สคริปต์ ${parts[0].entry} ที่อนุญาตไว้ (${parts[0].sha256.slice(0, 16)})\n${parts.map((t) => `${t.part_name}: ${t.unit_name} ${t.unit_from}–${t.unit_to}`).join('\n')}`, output: files.map((f) => `${f.name}  ${f.bytes} bytes  ${f.sha256.slice(0, 16)}`).join('\n') };
    following(job.follow ?? newFollow(), () => inTransaction(db, () => goOn({ ...context, project: at.project }, job.id, at.version, { row }, 'running')));
    log(context, job, 'step done', { ms, step: at.step.id });
    context.queue.kick();
  }

  /** one start of one part, until its process is gone */
  async function runOne(context: AppContext, task: Task): Promise<void> {
    const { db, config } = context, job = jobOf(context, task.job_id), work = workOf(config, job.id), project = projectOf(context, job.project);
    const { entry, sha, runner } = await ready(context, project, task.entry);
    if (sha !== task.sha256 || await printOf(entry, work.local) !== sha) throw no('สคริปต์ของงานนี้ไม่ใช่ตัวที่อนุญาตไว้ตอนเริ่ม กดทำต่อเพื่อใช้ตัวใหม่', 'script changed');
    if (isFull(config)) throw no(FULL, 'disk is full');
    const out = outOf(work, task.step, task.part), given = await givenTo(context, job.id, entry, work.in);
    if (!entry.resumable) { fs.rmSync(out, { recursive: true, force: true }); fs.rmSync(logOf(work, task.id), { force: true }); set(db, task.id, { unit_done: task.unit_from - 1 }); }
    const first = taskNow(db, task.id).unit_done + 1; // the first unit that is not done
    clearAfter(out, entry, task.part, first - 1, task.unit_to);
    if (closed || taskNow(db, task.id).state !== 'queued') return;
    const began = Date.now(), slots = { from: Math.min(first, task.unit_to), to: task.unit_to, part: task.part, input: inputsFor(entry, job.input), files: Object.fromEntries(Object.entries(given).map(([field, f]) => [field, f.at])) };
    const times = (db.prepare('SELECT COUNT(*) AS n FROM job_tasks WHERE run_id = ? AND step = ? AND part = ? AND id <= ?').get(task.run_id, task.step, task.part, task.id) as { n: number }).n;
    const idle = Math.max(Date.parse(task.queued_at), Date.parse(lastRan(db, job.id) ?? '') || 0); // since when nothing of this job ran, although it could: while its own other parts were made it did not wait
    const run = start(config, work, task.id, entry, runner, out, slots, times);
    alive.add(run.pid);
    let why: Why | null = null, hard: ReturnType<typeof setTimeout> | null = null;
    const stop = (reason: Why) => {
      if (why) return;
      why = reason;
      if (!closed) set(db, task.id, { state: 'stopping' });
      signal(run.pid, 'SIGTERM');
      hard = setTimeout(() => signal(run.pid, 'SIGKILL'), GRACE);
    };
    now = { task, stop };
    set(db, task.id, { state: 'running', pid: run.pid, born: run.born, started_at: task.started_at ?? nowIso(), beat_at: nowIso(), waited_ms: task.waited_ms + Math.max(0, began - idle) });
    note(db, job.id, 'begun', { task: task.id, unit: first });
    const ended = new Promise<number | null>((resolve) => { run.child.once('exit', (code) => resolve(code)); run.child.once('error', () => resolve(-1)); });
    let unit = first - 1, unitAt = began, seen = -1, beat = began, disk = began, tail = '';
    const look = () => {
      const said = readLog(run.log, task.unit_from, task.unit_to), at = Date.now();
      tail = said.tail;
      let grew = said.size !== seen; seen = said.size;
      while (unit < said.done && unitThere(out, entry, task.part, unit + 1)) { unit += 1; note(db, job.id, 'unit', { task: task.id, unit, ms: at - unitAt }); unitAt = at; grew = true; set(db, task.id, { unit_done: unit, tries: 0 }); }
      if (grew) beat = at;
      set(db, task.id, { worked_ms: task.worked_ms + at - began, beat_at: new Date(beat).toISOString(), log_tail: wordsOf(tail) });
    };
    let code: number | null | undefined;
    for (;;) {
      code = await Promise.race([ended, new Promise<undefined>((r) => { setTimeout(() => r(undefined), POLL); })]);
      if (closed) return; // the database is closing: the next start of the app reads the log
      if (code !== undefined) break;
      const at = Date.now();
      look();
      if (why) continue;
      if (at - unitAt > entry.timeoutMin * 60_000) stop('late');
      else if (isPausedNow(context, job.project)) stop('paused');
      else if (at - disk > DISK_EVERY) { disk = at; if (isFull(config)) stop('full'); else if (!db.prepare('SELECT 1 FROM local_approvals WHERE project = ? AND entry = ? AND sha256 = ? AND ended_at IS NULL').get(project.id, entry.id, sha)) stop('ended'); }
    }
    if (hard) clearTimeout(hard);
    signal(run.pid, 'SIGKILL'); // whatever it left behind in its group
    alive.delete(run.pid); now = null;
    look();
    fs.rmSync(path.join(work.tmp, String(task.id)), { recursive: true, force: true });
    set(db, task.id, { exit_code: code, pid: null, born: null });
    const reason = why as Why | null;
    if (code === 0 && !reason) { // all of it is done when it says so by its end and every file is there
      for (; unit < task.unit_to && unitThere(out, entry, task.part, unit + 1); unit++) { note(db, job.id, 'unit', { task: task.id, unit: unit + 1, ms: Date.now() - unitAt }); unitAt = Date.now(); }
      set(db, task.id, { unit_done: unit });
      if (unit === task.unit_to && (!entry.out.file || fs.lstatSync(path.join(out, fileName(entry.out.file, task.part)), { throwIfNoEntry: false })?.isFile())) return done(context, job, taskNow(db, task.id), entry, out, given);
    }
    if (reason === 'person') return stopped(context, job.id);
    if (reason === 'paused') { set(db, task.id, { state: 'queued', queued_at: nowIso() }); note(db, job.id, 'stop', { task: task.id, more: { why: 'paused' } }); log(context, job, 'stopped', { step: task.step, why: 'project is paused' }); return; }
    if (reason === 'full' || reason === 'ended') throw reason === 'full' ? no(FULL, 'disk is full') : no(whyNotAllowed(db, project.id, entry.id), 'not allowed');
    failed(context, job, taskNow(db, task.id), entry, reason === 'late' ? `เกิน ${entry.timeoutMin} นาทีต่อหนึ่ง${entry.units} (หมดเวลา)` : code === 0 ? `สคริปต์จบโดยไม่ได้ทิ้งไฟล์ที่บอกไว้ (${fileName((unit < task.unit_to ? entry.out.unit : entry.out.file) ?? entry.out.file ?? '', task.part, unit + 1)})` : `สคริปต์หยุดเอง (รหัส ${code ?? 'ถูกปิด'})`, reason === 'late' ? 'out of time' : code === 0 ? 'left no file' : 'ended by itself');
  }

  /** a unit that breaks is tried once more; twice at the same place, and the job is set aside */
  function failed(context: AppContext, job: Job, task: Task, entry: Entry, why: string, code: Code): void {
    const { db } = context, tries = task.tries + 1, at = `${task.part_name} ${entry.units} ${Math.min(task.unit_done + 1, task.unit_to)}`;
    note(db, job.id, 'fail', { task: task.id, unit: task.unit_done + 1, more: { why, code: task.exit_code } });
    log(context, job, 'failed', { step: task.step, why: code });
    if (tries >= 2 || !entry.resumable) { set(db, task.id, { tries }); return hold(context, job.id, `${at}: ${why}${tries >= 2 ? ' สองครั้งที่เดิม' : ''}`, code); }
    set(db, task.id, { state: 'queued', queued_at: nowIso(), tries, restarts: task.restarts + 1, why });
    note(db, job.id, 'restart', { task: task.id, unit: task.unit_done + 1, more: { why } });
  }

  /** a part is whole: its file is kept with the job, and what lies in its folder is hashed, so that nobody has to believe later that it was not touched */
  async function done(context: AppContext, job: Job, task: Task, entry: Entry, out: string, given: Record<string, GivenFile>): Promise<void> {
    const { db, config } = context;
    for (const [field, f] of Object.entries(given)) if (await shaOfFile(f.at, true) !== f.sha256 || await shaOfFile(f.from, true) !== f.sha256) throw no(`ไฟล์ที่ให้มาในช่อง "${field}" เปลี่ยนไประหว่างทำ จึงไม่ใช้ผลนี้`, 'a given file changed');
    const left = await leftIn(out), made: Made[] = [];
    if (entry.out.file) { const name = fileName(entry.out.file, task.part), one = left.find((f) => f.name === name)!; made.push({ ...keepFile(config, job.id, freeName(config, job.id, name), path.join(out, name), one.sha256), kind: entry.out.kind }); }
    inTransaction(db, () => {
      set(db, task.id, { state: 'done', ended_at: nowIso(), why: null, made: JSON.stringify(made), tree: fingerOf(left), bytes: left.reduce((n, f) => n + f.bytes, 0) });
      note(db, job.id, 'part', { task: task.id, ms: taskNow(db, task.id).worked_ms });
    });
    const again = againOf(db, task.run_id);
    if (again && task.asked === again.id && !(await compareOthers(context, job.id, again))) throw no('ส่วนอื่นเปลี่ยนไประหว่างทำส่วนนี้ใหม่ จึงไม่ใช้ผลนี้', 'other parts changed');
    if (partsOf(db, task.run_id, task.step).every((t) => t.state === 'done')) finish(context, job);
  }

  /** the whole job rests, because somebody said so: whoever sent it, or one who looks after it. It goes on when they say so */
  function stopped(context: AppContext, id: string): void {
    const { db } = context, by = db.prepare("SELECT user_id AS id FROM job_events WHERE job_id = ? AND kind = 'stop' ORDER BY id DESC LIMIT 1").get(id) as { id: number | null } | undefined, team = by?.id != null && by.id !== jobOf(context, id).created_by;
    inTransaction(db, () => {
      db.prepare("UPDATE job_tasks SET state = 'stopped', stops = stops + 1, ended_at = ? WHERE job_id = ? AND state IN ('queued', 'running', 'stopping')").run(nowIso(), id);
      move(db, id, ['running'], 'held', { error: team ? STOPPED.team : STOPPED.sender, told: `${team ? 'ทีมที่ดูแล' : 'คุณ'}หยุดไว้ กด "ทำต่อ" ได้ทุกเมื่อ ส่วนที่เสร็จแล้วไม่ทำซ้ำ`, step_now: null });
    });
  }

  const work = async (): Promise<void> => {
    const context = getContext();
    for (let task = closed ? undefined : nextTask(context.db); task; task = closed ? undefined : nextTask(context.db)) {
      const job = task.job_id;
      try { await runOne(context, task); } catch (error) {
        now = null;
        if (closed) return;
        if (!(error instanceof Refusal)) console.error(error);
        hold(context, job, messageOf(error), codeOf(error));
      }
    }
  };

  const lane = {
    kick(): void {
      if (working || closed) return;
      working = work().catch((error) => { if (!closed) console.error('เลนงานในเครื่องหยุดเพราะ:', error); }).finally(() => { working = null; if (!closed && nextTask(getContext().db)) lane.kick(); });
    },
    /** a round waits for the machine at this job's step (queue.ts) */
    begin(job: string): void {
      const p = lay(getContext(), job).catch((error) => { if (!closed) console.error(error); }).finally(() => { begins.delete(p); lane.kick(); });
      begins.add(p);
    },
    async idle(): Promise<void> { while (working || begins.size) await Promise.all([working, ...begins]); },
    /** stops a job on the machine: at once when nothing of it runs, else when its process is gone */
    stop(job: string, user: number | null): void {
      const context = getContext();
      note(context.db, job, 'stop', { user, more: { why: 'person' } });
      if (now?.task.job_id === job) now.stop('person'); else stopped(context, job);
    },
    running: (): number | null => now?.task.id ?? null,
    /** the project was paused or the permission ended: looked at within a moment by the loop itself */
    close(): void { closed = true; if (now) now.stop('person'); endAll(); },
    recover(): number {
      const context = getContext(), { db, config } = context, cut = (db.prepare("SELECT * FROM job_tasks WHERE state IN ('running', 'stopping')").all() as Task[]);
      for (const task of cut) {
        if (task.pid && task.born && bornOf(task.pid) === task.born) signal(task.pid, 'SIGKILL'); // it went on without the app: nobody watched its limits
        const work = workOf(config, task.job_id), entry = (() => { try { return entriesOf(projectOf(context, jobOf(context, task.job_id).project)).entries.find((e) => e.id === task.entry)?.entry ?? null; } catch { return null; } })();
        let unit = task.unit_done;
        const said = readLog(logOf(work, task.id), task.unit_from, task.unit_to).done;
        while (entry && unit < said && unitThere(outOf(work, task.step, task.part), entry, task.part, unit + 1)) { unit += 1; note(db, task.job_id, 'unit', { task: task.id, unit }); }
        set(db, task.id, { unit_done: unit, pid: null, born: null });
        if (task.state === 'stopping') { stopped(context, task.job_id); continue; }
        if (!entry?.resumable) { hold(context, task.job_id, 'แอปปิดกลางทาง และสคริปต์นี้เริ่มต่อจากกลางทางไม่ได้ กดทำต่อเพื่อทำส่วนนี้ตั้งแต่ต้น', 'app closed'); continue; }
        set(db, task.id, { state: 'queued', queued_at: nowIso(), restarts: task.restarts + 1, why: 'แอปปิดกลางทาง' });
        note(db, task.job_id, 'restart', { task: task.id, unit: unit + 1, more: { why: 'แอปปิดกลางทาง' } });
      }
      // a round that came to a step for the machine just before the app was gone: nothing of it lies in the line yet, or all of it is done and nobody said so
      const lost = db.prepare("SELECT jobs.id FROM jobs JOIN runs ON runs.job_id = jobs.id WHERE jobs.state = 'running' AND runs.state = 'running' AND runs.wait = 'task' AND NOT EXISTS (SELECT 1 FROM job_tasks WHERE job_tasks.run_id = runs.id AND job_tasks.step = runs.at_step AND job_tasks.state = 'queued')").all() as { id: string }[];
      for (const { id } of lost) lane.begin(id);
      return cut.length;
    },
  };
  return lane;

  function isPausedNow({ db }: AppContext, project: string): boolean { return (db.prepare('SELECT status FROM projects WHERE id = ?').get(project) as { status: string } | undefined)?.status !== 'active'; }
}
