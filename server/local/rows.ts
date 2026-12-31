// The rows of a list, before and after a person has answered them: a row that cannot be used is told at once, by its number, and nothing of the other answers is lost; and whoever hears in the result
// that a row was answered wrongly goes back to the rows, with every answer as it was.
import fs from 'node:fs';
import path from 'node:path';
import type { User } from '../auth.ts';
import type { Context } from '../context.ts';
import { inTransaction } from '../db.ts';
import { flowOf, markOf } from '../project.ts';
import { newState, type RoundState } from '../steps/kinds.ts';
import type { MadeStep } from '../steps/made.ts';
import { checkRule, type Rule } from '../steps/rules.ts';
import { nowIso, Refusal } from '../util.ts';
import { getVersion } from '../versions.ts';
import { readCsv, type Answer, type ListGate } from './lists.ts';
import { outOf, workOf } from './run.ts';
import { note, set, tasksOfRun } from './tasks.ts';

/** what code says of the answers: the rules of the checks that come right after the list. The lines keep their numbers: a row that was said no to is an empty one. Only what names a row is told here; a rule about the whole answer does what its maker set for it, when the round comes there */
export function refuseWrongRows(context: Context, job: string, list: ListGate, answers: { answer: Answer; row: string[] }[]): void {
  const { db, project } = context, version = getVersion(project.workflowDir, list.version), steps = flowOf(project, version).steps as MadeStep[], row = db.prepare('SELECT message, input_json AS input FROM jobs WHERE id = ?').get(job) as { message: string; input: string | null };
  const seen = { answer: answers.map((a) => (a.answer === 'no' ? '' : a.row.join(' · '))).join('\n'), input: row.input ? JSON.parse(row.input) as Record<string, string> : {}, message: row.message, notes: version.notes, named: [], names: Object.fromEntries((version.form?.fields ?? []).map((f) => [f.id, f.name])) };
  for (const step of steps.slice(steps.findIndex((s) => s.id === list.gate) + 1)) {
    if (step.kind !== 'check') return;
    if (step.onlyWhen) continue; // whether it is asked at all is known when the round comes there
    for (const rule of (step.rules ?? []).filter((r): r is Exclude<Rule, { rule: 'ai-reads' }> => r.rule !== 'ai-reads' && r.rule !== 'names-a-note')) {
      const found = checkRule(rule, seen), rows = found.ok ? [] : /แถวที่ ([\d, ]+)/.exec(found.detail)?.[1].split(',').map(Number).filter((n) => n > 0 && n <= answers.length) ?? [];
      if (rows.length) throw new Refusal(`${found.detail} คำตอบแถวอื่นยังอยู่ แก้แถวนี้แล้วส่งอีกครั้ง`, 400, { rows });
    }
  }
}

type Latest = { id: string; version: string; state: string; at_step: string | null; wait: string | null; kept: string | null };
/** the list that the result in front of this person was made from, or null: there is none, or somebody else answered it */
export function listBehind({ db, project }: Pick<Context, 'db' | 'project'>, job: string): { run: Latest; gate: MadeStep; after: string[] } | null {
  const run = db.prepare('SELECT id, version, state, at_step, wait, kept FROM runs WHERE job_id = ? ORDER BY round DESC LIMIT 1').get(job) as Latest | undefined;
  if (!run?.kept || !(run.state === 'done' || run.wait === 'person')) return null;
  const steps = flowOf(project, getVersion(project.workflowDir, run.version)).steps as MadeStep[], end = run.state === 'done' ? steps.length : steps.findIndex((s) => s.id === run.at_step), at = steps.slice(0, end).findLastIndex((s) => s.kind === 'gate' && s.list);
  return at < 0 || (steps[at].to ?? { who: 'sender' }).who !== 'sender' ? null : { run, gate: steps[at], after: steps.slice(at + 1).map((s) => s.id) };
}
/** back to the rows: what was made from them is made anew after they are answered again. The files so far stay with the job, under their names */
export function backToRows(context: Context, user: User, job: string): void {
  const { db, config, project } = context, behind = listBehind(context, job);
  if (!behind) throw new Refusal('งานนี้ไม่มีรายการให้กลับไปแก้', 409);
  const { run, gate, after } = behind, file = path.join(outOf(workOf(config, job), gate.id, 'all'), 'list.csv');
  if (!fs.existsSync(file)) throw new Refusal('คำตอบเดิมของรายการไม่อยู่ในเครื่องแล้ว ส่งเป็นงานใหม่แทน', 409);
  const rows = readCsv(fs.readFileSync(file, 'utf8')).slice(1).map((r) => ({ row: r.slice(0, -1).map((x) => x.replace(/^'(?=[=+\-@])/, '')), answer: r.at(-1) as Answer }));
  const state: RoundState = { ...newState(), ...JSON.parse(run.kept as string) as RoundState, draft: rows.map((r) => r.row.join(' · ')).join('\n'), list: true, read: null, to: { who: 'sender' }, does: gate.orders?.trim() ?? '', prior: rows.map((r) => ({ answer: r.answer, ...(r.answer === 'edit' ? { text: r.row.at(-1) } : {}) })) };
  inTransaction(db, () => {
    for (const t of tasksOfRun(db, run.id).filter((x) => after.includes(x.step))) set(db, t.id, { state: 'replaced' });
    note(db, job, 'rows', { user: user.id });
    db.prepare("UPDATE runs SET state = 'running', ended_at = NULL, at_step = ?, wait = 'person', kept = ?, draft = ? WHERE id = ? AND state IN ('running', 'done')").run(gate.id, JSON.stringify(state), state.draft, run.id);
    db.prepare("UPDATE jobs SET mark = ?, updated_at = ?, waits_user = NULL, waits_dept = NULL, waits_from = NULL WHERE id = ? AND state = 'waiting'").run(markOf(flowOf(project, getVersion(project.workflowDir, run.version))), nowIso(), job);
  });
}
