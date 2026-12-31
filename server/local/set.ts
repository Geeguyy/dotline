// A set of pictures that has to keep rules. A script of the project looks at each picture and leaves a small file that says which rule it keeps (out.kind "check"), and may leave a small marked copy to look at
// (out.kind "look"). Until its rules hold and a person has passed the job, the picture itself leaves the app by no way: not by a button, an address, a zip or a client.
//   { "rules": [{ "rule": "ขนาด", "ok": true, "said": "1200 × 675" }] }
import fs from 'node:fs';
import type { User } from '../auth.ts';
import type { AppContext, Context } from '../context.ts';
import { writeCsv } from '../csv.ts';
import type { Db } from '../db.ts';
import { getJobFor } from '../jobs.ts';
import { outputPath } from '../outputs.ts';
import { flowOf } from '../project.ts';
import { Refusal } from '../util.ts';
import { getVersion } from '../versions.ts';
import { zipOf } from '../zip.ts';
import { gateOf, madeOf, tasksOfRun, type Made, type Task } from './tasks.ts';

export type RuleSaid = { rule: string; ok: boolean; said: string };
export type SetPart = { part: string; name: string; ok: boolean; checked: boolean; rules: RuleSaid[]; file: Made | null; look: Made | null; again: number };
const words = (x: unknown, most: number): string => String(x ?? '').replace(/\s+/g, ' ').trim().slice(0, most);
function rulesIn(config: AppContext['config'], job: string, file: Made): RuleSaid[] {
  try {
    const { rules } = JSON.parse(fs.readFileSync(outputPath(config, job, file.name), 'utf8')) as { rules?: unknown };
    if (Array.isArray(rules) && rules.length && rules.length <= 30) return rules.map((r: any) => ({ rule: words(r?.rule, 60) || 'กฎ', ok: r?.ok === true, said: words(r?.said, 200) }));
  } catch { /* said below */ }
  return [{ rule: 'ผลตรวจ', ok: false, said: 'อ่านผลตรวจของสคริปต์ไม่ออก จึงถือว่าไม่ผ่าน' }];
}
const kindsOf = (t: Task): string[] => madeOf(t).map((f) => f.kind);
type Run = { id: string; state: string; at_step: string | null; version: string };
const runOf = (db: Db, job: string): Run | undefined => db.prepare("SELECT id, state, at_step, version FROM runs WHERE job_id = ? AND EXISTS (SELECT 1 FROM job_tasks WHERE run_id = runs.id) ORDER BY round DESC LIMIT 1").get(job) as Run | undefined;

/** null: no step of this job looks at rules */
export function setOf({ db, config }: Pick<AppContext, 'db' | 'config'>, job: string): { run: Run; parts: SetPart[]; others: Made[] } | null {
  const run = runOf(db, job), tasks = run ? tasksOfRun(db, run.id) : [], checks = tasks.filter((t) => t.entry !== 'page' && (kindsOf(t).includes('check') || db.prepare("SELECT 1 FROM job_tasks WHERE run_id = ? AND step = ? AND made LIKE '%\"kind\":\"check\"%'").get(t.run_id, t.step)));
  if (!run || !checks.length) return null;
  const real = (t: Task) => madeOf(t).filter((f) => !['check', 'look'].includes(f.kind)), parts = [...new Map(checks.map((t) => [t.part, t])).values()].sort((a, b) => a.seq - b.seq).map((c): SetPart => {
    const said = madeOf(c).find((f) => f.kind === 'check'), rules = said ? rulesIn(config, job, said) : [], mine = tasks.filter((t) => t.part === c.part), again = (db.prepare("SELECT COUNT(*) AS n FROM job_events WHERE job_id = ? AND kind = 'again' AND json_extract(more, '$.part') = ?").get(job, c.part) as { n: number }).n;
    return { part: c.part, name: c.part_name, checked: Boolean(said), ok: Boolean(said) && rules.every((r) => r.ok), rules, file: mine.flatMap(real).at(-1) ?? null, look: mine.flatMap(madeOf).filter((f) => f.kind === 'look').at(-1) ?? null, again };
  });
  return { run, parts, others: tasks.filter((t) => !parts.some((p) => p.part === t.part)).flatMap(real) };
}
/** what a person says yes to for each picture, set by the maker at the last gate ("หน้าเหมือนเดิม"): code does not look at it */
export function looksOf(context: Pick<Context, 'project'>, run: Pick<Run, 'version'>, gate: string): string | null { return (flowOf(context.project, getVersion(context.project.workflowDir, run.version)).steps.find((s) => s.id === gate) as { look?: string } | undefined)?.look ?? null; }

/** may this file of a job leave the app now? null, or why not. look: only to be shown on the page */
export function whyStays(context: Pick<AppContext, 'db' | 'config'>, job: string, name: string, look: boolean): string | null {
  const set = setOf(context, job);
  if (!set) return null;
  const all = tasksOfRunEver(context.db, job), file = all.find((f) => f.name === name);
  if (file?.kind === 'look') return look ? null : 'ภาพนี้มีไว้ดูเท่านั้น ดาวน์โหลดได้เป็นชุดเมื่อผ่านแล้ว';
  if (!file || file.kind === 'check') return 'ไฟล์นี้เป็นผลตรวจของแอป ไม่ได้มีไว้ดาวน์โหลด';
  const part = set.parts.find((p) => p.file?.name === name), { state } = context.db.prepare('SELECT state FROM jobs WHERE id = ?').get(job) as { state: string };
  if (!part) return set.others.some((f) => f.name === name) && ['approved', 'sent'].includes(state) ? null : 'ภาพนี้ถูกแทนด้วยภาพใหม่แล้ว หรือยังไม่มีคนผ่าน';
  if (!part.ok) return `"${part.name}" ${part.checked ? `ผิดกฎ: ${part.rules.filter((r) => !r.ok).map((r) => r.rule).join(', ')}` : 'ยังไม่ได้ตรวจ'} จึงดาวน์โหลดไม่ได้ ทำใหม่เฉพาะภาพนี้ก่อน`;
  return ['approved', 'sent'].includes(state) ? null : 'ยังไม่มีคนผ่านชุดนี้ จึงยังดาวน์โหลดไม่ได้';
}
const tasksOfRunEver = (db: Db, job: string): Made[] => (db.prepare('SELECT made FROM job_tasks WHERE job_id = ? AND made IS NOT NULL ORDER BY id').all(job) as { made: string }[]).flatMap(madeOf);

/** before a person's yes: every picture keeps its rules, and somebody has looked at each for what code cannot see */
export function refuseBrokenSet(context: Context, job: string, looked: unknown): { parts: string[]; words: string } | null {
  const set = setOf(context, job);
  if (!set) return null;
  const bad = set.parts.filter((p) => !p.ok), gate = gateOf(context.db, set.run), asks = looksOf(context, set.run, gate), seen = new Set(Array.isArray(looked) ? looked.map(String) : []);
  if (bad.length) throw new Refusal(`ผ่านทั้งชุดยังไม่ได้ ${bad.map((p) => `"${p.name}" ${p.checked ? `ผิดกฎ ${p.rules.filter((r) => !r.ok).map((r) => r.rule).join(', ')}` : 'ยังไม่ได้ตรวจ'}`).join(' · ')} กดทำใหม่เฉพาะภาพนั้น`, 409);
  const left = asks ? set.parts.filter((p) => !seen.has(p.part)) : [];
  if (left.length) throw new Refusal(`ยังไม่ได้ติ๊กว่า "${asks}": ${left.map((p) => p.name).join(', ')}`, 409);
  return asks ? { parts: set.parts.map((p) => p.part), words: asks } : null;
}
export function setPage(context: Context, user: User, id: string) {
  const job = getJobFor(context, user, id), set = setOf(context, id);
  if (!set) return { set: null };
  const seen = context.db.prepare("SELECT job_events.more, job_events.at, users.display_name AS by FROM job_events LEFT JOIN users ON users.id = job_events.user_id WHERE job_id = ? AND kind = 'looked' ORDER BY job_events.id DESC LIMIT 1").get(id) as { more: string; at: string; by: string } | undefined;
  return { set: { parts: set.parts.map(({ file, look, ...p }) => ({ ...p, look: look?.name ?? null, file: ['approved', 'sent'].includes(job.state) && p.ok ? file?.name ?? null : null })), asks: looksOf(context, set.run, gateOf(context.db, set.run)), canTake: ['approved', 'sent'].includes(job.state) && set.parts.every((p) => p.ok), looked: seen ? { by: seen.by, at: seen.at, words: (JSON.parse(seen.more) as { words: string }).words } : null } };
}
/** the pictures that were passed, and a table of what each was looked at for */
export function setFile(context: Context, user: User, id: string): { name: string; type: string; bytes: Buffer } {
  const job = getJobFor(context, user, id), set = setOf(context, id), page = setPage(context, user, id).set;
  if (!set || !page) throw new Refusal('ไม่พบไฟล์นี้', 404);
  if (!page.canTake) throw new Refusal('ยังไม่มีคนผ่านชุดนี้ จึงยังดาวน์โหลดไม่ได้', 409);
  const files = set.parts.map((p, i) => ({ name: `${String(i + 1).padStart(2, '0')} ${p.name}${/\.[a-z0-9]+$/i.exec(p.file!.name)?.[0] ?? ''}`, bytes: fs.readFileSync(outputPath(context.config, id, p.file!.name)) }));
  const table = writeCsv([['ภาพ', 'กฎที่โค้ดตรวจ', ...(page.asks ? [`คนดู: ${page.asks}`] : []), 'ทำใหม่กี่ครั้ง'], ...set.parts.map((p, i) => [files[i].name, p.rules.map((r) => `${r.rule}: ${r.said}`).join(' / '), ...(page.asks ? [`${page.looked?.by ?? ''}`] : []), String(p.again)])]);
  return { name: `${job.mark ? `${job.mark.replace(/[^\p{L}\p{M}\p{N} -]/gu, '').trim().slice(0, 60)} - ` : ''}ชุดภาพ ${id}.zip`, type: 'application/zip', bytes: zipOf([...files, { name: 'รายการตรวจ.csv', bytes: Buffer.from(table) }]) };
}
