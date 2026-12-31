// The app's own log: one file a day, <dataDir>/logs/app-<day>.jsonl, one JSON on each line: at, follow, company, what, result, ms. Kept 14 days, on this machine only.
// An address is written as it stands in routes.ts, never as it was asked, and no words of anybody are put here: no message, draft, name or finding of a check,
// for a finding quotes what was written. What stopped a round is said by the step's id and a word of the code (why), and anything else in their place is not written.
import fs from 'node:fs';
import path from 'node:path';
import type { Config } from './config.ts';
import { currentFollow } from './follow.ts';
import { nowIso } from './util.ts';

const DAYS = 14, NAME = /^app-(\d{4}-\d{2}-\d{2})\.jsonl$/;
export type Line = { company: string | null; what: string; result: string | number; ms?: number; follow?: string | null; job?: string; step?: string; why?: string };
/** a word of the code, never a sentence of somebody: small Latin letters, a few of them */
const WHY = /^[a-z][a-z ,-]{0,119}$/, STEP = /^[A-Za-z][\w/-]{0,39}$/;
export const logsIn = (config: Pick<Config, 'dataDir'>): string => path.join(config.dataDir, 'logs');
let cleaned = ''; // the day on which old files were taken away last

/** a log that cannot be written stops no work */
export function writeLine(config: Pick<Config, 'dataDir'>, line: Line): void {
  try {
    const at = nowIso(), day = at.slice(0, 10), dir = logsIn(config), { company, what, result, ms, job, step, why } = line; // these and nothing else, whatever a caller gives
    const said = { at, follow: line.follow ?? currentFollow(), company, what, result, ms, job, ...(step ? { step: STEP.test(step) ? step : '?' } : {}), ...(why ? { why: WHY.test(why) ? why : '?' } : {}) };
    if (cleaned !== `${dir} ${day}`) { fs.mkdirSync(dir, { recursive: true, mode: 0o700 }); clean(dir, day); cleaned = `${dir} ${day}`; }
    fs.appendFileSync(path.join(dir, `app-${day}.jsonl`), `${JSON.stringify(said)}\n`, { mode: 0o600 });
  } catch (error) { cleaned = ''; console.error('เขียนบันทึกของแอปไม่ได้:', (error as Error).message); }
}
function clean(dir: string, today: string): void {
  const oldest = new Date(Date.parse(today) - (DAYS - 1) * 86_400_000).toISOString().slice(0, 10);
  for (const f of fs.readdirSync(dir)) { const day = NAME.exec(f)?.[1]; if (day && day < oldest) fs.rmSync(path.join(dir, f), { force: true }); }
}
