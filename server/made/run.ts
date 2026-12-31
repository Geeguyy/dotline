// One run of a made tool, or of a named program for the judge, in the strict box (box.ts).
//   <dataDir>/made/work/<run>/  tool/ the code and the app's own harness · in/ copies of the files it is given · out/ what it writes · tmp/
// Limits: CPU, the size of one file and open files are set by the harness as hard limits before the tool's code is read (it cannot raise them); a wall clock and a watch over the
// memory, the number of processes and the size of out of the whole group end it with SIGTERM, then SIGKILL. What comes back is data: checked against the kinds of the outputs,
// a link anywhere in out refuses the run, a file output is a plain name inside out. What a person reads of it never holds a path of this machine.
import { spawn, execFile } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { Config } from '../config.ts';
import { kindOf } from '../uploads.ts';
import { newId } from '../util.ts';
import { machineOf, profileOf, SANDBOX, type Machine } from './box.ts';
import { FILE_KINDS, isFileKind, type Kind, type Limits, type ProgramName, type ToolSpec } from './spec.ts';

export type Ended = 'ok' | 'failed' | 'time' | 'memory' | 'processes' | 'size' | 'refused' | 'killed';
export const ENDED_WORDS: Record<Ended, string> = {
  ok: 'ทำเสร็จ', failed: 'โค้ดของเครื่องมือพัง', time: 'ใช้เวลาเกินที่กำหนด จึงถูกหยุด', memory: 'ใช้หน่วยความจำเกินที่กำหนด จึงถูกหยุด', processes: 'เปิดโปรแกรมย่อยมากเกินไป จึงถูกหยุด',
  size: 'เขียนไฟล์ใหญ่เกินที่กำหนด จึงถูกหยุด', refused: 'แอปไม่รับสิ่งที่เครื่องมือให้ออกมา', killed: 'ถูกหยุดกลางคัน',
};
export type Value = string | number | boolean | null | unknown[] | Record<string, unknown>;
export type FileOut = { name: string; path: string; bytes: number; sha256: string; kind: Kind };
export type Result = { ok: boolean; ended: Ended; error: string | null; outputs: Record<string, Value>; files: Record<string, FileOut>; ms: number; log: string; work: string };

const MB = 1024 * 1024, MOST_LOG = 64 * 1024, MOST_RESULT = 4 * MB, MOST_TEXT = 100_000, MOST_PROCESSES = 12;
const NAME = /^[\p{L}\p{M}\p{N}][\p{L}\p{M}\p{N} ._-]{0,99}$/u;
const EXT: Record<string, Kind> = { jpg: 'image', png: 'image', webp: 'image', csv: 'table', wav: 'sound', mp3: 'sound', mp4: 'video', mov: 'video' };

// ---------- the folder of a run ----------

export type Work = { id: string; root: string; tool: string; in: string; out: string; tmp: string };
export function newWork(config: Pick<Config, 'dataDir'>, id = newId('M')): Work {
  const root = path.join(config.dataDir, 'made', 'work', id), at = (n: string) => path.join(root, n);
  for (const d of ['tool', 'in', 'out', 'tmp']) fs.mkdirSync(at(d), { recursive: true, mode: 0o700 });
  const real = fs.realpathSync(root);
  return { id, root: real, tool: path.join(real, 'tool'), in: path.join(real, 'in'), out: path.join(real, 'out'), tmp: path.join(real, 'tmp') };
}
export const dropWork = (work: Pick<Work, 'root'>): void => fs.rmSync(work.root, { recursive: true, force: true });

/** words a page may show: no colours, no paths of this machine or of the run's folder, no thing that looks like a key */
export function cleanWords(text: string, work?: Pick<Work, 'root'>): string {
  let t = text.replace(/\x1b\[[0-9;]*[A-Za-z]/g, '').replace(/[^\n\t\P{Cc}]/gu, '');
  if (work) t = t.replaceAll(`${work.root}/`, '').replaceAll(work.root, '.');
  t = t.replaceAll(os.homedir(), '~').replace(/(?:\/(?:Users|home|private|var|opt|Volumes)\/[^\s'"]*)/g, '…');
  return t.replace(/\b(?:sk-[A-Za-z0-9_-]{16,}|gh[pousr]_[A-Za-z0-9]{20,}|AKIA[0-9A-Z]{16}|xox[abpr]-[A-Za-z0-9-]{10,})\b/g, '[ซ่อนไว้]');
}

// ---------- the box around one process ----------

type Boxed = { exec: string; args: string[]; uses: ProgramName[]; read: string[]; work: Work; limits: Limits; env?: Record<string, string>; result?: true; signal?: AbortSignal };
type Done = { code: number | null; signal: string | null; ended: Ended | null; stdout: string; stderr: string; result: string; ms: number };

/** the memory, processes and size of out of one group of processes, every 250 ms */
function watch(pgid: number, work: Work, limits: Limits, stop: (why: Ended) => void): () => void {
  let busy = false;
  const timer = setInterval(() => {
    if (busy) return; busy = true;
    execFile('/bin/ps', ['-ax', '-o', 'pgid=,rss='], { encoding: 'utf8', env: { LC_ALL: 'C' } }, (error, out) => {
      busy = false;
      if (error) return;
      let rss = 0, count = 0;
      for (const line of out.split('\n')) { const [g, r] = line.trim().split(/\s+/).map(Number); if (g === pgid) { rss += r * 1024; count += 1; } }
      if (rss > limits.memoryMb * MB) return stop('memory');
      if (count > MOST_PROCESSES) return stop('processes');
      if (sizeOf(work.out) + sizeOf(work.tmp) > limits.outMb * MB) return stop('size');
    });
  }, 250);
  timer.unref();
  return () => clearInterval(timer);
}
function sizeOf(dir: string): number {
  let sum = 0;
  try { for (const e of fs.readdirSync(dir, { withFileTypes: true, recursive: true })) if (e.isFile()) sum += fs.lstatSync(path.join(e.parentPath, e.name)).size; } catch { /* gone */ }
  return sum;
}
const take = (into: { text: string; bytes: number }, chunk: Buffer, most: number): void => { if (into.bytes < most) into.text += chunk.subarray(0, most - into.bytes).toString('utf8'); into.bytes += chunk.length; };

async function boxed(machine: Machine, b: Boxed): Promise<Done> {
  const profile = path.join(b.work.root, 'box.sb');
  fs.writeFileSync(profile, profileOf(machine, b.exec, b.uses, { read: b.read, out: b.work.out, tmp: b.work.tmp }), { mode: 0o600 });
  const began = Date.now();
  const child = spawn(SANDBOX, ['-f', profile, b.exec, ...b.args], { cwd: b.work.out, env: { TMPDIR: `${b.work.tmp}/`, ...b.env }, detached: true, stdio: ['ignore', 'pipe', 'pipe', ...(b.result ? ['pipe' as const] : [])] });
  const out = { text: '', bytes: 0 }, err = { text: '', bytes: 0 }, res = { text: '', bytes: 0 };
  child.stdout!.on('data', (c: Buffer) => take(out, c, MOST_LOG));
  child.stderr!.on('data', (c: Buffer) => take(err, c, MOST_LOG));
  if (b.result) (child.stdio[3] as NodeJS.ReadableStream).on('data', (c: Buffer) => take(res, c, MOST_RESULT + 1));
  let ended: Ended | null = null, killer: NodeJS.Timeout | null = null;
  const pgid = child.pid ?? 0;
  const stop = (why: Ended) => {
    if (ended) return; ended = why;
    try { process.kill(-pgid, 'SIGTERM'); } catch { /* gone */ }
    killer = setTimeout(() => { try { process.kill(-pgid, 'SIGKILL'); } catch { /* gone */ } }, 1500);
  };
  const unwatch = pgid ? watch(pgid, b.work, b.limits, stop) : () => {};
  const clock = setTimeout(() => stop('time'), b.limits.seconds * 1000 + 500);
  const onAbort = () => stop('killed');
  b.signal?.addEventListener('abort', onAbort, { once: true });
  const [code, signal] = await new Promise<[number | null, string | null]>((resolve) => { child.on('error', () => resolve([null, 'spawn'])); child.on('close', (c, s) => resolve([c, s])); });
  clearTimeout(clock); unwatch(); b.signal?.removeEventListener('abort', onAbort);
  try { process.kill(-pgid, 'SIGKILL'); } catch { /* the whole group is gone */ }
  if (killer) clearTimeout(killer);
  if (!ended && (signal === 'SIGXCPU' || signal === 'SIGKILL' && Date.now() - began >= b.limits.seconds * 1000)) ended = 'time';
  if (!ended && signal === 'SIGXFSZ') ended = 'size';
  return { code, signal, ended, stdout: out.text, stderr: err.text, result: res.bytes > MOST_RESULT ? '' : res.text, ms: Date.now() - began };
}

// ---------- a tool ----------

/** the app's own harness: sets the hard limits, reads the code, calls run(inputs, files, out), writes what came back on its own pipe. The tool's code is never run before the limits stand */
export const HARNESS = `import json, os, resource, sys, traceback
def main():
    with open(sys.argv[1], encoding='utf-8') as f: cfg = json.load(f)
    for which, n in ((resource.RLIMIT_CPU, cfg['cpu']), (resource.RLIMIT_FSIZE, cfg['fsize']), (resource.RLIMIT_NOFILE, 64), (resource.RLIMIT_CORE, 0)):
        resource.setrlimit(which, (n, n))
    pipe = os.fdopen(3, 'w', encoding='utf-8')
    try:
        import importlib.util
        spec = importlib.util.spec_from_file_location('tool', cfg['code'])
        mod = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(mod)
        got = mod.run(cfg['inputs'], cfg['files'], cfg['out'])
        if not isinstance(got, dict): raise TypeError('run() must return a dict, it returned ' + type(got).__name__)
        text = json.dumps({'ok': True, 'outputs': got}, allow_nan=False)
    except BaseException as e:
        tb = traceback.extract_tb(e.__traceback__)
        where = next((f'line {x.lineno}' for x in reversed(tb) if x.filename == cfg['code']), '')
        text = json.dumps({'ok': False, 'error': (type(e).__name__ + ': ' + str(e))[:2000], 'where': where})
    pipe.write(text); pipe.flush()
main()
`;

export type Given = { inputs: Record<string, Value>; files: Record<string, string> }; // files: id → a path of the app to copy in
export type RunOpts = { signal?: AbortSignal; keepWork?: boolean };

/** what is wrong with what was given, before anything runs; null: it may run */
export function wrongGiven(spec: Pick<ToolSpec, 'inputs'>, given: Given): string | null {
  for (const i of spec.inputs) {
    if (isFileKind(i.kind)) {
      const at = given.files[i.id];
      if (!at) { if (i.must) return `ยังไม่มีไฟล์ "${i.name}" ที่เครื่องมือต้องใช้`; continue; }
      const s = fs.lstatSync(at, { throwIfNoEntry: false });
      if (!s?.isFile()) return `ไฟล์ "${i.name}" ไม่ใช่ไฟล์จริง`;
      continue;
    }
    const v = given.inputs[i.id];
    if (v === undefined || v === null || v === '') { if (i.must) return `ยังไม่มี "${i.name}" ที่เครื่องมือต้องใช้`; continue; }
    if (i.kind === 'number' && (typeof v !== 'number' || !Number.isFinite(v))) return `"${i.name}" ต้องเป็นตัวเลข`;
    if (i.kind === 'text' && typeof v !== 'string') return `"${i.name}" ต้องเป็นข้อความ`;
  }
  const known = new Set(spec.inputs.map((i) => i.id));
  const extra = [...Object.keys(given.inputs), ...Object.keys(given.files)].find((k) => !known.has(k));
  return extra ? `เครื่องมือไม่มีช่องรับ "${extra.slice(0, 40)}"` : null;
}

/** a number given as words ("12") becomes the number it is; anything else stays as it came, for wrongGiven to judge */
export function coerce(spec: Pick<ToolSpec, 'inputs'>, inputs: Record<string, unknown>): Record<string, Value> {
  return Object.fromEntries(Object.entries(inputs).map(([k, v]) => {
    const kind = spec.inputs.find((i) => i.id === k)?.kind;
    if (kind === 'number' && typeof v === 'string' && /^-?\d+(\.\d+)?$/.test(v.trim())) return [k, Number(v)];
    if (kind === 'json' && typeof v === 'string') { try { return [k, JSON.parse(v)]; } catch { return [k, v]; } }
    return [k, v as Value];
  }));
}

/** a run of the tool. Never throws for what the tool did: the result says how it ended, in words */
export async function runTool(config: Pick<Config, 'dataDir' | 'madeTools'>, spec: ToolSpec, given: Given, opts: RunOpts = {}): Promise<Result> {
  const machine = machineOf(config), began = Date.now();
  const no = (error: string, ended: Ended = 'refused', work = ''): Result => ({ ok: false, ended, error, outputs: {}, files: {}, ms: Date.now() - began, log: '', work });
  if ('why' in machine) return no(machine.why);
  if (spec.runtime !== machine.runtime) return no(`เครื่องมือนี้ตั้งไว้กับ Python ${spec.runtime} แต่เครื่องนี้มี ${machine.runtime} จึงไม่รัน`);
  for (const p of spec.programs) {
    const have = machine.programs[p.name];
    if (!have) return no(`เครื่องนี้ไม่มี ${p.name} ที่เครื่องมือต้องใช้`);
    if (have.version !== p.version) return no(`เครื่องมือนี้ตั้งไว้กับ ${p.name} ${p.version} แต่เครื่องนี้มี ${have.version} จึงไม่รัน`);
  }
  const wrong = wrongGiven(spec, given);
  if (wrong) return no(wrong);
  const work = newWork(config);
  try {
    const files: Record<string, string> = {};
    for (const [id, from] of Object.entries(given.files)) {
      const ext = path.extname(from).toLowerCase().replace(/[^.a-z0-9]/g, '').slice(0, 6), to = path.join(work.in, `${id}${ext}`);
      fs.copyFileSync(from, to, fs.constants.COPYFILE_FICLONE);
      fs.chmodSync(to, 0o400);
      files[id] = to;
    }
    const code = path.join(work.tool, 'tool.py'), harness = path.join(work.tool, 'harness.py'), cfg = path.join(work.tool, 'run.json');
    fs.writeFileSync(code, spec.code, { mode: 0o400 });
    fs.writeFileSync(harness, HARNESS, { mode: 0o400 });
    fs.writeFileSync(cfg, JSON.stringify({ code, inputs: given.inputs, files, out: work.out, cpu: spec.limits.seconds, fsize: spec.limits.outMb * MB }), { mode: 0o400 });
    const programs = spec.programs.map((p) => machine.programs[p.name]!.path), PATH = [...new Set(programs.map((p) => path.dirname(p)))].join(':');
    const done = await boxed(machine, { exec: machine.python, args: ['-I', '-B', '-S', harness, cfg], uses: spec.programs.map((p) => p.name), read: [work.tool, work.in], work, limits: spec.limits, env: PATH ? { PATH } : {}, result: true, signal: opts.signal });
    const log = cleanWords(`${done.stdout}${done.stderr ? `\n${done.stderr}` : ''}`.trim(), work).slice(-8000);
    const end = (r: Omit<Result, 'ms' | 'log' | 'work'>): Result => ({ ...r, ms: done.ms, log, work: work.root });
    if (done.ended) return end({ ok: false, ended: done.ended, error: ENDED_WORDS[done.ended], outputs: {}, files: {} });
    let said: { ok?: boolean; outputs?: unknown; error?: string; where?: string } | null = null;
    try { said = JSON.parse(done.result); } catch { said = null; }
    if (!said) return end({ ok: false, ended: 'failed', error: done.code === 0 ? 'เครื่องมือไม่ได้ส่งผลกลับมา หรือผลใหญ่เกิน 4 MB' : `เครื่องมือจบโดยไม่ได้ส่งผล (${done.signal ?? `รหัส ${done.code}`})`, outputs: {}, files: {} });
    if (!said.ok) return end({ ok: false, ended: 'failed', error: cleanWords(`${said.error ?? 'พัง'}${said.where ? ` (${said.where})` : ''}`, work), outputs: {}, files: {} });
    const checked = await checkOutputs(spec, said.outputs as Record<string, unknown>, work);
    if ('wrong' in checked) return end({ ok: false, ended: 'refused', error: checked.wrong, outputs: {}, files: {} });
    return end({ ok: true, ended: 'ok', error: null, outputs: checked.outputs, files: checked.files });
  } finally {
    if (!opts.keepWork) {
      // files that came back stay until the caller has kept them (keepWork); without it nothing of the run is left
      dropWork(work);
    }
  }
}

// ---------- what came back ----------

const sha = async (file: string): Promise<string> => { const h = crypto.createHash('sha256'); for await (const c of fs.createReadStream(file)) h.update(c as Buffer); return h.digest('hex'); };
/** every entry of out: a link, a file with another name too, or anything but a file or folder refuses the whole run */
function linksIn(dir: string): string | null {
  for (const e of fs.readdirSync(dir, { withFileTypes: true, recursive: true })) {
    const full = path.join(e.parentPath, e.name), s = fs.lstatSync(full);
    if (s.isSymbolicLink()) return `เครื่องมือทิ้งลิงก์ไว้ (${path.relative(dir, full)}) แอปรับเฉพาะไฟล์จริง`;
    if (!s.isFile() && !s.isDirectory()) return `เครื่องมือทิ้งสิ่งที่ไม่ใช่ไฟล์ไว้ (${path.relative(dir, full)})`;
    if (s.isFile() && s.nlink !== 1) return `ไฟล์ ${path.relative(dir, full)} มีอีกชื่อหนึ่งด้วย แอปรับเฉพาะไฟล์ที่มีชื่อเดียว`;
  }
  return null;
}
export async function checkOutputs(spec: Pick<ToolSpec, 'outputs' | 'limits'>, raw: Record<string, unknown>, work: Pick<Work, 'out' | 'root'>): Promise<{ outputs: Record<string, Value>; files: Record<string, FileOut> } | { wrong: string }> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { wrong: 'เครื่องมือต้องส่งผลกลับเป็นข้อมูลหนึ่งก้อน' };
  const link = linksIn(work.out);
  if (link) return { wrong: link };
  const extra = Object.keys(raw).find((k) => !spec.outputs.some((o) => o.id === k));
  if (extra) return { wrong: `เครื่องมือส่ง "${cleanWords(extra.slice(0, 40))}" ที่ไม่ได้บอกไว้ใน outputs` };
  const outputs: Record<string, Value> = {}, files: Record<string, FileOut> = {};
  for (const o of spec.outputs) {
    const v = raw[o.id];
    if (v === undefined) return { wrong: `เครื่องมือไม่ได้ส่ง "${o.name}" กลับมา` };
    if (isFileKind(o.kind)) {
      if (typeof v !== 'string' || !NAME.test(v) || v.includes('/') || v === '.' || v === '..') return { wrong: `"${o.name}" ต้องเป็นชื่อไฟล์ใน out เท่านั้น ไม่ใช่ที่อยู่` };
      const full = path.join(work.out, v), s = fs.lstatSync(full, { throwIfNoEntry: false });
      if (!s?.isFile()) return { wrong: `ไม่พบไฟล์ "${cleanWords(v)}" ของ "${o.name}" ใน out` };
      if (s.size === 0) return { wrong: `ไฟล์ของ "${o.name}" ว่างเปล่า` };
      const head = Buffer.alloc(4096), fd = fs.openSync(full, 'r'), n = fs.readSync(fd, head, 0, 4096, 0); fs.closeSync(fd);
      const is = kindOf(head.subarray(0, n)), kind = is ? EXT[is] : null;
      if (kind !== o.kind) return { wrong: `ไฟล์ของ "${o.name}" ไม่ใช่${{ video: 'วิดีโอ (mp4 mov)', sound: 'เสียง (wav mp3)', image: 'ภาพ (jpg png webp)', table: 'ตาราง (csv)' }[o.kind as 'video']} อย่างที่บอกไว้` };
      outputs[o.id] = v;
      files[o.id] = { name: v, path: full, bytes: s.size, sha256: await sha(full), kind: o.kind };
      continue;
    }
    if (o.kind === 'number' && (typeof v !== 'number' || !Number.isFinite(v))) return { wrong: `"${o.name}" ต้องเป็นตัวเลข` };
    if (o.kind === 'text') {
      if (typeof v !== 'string') return { wrong: `"${o.name}" ต้องเป็นข้อความ` };
      if (v.length > MOST_TEXT) return { wrong: `"${o.name}" ยาวเกิน ${MOST_TEXT.toLocaleString('en-US')} ตัวอักษร` };
      outputs[o.id] = cleanWords(v, work);
      continue;
    }
    if (o.kind === 'json' && JSON.stringify(v).length > MOST_TEXT) return { wrong: `"${o.name}" ใหญ่เกิน ${MOST_TEXT.toLocaleString('en-US')} ตัวอักษร` };
    outputs[o.id] = o.kind === 'json' ? JSON.parse(cleanWords(JSON.stringify(v), work)) : (v as Value);
  }
  return { outputs, files };
}

// ---------- a named program for the judge: make a file for a test, measure a file ----------

/** runs ffmpeg or ffprobe in the same box, reading only what it is given and writing only into the work's out */
export async function runProgram(config: Pick<Config, 'madeTools'>, work: Work, name: ProgramName, args: string[], read: string[], seconds = 60): Promise<{ ok: boolean; stdout: string; error: string | null }> {
  const machine = machineOf(config);
  if ('why' in machine) return { ok: false, stdout: '', error: machine.why };
  const program = machine.programs[name];
  if (!program) return { ok: false, stdout: '', error: `เครื่องนี้ไม่มี ${name}` };
  const done = await boxed(machine, { exec: program.path, args, uses: [], read, work, limits: { seconds, memoryMb: 1024, outMb: 512 } });
  return done.ended || done.code !== 0 ? { ok: false, stdout: done.stdout, error: cleanWords(done.ended ? ENDED_WORDS[done.ended] : done.stderr.slice(-400), work) || `${name} จบด้วยรหัส ${done.code}` } : { ok: true, stdout: done.stdout, error: null };
}
export const FILE_KIND_LIST = FILE_KINDS;
