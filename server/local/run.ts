// One start of a script: the folder of its job, the process in the box, and what it says about how far it is.
//   <data>/work/<job>/   local/ the copy of the project's scripts · in/ the files of the form · files/<step>/<part>/ what each part makes ({out}; {work} is files/) · tmp/ home/ · logs/
// The folder of the project and the files somebody gave are never written: the script gets copies, which the box does not let it change, and their hashes are looked at again after each part.
// A script says "done 12" on a line of its own when the file of unit 12 is whole. It writes to a file, not to a pipe: when the app is gone, what was done stays known.
import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { Config } from '../config.ts';
import { forScript } from '../env.ts';
import { Refusal } from '../util.ts';
import { argsFor, fileName, filesIn, shaOfFile, type Entry, type Slots } from './allow.ts';
import { command, environment, profile } from './box.ts';

export const MOST_LOG = 1024 * 1024;
const JOB = /^J-[2-9A-Z]{8}$/;
export type Work = { root: string; local: string; in: string; files: string; logs: string; tmp: string; home: string };
export function workOf(config: Pick<Config, 'dataDir'>, job: string): Work {
  if (!JOB.test(job)) throw new Refusal('ไม่พบงานนี้', 404);
  const root = path.join(config.dataDir, 'work', job), at = (n: string) => path.join(root, n);
  return { root, local: at('local'), in: at('in'), files: at('files'), logs: at('logs'), tmp: at('tmp'), home: at('home') };
}
export const outOf = (work: Work, step: string, part: string): string => path.join(work.files, step, part);
export const freeBytes = (config: Pick<Config, 'dataDir'>): number => { const s = fs.statfsSync(config.dataDir); return s.bavail * s.bsize; };
export const isFull = (config: Pick<Config, 'dataDir' | 'leastFree'>): boolean => freeBytes(config) < config.leastFree;
export const FULL = 'ที่ว่างในเครื่องเหลือน้อยกว่า 5 GB จึงยังไม่เริ่ม ล้างโฟลเดอร์งานที่จบแล้วก่อน';

/** a copy that costs no room where the disk can share (APFS) */
export function copyFile(from: string, to: string): void {
  fs.mkdirSync(path.dirname(to), { recursive: true, mode: 0o700 });
  fs.copyFileSync(from, to, fs.constants.COPYFILE_FICLONE | fs.constants.COPYFILE_EXCL);
}
/** the scripts as they are now, copied whole into the folder of the job in the place of an older copy */
export function copyLocal(from: string, work: Work): void {
  fs.rmSync(work.local, { recursive: true, force: true });
  fs.mkdirSync(work.local, { recursive: true, mode: 0o700 });
  for (const name of filesIn(from)) copyFile(path.join(from, name), path.join(work.local, name));
}

// ---------- what a script left ----------

export type Left = { name: string; bytes: number; sha256: string };
/** every file a part left. A link, or a file that also has another name, could be something the box did not let the script read, while the app itself could: then nothing of the part is used */
export async function leftIn(dir: string, fresh = false): Promise<Left[]> {
  const names: string[] = [];
  const look = (at: string) => {
    for (const e of fs.readdirSync(path.join(dir, at), { withFileTypes: true })) {
      const name = at ? `${at}/${e.name}` : e.name;
      if (e.isDirectory()) look(name);
      else if (e.isFile() && fs.lstatSync(path.join(dir, name)).nlink === 1) names.push(name);
      else throw new Refusal(`สคริปต์ทิ้งลิงก์ไว้ (${name}) แอปรับเฉพาะไฟล์จริง`, 409);
    }
  };
  if (fs.existsSync(dir)) look('');
  const out: Left[] = [];
  for (const name of names.sort()) { const full = path.join(dir, name); out.push({ name, bytes: fs.lstatSync(full).size, sha256: await shaOfFile(full, fresh) }); }
  return out;
}
export const fingerOf = (left: Left[]): string => crypto.createHash('sha256').update(left.map((f) => `${f.name}\0${f.sha256}\0`).join('')).digest('hex');
/** is the file of this unit there, and is something in it? */
export const unitThere = (dir: string, entry: Entry, part: string, unit: number): boolean => !entry.out.unit || (fs.lstatSync(path.join(dir, fileName(entry.out.unit, part, unit)), { throwIfNoEntry: false })?.size ?? 0) > 0;
/** files of units that were not said to be done are half of one: they go before the script begins again */
export function clearAfter(dir: string, entry: Entry, part: string, done: number, to: number): void {
  if (entry.out.unit) for (let n = done + 1; n <= to; n++) fs.rmSync(path.join(dir, fileName(entry.out.unit, part, n)), { force: true });
  if (entry.out.file) fs.rmSync(path.join(dir, fileName(entry.out.file, part)), { force: true });
}

// ---------- the process ----------

export type Started = { child: ChildProcess; pid: number; born: string | null; log: string };
/** when the machine says this process began; null: there is none. With the number together it is one process and no other */
export function bornOf(pid: number): string | null {
  try { return execFileSync('/bin/ps', ['-o', 'lstart=', '-p', String(pid)], { encoding: 'utf8', env: { LC_ALL: 'C' }, stdio: ['ignore', 'pipe', 'ignore'] }).trim() || null; } catch { return null; }
}
export const logOf = (work: Work, task: number): string => path.join(work.logs, `${task}.log`);
/** again: how often this part was asked for, 1 the first time; a script may make something else of it (DOTLINE_AGAIN) */
export function start(config: Config, work: Work, task: number, entry: Entry, runner: string, out: string, slots: Omit<Slots, 'work' | 'out'>, again = 1): Started {
  const tmp = path.join(work.tmp, String(task)), log = logOf(work, task), box = path.join(work.logs, `${task}.box`);
  fs.rmSync(tmp, { recursive: true, force: true });
  for (const dir of [out, tmp, work.home, work.logs]) fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const args = argsFor(entry, { ...slots, work: fs.realpathSync(work.files), out: fs.realpathSync(out) }), home = fs.realpathSync(work.home);
  fs.writeFileSync(box, profile(config, { root: work.root, out, tmp, home: work.home }), { mode: 0o600 });
  const run = command(box, runner, entry, fs.realpathSync(work.local), args), fd = fs.openSync(log, 'a', 0o600);
  try {
    const child = spawn(run.file, run.args, { cwd: out, env: { ...environment(config, { root: work.root, out, tmp: fs.realpathSync(tmp), home }), ...forScript('AGAIN', String(again)) }, detached: true, stdio: ['ignore', fd, fd] });
    child.on('error', () => {}); // told by its end: no pid, or an exit
    return { child, pid: child.pid ?? 0, born: child.pid ? bornOf(child.pid) : null, log };
  } finally { fs.closeSync(fd); }
}
/** to the whole group: what a script started itself goes with it */
export function signal(pid: number, name: NodeJS.Signals): void { if (pid > 1) try { process.kill(-pid, name); } catch { /* it is gone */ } }

/** the last unit the script said is done, and the end of what it wrote. A log over 1 MB begins again */
export function readLog(file: string, from: number, to: number): { done: number; tail: string; size: number } {
  let text = '', size = 0;
  try { const bytes = fs.readFileSync(file); size = bytes.length; text = bytes.toString('utf8'); if (size > MOST_LOG) fs.truncateSync(file, 0); } catch { /* nothing yet */ }
  let done = from - 1;
  for (const m of text.matchAll(/^done (\d{1,9})\s*$/gm)) { const n = Number(m[1]); if (n >= from && n <= to && n > done) done = n; }
  return { done, size, tail: text.slice(-4000) };
}
/** the end of a log as a page may show it: no colours, and the home folder of whoever owns this machine is not in it */
export const wordsOf = (tail: string): string => tail.replace(/\x1b\[[0-9;]*[A-Za-z]/g, '').replace(/[^\n\t\P{Cc}]/gu, '').replaceAll(os.homedir(), '~').replace(/\S*\/work\/J-[2-9A-Z]{8}\//g, '');
