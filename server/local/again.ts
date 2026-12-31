// One part of a job made again (ทำใหม่เฉพาะส่วนนี้). The round goes back to the first step that makes this part and comes to the same gate again: each script on the way makes this part only, a script that
// joins all parts into one runs whole, and every other part is left alone. Before and after, the files of the others are hashed and compared, and both are written down.
import type { Context } from '../context.ts';
import { inTransaction, type Db } from '../db.ts';
import { flowOf } from '../project.ts';
import { newState, type RoundState } from '../steps/kinds.ts';
import { nowIso, Refusal } from '../util.ts';
import { getVersion } from '../versions.ts';
import { move } from '../jobState.ts';
import { scriptsOf } from './ready.ts';
import { fingerOf, leftIn, outOf, workOf } from './run.ts';
import { gateOf, note, partsOf, set, taskNow, tasksOfRun } from './tasks.ts';

/** id: the event that asked. before: the hash of every other part, by its task */
export type Again = { id: number; run: string; part: string; gate: string; before: Record<string, string> };
export function againOf(db: Db, run: string): Again | null {
  const row = db.prepare("SELECT job_events.id, more FROM job_events JOIN runs ON runs.job_id = job_events.job_id WHERE runs.id = ? AND kind = 'again' ORDER BY job_events.id DESC LIMIT 1").get(run) as { id: number; more: string } | undefined;
  const more = row && JSON.parse(row.more) as Again;
  return more?.run === run ? { ...more, id: row!.id } : null;
}

type Latest = { id: string; version: string; state: string; at_step: string | null; wait: string | null; kept: string | null };
/** the caller has looked at whether this person may decide on this job (jobDecide.ts) */
export async function makeAgain(context: Context, user: { id: number }, job: string, part: string, reason: string, record: () => void = () => {}): Promise<void> {
  const { db, project, config } = context, run = db.prepare('SELECT id, version, state, at_step, wait, kept FROM runs WHERE job_id = ? ORDER BY round DESC LIMIT 1').get(job) as Latest | undefined;
  const steps = run ? flowOf(project, getVersion(project.workflowDir, run.version)).steps : [];
  if (!run?.kept || !(run.state === 'done' || run.wait === 'person')) throw new Refusal('งานนี้ไม่ได้รอให้ดูส่วนไหนอยู่', 409);
  const gate = gateOf(db, run), until = steps.findIndex((s) => s.id === gate);
  const from = steps.slice(0, until + 1).find((s) => partsOf(db, run.id, s.id).some((t) => t.part === part && partsOf(db, run.id, s.id).length > 1));
  if (!from) throw new Refusal('ไม่พบส่วนนี้ในงาน ทำใหม่เฉพาะส่วนได้เมื่องานมีหลายส่วน', 404);
  const cannot = scriptsOf(context, project, run.version)?.waits;
  if (cannot?.length) throw new Refusal('ตอนนี้เครื่องทำใหม่ให้ไม่ได้ เพราะสคริปต์ของแอปยังรันในเครื่องนี้ไม่ได้ ของเดิมยังอยู่ครบ ให้ผ่านได้ตามปกติ', 409); // else a job that waits for its reader would be set aside
  const work = workOf(config, job), before: Again['before'] = {};
  for (const t of tasksOfRun(db, run.id)) {
    if (t.part === part || partsOf(db, run.id, t.step).length < 2) continue;
    const now = fingerOf(await leftIn(outOf(work, t.step, t.part), true));
    if (now !== t.tree) throw new Refusal(`ไฟล์ของ "${t.part_name}" ในเครื่องหายหรือไม่ตรงกับตอนที่ทำเสร็จ จึงทำใหม่เฉพาะส่วนไม่ได้ ส่งเป็นงานใหม่แทน`, 409);
    before[t.id] = now;
  }
  inTransaction(db, () => {
    record();
    note(db, job, 'again', { user: user.id, more: { run: run.id, part, gate, reason, before } satisfies Omit<Again, 'id'> & { reason: string } });
    const state: RoundState = { ...newState(), ...JSON.parse(run.kept as string) as RoundState, again: { part, gate }, to: null, does: '' };
    db.prepare("UPDATE runs SET state = 'running', ended_at = NULL, at_step = ?, wait = NULL, kept = ? WHERE id = ? AND state IN ('running', 'done')").run(from.id, JSON.stringify(state), run.id);
    move(db, job, ['waiting'], 'queued', { queued_at: nowIso(), waits_user: null, waits_dept: null, waits_from: null });
  });
  context.queue.kick();
}

export type Compared = { part: string; same: boolean; files: { step: string; part: string; name: string; before: string; after: string }[] };
/** the part is new: are the others what they were? One that is not is made again too, when the job goes on */
export async function compareOthers(context: Pick<Context, 'db' | 'config'>, job: string, again: Again): Promise<boolean> {
  const { db, config } = context, work = workOf(config, job), files: Compared['files'] = [], changed: number[] = [];
  for (const [id, before] of Object.entries(again.before)) {
    const t = taskNow(db, Number(id)), after = fingerOf(await leftIn(outOf(work, t.step, t.part), true));
    files.push({ step: t.step, part: t.part, name: t.part_name, before, after });
    if (after !== before) changed.push(t.id);
  }
  inTransaction(db, () => {
    note(db, job, 'kept', { more: { part: again.part, same: !changed.length, files } satisfies Compared });
    for (const id of changed) set(db, id, { state: 'held', unit_done: taskNow(db, id).unit_from - 1, made: null, tree: null });
  });
  return !changed.length;
}
