// Which state of a job may follow which. Every change of a job's state goes through move(),
// so a job can never jump somewhere the table below does not allow (e.g. from "waiting" straight to "sent").
import type { Db } from './db.ts';
import { nowIso, Refusal } from './util.ts';

export type JobState = 'queued' | 'running' | 'asking' | 'waiting' | 'approved' | 'sent' | 'held' | 'returned' | 'failed';

export const NEXT: Record<JobState, JobState[]> = {
  queued: ['running'],                               // the worker takes it
  running: ['asking', 'waiting', 'queued', 'held'],  // info missing · draft ready · ran out of time, try again · tried 3 times, or cannot work
  asking: ['queued'],                                // the user answered every question
  waiting: ['approved', 'queued'],                   // approved (as it is, or with the person's own words) · sent back to change
  approved: ['sent'],                                // the user marked it as sent
  sent: [],
  held: ['queued'],                                  // an engineer pressed "try again"
  returned: [],                                      // rows made before the user loop: sent back, never run again
  failed: [],                                        // rows made before the user loop
};

/** what a person reads for each state; the same words on every page */
export const STATE_NAMES: Record<JobState, string> = {
  queued: 'รอคิว', running: 'กำลังทำ', asking: 'รอคุณตอบคำถาม', waiting: 'รอคุณอ่าน', approved: 'ผ่านแล้ว ยังไม่ได้ส่ง',
  sent: 'ส่งแล้ว', held: 'พักไว้ รอทีมสร้าง', returned: 'ส่งกลับแล้ว (แบบเก่า)', failed: 'พัง (แบบเก่า)',
};

/** a job on this machine that somebody stopped: it rests too, but nothing is wrong and nobody has to help (local/lane.ts) */
export const STOPPED = { sender: 'คนส่งงานกดหยุดไว้', team: 'ทีมที่ดูแลกดหยุดไว้' };
export const stoppedBy = (row: { state: string; error: string | null }): 'sender' | 'team' | null => (row.state !== 'held' ? null : row.error === STOPPED.sender ? 'sender' : row.error === STOPPED.team ? 'team' : null);

export const canMove = (from: JobState, to: JobState): boolean => NEXT[from]?.includes(to) ?? false;

/**
 * Moves one job from one of the states in `from` to `to`, with other columns set in the same statement.
 * If the job is no longer in a state it may leave this way (someone else moved it first), nothing changes and the person reads why.
 */
export function move(db: Db, id: string, from: JobState[], to: JobState, set: Record<string, string | number | null> = {}): void {
  for (const f of from) if (!canMove(f, to)) throw new Error(`ทางนี้ไม่อยู่ในตารางสถานะ: ${f} → ${to}`);
  const columns = Object.keys(set);
  if (columns.some((c) => !/^[a-z_]+$/.test(c))) throw new Error('ชื่อคอลัมน์ไม่ถูกต้อง');
  const assignments = ['state = ?', 'updated_at = ?', ...columns.map((c) => `${c} = ?`)].join(', ');
  const marks = from.map(() => '?').join(', ');
  const result = db.prepare(`UPDATE jobs SET ${assignments} WHERE id = ? AND state IN (${marks})`)
    .run(to, nowIso(), ...columns.map((c) => set[c]), id, ...from);
  if (Number(result.changes) !== 1) throw new Refusal(`งานนี้ไม่ได้อยู่ในขั้นที่ทำแบบนี้ได้แล้ว (ตอนนี้: ${STATE_NAMES[currentState(db, id)] ?? 'ไม่พบ'})`, 409);
}

function currentState(db: Db, id: string): JobState {
  return (db.prepare('SELECT state FROM jobs WHERE id = ?').get(id) as { state: JobState } | undefined)?.state as JobState;
}

// ----- M4: rows of a batch (batch.ts) -----
/** the row a job is, for the way back from its page */
export const batchOfJob = (db: Db, job: string): { id: string; n: number } | null => { const r = db.prepare('SELECT batch_id AS id, n FROM batch_rows WHERE job_id = ?').get(job) as { id: string; n: number } | undefined; return r ? { ...r } : null; };
