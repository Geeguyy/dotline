// A case marked สำคัญ (important) holds a version back until that very case passes. The marks stand in the project's own cases, which people also write by hand; who put a mark on or took it off, when and why
// is a record of its own (important_marks), and every rule here reads that record.
// Turning a version on asks for each case that was important at any time since the last version was turned on: passed by the new version, or taken off openly, which is a second person who had its last
// result before them (reviews.ts). Its last result is its own, in a test and in a comparison apart: another case, a new test or a comparison that did not ask it changes nothing.
// Going back is never stopped by this (deliver.ts goBack), and it does not begin a new count either: what was important before it still is asked for.
import fs from 'node:fs';
import { record } from './audit.ts';
import type { User } from './auth.ts';
import type { Context } from './context.ts';
import { inTransaction, type Db } from './db.ts';
import { notCovered, type CaseResult } from './evals.ts';
import { readCases, type TestCase } from './project.ts';
import { readFile } from './projectParts.ts';
import { nowIso, Refusal, sha16 } from './util.ts';
import { getLive, getVersion, printNow } from './versions.ts';

type Asks = TestCase & { input?: Record<string, string>; must?: string[]; not?: string[] };
/** what a case asks, without its name and its mark: another print is another question under the old number. A form of one field says the same twice, and naming that field anew is no other question */
export function askedBy(c: TestCase): string {
  const { name: _, important: __, input, ...asked } = c as Asks, given = Object.values(input ?? {});
  return sha16(input && !(given.length === 1 && given[0] === c.message) ? { ...asked, input } : asked);
}
/** the same in words, for whoever reads the record later, when the case may be gone */
const inWords = (c: Asks): string => [c.message, c.reply ? `คำตอบที่ให้ตรวจ: ${c.reply}` : '', c.must?.length ? `ต้องมี: ${c.must.join(', ')}` : '', c.not?.length ? `ห้ามมี: ${c.not.join(', ')}` : ''].filter(Boolean).join('\n').slice(0, 2000);

/** what a comparison of two versions was about: changed when either, a note of theirs or an open case is another now */
export const printOfPair = (context: Context, live: string, next: string): string => sha16([live, next].map((v) => (v ? printNow(context.project, getVersion(context.project.workflowDir, v)) : '')));

// ---------- the record ----------

type What = 'mark' | 'change' | 'unmark' | 'retire';
type Mark = { id: string; name: string; what: What; about: string; asked: string; why: string; by: string | null; at: string };
const holds = (m: Mark | undefined): m is Mark => m?.what === 'mark' || m?.what === 'change';
const keptMarks = ({ db, project }: Context): Mark[] => (db.prepare(`SELECT case_id AS id, name, what, about, asked, why, users.display_name AS "by", at FROM important_marks LEFT JOIN users ON users.id = important_marks.by_user WHERE project = ? ORDER BY important_marks.id`).all(project.id) as Mark[]).map((m) => ({ ...m }));
/** the cases as they lie in the file, the ones that are not used any more too: there the reason stands */
function rawCases({ project }: Context): Record<string, unknown>[] {
  // before its first version a project keeps its cases in the draft, as readCases has it
  if (!project.made && !project.hasWorkflow) { const kept = (readFile(project, 'draft/cases.json')?.value as { cases?: unknown } | null)?.cases; return Array.isArray(kept) ? kept.filter((c) => c && typeof c === 'object') : []; }
  if (!fs.existsSync(project.casesFile)) return [];
  const raw = JSON.parse(fs.readFileSync(project.casesFile, 'utf8').replace(/^\uFEFF/, '')) as unknown, list = Array.isArray(raw) ? raw : (raw as { cases?: unknown } | null)?.cases;
  return Array.isArray(list) ? list.filter((c) => c && typeof c === 'object') : [];
}
/** what the cases say now and the record does not yet: somebody wrote in the file outside the app, or it was saved this moment */
function unkept(context: Context, kept: Mark[]): Mark[] {
  const last = new Map(kept.map((m) => [m.id, m])), marked = new Map(readCases(context.project).filter((c) => c.important).map((c) => [c.id, c])), at = nowIso(), raw = new Map(rawCases(context).map((c) => [String(c.id), c]));
  const one = (c: TestCase, what: What): Mark => ({ id: c.id, name: c.name, what, about: askedBy(c), asked: inWords(c), why: what === 'change' ? said(raw.get(c.id)?.markWhy) : '', by: null, at });
  const on = [...marked.values()].flatMap((c) => { const was = last.get(c.id); return !holds(was) ? [one(c, 'mark')] : was.about !== askedBy(c) ? [one(c, 'change')] : []; });
  const off = [...last.values()].filter((m) => holds(m) && !marked.has(m.id)).map((m): Mark => { const c = raw.get(m.id); return { ...m, by: null, at, what: c && !c.off ? 'unmark' : 'retire', why: !c ? 'เคสนี้ไม่อยู่ในไฟล์แล้ว' : said(c.off || c.markWhy) }; });
  return [...on, ...off];
}
const said = (x: unknown): string => (typeof x === 'string' ? x.trim().slice(0, 300) : '');

/** after the cases were written, and before anything is decided by them: what changed about the important ones goes into the record and the company's log. user null: nobody of the app did it, the file was changed outside */
export function keepMarks(context: Context, user: User | null, whyOf: Record<string, string> = {}): void {
  if (!context.config.latest) return;
  const { db, project } = context;
  inTransaction(db, () => {
    for (const found of unkept(context, keptMarks(context))) {
      const m = { ...found, why: whyOf[found.id] ?? found.why };
      db.prepare('INSERT INTO important_marks (project, case_id, name, what, about, asked, why, by_user, at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)').run(project.id, m.id, m.name, m.what, m.about, m.asked, m.why, user?.id ?? null, m.at);
      record(db, user ?? { id: null, companyId: project.company }, 'case.important', `${project.id}/${m.id}`, { project: project.name, name: m.name, on: holds(m), what: m.what, why: m.why, ...(user ? {} : { outside: true }) });
    }
  });
}
/** the same after a file was saved. A file that cannot be read as cases is said by its own page, and the save stands */
export function keepMarksOf(context: Context, user: User): void { try { keepMarks(context, user); } catch (error) { if (!(error instanceof Refusal) && !(error instanceof SyntaxError)) throw error; } }

// ---------- the last result of one case ----------

/** none = this version was never asked it, or nobody could tell */
export type Result = { verdict: 'right' | 'wrong' | 'none'; why: string; at: string | null; by: 'test' | 'compare' | null };
/** what a version did when it was last asked exactly this. The test and the comparison are looked at apart, and one that was wrong stays wrong until the same of the two gets this case right.
 *  asOld: also what it did as the version in use of a comparison, where the rules of the newer one judged it: for reading only */
export function lastResult(context: Context, version: string, id: string, about: string, asOld = false): Result {
  const { db, project } = context, same = (x: string | undefined) => !x || x === about;
  let test: Result | null = null, compared: Result | null = null;
  for (const row of db.prepare('SELECT results, run_at AS at FROM eval_runs WHERE project = ? AND version = ? ORDER BY run_at DESC, rowid DESC').iterate(project.id, version) as Iterable<{ results: string; at: string }>) {
    const r = (JSON.parse(row.results) as CaseResult[]).find((x) => x.id === id && same(x.about));
    if (r) { test = { verdict: r.right ? 'right' : 'wrong', why: r.why || (r.right ? '' : 'ตอบไม่ถูก'), at: row.at, by: 'test' }; break; }
  }
  for (const run of db.prepare("SELECT id, run_at AS at, CASE WHEN next = ? THEN 'next' ELSE 'live' END AS arm FROM compare_runs WHERE project = ? AND kind = 'ways' AND (next = ? OR (? AND live = ?)) AND state <> 'running' ORDER BY run_at DESC, rowid DESC").all(version, project.id, version, asOld ? 1 : 0, version) as { id: string; at: string; arm: string }[]) {
    const word = mostly(db, run.id, run.arm, id, about); // no majority says nothing, so the one before it still stands
    if (word) { compared = { ...word, at: run.at, by: 'compare' }; break; }
  }
  const wrong = [test, compared].find((r) => r?.verdict === 'wrong');
  return wrong ?? test ?? compared ?? { verdict: 'none', why: '', at: null, by: null };
}
function mostly(db: Db, run: string, arm: string, id: string, about: string): { verdict: 'right' | 'wrong'; why: string } | null {
  const rows = db.prepare("SELECT verdict, why FROM compare_cells WHERE run_id = ? AND held = 0 AND case_id = ? AND arm = ? AND about IN ('', ?) ORDER BY round").all(run, id, arm, about) as { verdict: string; why: string }[], n = (v: string) => rows.filter((r) => r.verdict === v).length;
  const verdict = n('right') > n('wrong') ? 'right' : n('wrong') > n('right') ? 'wrong' : null;
  return verdict && { verdict, why: rows.find((r) => r.verdict === verdict)!.why };
}

// ---------- what a version has to answer for ----------

/** one question that was important since the last version was turned on. off: it is no longer asked as it was, and who ended that */
type Unit = { id: string; name: string; about: string; asked: string; off: { what: Exclude<What, 'mark'>; by: string | null; at: string; why: string } | null };
function unitsOf(context: Context): Unit[] {
  const { db, project } = context, live = getLive(db, project.workflowDir);
  if (!context.config.latest || !live.version) return [];
  const kept = keptMarks(context), all = [...kept, ...unkept(context, kept)];
  // turned on, not gone back to: going back and forth would else let an important case drop out of sight
  const since = (db.prepare("SELECT at FROM audit_log WHERE company_id = ? AND action = 'version.live' AND substr(target, 1, ?) = ? ORDER BY id DESC LIMIT 1").get(project.company, project.id.length + 1, `${project.id}/`) as { at: string } | undefined)?.at ?? live.setAt;
  const now = new Map<string, Mark>(), units = new Map<string, Unit>(), begin = () => { for (const m of now.values()) if (holds(m)) add(m); };
  const add = (m: Mark) => void units.set(`${m.id} ${m.about}`, { id: m.id, name: m.name, about: m.about, asked: m.asked, off: null });
  let begun = false;
  for (const m of all) {
    if (!begun && m.at > since) { begin(); begun = true; }
    const was = now.get(m.id);
    if (begun && holds(was) && m.what !== 'mark') { const u = units.get(`${was.id} ${was.about}`)!; u.off = { what: m.what, by: m.by, at: m.at, why: m.why }; }
    now.set(m.id, m);
    if (begun && holds(m)) add(m);
  }
  if (!begun) begin();
  return [...units.values()];
}

export type Lost = { id: string; name: string; why: string; verdict: Result['verdict']; by: Result['by']; wasRight: boolean };
/** the cases that are important now and that this version has not passed */
export function importantLost(context: Context, version: string): Lost[] {
  const live = getLive(context.db, context.project.workflowDir).version;
  if (live === version) return [];
  const out = new Map(notCovered(context.project, getVersion(context.project.workflowDir, version)).map((x) => [x.id, x.why]));
  return unitsOf(context).filter((u) => !u.off).flatMap((u) => { const r = lastResult(context, version, u.id, u.about); return r.verdict === 'right' ? [] : [{ id: u.id, name: u.name, why: r.why || out.get(u.id) || 'รุ่นนี้ยังไม่เคยถูกถามเคสนี้', verdict: r.verdict, by: r.by, wasRight: lastResult(context, live, u.id, u.about, true).verdict === 'right' }]; });
}
export const lostWords = (lost: Lost[], live: string): string => `${lost.map((l) => `เคสสำคัญ "${l.name}" (${l.id}) ${l.wasRight ? `${live} ทำถูก ` : ''}${l.verdict === 'none' ? 'รุ่นนี้ยังไม่ผ่าน' : 'รุ่นนี้ไม่ถูก'}${l.by === 'compare' ? 'ในการเทียบผล 3 แบบ' : ''}: ${l.why}`).join(' · ')} แก้รุ่นนี้ให้ผ่านเคสนี้${lost.some((l) => l.by === 'compare') ? ' หรือเทียบเคสนี้ใหม่ให้ถูก' : ''}ก่อน หรือใช้รุ่นเดิมต่อ`;

export type TakenOff = { key: string; id: string; name: string; what: 'change' | 'unmark' | 'retire'; by: string | null; at: string; why: string; asked: string; was: Result; now: Result; passed: boolean };
/** the ones that were taken off since then: what each asked, who took it off, and its last result in the version in use and in this one. passed: this version got it right when it was last asked. key: another one when the result is another */
export function takenOff(context: Context, version: string): TakenOff[] {
  const live = getLive(context.db, context.project.workflowDir).version;
  if (live === version) return [];
  return unitsOf(context).flatMap((u) => {
    if (!u.off) return [];
    const was = lastResult(context, live, u.id, u.about, true), now = lastResult(context, version, u.id, u.about);
    return [{ key: sha16([u.id, u.about, u.off.what, u.off.why, was, now]), id: u.id, name: u.name, ...u.off, asked: u.asked, was, now, passed: now.verdict === 'right' }];
  });
}
/** the ones a second person has to have seen */
export const toBeSeen = (context: Context, version: string): TakenOff[] => takenOff(context, version).filter((t) => !t.passed);
const DID = { retire: 'เลิกใช้เคสสำคัญ', unmark: 'เอาเครื่องหมายสำคัญออกจากเคส', change: 'แก้คำถามของเคสสำคัญ' };
export const offWords = (t: TakenOff, version: string): string => `${DID[t.what]} "${t.name}" (${t.by ?? 'แก้นอกแอป'}${t.why ? `: ${t.why}` : ''}) ${t.now.verdict === 'wrong' ? `ครั้งล่าสุด ${version} ทำไม่ถูก` : t.passed ? `${version} เคยทำถูก` : `${version} ไม่เคยผ่านเคสนี้`}`;
