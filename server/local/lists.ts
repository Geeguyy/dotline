// A gate on a list: whoever it goes to answers every row (ใช่ · ไม่ · แก้), and nothing after it is made before the last one is answered. The rows come from a table a script made (csv), or from
// the lines of the answer so far. What was decided is kept with the job, written into the folder of the job as <gate>/all/list.csv for the scripts after it, and is what the steps after it read.
import fs from 'node:fs';
import path from 'node:path';
import type { Context } from '../context.ts';
import { writeCsv } from '../csv.ts';
import { flowOf } from '../project.ts';
import { maskPersonalInfo } from '../pii.ts';
import { outputPath } from '../outputs.ts';
import { Refusal } from '../util.ts';
import { getVersion } from '../versions.ts';
import { openRun } from '../workflow.ts';
import { refuseWrongRows } from './rows.ts';
import { outOf, workOf } from './run.ts';
import { madeOf, partsOf } from './tasks.ts';

const MOST_ROWS = 500, MOST_WORDS = 300;
export type Answer = 'yes' | 'no' | 'edit';
export type ListGate = { gate: string; heads: string[]; rows: string[][]; prior: { answer: Answer; text?: string }[] | null; run: string; version: string };

/** a small reader of csv: quotes, commas and line ends inside quotes. Nothing else of a spreadsheet */
export function readCsv(text: string): string[][] {
  const rows: string[][] = []; let row: string[] = [], cell = '', quoted = false;
  const s = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (quoted) { if (c === '"' && s[i + 1] === '"') { cell += '"'; i++; } else if (c === '"') quoted = false; else cell += c; }
    else if (c === '"' && !cell) quoted = true;
    else if (c === ',') { row.push(cell); cell = ''; } else if (c === '\n') { rows.push([...row, cell]); row = []; cell = ''; } else cell += c;
  }
  if (cell || row.length) rows.push([...row, cell]);
  return rows.filter((r) => r.some((x) => x.trim()));
}
export { writeCsv };

type GateStep = { id: string; kind: string; list?: boolean };
/** the list a job waits at, or null */
export function listAt(context: Context, job: string): ListGate | null {
  const { db, project, config } = context, open = openRun(db, job);
  if (open?.wait !== 'person') return null;
  const { steps } = flowOf(project, getVersion(project.workflowDir, open.version)), at = steps.findIndex((s) => s.id === open.at_step), gate = steps[at] as GateStep | undefined;
  if (!gate?.list) return null;
  const found = { gate: gate.id, prior: (JSON.parse(open.kept) as { prior?: ListGate['prior'] }).prior ?? null, run: open.id, version: open.version }, table = steps.slice(0, at).reverse().flatMap((s) => partsOf(db, open.id, s.id).flatMap(madeOf)).find((f) => f.kind === 'table');
  if (table) {
    const [heads = [], ...rows] = readCsv(fs.readFileSync(outputPath(config, job, table.name), 'utf8'));
    return { ...found, heads: heads.slice(0, 12), rows: rows.slice(0, MOST_ROWS).map((r) => heads.slice(0, 12).map((_, i) => r[i] ?? '')) };
  }
  const draft = String((JSON.parse(open.kept) as { draft?: string }).draft ?? '');
  return { ...found, heads: ['รายการ'], rows: draft.split('\n').map((l) => l.replace(/^\s*(?:[-*•]|\d{1,3}[.)])\s+/, '').trim()).filter(Boolean).slice(0, MOST_ROWS).map((l) => [l]) };
}

/** every row answered, or a refusal that names how many are left. Gives what goes on: the lines that were said yes to, as the words of the round */
export function answerList(context: Context, job: string, list: ListGate, asked: unknown): { draft: string; answers: { answer: Answer; row: string[] }[] } {
  const given = Array.isArray(asked) ? asked as { answer?: unknown; text?: unknown }[] : [], left = list.rows.filter((_, i) => !['yes', 'no', 'edit'].includes(String(given[i]?.answer))).length;
  if (given.length !== list.rows.length && !left) throw new Refusal('รายการเปลี่ยนไปแล้ว เปิดหน้าใหม่แล้วตอบอีกครั้ง', 409);
  if (left) throw new Refusal(`ยังไม่ได้ตอบอีก ${left} แถว ขั้นต่อไปจะเริ่มเมื่อตอบครบทุกแถว`, 409);
  const answers = list.rows.map((row, i) => {
    const answer = given[i].answer as Answer;
    if (answer !== 'edit') return { answer, row };
    const text = maskPersonalInfo(String(given[i].text ?? '').trim().slice(0, MOST_WORDS)).text;
    if (!text) throw new Refusal(`แถวที่ ${i + 1}: พิมพ์คำที่แก้ก่อน`);
    return { answer, row: [...row.slice(0, -1), text] }; // the last column is the words of a row; the ones before it say which it is
  });
  refuseWrongRows(context, job, list, answers);
  const out = outOf(workOf(context.config, job), list.gate, 'all');
  fs.mkdirSync(out, { recursive: true, mode: 0o700 });
  fs.writeFileSync(path.join(out, 'list.csv'), writeCsv([[...list.heads, 'answer'], ...answers.map((a) => [...a.row, a.answer])]), { mode: 0o600 });
  return { answers, draft: answers.filter((a) => a.answer !== 'no').map((a) => a.row.join(' · ')).join('\n') };
}
