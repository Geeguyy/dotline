// The files a job made, in <dataDir>/outputs/<job>/<name>. A name is one plain name, never a path; a file is written whole or not at all, and once: made again it gets another name.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { Config } from './config.ts';
import { Refusal } from './util.ts';

type Place = Pick<Config, 'dataDir'>;
const JOB = /^J-[2-9A-Z]{8}$/, NAME = /^[\p{L}\p{M}\p{N}][\p{L}\p{M}\p{N} ._-]{0,99}$/u;
export type OutputFile = { name: string; bytes: number; sha256: string };

export function outputDir(config: Place, job: string): string {
  if (!JOB.test(job)) throw new Refusal('ไม่พบไฟล์นี้', 404);
  return path.join(config.dataDir, 'outputs', job);
}
/** the only way from a name to a file: inside the folder of the job, and a real file, not a link */
export function outputPath(config: Place, job: string, name: string): string {
  const full = path.join(outputDir(config, job), name);
  if (!NAME.test(name) || !fs.lstatSync(full, { throwIfNoEntry: false })?.isFile()) throw new Refusal('ไม่พบไฟล์นี้', 404);
  return full;
}
export const shaOf = (bytes: Buffer): string => crypto.createHash('sha256').update(bytes).digest('hex');

export function saveOutput(config: Place, job: string, name: string, bytes: Buffer): OutputFile {
  const dir = outputDir(config, job), full = path.join(dir, name), half = `${path.join(dir, `.half-${process.pid}-${crypto.randomBytes(4).toString('hex')}`)}`;
  if (!NAME.test(name)) throw new Refusal('ชื่อไฟล์ใช้ไม่ได้');
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  try {
    fs.writeFileSync(half, bytes, { flag: 'wx' });
    fs.linkSync(half, full); // fails when the name is there: nothing made is ever written over
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'EEXIST') throw new Refusal(`มีไฟล์ ${name} อยู่แล้ว`, 409);
    throw error;
  } finally { fs.rmSync(half, { force: true }); }
  return { name, bytes: bytes.length, sha256: shaOf(bytes) };
}
export function listOutputs(config: Place, job: string): OutputFile[] {
  const dir = outputDir(config, job);
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir).filter((f) => NAME.test(f) && fs.lstatSync(path.join(dir, f)).isFile()).sort().map((name) => { const bytes = fs.readFileSync(path.join(dir, name)); return { name, bytes: bytes.length, sha256: shaOf(bytes) }; });
}

// ----- M2 -----
/** a name that is not taken: clip.mp4, then clip-2.mp4 when it was made again */
export function freeName(config: Place, job: string, name: string): string {
  const dir = outputDir(config, job), { name: base, ext } = path.parse(name);
  for (let n = 1; ; n++) { const one = n === 1 ? name : `${base}-${n}${ext}`; if (!fs.lstatSync(path.join(dir, one), { throwIfNoEntry: false })) return one; }
}
/** a large file, copied without passing through memory; sha256: its hash, which whoever made it has just read */
export function keepFile(config: Place, job: string, name: string, from: string, sha256: string): OutputFile {
  const dir = outputDir(config, job), half = path.join(dir, `.half-${process.pid}-${crypto.randomBytes(4).toString('hex')}`);
  if (!NAME.test(name)) throw new Refusal('ชื่อไฟล์ใช้ไม่ได้');
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  try {
    fs.copyFileSync(from, half, fs.constants.COPYFILE_FICLONE | fs.constants.COPYFILE_EXCL);
    fs.linkSync(half, path.join(dir, name));
    return { name, bytes: fs.statSync(half).size, sha256 };
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'EEXIST') throw new Refusal(`มีไฟล์ ${name} อยู่แล้ว`, 409);
    throw error;
  } finally { fs.rmSync(half, { force: true }); }
}
