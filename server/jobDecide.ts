// What the person who sent a job does with it, and what an engineer does with a job that was set aside.
// Every change of state goes through jobState.move, so nothing can skip a step (e.g. send before approving).
import { mustBeOpen } from './access.ts';
import type { User } from './auth.ts';
import { checkBanned, checkLength } from './checks.ts';
import type { Context } from './context.ts';
import { inTransaction } from './db.ts';
import { draftRounds, latestRun, roundLimit, type RunRow } from './jobRead.ts';
import { getJobFor, isTheirs, jobStatus, waitsForOf } from './jobs.ts';
import { move } from './jobState.ts';
import { maskPersonalInfo } from './pii.ts';
import { Refusal, nowIso } from './util.ts';
import { flowOf, markOf } from './project.ts';
import type { MadeStep } from './steps/made.ts';
import { checkRule, type Rule } from './steps/rules.ts';
import { getVersion, type Version } from './versions.ts';
import { draftHash, goOn, openRun } from './workflow.ts';
import { makeAgain } from './local/again.ts';
import { answerList, listAt } from './local/lists.ts';
import { backToRows } from './local/rows.ts';
import { lastFiles } from './local/view.ts';
import { note } from './local/tasks.ts';
import { refuseBrokenSet } from './local/set.ts';
import { drawAgain, drawnStepOf } from './steps/drawn.ts';
import { tasksOfRun } from './local/tasks.ts';

const MAX_ANSWER = 300;
const MAX_REASON = 500;

/** why somebody sends work back: one of five, so that they can be counted; the free line says the rest */
export const WHYS = { facts: 'ข้อมูลไม่ถูก', missing: 'ขาดเรื่องที่ต้องมี', tone: 'น้ำเสียงไม่เหมาะ', length: 'ยาวหรือสั้นไป', other: 'เรื่องอื่น' } as const;

/** the job that waits for this person's decision: their own, or one a step of its workflow sent to them */
function theirJob(context: Context, user: User, id: string) {
  const job = getJobFor(context, user, id);
  if (!isTheirs(context, user, job)) throw new Refusal(job.state === 'waiting' && (job.waits_user !== null || job.waits_dept !== null) ? `งานนี้รอ ${waitsForOf(context, context.project.company, job)} ไม่ใช่คุณ` : 'ทำได้เฉพาะงานของคุณเอง', 403);
  mustBeOpen(context);
  return job;
}
/** what code can say of a person's own words: the rules of the checks this round has (or, in a version from before, the banned words and the length) */
function checkWords(context: Context, run: RunRow, marks: string[], message: string, text: string): string[] {
  const version = getVersion(context.project.workflowDir, run.version), { config } = version;
  if (!version.form) return [checkBanned(text, config.banned), checkLength(text, config.maxLength)].filter((c) => !c.ok).map((c) => c.detail);
  const job = context.db.prepare('SELECT input_json AS input FROM jobs WHERE id = ?').get(run.job_id) as { input: string | null }, seen = { answer: text, input: job.input ? JSON.parse(job.input) as Record<string, string> : {}, message, notes: version.notes, named: [] };
  return rulesOf(version, marks).filter((r) => r.rule !== 'names-a-note' && r.rule !== 'ai-reads').map((r) => checkRule(r as Exclude<Rule, { rule: 'ai-reads' }>, seen)).filter((c) => !c.ok).map((c) => c.detail);
}
const rulesOf = (version: Version, marks: string[]): Rule[] => (version.flow?.steps as MadeStep[]).filter((s) => s.kind === 'check' && (!s.onlyWhen || marks.includes(s.onlyWhen))).flatMap((s) => s.rules ?? []);

function ownJob(context: Context, user: User, id: string) {
  const job = getJobFor(context, user, id);
  if (job.created_by !== user.id) throw new Refusal('ทำได้เฉพาะงานของคุณเอง', 403);
  mustBeOpen(context);
  return job;
}

/** the customer's answers to the questions back; every question needs one, then the job goes back in line */
export function answer(context: Context, user: User, id: string, body: { answers?: unknown }) {
  const job = ownJob(context, user, id);
  if (job.state !== 'asking') throw new Refusal('งานนี้ไม่ได้รอคำตอบแล้ว', 409);
  const questions = context.db.prepare(`SELECT id, question FROM job_questions WHERE job_id = ? AND answer IS NULL ORDER BY position`).all(id) as { id: number; question: string }[];
  const given = (body.answers && typeof body.answers === 'object' ? body.answers : {}) as Record<string, unknown>;
  const missing = questions.filter((q) => typeof given[q.id] !== 'string' || !(given[q.id] as string).trim());
  if (missing.length) throw new Refusal(`ยังไม่ได้ตอบ: ${missing.map((q) => q.question).join(' · ')}`);
  inTransaction(context.db, () => {
    for (const q of questions) {
      // answers are kept like the message: phone numbers and addresses masked first
      const text = maskPersonalInfo((given[q.id] as string).trim().slice(0, MAX_ANSWER)).text;
      context.db.prepare('UPDATE job_questions SET answer = ?, answered_at = ? WHERE id = ?').run(text, nowIso(), q.id);
    }
    move(context.db, id, ['asking'], 'queued', { queued_at: nowIso() });
  });
  context.queue.kick();
  return jobStatus(context, user, id);
}

/**
 * The decision on the draft that was read (draftHash must match the latest draft).
 *   approve  as it is; the checks must have passed
 *   return   with a reason that goes into the next round's orders to the AI; refused once the version's round limit is reached
 *   edit     the person's own words, checked by code only (banned words, length); a strict-way job asks to confirm once more
 */
export function decide(context: Context, user: User, id: string, input: { decision?: unknown; reason?: unknown; why?: unknown; draftHash?: unknown; text?: unknown; confirm?: unknown; heard?: unknown; looked?: unknown }) {
  const job = theirJob(context, user, id);
  if (job.state !== 'waiting') throw new Refusal('งานนี้ไม่ได้รอคำตัดสินแล้ว', 409);
  const decision = ['approve', 'return', 'edit'].includes(String(input.decision)) ? String(input.decision) : null;
  if (!decision) throw new Refusal('เลือก ผ่าน · ให้แก้ · หรือแก้คำเอง');
  const run = latestRun(context, id), open = openRun(context.db, id); // open: the round stands at a step in the middle, and goes on after this decision
  if (!run || !(run.state === 'done' ? run.draft !== null : open?.wait === 'person')) throw new Refusal('ยังไม่มีร่างให้ตัดสิน', 409);
  const draft = run.draft ?? '', marks = open ? (JSON.parse(open.kept) as { marks?: string[] }).marks ?? [] : [], version = open && getVersion(context.project.workflowDir, run.version);
  if (input.draftHash !== draftHash(draft)) throw new Refusal('ร่างเปลี่ยนไปแล้ว เปิดหน้าใหม่แล้วอ่านอีกครั้ง', 409);
  // masked like the message: the reason is kept and goes into the AI's next orders
  const why = Object.hasOwn(WHYS, String(input.why)) ? String(input.why) as keyof typeof WHYS : null, written = typeof input.reason === 'string' ? maskPersonalInfo(input.reason.trim().slice(0, MAX_REASON)).text : '', reason = written || (decision === 'return' && why && why !== 'other' ? WHYS[why] : '');
  /** passed: the job is ready to be used, or its round goes on with the steps after this one */
  const passed = (text?: string) => { if (open && version) goOn(context, id, version, text === undefined ? {} : { draft: text }); else { move(context.db, id, ['waiting'], 'approved'); const signed = markOf(flowOf(context.project, getVersion(context.project.workflowDir, run.version)), user.displayName, input.heard === true ? null : unheardOf(context, id)); if (signed && job.mark) context.db.prepare('UPDATE jobs SET mark = ? WHERE id = ?').run(signed, id); } };
  const record = (kind: 'approve' | 'return', extra: { edited?: string; diff?: string } = {}) =>
    context.db.prepare(`INSERT INTO approvals (job_id, run_id, decision, reason, draft_hash, decided_by, decided_at, edited_text, diff, ai_checked, why)
                        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .run(id, run.id, kind, reason || null, draftHash(draft), user.id, nowIso(), extra.edited ?? null, extra.diff ?? null, extra.edited ? 0 : 1, kind === 'return' ? why : null);

  if (decision === 'approve') {
    if (run.passed !== 1) throw new Refusal('ตัวตรวจยังไม่ผ่าน อนุมัติแบบนี้ไม่ได้ ให้แก้ หรือแก้คำเองแล้วกดผ่าน', 409);
    if (listAt(context, id)) throw new Refusal('ตอบให้ครบทุกแถวก่อน แล้วงานจะเดินต่อเอง', 409);
    if (!draft.trim() && !hasFiles(context, run.id)) throw new Refusal('ยังไม่มีคำตอบให้ผ่าน เขียนคำตอบเองก่อน', 409);
    const looked = refuseBrokenSet(context, id, input.looked);
    inTransaction(context.db, () => { record('approve'); if (looked) note(context.db, id, 'looked', { user: user.id, more: looked }); passed(); });
    context.queue.kick();
  } else if (decision === 'return') {
    if (!reason) throw new Refusal('บอกเหตุผลที่ให้แก้ AI จะได้แก้ถูกจุด');
    const limit = roundLimit(context, run.version);
    const used = draftRounds(context, id).length;
    if (used >= limit) throw new Refusal(`ครบ ${limit} รอบแล้ว ให้แก้อีกไม่ได้ แก้คำเองแล้วกดผ่านได้`, 409);
    inTransaction(context.db, () => {
      record('return');
      // a round that stood in the middle ends here: the next one begins at the first step, with what this person asked for
      if (open) context.db.prepare("UPDATE runs SET state = 'done', draft = ?, ended_at = ?, at_step = NULL, wait = NULL, kept = NULL WHERE id = ?").run(draft, nowIso(), open.id);
      move(context.db, id, ['waiting'], 'queued', { queued_at: nowIso(), waits_user: null, waits_dept: null, waits_from: null });
    });
    context.queue.kick();
  } else {
    const text = typeof input.text === 'string' ? input.text.trim() : '';
    if (!text) throw new Refusal('ยังไม่มีข้อความที่แก้');
    if (text === draft.trim()) throw new Refusal('ข้อความเหมือนร่างเดิม กด "ผ่าน" แทน');
    const failed = checkWords(context, run, marks, job.message, text);
    if (failed.length) throw new Refusal(`คำที่แก้ไม่ผ่านตัวตรวจ: ${failed.join(' · ')}`);
    const made = getVersion(context.project.workflowDir, run.version), codeOnly = Boolean(made.form) && !rulesOf(made, marks).some((r) => r.rule === 'ai-reads'); // every check of it has just looked at these words
    // a strict-way job, or a draft the checks did not pass, needs one more yes: the AI did not check these words
    if (input.confirm !== true && !codeOnly && (job.risk === 'high' || run.passed !== 1)) {
      const flagged = (context.db.prepare('SELECT name, detail FROM steps WHERE run_id = ? AND ok = 0 ORDER BY position').all(run.id) as { name: string; detail: string }[])
        .map((c) => `${c.name}: ${c.detail}`).join(' · ');
      const why = job.risk === 'high' ? 'งานนี้เป็นเรื่องเสี่ยง' : `ร่างนี้ตัวตรวจไม่ผ่าน (${flagged})`;
      throw new Refusal(`${why} และ AI ไม่ได้ตรวจคำที่คุณแก้ กดยืนยันอีกครั้งถ้าจะใช้คำนี้`, 409);
    }
    inTransaction(context.db, () => {
      record('approve', { edited: text, diff: JSON.stringify(changeOf(draft, text)) });
      passed(text);
    });
    context.queue.kick();
  }
  return jobStatus(context, user, id);
}

// ----- M2: files of this machine, and lists -----
const hasFiles = ({ db }: Context, run: string): boolean => db.prepare("SELECT 1 FROM job_tasks WHERE run_id = ? AND state = 'done' AND made IS NOT NULL").get(run) !== undefined;
const MOST_AGAIN = 20;
/** one part is not good: it is made again and the others stay (local/again.ts). It counts as work that was sent back, with the reason */
export async function askAgain(context: Context, user: User, id: string, body: { part?: unknown; reason?: unknown; why?: unknown; draftHash?: unknown }) {
  const job = theirJob(context, user, id);
  if (job.state !== 'waiting') throw new Refusal('งานนี้ไม่ได้รอคำตัดสินแล้ว', 409);
  const run = latestRun(context, id), reason = maskPersonalInfo(String(body.reason ?? '').trim().slice(0, MAX_REASON)).text, why = Object.hasOwn(WHYS, String(body.why)) ? String(body.why) : 'other';
  if (!run || !reason) throw new Refusal('บอกก่อนว่าไม่ผ่านเพราะอะไร');
  if (body.draftHash !== draftHash(run.draft ?? '')) throw new Refusal('งานเปลี่ยนไปแล้ว เปิดหน้าใหม่แล้วดูอีกครั้ง', 409);
  if ((context.db.prepare("SELECT COUNT(*) AS n FROM job_events WHERE job_id = ? AND kind = 'again'").get(id) as { n: number }).n >= MOST_AGAIN) throw new Refusal(`งานนี้ทำใหม่เฉพาะส่วนครบ ${MOST_AGAIN} ครั้งแล้ว ส่งเป็นงานใหม่`, 409);
  await makeAgain(context, user, id, String(body.part ?? ''), reason, () => {
    context.db.prepare(`INSERT INTO approvals (job_id, run_id, decision, reason, draft_hash, decided_by, decided_at, ai_checked, why) VALUES (?, ?, 'return', ?, ?, ?, ?, 1, ?)`).run(id, run.id, reason, draftHash(run.draft ?? ''), user.id, nowIso(), why);
  });
  return jobStatus(context, user, id);
}
/** a picture the page drew is not good: the page has drawn that one again and sent it; it takes its place, and the job still waits for this person */
export function askDrawn(context: Context, user: User, id: string, body: { part?: unknown; upload?: unknown; reason?: unknown; words?: unknown; draftHash?: unknown }) {
  const job = theirJob(context, user, id), run = latestRun(context, id), reason = maskPersonalInfo(String(body.reason ?? '').trim().slice(0, MAX_REASON)).text, words = maskPersonalInfo(String(body.words ?? '').trim().slice(0, MAX_REASON)).text;
  if (job.state !== 'waiting' || !run) throw new Refusal('งานนี้ไม่ได้รอคำตัดสินแล้ว', 409);
  if (!reason) throw new Refusal('บอกก่อนว่าไม่ผ่านเพราะอะไร');
  if (body.draftHash !== draftHash(run.draft ?? '')) throw new Refusal('งานเปลี่ยนไปแล้ว เปิดหน้าใหม่แล้วดูอีกครั้ง', 409);
  const found = drawnStepOf(flowOf(context.project, getVersion(context.project.workflowDir, run.version)).steps, tasksOfRun(context.db, run.id).map((t) => t.step));
  if (!found) throw new Refusal('งานนี้ไม่มีภาพที่วาดในหน้าเว็บ', 409);
  if ((context.db.prepare("SELECT COUNT(*) AS n FROM job_events WHERE job_id = ? AND kind = 'again'").get(id) as { n: number }).n >= MOST_AGAIN) throw new Refusal(`งานนี้ทำใหม่เฉพาะส่วนครบ ${MOST_AGAIN} ครั้งแล้ว ส่งเป็นงานใหม่`, 409);
  drawAgain(context, user, id, run, found, { part: String(body.part ?? ''), upload: String(body.upload ?? ''), reason, words }, () => {
    context.db.prepare(`INSERT INTO approvals (job_id, run_id, decision, reason, draft_hash, decided_by, decided_at, ai_checked, why) VALUES (?, ?, 'return', ?, ?, ?, ?, 1, 'other')`).run(id, run.id, reason, draftHash(run.draft ?? ''), user.id, nowIso());
  });
  return jobStatus(context, user, id);
}
/** what of the result has to be played to be known: a clip is watched, a sound is heard. null: neither is in it. Whether it was, the page says */
function unheardOf({ db }: Context, id: string): 'ฟัง' | 'ดู' | null { const kinds = lastFiles(db, id).map((f) => f.kind); return kinds.includes('video') ? 'ดู' : kinds.includes('sound') ? 'ฟัง' : null; }
/** the result shows that a row was answered wrongly: back to the rows, with the answers as they were (local/rows.ts) */
export function backToList(context: Context, user: User, id: string) {
  const job = theirJob(context, user, id);
  if (job.state !== 'waiting' || job.created_by !== user.id) throw new Refusal('งานนี้ไม่ได้รอคำตัดสินของคุณแล้ว', 409);
  backToRows(context, user, id);
  return jobStatus(context, user, id);
}
/** the answers to a list: all rows at once, and then the round goes on with what was said yes to */
export function decideList(context: Context, user: User, id: string, body: { rows?: unknown }) {
  const job = theirJob(context, user, id), list = listAt(context, id);
  if (job.state !== 'waiting' || !list) throw new Refusal('งานนี้ไม่ได้รอคำตอบของรายการแล้ว', 409);
  const { draft, answers } = answerList(context, id, list, body.rows), before = latestRun(context, id)?.draft ?? '';
  inTransaction(context.db, () => {
    context.db.prepare(`INSERT INTO approvals (job_id, run_id, decision, draft_hash, decided_by, decided_at, ai_checked) VALUES (?, ?, 'approve', ?, ?, ?, 1)`).run(id, list.run, draftHash(before), user.id, nowIso());
    note(context.db, id, 'list', { user: user.id, more: { gate: list.gate, yes: answers.filter((a) => a.answer === 'yes').length, no: answers.filter((a) => a.answer === 'no').length, edit: answers.filter((a) => a.answer === 'edit').length } });
    goOn(context, id, getVersion(context.project.workflowDir, list.version), { draft });
  });
  context.queue.kick();
  return jobStatus(context, user, id);
}

/** what changed: the part both texts share at the start and the end stays, the middle was taken out and put in */
export function changeOf(before: string, after: string): { keepStart: string; removed: string; added: string; keepEnd: string } {
  const a = [...before];
  const b = [...after];
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start += 1;
  let end = 0;
  while (end < a.length - start && end < b.length - start && a[a.length - 1 - end] === b[b.length - 1 - end]) end += 1;
  return { keepStart: a.slice(0, start).join(''), removed: a.slice(start, a.length - end).join(''), added: b.slice(start, b.length - end).join(''), keepEnd: a.slice(a.length - end).join('') };
}

/** the preview sends nothing to anyone: the person copies the reply, sends it themselves, and marks it here */
export function markSent(context: Context, user: User, id: string) {
  ownJob(context, user, id);
  move(context.db, id, ['approved'], 'sent', { sent_by: user.id, sent_at: nowIso() });
  return jobStatus(context, user, id);
}

/** an engineer puts a job that was set aside back in line, with its tries counted from zero */
export function retry(context: Context, user: User, id: string) {
  getJobFor(context, user, id);
  mustBeOpen(context);
  move(context.db, id, ['held'], 'queued', { queued_at: nowIso(), attempts: 0, error: null });
  context.queue.kick();
  return jobStatus(context, user, id);
}
