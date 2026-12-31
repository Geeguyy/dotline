// The Deleted folder, beside the Projects folder: what somebody takes out in the app is moved there and nothing is ever erased. A project is one
// folder <time>__<id>, a part of one is <time>__<id>__part/<its path>; deleted.json in it says who, when and what. Who may, and the log, are in
// projectStore.ts (parts) and projectAdmin.ts (projects); here is only the moving.
import fs from 'node:fs';
import path from 'node:path';
import type { Config } from './config.ts';
import { PROJECT_ID, type Project } from './project.ts';
import { areaOf } from './projectParts.ts';
import { nowIso, Refusal } from './util.ts';

/** file: null for a whole project */
export type Away = { entry: string; dir: string; by: string; at: string; project: string; file: string | null };
type Note = { by?: unknown; at?: unknown; company?: unknown; project?: unknown; path?: unknown };
const NOTE = 'deleted.json';
const ENTRY = /^\d{8}-\d{6}(?:-\d+)?__([a-z0-9-]+?)(__part)?$/;

export const deletedDir = (config: Config): string => path.join(path.dirname(config.projectsDir), 'Deleted');

/** everything that lies there with a note that fits it, newest first; what somebody put there by hand is left alone */
export function away(config: Config): Away[] {
  const folder = deletedDir(config);
  if (!fs.existsSync(folder)) return [];
  return fs.readdirSync(folder).sort().reverse().flatMap((entry) => {
    const said = ENTRY.exec(entry), dir = path.join(folder, entry);
    if (!said) return [];
    let note: Note;
    try { note = JSON.parse(fs.readFileSync(path.join(dir, NOTE), 'utf8')) as Note; } catch { return []; }
    const file = said[2] ? String(note?.path) : null;
    if (note?.project !== said[1] || !PROJECT_ID.test(said[1]) || (file !== null && (!areaOf(file) || file.includes('..') || !fs.lstatSync(path.join(dir, file), { throwIfNoEntry: false })?.isFile()))) return [];
    return [{ entry, dir, by: String(note.by ?? ''), at: String(note.at ?? ''), project: said[1], file }];
  });
}

function stamp(now = new Date()): string {
  const two = (n: number) => String(n).padStart(2, '0');
  return `${now.getFullYear()}${two(now.getMonth() + 1)}${two(now.getDate())}-${two(now.getHours())}${two(now.getMinutes())}${two(now.getSeconds())}`;
}
/** a name nothing has yet, also when two things go in one second */
function freeEntry(folder: string, tail: string): string {
  const at = stamp();
  let n = 1, entry = `${at}__${tail}`;
  while (fs.existsSync(path.join(folder, entry))) { n += 1; entry = `${at}-${n}__${tail}`; }
  return entry;
}
const cannot = (error: unknown): never => {
  if (error instanceof Refusal) throw error;
  console.error('ย้ายไฟล์ไม่ได้:', error);
  throw new Refusal('ย้ายไฟล์ไม่ได้ (อาจไม่มีสิทธิ์เขียน หรือดิสก์เต็ม) ของยังอยู่ที่เดิม แจ้งผู้ดูแลเครื่องแล้วลองใหม่', 409);
};

/** moves a project, or one file of it, to Deleted; the name it lies under there */
export function putAway(config: Config, project: Project, file: string | null, by: string, company: string): string {
  const folder = deletedDir(config), note = `${JSON.stringify({ by, at: nowIso(), company, project: project.id, path: file }, null, 2)}\n`;
  try {
    fs.mkdirSync(folder, { recursive: true });
    const entry = freeEntry(folder, file ? `${project.id}__part` : project.id), to = path.join(folder, entry);
    if (file) {
      fs.mkdirSync(path.join(to, path.dirname(file)), { recursive: true });
      fs.writeFileSync(path.join(to, NOTE), note);
      try { fs.renameSync(path.join(project.dir, file), path.join(to, file)); } catch (error) { clear(to, file); throw error; }
      return entry;
    }
    // the note first: a folder that has left can always say where it came from
    fs.writeFileSync(path.join(project.dir, NOTE), note);
    try { fs.renameSync(project.dir, to); } catch (error) { fs.rmSync(path.join(project.dir, NOTE)); throw error; }
    return entry;
  } catch (error) { return cannot(error); }
}

/** brings a project back to where it was, when nothing has its place */
export function bringProject(config: Config, one: Away): string {
  const to = path.join(config.projectsDir, one.project);
  if (fs.existsSync(to)) throw new Refusal('มีโฟลเดอร์ชื่อเดียวกันอยู่ในโฟลเดอร์โปรเจกต์แล้ว เปลี่ยนชื่อหรือย้ายโฟลเดอร์นั้นก่อน', 409);
  try {
    fs.renameSync(one.dir, to);
    fs.rmSync(path.join(to, NOTE), { force: true }); // the app's own note
  } catch (error) { cannot(error); }
  return to;
}

/** the same for one file. to: where projectStore.ts says it goes. A link and not a rename, which would write over a file that came there in between */
export function bringPart(one: Away & { file: string }, to: string): void {
  try {
    fs.mkdirSync(path.dirname(to), { recursive: true });
    fs.linkSync(path.join(one.dir, one.file), to);
    fs.unlinkSync(path.join(one.dir, one.file));
    clear(one.dir, one.file);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'EEXIST') throw new Refusal('มีของชื่อเดียวกันอยู่ในที่เดิมแล้ว จึงยังไม่เอากลับ', 409);
    cannot(error);
  }
}

/** what the app made around a file that left: its note and the folders that are now empty (rmdir takes no other) */
function clear(dir: string, file: string): void {
  try {
    fs.rmSync(path.join(dir, NOTE), { force: true });
    for (let at = path.dirname(file); at !== '.'; at = path.dirname(at)) fs.rmdirSync(path.join(dir, at));
    fs.rmdirSync(dir);
  } catch { /* somebody put something else there: it stays */ }
}
