// Which scripts may run on this machine. Only a file in the project's own folder local/, named in local/steps.json, and only while the owner of the app has allowed exactly this content:
// the entry and every file in local/ (a script may read the others). Any change ends the permission. Off unless the machine says so (config.localScripts).
// Nothing an employee or an AI typed is a script or an argument: what is filled in reaches one only as a number, a word of a-z and 0-9, or a file the app itself has stored.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { Config } from '../config.ts';
import type { Db } from '../db.ts';
import type { Project } from '../project.ts';
import { nowIso, Refusal } from '../util.ts';

export const RUNNERS = ['python3', 'node', 'sh', 'ffmpeg', 'ffprobe', 'say', 'blender'] as const;
export type Runner = (typeof RUNNERS)[number];
/** these are programs that need a script of the project; the others are given only arguments */
const NEEDS_FILE: Runner[] = ['python3', 'node', 'sh', 'blender'];
export type Given = 'number' | 'word' | 'image' | 'video' | 'sound' | 'table';
export const FILE_KINDS: Given[] = ['image', 'video', 'sound', 'table'];
export type Part = { id: string; name: string; units: number; first?: number };
export type Entry = {
  id: string; name: string; about: string;
  file?: string; runner: Runner; args: string[];
  in: Record<string, { kind: Given; or?: string }>; // the fields of the form it uses; or: when nothing was filled in
  out: { file?: string; kind: 'image' | 'video' | 'sound' | 'table' | 'file' | 'check' | 'look'; unit?: string }; // file: what each part must leave, and the job keeps ("{part}.mp4") · unit: the file of each unit ("{unit}.png"), which stays in the folder of the job. At least one of them
  parts: Part[];
  units: string;        // what a unit is called: เฟรม, ภาพ, คัต
  timeoutMin: number;   // the most one unit may take
  resumable: boolean;   // it can begin at any unit; else a part that was cut off begins again, when a person says so
};
export type Listed = { id: string; entry: Entry | null; wrong: string | null };

const ID = /^[a-z0-9][a-z0-9-]{0,39}$/, FIELD = /^[a-zA-Z][\w-]{0,39}$/, PLAIN = /^[\p{L}\p{N}][\p{L}\p{M}\p{N}._-]{0,99}$/u, OUT = /^(?:\{part\}|\{unit\}|[\p{L}\p{M}\p{N}._-])+$/u;
const SLOT = /\{([^{}]*)\}/g, SLOTS = ['work', 'out', 'from', 'to', 'part'];
const words = (x: unknown, most: number): string => (typeof x === 'string' ? x.trim().slice(0, most) : '');
const isMap = (x: unknown): x is Record<string, any> => Boolean(x) && typeof x === 'object' && !Array.isArray(x);

/** an entry as it was written, or what is wrong with it in words for the one who wrote it */
export function entryOf(raw: unknown, files: string[]): { entry: Entry | null; wrong: string | null } {
  const no = (wrong: string) => ({ entry: null, wrong });
  if (!isMap(raw)) return no('ต้องเป็นข้อมูลหนึ่งก้อน ( { … } )');
  if (!ID.test(String(raw.id ?? ''))) return no('รหัส (id) ใช้ได้เฉพาะ a-z 0-9 และ -');
  if (!words(raw.name, 80)) return no('ยังไม่มีชื่อ (name)');
  if (!words(raw.about, 400)) return no('ยังไม่ได้บอกว่าสคริปต์นี้ทำอะไร (about) เจ้าของแอปอ่านบรรทัดนี้ก่อนอนุญาต');
  if (!RUNNERS.includes(raw.runner)) return no(`ตัวรัน (runner) ต้องเป็น ${RUNNERS.join(' · ')}`);
  const runner = raw.runner as Runner;
  if (NEEDS_FILE.includes(runner) !== (raw.file !== undefined)) return no(NEEDS_FILE.includes(runner) ? `ตัวรัน ${runner} ต้องบอกไฟล์ (file) ใน local/` : `ตัวรัน ${runner} รับเฉพาะ args ไม่รับ file`);
  if (raw.file !== undefined && !files.includes(String(raw.file))) return no(`ไม่พบไฟล์ local/${words(raw.file, 100)}`);
  const given: Entry['in'] = {};
  for (const [field, x] of Object.entries(isMap(raw.in) ? raw.in : {})) {
    const kind = isMap(x) ? x.kind : x;
    if (!FIELD.test(field) || !['number', 'word', ...FILE_KINDS].includes(kind)) return no(`ช่อง ${field} ใน "in" ต้องเป็น number, word, image, video, sound หรือ table`);
    if (isMap(x) && x.or !== undefined && (FILE_KINDS.includes(kind) || !fits(kind, String(x.or)))) return no(`ค่าสำรองของช่อง ${field} ไม่ใช่ ${kind}`);
    given[field] = { kind, ...(isMap(x) && x.or !== undefined ? { or: String(x.or) } : {}) };
  }
  if (!Array.isArray(raw.args) || raw.args.length > 60 || raw.args.some((a: unknown) => typeof a !== 'string' || a.length > 500 || a.includes('\0'))) return no('args ต้องเป็นรายการข้อความ');
  for (const arg of raw.args as string[]) {
    for (const [, slot] of arg.matchAll(SLOT)) {
      const [where, field] = slot.split('.'), kind = field === undefined ? undefined : given[field]?.kind;
      if (field === undefined ? !SLOTS.includes(where) : !kind || where !== (FILE_KINDS.includes(kind) ? 'file' : 'input')) return no(`ช่องว่าง {${slot}} ใน args ไม่มีให้ใช้ ใช้ได้: {work} {out} {from} {to} {part} {input.ช่อง} {file.ช่อง} โดยช่องต้องอยู่ใน "in"`);
    }
    if (/[{}]/.test(arg.replace(SLOT, ''))) return no('ปีกกาใน args เปิดปิดไม่ครบ');
  }
  const out = isMap(raw.out) ? raw.out : {};
  if (out.file === undefined && out.unit === undefined) return no('"out" ต้องบอกไฟล์ที่จะได้: file หรือ unit');
  if (out.file !== undefined && (typeof out.file !== 'string' || !OUT.test(out.file) || !PLAIN.test(out.file.replace('{part}', 'a').replace('{unit}', '1')) || out.file.includes('{unit}'))) return no('"out.file" ต้องเป็นชื่อไฟล์ เช่น {part}.mp4');
  if (!['image', 'video', 'sound', 'table', 'file', 'check', 'look'].includes(out.kind)) return no('"out.kind" ต้องเป็น image, video, sound, table, file, check หรือ look');
  if (out.unit !== undefined && (typeof out.unit !== 'string' || !OUT.test(out.unit) || !out.unit.includes('{unit}'))) return no('"out.unit" ต้องมี {unit} เช่น {unit}.png');
  const parts: Part[] = [];
  for (const p of Array.isArray(raw.parts) && raw.parts.length ? raw.parts : [{ id: 'all', name: 'ทั้งหมด', units: 1 }]) {
    if (!isMap(p) || !ID.test(String(p.id ?? '')) || !words(p.name, 60) || parts.some((x) => x.id === p.id)) return no('แต่ละส่วนใน "parts" ต้องมีรหัส (id) ที่ไม่ซ้ำ และชื่อ (name)');
    const units = p.units ?? 1, first = p.first ?? 1;
    if (!Number.isInteger(units) || units < 1 || units > 100_000 || !Number.isInteger(first) || first < 0) return no(`ส่วน ${p.id}: จำนวนหน่วย (units) ต้องเป็นเลขเต็ม 1 ขึ้นไป`);
    parts.push({ id: p.id, name: words(p.name, 60), units, ...(first === 1 ? {} : { first }) });
  }
  if (parts.length > 500) return no('มีได้ไม่เกิน 500 ส่วน');
  const timeoutMin = raw.timeoutMin ?? 10;
  if (typeof timeoutMin !== 'number' || !(timeoutMin > 0) || timeoutMin > 240) return no('เวลาสูงสุดต่อหน่วย (timeoutMin) ต้องไม่เกิน 240 นาที');
  return { wrong: null, entry: { id: raw.id, name: words(raw.name, 80), about: words(raw.about, 400), ...(raw.file === undefined ? {} : { file: String(raw.file) }), runner, args: raw.args, in: given, out: { ...(out.file ? { file: out.file } : {}), kind: out.kind, ...(out.unit ? { unit: out.unit } : {}) }, parts, units: words(raw.units, 20) || 'หน่วย', timeoutMin, resumable: raw.resumable === true } };
}
const fits = (kind: Given, value: string): boolean => (kind === 'number' ? /^\d{1,9}(\.\d{1,6})?$/.test(value) : /^[a-z0-9]{1,40}$/.test(value));

// ---------- the folder ----------

export const localDirOf = (project: Pick<Project, 'dir'>): string => path.join(project.dir, 'local');
const MOST_FILES = 5000;
/** every file a script could read there, by its path inside; hidden ones and what python leaves are neither counted nor copied. A link leads out of the folder: then nothing of it runs */
export function filesIn(dir: string): string[] {
  const out: string[] = [];
  if (!fs.lstatSync(dir, { throwIfNoEntry: false })) return out;
  if (!fs.lstatSync(dir).isDirectory()) throw new Refusal('local/ ต้องเป็นโฟลเดอร์จริง ไม่ใช่ลิงก์', 409);
  const look = (at: string) => {
    for (const e of fs.readdirSync(path.join(dir, at), { withFileTypes: true })) {
      const name = at ? `${at}/${e.name}` : e.name;
      if (e.name.startsWith('.') || e.name === '__pycache__' || name === 'steps.json') continue;
      if (e.isDirectory()) look(name);
      else if (e.isFile()) out.push(name);
      else throw new Refusal(`local/${name} เป็นลิงก์ ใส่ไฟล์จริงแทน`, 409);
      if (out.length > MOST_FILES) throw new Refusal(`local/ มีเกิน ${MOST_FILES} ไฟล์`, 409);
    }
  };
  look('');
  return out.sort();
}
const known = new Map<string, { stamp: string; sha: string }>(); // a large file is read again only when it has changed
/** fresh: read it now, whatever was known */
export async function shaOfFile(file: string, fresh = false): Promise<string> {
  const s = fs.lstatSync(file), stamp = `${s.ino} ${s.size} ${s.mtimeMs} ${s.ctimeMs}`, was = known.get(file);
  if (!fresh && was?.stamp === stamp) return was.sha;
  const hash = crypto.createHash('sha256');
  for await (const chunk of fs.createReadStream(file)) hash.update(chunk as Buffer);
  const sha = hash.digest('hex');
  if (known.size > 20_000) known.clear();
  known.set(file, { stamp, sha });
  return sha;
}
/** one hash for a whole folder: every name with what is in it */
export async function treeOf(dir: string, names = filesIn(dir)): Promise<string> {
  const hash = crypto.createHash('sha256');
  for (const name of names) hash.update(`${name}\0${await shaOfFile(path.join(dir, name))}\0`);
  return hash.digest('hex');
}
const sorted = (x: unknown): unknown => (Array.isArray(x) ? x.map(sorted) : isMap(x) ? Object.fromEntries(Object.keys(x).sort().map((k) => [k, sorted(x[k])])) : x);
/** what the owner of the app says yes to: this entry with exactly these files */
export const printOf = async (entry: Entry, dir: string): Promise<string> => crypto.createHash('sha256').update(JSON.stringify(sorted(entry))).update(await treeOf(dir)).digest('hex');

/** what local/steps.json of a project names. wrong: the whole file cannot be used */
export function entriesOf(project: Pick<Project, 'dir'>): { entries: Listed[]; wrong: string | null } {
  const dir = localDirOf(project), file = path.join(dir, 'steps.json');
  if (!fs.lstatSync(file, { throwIfNoEntry: false })?.isFile()) return { entries: [], wrong: null };
  try {
    const files = filesIn(dir), raw = JSON.parse(fs.readFileSync(file, 'utf8')) as { steps?: unknown };
    if (!Array.isArray(raw.steps)) return { entries: [], wrong: 'local/steps.json ต้องมีรายการ steps' };
    const entries = raw.steps.map((s) => ({ id: String((s as { id?: unknown } | null)?.id ?? '?'), ...entryOf(s, files) }));
    const twice = entries.find((e, i) => entries.findIndex((x) => x.id === e.id) !== i);
    return twice ? { entries: [], wrong: `local/steps.json มีรหัส ${twice.id} สองครั้ง` } : { entries, wrong: null };
  } catch (error) {
    return { entries: [], wrong: error instanceof Refusal ? error.message : 'อ่าน local/steps.json ไม่ออก น่าจะมีเครื่องหมายเกินหรือขาด' };
  }
}

// ---------- the permission ----------

export type Approval = { id: number; sha256: string; by: string; at: string };
const APPROVAL = 'SELECT a.id, a.sha256, users.display_name AS by, a.approved_at AS at FROM local_approvals a JOIN users ON users.id = a.approved_by WHERE a.project = ? AND a.entry = ? AND a.ended_at IS NULL';
/** the permission that stands for this content. One for other content ends here, for good: also when the file is put back */
export function approvalFor(db: Db, project: string, entry: string, sha: string): Approval | null {
  const row = db.prepare(APPROVAL).get(project, entry) as Approval | undefined;
  if (row && row.sha256 !== sha) { db.prepare("UPDATE local_approvals SET ended_at = ?, ended_why = 'changed' WHERE id = ?").run(nowIso(), row.id); return null; }
  return row ? { ...row } : null;
}
export const CHANGED = 'สคริปต์เปลี่ยนหลังอนุญาต', NOT_YET = 'เจ้าของแอปยังไม่อนุญาตสคริปต์นี้';
export function whyNotAllowed(db: Db, project: string, entry: string): string {
  const last = db.prepare('SELECT ended_why AS why FROM local_approvals WHERE project = ? AND entry = ? ORDER BY id DESC LIMIT 1').get(project, entry) as { why: string | null } | undefined;
  return last?.why === 'changed' ? CHANGED : last?.why === 'ended' ? 'เจ้าของแอปยกเลิกการอนุญาตสคริปต์นี้แล้ว' : NOT_YET;
}

// ---------- the arguments ----------

export type Slots = { work: string; out: string; from: number; to: number; part: string; input: Record<string, string>; files: Record<string, string> };
/** the values of the form a script may be given, and no others */
export function inputsFor(entry: Entry, input: Record<string, string>): Record<string, string> {
  return Object.fromEntries(Object.entries(entry.in).filter(([, x]) => !FILE_KINDS.includes(x.kind)).map(([field, { kind, or }]) => {
    const value = (input[field] ?? '').trim() || or || '';
    if (!value) throw new Refusal(`ช่อง "${field}" ที่สคริปต์ใช้ยังว่างอยู่`, 409);
    if (!fits(kind, value)) throw new Refusal(`ช่อง "${field}" ส่งให้สคริปต์ไม่ได้ รับเฉพาะ${kind === 'number' ? 'ตัวเลข' : 'คำที่เป็น a-z และ 0-9'}`, 409);
    return [field, value];
  }));
}
export function argsFor(entry: Entry, slots: Slots): string[] {
  return entry.args.map((arg) => arg.replace(SLOT, (_, slot: string) => {
    const [where, field] = slot.split('.'), value = field === undefined ? slots[where as 'work'] : where === 'file' ? slots.files[field] : slots.input[field];
    if (value === undefined) throw new Refusal(`ช่อง "${field}" ที่สคริปต์ใช้ยังไม่มีไฟล์`, 409);
    return String(value);
  }));
}
export const fileName = (pattern: string, part: string, unit = 0): string => pattern.replaceAll('{part}', part).replaceAll('{unit}', String(unit));
/** the program of the machine that runs it, or why there is none. Its place is written in local/config.json, never taken from a project or from PATH */
export function runnerPath(config: Pick<Config, 'runners'>, runner: Runner): { path: string } | { why: string } {
  const at = config.runners[runner];
  if (!at) return { why: `เครื่องนี้ยังไม่ได้บอกว่า ${runner} อยู่ที่ไหน (local/config.json ช่อง runners)` };
  return path.isAbsolute(at) && fs.statSync(at, { throwIfNoEntry: false })?.isFile() ? { path: at } : { why: `ไม่พบ ${runner} ในที่ที่เครื่องนี้บอกไว้` };
}
