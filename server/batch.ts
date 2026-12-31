// Many rows of one app at once (งานชุด). A row becomes one job and keeps it: a row that is done is never run or paid again, not when others are done again and not after the app was closed.
//   reading   what was pasted or a table → rows of the form, each looked at before anything begins
//   feeding   one row of a batch is in the line at a time, so that a batch of 500 keeps nobody else waiting, and to pause or to stop is only not to feed (feedBatches; queue.ts asks)
//   again     only rows that broke or lack something, on the release they first ran on unless somebody says otherwise
//   out       only answers a person has passed
import { COMPANY_RESTS, roleIn } from './access.ts';
import { isForAnother } from './ai/recorded.ts';
import type { User } from './auth.ts';
import { inCompany } from './companyScope.ts';
import type { AppContext, Context } from './context.ts';
import { writeCsv } from './csv.ts';
import { inTransaction } from './db.ts';
import { following, newFollow } from './follow.ts';
import { createJob, errorFor, formOf, isTheirs, JOB_SELECT, MAX_MESSAGE, proofOf, waitsForOf, type JobRow } from './jobs.ts';
import { move } from './jobState.ts';
import { lastFiles } from './local/view.ts';
import { outputPath } from './outputs.ts';
import { MADE_WORKFLOW } from './project.ts';
import { refuseWhenFull } from './quota.ts';
import { nowIso, Refusal } from './util.ts';
import { getVersion, type Form, type FormField } from './versions.ts';
import { draftHash, roundNeed } from './workflow.ts';
import { zipOf, type InZip } from './zip.ts';
import fs from 'node:fs';

type Batch = { id: string; project: string; user_id: number; name: string; release: string; state: 'running' | 'paused' | 'cancelled'; told: string | null; follow: string | null; created_at: string; updated_at: string };
type Row = { batch_id: string; n: number; input: string; state: 'wait' | 'lacks' | 'begun' | 'cancelled'; lacks: string | null; release: string; job_id: string | null; tries: number; updated_at: string };
type Input = Record<string, string>;

const oneMessage = (): FormField => ({ id: 'message', name: 'ข้อความลูกค้า', kind: 'long', must: true, max: MAX_MESSAGE });
/** the fields a row is filled into: those of the form, or the one message of a workflow from before there were forms */
const fieldsOf = (form: Form | null): FormField[] => form?.fields ?? [oneMessage()];

// ---------- reading ----------

const note = ({ db }: Pick<AppContext, 'db'>, id: string, kind: string, user: number | null, more: object = {}): void => { db.prepare('INSERT INTO batch_events (batch_id, at, kind, user_id, more) VALUES (?, ?, ?, ?, ?)').run(id, nowIso(), kind, user, JSON.stringify(more)); };

// ---------- feeding ----------

/** the worker is about to take the next job: every batch that has none in the line puts its next row there */
export function feedBatches(base: AppContext): void {
  const { db } = base;
  const next = db.prepare(`SELECT batches.*, MIN(r.n) AS n FROM batches JOIN batch_rows r ON r.batch_id = batches.id AND r.state = 'wait' JOIN projects ON projects.id = batches.project
    WHERE batches.state = 'running' AND projects.status = 'active' AND NOT ${COMPANY_RESTS} AND NOT EXISTS (SELECT 1 FROM batch_rows b JOIN jobs ON jobs.id = b.job_id WHERE b.batch_id = batches.id AND b.state = 'begun' AND jobs.state IN ('queued', 'running'))
    GROUP BY batches.id ORDER BY batches.updated_at`).all() as (Batch & { n: number })[];
  for (const b of next) {
    const broken = threeAlike(base, b); if (broken) { rest(broken); continue; }
    try { begin(base, b, b.n); } catch (error) {
      // nothing can begin now, for a reason that is the same for every row: the batch rests and says why
      const told = error instanceof Refusal ? error.message : 'แอปมีปัญหาตอนเริ่มแถวถัดไป';
      if (!(error instanceof Refusal)) console.error(error);
      rest(told);
    }
    function rest(told: string) {
      db.prepare("UPDATE batches SET state = 'paused', told = ?, updated_at = ? WHERE id = ?").run(told, nowIso(), b.id);
      note(base, b.id, 'pause', null, { why: told });
    }
  }
}
const IN_A_ROW = 3;
/** the last rows all broke for one reason that is not in them (a system is off, an AI does not answer): the others would break too, so the batch rests. Counted from when it last went on; a row its own rules stopped is no such */
function threeAlike({ db }: AppContext, b: Batch): string | null {
  const last = db.prepare(`SELECT jobs.state, jobs.error, (SELECT steps.failed = 1 OR steps.path = 'away' FROM steps JOIN runs ON runs.id = steps.run_id WHERE runs.job_id = jobs.id ORDER BY steps.id DESC LIMIT 1) AS failed FROM batch_rows JOIN jobs ON jobs.id = batch_rows.job_id
    WHERE batch_id = ? AND batch_rows.state = 'begun' AND batch_rows.updated_at >= ? ORDER BY batch_rows.updated_at DESC, n DESC LIMIT ?`).all(b.id, b.updated_at, IN_A_ROW) as { state: string; error: string | null; failed: number | null }[];
  return last.length === IN_A_ROW && last.every((r) => r.state === 'held' && r.failed === 1 && r.error && r.error === last[0].error) ? `หยุดไว้ เพราะ ${IN_A_ROW} แถวติดกันทำไม่ได้ด้วยเหตุเดียวกัน: ${last[0].error} แถวที่เหลือยังไม่ได้ทำ กดทำต่อเมื่อแก้แล้ว` : null;
}
function begin(base: AppContext, b: Batch, n: number): void {
  const { db } = base, project = base.projects().find((p) => p.id === b.project), row = db.prepare('SELECT * FROM batch_rows WHERE batch_id = ? AND n = ?').get(b.id, n) as Row;
  const user = db.prepare('SELECT id, username, display_name AS displayName, role, company_id AS companyId, active FROM users WHERE id = ?').get(b.user_id) as User & { active: 0 | 1 };
  if (!project) throw new Refusal('ไม่พบโปรเจกต์ของแอปนี้ในเครื่อง', 409);
  if (!user.active || !roleIn(db, user, project.id)) throw new Refusal('คนที่ส่งชุดนี้ไม่มีสิทธิ์ใช้แอปแล้ว', 409);
  following(b.follow ?? newFollow(), () => inCompany(user.companyId as string, () => {
    const context: Context = { ...base, project, batch: b.id }, begun = (job: string) => db.prepare("UPDATE batch_rows SET state = 'begun', job_id = ?, tries = tries + 1, updated_at = ? WHERE batch_id = ? AND n = ?").run(job, nowIso(), b.id, n);
    if (row.job_id) {
      const need = roundNeed(context, project, getVersion(project.workflowDir, row.release));
      refuseWhenFull(context, user, { project: project.id, need, batch: b.id });
      inTransaction(db, () => { move(db, row.job_id as string, ['asking', 'held'], 'queued', { queued_at: nowIso(), attempts: 0, error: null, told: null, pinned_version: row.release }); begun(row.job_id as string); });
      return;
    }
    const input = JSON.parse(row.input) as Input;
    // the id of the request is the row itself: the app closed between the two writes finds the job it made, and makes no second one
    const job = createJob(context, user, { ...(project.made ? { app: MADE_WORKFLOW, input } : { message: input.message }), requestId: `${b.id}-row-${n}` }, row.release);
    begun(job.id);
  }));
}

// ---------- looking at one ----------

/** lacks · broke: may be done again. see: the answer is there but a check or its source says no, so a person opens it. read: it waits for this person. other: for somebody else. passed */
export type RowState = 'wait' | 'now' | 'lacks' | 'broke' | 'see' | 'read' | 'other' | 'passed' | 'cancelled';

function mine(context: Context, user: User, id: string): Batch {
  const b = context.db.prepare('SELECT * FROM batches WHERE id = ? AND project = ? AND user_id = ?').get(id, context.project.id, user.id) as Batch | undefined;
  if (!b) throw new Refusal('ไม่พบงานชุดนี้', 404);
  return { ...b };
}
const wordsOf = (form: Form | null, input: Input): Input => Object.fromEntries(Object.entries(input).map(([k, v]) => { const f = form?.fields.find((x) => x.id === k); return [k, f?.kind === 'choice' ? f.options?.find(([o]) => o === v)?.[1] ?? v : v]; }));

type LastRun = { draft: string | null; passed: number | null; mode: string; made: string | null; checks: string | null };
function rowView(context: Context, user: User, row: Row, form: Form | null) {
  const { db } = context, job = row.job_id ? db.prepare(`${JOB_SELECT} WHERE jobs.id = ?`).get(row.job_id) as JobRow : null, common = { n: row.n, input: wordsOf(form, JSON.parse(row.input) as Input), raw: JSON.parse(row.input) as Input, release: row.release, job: row.job_id, tries: row.tries };
  const none = { why: null as string | null, answer: null as string | null, hash: null as string | null, proof: null as ReturnType<typeof proofOf>, questions: [] as { id: number; question: string }[], added: [] as string[], files: [] as { name: string; kind: string; bytes: number }[], waitsFor: null as string | null };
  const added = job ? (db.prepare("SELECT answer FROM job_questions WHERE job_id = ? AND answer <> '' ORDER BY id").all(job.id) as { answer: string }[]).map((a) => a.answer) : [];
  const say = (state: RowState, more: Partial<typeof none> = {}) => ({ ...common, state, ...none, added, ...more });
  if (row.state === 'cancelled') return say('cancelled');
  if (row.state === 'wait') return say('wait');
  if (row.state === 'lacks' || !job) return say('lacks', { why: row.lacks });
  if (job.state === 'queued' || job.state === 'running') return say('now');
  if (job.state === 'asking') { const questions = db.prepare('SELECT id, question FROM job_questions WHERE job_id = ? AND answer IS NULL ORDER BY position').all(job.id) as { id: number; question: string }[]; return say('lacks', { why: questions.map((q) => q.question).join(' · '), questions: questions.map((q) => ({ ...q })) }); }
  if (job.state === 'held') return say('broke', { why: errorFor(user, job) ?? 'พักไว้' });
  const run = db.prepare(`SELECT draft, passed, llm_mode AS mode, (SELECT detail FROM steps WHERE run_id = runs.id AND kind IN ('llm-draft', 'ai') ORDER BY position DESC LIMIT 1) AS made, (SELECT GROUP_CONCAT(name || ': ' || detail, ' · ') FROM steps WHERE run_id = runs.id AND ok = 0) AS checks,
      (SELECT COUNT(*) FROM steps WHERE run_id = runs.id AND llm_mode IS NOT NULL) AS asked FROM runs WHERE job_id = ? ORDER BY round DESC LIMIT 1`).get(job.id) as (LastRun & { asked: number }) | undefined;
  const said = db.prepare("SELECT edited_text AS text FROM approvals WHERE job_id = ? AND decision = 'approve' ORDER BY id DESC LIMIT 1").get(job.id) as { text: string | null } | undefined, draft = run?.draft ?? '', at = { answer: draft, hash: draftHash(draft), proof: run?.asked ? proofOf(run.mode) : null, files: lastFiles(db, job.id) };
  if (['approved', 'sent'].includes(job.state)) return say('passed', { ...at, answer: said?.text ?? draft });
  if (!isTheirs(context, user, job)) return say('other', { waitsFor: waitsForOf(context, context.project.company, job) });
  if (run?.passed === 0) return say('see', { ...at, why: `ตัวตรวจไม่ผ่าน ${run.checks ?? ''}`.trim() });
  if (isForAnother(run?.made)) return say('see', { ...at, why: 'คำตอบที่อัดไว้เป็นของข้อความอื่น ใช้กับแถวนี้ไม่ได้' });
  return say('read', at);
}
type View = ReturnType<typeof rowView>;
function lookRows(context: Context, user: User, b: Batch): { form: Form | null; rows: View[] } {
  const forms = new Map<string, Form | null>(), formIn = (release: string) => { if (!forms.has(release)) { let f: Form | null = null; try { f = formOf(context, release); } catch { /* its file is gone: codes stand for words */ } forms.set(release, f); } return forms.get(release) ?? null; };
  const rows = context.db.prepare('SELECT * FROM batch_rows WHERE batch_id = ? ORDER BY n').all(b.id) as Row[];
  return { form: formIn(b.release), rows: rows.map((r) => rowView(context, user, r, formIn(r.release))) };
}
// ---------- what a person does with it ----------

// ---------- out ----------

const LINE = /^\s*([^:：\n]{1,40}?)\s*[:：]\s*(.*)$/;
/** when every answer is lines of "name: value" with the same names, each name is a column; else null */
function columnsOf(rows: { answer: string | null; state: RowState }[]): string[] | null {
  const read = rows.filter((r) => r.answer && ['read', 'passed'].includes(r.state)).map((r) => namedIn(r.answer as string));
  if (!read.length || read.some((r) => !r)) return null;
  const names = [...new Set(read.flatMap((r) => Object.keys(r!)))];
  return names.length > 1 && names.length <= 20 && read.every((r) => Object.keys(r!).length >= names.length / 2) ? names : null;
}
/** the answer as names and values; the head of the stand-in is no value. null: some line is no such pair */
export function namedIn(answer: string): Record<string, string> | null {
  const lines = answer.split('\n').map((l) => l.replace(/^\[ตัวแทนในเครื่อง\]\s*/, '')).filter((l) => l.trim()), pairs = lines.map((l) => LINE.exec(l));
  return lines.length && pairs.every(Boolean) ? Object.fromEntries(pairs.map((m) => [m![1], m![2].trim()])) : null;
}
const STATES: Record<RowState, string> = { wait: 'รอ', now: 'กำลังทำ', lacks: 'ขาดข้อมูล', broke: 'พัง', see: 'ต้องดู', read: 'ยังไม่มีคนผ่าน', other: 'รอคนอื่นอ่าน', passed: 'ผ่านแล้ว', cancelled: 'ยกเลิก' };
const PROOF: Record<string, string> = { real: 'AI จริง', recorded: 'คำตอบที่อัดไว้', 'stand-in': 'ตัวแทนในเครื่อง ไม่ใช่ AI', client: 'AI ของผู้ใช้ (client แจ้ง)' };
/** every row, and the answer of those a person has passed: the others say what they wait for, never an answer nobody has read */
function tableOf(context: Context, user: User, b: Batch): { csv: string; rows: View[] } {
  const { form, rows } = lookRows(context, user, b), fields = fieldsOf(form).filter((f) => f.kind !== 'file'), added = rows.some((r) => r.added.length), columns = columnsOf(rows.filter((r) => r.state === 'passed'));
  const heads = ['แถว', ...fields.map((f) => f.name), ...(added ? ['ที่เติมให้'] : []), 'สถานะ', ...(columns ?? ['คำตอบ']), 'คำตอบมาจาก', 'หมายเหตุ'];
  const body = rows.map((r) => {
    const out = r.state === 'passed', named = out && columns ? namedIn(r.answer ?? '') ?? {} : {};
    return [String(r.n), ...fields.map((f) => r.input[f.id] ?? ''), ...(added ? [r.added.join(' / ')] : []), STATES[r.state], ...(columns ? columns.map((c) => named[c] ?? '') : [out ? r.answer ?? '' : '']), out ? (r.proof ? PROOF[r.proof] : 'โค้ด ไม่ได้ถาม AI') : '', r.why ?? (r.waitsFor ? `รอ ${r.waitsFor}` : '')];
  });
  return { csv: writeCsv([heads, ...body]), rows };
}
/** the whole batch as one file: the table, or with the files its rows made a zip of both */
export function batchFile(context: Context, user: User, id: string): { name: string; type: string; bytes: Buffer } {
  const b = mine(context, user, id), { csv, rows } = tableOf(context, user, b), out = rows.filter((r) => r.state === 'passed'), plain = b.name.replace(/\.(csv|txt|tsv)$/i, '').replace(/[^\p{L}\p{M}\p{N} ._-]/gu, '').trim().slice(0, 60) || 'งานชุด';
  if (!out.length) throw new Refusal('ยังไม่มีแถวที่คุณกดผ่าน จึงยังไม่มีอะไรให้ดาวน์โหลด', 409);
  note(context, id, 'download', user.id, { rows: out.length });
  const files: InZip[] = out.flatMap((r) => r.files.map((f) => ({ name: `แถว ${String(r.n).padStart(3, '0')} ${f.name}`, bytes: fs.readFileSync(outputPath(context.config, r.job as string, f.name)) })));
  return files.length ? { name: `${plain}.zip`, type: 'application/zip', bytes: zipOf([{ name: `${plain}.csv`, bytes: Buffer.from(csv) }, ...files]) } : { name: `${plain}-ผล.csv`, type: 'text/csv; charset=utf-8', bytes: Buffer.from(csv) };
}
