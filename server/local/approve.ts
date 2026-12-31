// The owner of the app says which scripts may run: the page สคริปต์ในเครื่อง. They see what a script says it does, its text, and the hash the permission is for. Only they may allow one; it is written down.
import fs from 'node:fs';
import path from 'node:path';
import { companyOf } from '../access.ts';
import { record } from '../audit.ts';
import type { AppContext } from '../context.ts';
import { inTransaction } from '../db.ts';
import type { Project } from '../project.ts';
import { nowIso, Refusal } from '../util.ts';
import { approvalFor, entriesOf, filesIn, localDirOf, printOf, runnerPath, shaOfFile, whyNotAllowed, type Entry } from './allow.ts';
import { commandWords, whyOff } from './box.ts';
import { changesSince, rememberAllowed, textOf } from './changes.ts';

const MOST_TEXT = 200_000, MOST_BYTES = 4 * 1024 ** 2;
const projectOf = (context: AppContext, id: string): Project => { const p = context.projects().find((x) => x.id === id); if (!p) throw new Refusal('ไม่พบโปรเจกต์นี้', 404); return p; };
async function look(context: AppContext, project: Project, entry: Entry) {
  const { db } = context, sha = await printOf(entry, localDirOf(project)), yes = approvalFor(db, project.id, entry.id, sha), runner = runnerPath(context.config, entry.runner);
  return { sha, allowed: yes ? { by: yes.by, at: yes.at } : null, why: yes ? null : whyNotAllowed(db, project.id, entry.id), command: commandWords(entry), changes: yes ? null : await changesSince(context.config, project.id, entry, localDirOf(project)), noRunner: 'why' in runner ? runner.why : null };
}

/** every script of every project of the app. text is only sent for one (scriptText) */
export async function scriptsPage(context: AppContext) {
  const projects = [];
  for (const p of context.projects()) {
    const { entries, wrong } = entriesOf(p);
    if (!entries.length && !wrong) continue;
    const company = (context.db.prepare('SELECT name FROM companies WHERE id = ?').get(companyOf(context.db, p.id)) as { name: string } | undefined)?.name ?? '';
    const scripts = [];
    for (const e of entries) scripts.push(e.entry ? { id: e.id, name: e.entry.name, about: e.entry.about, file: e.entry.file ?? null, runner: e.entry.runner, args: e.entry.args, takes: Object.entries(e.entry.in).map(([field, x]) => ({ field, kind: x.kind })), makes: e.entry.out, parts: e.entry.parts.length, units: e.entry.parts.reduce((n, x) => n + x.units, 0), unit: e.entry.units, timeoutMin: e.entry.timeoutMin, resumable: e.entry.resumable, ...(await look(context, p, e.entry)) } : { id: e.id, wrong: e.wrong });
    projects.push({ id: p.id, name: p.name, company, wrong, files: filesOr(p), scripts }); // files: every one of them is what a yes is for
  }
  return { off: whyOff(context.config), projects };
}
const filesOr = (p: Project): { name: string; bytes: number }[] => { try { return [...filesIn(localDirOf(p)), 'steps.json'].map((name) => ({ name, bytes: fs.statSync(path.join(localDirOf(p), name)).size })); } catch { return []; } };

/** one file of local/, to be read; text null: it is none a person reads (a picture, a scene), and then its hash stands for it */
export async function scriptFile(context: AppContext, projectId: string, name: string) {
  const dir = localDirOf(projectOf(context, projectId));
  if (name !== 'steps.json' && !filesIn(dir).includes(name)) throw new Refusal('ไม่พบไฟล์นี้ใน local/', 404);
  const at = path.join(dir, name), text = textOf(at, MOST_BYTES);
  return { name, bytes: fs.statSync(at).size, sha: await shaOfFile(at), text: text === null ? null : text.slice(0, MOST_TEXT), cut: text !== null && text.length > MOST_TEXT };
}

export async function scriptText(context: AppContext, projectId: string, id: string) {
  const project = projectOf(context, projectId), entry = entriesOf(project).entries.find((e) => e.id === id)?.entry;
  if (!entry) throw new Refusal('ไม่พบสคริปต์นี้', 404);
  const text = entry.file ? fs.readFileSync(path.join(localDirOf(project), entry.file), 'utf8') : `${entry.runner} ${entry.args.join(' ')}`;
  return { id, file: entry.file ?? null, text: text.slice(0, MOST_TEXT), cut: text.length > MOST_TEXT, others: filesIn(localDirOf(project)).filter((f) => f !== entry.file).slice(0, 200), ...(await look(context, project, entry)) };
}

/** sha: what the page showed. Something else by now is not what was read, and is not allowed */
export async function approve(context: AppContext, user: { id: number }, projectId: string, id: string, sha?: unknown): Promise<{ sha: string }> {
  const project = projectOf(context, projectId), { entries, wrong } = entriesOf(project), found = entries.find((e) => e.id === id);
  if (!found?.entry) throw new Refusal(wrong ?? found?.wrong ?? 'ไม่พบสคริปต์นี้', 409);
  const entry = found.entry, now = await printOf(entry, localDirOf(project)), { db } = context;
  if (sha !== undefined && sha !== now) throw new Refusal('สคริปต์เปลี่ยนไปหลังจากที่คุณเปิดหน้านี้ เปิดหน้าใหม่แล้วดูอีกครั้งก่อนอนุญาต', 409);
  await rememberAllowed(context.config, project.id, entry, localDirOf(project)); // so that the next change can be shown
  if (await printOf(entry, localDirOf(project)) !== now) throw new Refusal('ไฟล์ใน local/ เปลี่ยนระหว่างที่กด เปิดหน้าใหม่แล้วดูอีกครั้งก่อนอนุญาต', 409);
  if (approvalFor(db, project.id, id, now)) return { sha: now };
  inTransaction(db, () => {
    db.prepare('INSERT INTO local_approvals (project, entry, sha256, runner, approved_by, approved_at) VALUES (?, ?, ?, ?, ?, ?)').run(project.id, id, now, entry.runner, user.id, nowIso());
    record(db, { id: null, companyId: companyOf(db, project.id) as string }, 'script.allow', project.id, { project: project.name, name: entry.name, print: now.slice(0, 16) });
  });
  return { sha: now };
}
export function endApproval(context: AppContext, projectId: string, id: string): { ok: true } {
  const project = projectOf(context, projectId), { db } = context, name = entriesOf(project).entries.find((e) => e.id === id)?.entry?.name ?? id;
  inTransaction(db, () => {
    const ended = db.prepare("UPDATE local_approvals SET ended_at = ?, ended_why = 'ended' WHERE project = ? AND entry = ? AND ended_at IS NULL").run(nowIso(), project.id, id);
    if (!Number(ended.changes)) throw new Refusal('สคริปต์นี้ไม่ได้รับอนุญาตอยู่แล้ว', 409);
    record(db, { id: null, companyId: companyOf(db, project.id) as string }, 'script.end', project.id, { project: project.name, name });
  });
  return { ok: true };
}
