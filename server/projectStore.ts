// Writing the files of a project, and the addresses the pages use for them (/api/project-files, /api/deleted). What a file may be is in projectParts.ts.
// A version of a thing and a request are written once and never again. Any other file is written only by somebody who saw it as it is now (base):
// changed in Finder or by a second person meanwhile, it is refused with what is there. A write is whole or not there.
import { CANVAS_FILE, mustHold } from './studio/canvas.ts';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { actionsIn, archivedOf, isPaused, notArchived, visibleProjects } from './access.ts';
import { record } from './audit.ts';
import type { User } from './auth.ts';
import type { AppContext, Context } from './context.ts';
import { away, bringPart, putAway, type Away } from './deleted.ts';
import { inTransaction } from './db.ts';
import { FORMAT, isLink, NEWER, type Project } from './project.ts';
import { bringBackOwn, bringBackProject, nameAndAbout, removedOwn, removedProjects } from './projectAdmin.ts';
import { areaOf, hasOf, MOST_BYTES, readFile, revOf, walk, wordsOf, wrongWith, type Read } from './projectParts.ts';
import { shownSince } from './samples.ts';
import { keepSource } from './quality/notes.ts';
import { keepMarksOf } from './important.ts';
import { Refusal } from './util.ts';

/** the only way from a path somebody sent to a file on the disk: one of the known files, inside the project's real folder, through no link */
function placeOf(project: Project, asked: unknown): { file: string; full: string } {
  const file = typeof asked === 'string' ? asked.normalize('NFC') : '', parts = file.split('/');
  if (!areaOf(file) || [...file].length > 120 || parts.some((p) => p.startsWith('.') || Buffer.byteLength(p) > 200)) throw new Refusal('ชื่อนี้ใช้ไม่ได้ ใช้ชื่อที่สั้นกว่านี้ และไม่ขึ้นต้นด้วยจุดหรือมีเครื่องหมาย /');
  let at = project.dir;
  for (const part of parts) {
    at = path.join(at, part);
    if (isLink(at)) throw new Refusal('ตรงนี้เป็นลิงก์ไปที่อื่น แอปไม่เขียนผ่านลิงก์', 409);
  }
  const stat = fs.lstatSync(at, { throwIfNoEntry: false });
  if (stat && !stat.isFile()) throw new Refusal('ที่ตรงนี้เป็นโฟลเดอร์ ไม่ใช่ไฟล์ ย้ายโฟลเดอร์นั้นออกก่อน', 409);
  return { file, full: at };
}

/** the projects of the second place are only read, until they are moved to the Projects folder; one that was put away, until it is brought back */
function mustBeHome({ db }: Pick<AppContext, 'db'>, project: Project): void {
  notArchived(db, project.id);
  if (!project.home) throw new Refusal('โปรเจกต์นี้อยู่นอกโฟลเดอร์โปรเจกต์ของแอป ตอนนี้อ่านได้อย่างเดียว ย้ายโฟลเดอร์เข้ามาก่อนจึงจะแก้ที่นี่ได้', 409);
}

// ---------- reading ----------

/** what a person who only uses the project's work is sent: its name, its apps, what is in use and what a sample shows; of a sample its made-up pieces too, for the example an employee walks through stands on them.
 *  Never a note or a draft, nor how an agent or a skill is told to work */
const FOR_USERS = /^(?:project\.json$|things\/(?:app|release)\/|demo\/)/;
const withoutHow = (value: unknown): unknown => { const t = value as { spec?: Record<string, unknown> }, { instructions: _, steps: __, ...spec } = t.spec ?? {}; return { ...t, spec }; };

/** everything people wrote in this project, and beside it what is wrong or unknown, so a page can name the file */
export function openFiles(context: Context, user: User) {
  const { project } = context;
  return filesOf(context, project, user.role !== 'user', project.home && !archivedOf(context.db, project.id) && actionsIn(context, user, project.id, user.role).includes('workflow.edit'));
}
/** all: one who builds or looks after it; else what FOR_USERS says. how: whether the made-up pieces of a sample come with how they are told to work: for those who build, whose library shows it */
function filesOf(context: AppContext, project: Project, all: boolean, writes: boolean, how = all) {
  const found = walk(project), sample = !all && Boolean((readFile(project, 'project.json')?.value as { sample?: unknown } | null)?.sample);
  const files: Record<string, { rev: string; value: unknown }> = {}, broken: { path: string; reason: string; rev?: string }[] = found.links.map((file) => ({ path: file, reason: 'เป็นลิงก์ไปที่อื่น แอปไม่อ่านผ่านลิงก์' }));
  for (const file of found.files) {
    if (!all && !FOR_USERS.test(file) && !(sample && file.startsWith('things/'))) continue;
    const read = readFile(project, file);
    if (!read) continue; // taken away just now
    if (read.reason) broken.push({ path: file, reason: read.reason, rev: read.rev });
    else files[file] = { rev: read.rev, value: how ? read.value : file === 'demo/planned.json' ? { ...read.value as object, things: ((read.value as { things?: unknown[] }).things ?? []).map(withoutHow) } : FOR_USERS.test(file) ? read.value : withoutHow(read.value) };
  }
  if (project.home) for (const { file, bytes } of shownSince(context.config.projectsDir, project.id, (f) => found.files.includes(f))) files[file] = { rev: revOf(bytes), value: JSON.parse(bytes.toString('utf8')) };
  // the versions that lie in Deleted, for those who write: their numbers and names are not given again
  const gone = away(context.config).filter((a) => a.project === project.id && a.file?.startsWith('things/')).map((a) => a.file);
  return { formatVersion: FORMAT, has: hasOf(project), writes, files, broken: all ? broken : [], unknown: all ? found.unknown : [], gone: all ? gone : [] };
}

// ---------- writing ----------

const CASES = 'draft/cases.json'; // the important ones among them have a record of their own (important.ts)

const conflict = (why: string, now: Read | null, more: object = {}) => new Refusal(why, 409, { current: now && { rev: now.rev, value: now.value, ...(now.reason ? { reason: now.reason } : {}) }, ...more });

/** the lowest number the next version of a thing may have. One in Deleted keeps its number: "@3" never means two things. A number may be left out: the walk through an example keeps some for itself */
function nextVersion(context: AppContext, project: Project, file: string): number {
  const folder = path.posix.dirname(file), numbers = (names: string[]) => names.map((n) => Number(/^v(\d+)\.json$/.exec(n)?.[1] ?? 0));
  const here = fs.existsSync(path.join(project.dir, folder)) ? fs.readdirSync(path.join(project.dir, folder)) : [];
  const gone = away(context.config).filter((a) => a.project === project.id && a.file && path.posix.dirname(a.file) === folder).map((a) => path.posix.basename(a.file as string));
  return Math.max(0, ...numbers([...here, ...gone])) + 1;
}

/** once: fails when the file is there, whoever put it there and whenever */
function writeWhole(full: string, bytes: Buffer, once: boolean): void {
  const half = `${full}.tmp-${process.pid}-${crypto.randomBytes(4).toString('hex')}`;
  try {
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(half, bytes, { flag: 'wx' });
    if (once) fs.linkSync(half, full); else fs.renameSync(half, full);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'EEXIST') throw error;
    console.error('เขียนไฟล์ของโปรเจกต์ไม่ได้:', error);
    throw new Refusal('บันทึกไม่ได้ (อาจไม่มีสิทธิ์เขียนในโฟลเดอร์ หรือดิสก์เต็ม) ยังไม่มีอะไรเปลี่ยน แจ้งผู้ดูแลเครื่องแล้วลองใหม่', 409);
  } finally { fs.rmSync(half, { force: true }); }
}

/** base: the rev the page has, null for a file that is not there yet. Answers what is on the disk now */
export function saveFile(context: Context, user: User, body: { path?: unknown; value?: unknown; base?: unknown }, reason = '') {
  const { project } = context;
  mustBeHome(context, project);
  const { file, full } = placeOf(project, body.path), area = areaOf(file)!;
  if (area.writes === 'never') throw new Refusal('ข้อมูลตัวอย่างที่มากับโปรเจกต์แก้ที่นี่ไม่ได้');
  if (body.base !== null && typeof body.base !== 'string') throw new Refusal('คำขอไม่ได้บอกว่าแก้จากไฟล์ตอนไหน (base)');
  const now = readFile(project, file);
  if (now?.reason === NEWER) throw conflict(NEWER, now);
  if (area.writes === 'once') {
    if (now) throw conflict('บันทึกไว้แล้ว ของที่บันทึกแล้วแก้ทับไม่ได้ ทำเป็นรุ่นใหม่แทน', now, file.startsWith('things/') ? { next: nextVersion(context, project, file) } : {});
    if (body.base !== null) throw conflict('ไฟล์นี้ถูกเอาออกไปแล้ว', null);
    const next = file.startsWith('things/') ? nextVersion(context, project, file) : null;
    if (next !== null && Number(/v(\d+)\.json$/.exec(file)?.[1]) < next) throw conflict(`รุ่นถัดไปต้องเป็นรุ่น ${next} ขึ้นไป`, null, { next });
  } else if ((now?.rev ?? null) !== body.base) {
    throw conflict(now ? 'มีคนแก้หลังจากที่คุณเปิดหน้านี้ ยังไม่ได้บันทึกของคุณทับ ดูของที่อยู่ตอนนี้ก่อน' : 'ไฟล์นี้ถูกเอาออกไปหลังจากที่คุณเปิดหน้านี้ ยังไม่ได้บันทึก', now);
  }
  let value = body.value;
  // of project.json only the two that are the page's to change; the rest of the file stays as it was
  if (file === 'project.json') value = { ...JSON.parse(fs.readFileSync(full, 'utf8').replace(/^\uFEFF/, '')) as object, ...nameAndAbout((value ?? {}) as object, !project.hasWorkflow) };
  else if (!area.note && value && typeof value === 'object' && !Array.isArray(value)) value = { formatVersion: FORMAT, ...value };
  const why = wrongWith(file, value);
  if (why) throw new Refusal(why);
  mustHold(project, file, now?.value, value);
  const bytes = Buffer.from(area.note ? value as string : `${JSON.stringify(value, null, 2)}\n`);
  if (bytes.length > MOST_BYTES) throw new Refusal(`ยาวเกินไป เก็บได้ไม่เกิน ${MOST_BYTES / 1024} KB ต่อหนึ่งชิ้น`, 413);
  try { writeWhole(full, bytes, area.writes === 'once'); } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'EEXIST') throw conflict('บันทึกไว้แล้ว ของที่บันทึกแล้วแก้ทับไม่ได้ ทำเป็นรุ่นใหม่แทน', readFile(project, file));
    throw error;
  }
  if (area.note) keepSource(project, file, typeof now?.value === 'string' ? now.value : null, value as string, user.displayName, reason); // every version of a note stays (quality/notes.ts)
  const name = file === 'project.json' ? (value as { name: string }).name : project.name;
  inTransaction(context.db, () => {
    if (file === 'project.json') context.db.prepare('UPDATE projects SET name = ? WHERE id = ?').run(name, project.id);
    record(context.db, user, 'file.write', `${project.id}/${file}`, { project: name, path: file, rev: revOf(bytes), what: wordsOf(file, value) });
  });
  if (file === CASES) keepMarksOf(context, user);
  const kept = readFile(project, file);
  return { path: file, rev: kept?.rev ?? null, value: kept?.value ?? null, has: hasOf(project) };
}

// ---------- several files as one save ----------
// The files of a draft are read one by one, so a save of two of them that is cut off half way would leave a step without its drawing. What stood there is written down first, in a file the app
// never shows; it goes when the save is whole. Found again later, it says that the app was stopped in between: unless the save has its row, every file is put back as it was.
const HALF = 'draft/.saving.json';
/** value: laid over what the file holds of its own · raw: the very bytes, for Undo of a whole proposal; null: the file goes, as it was not there before */
export type Together = ({ path: string; value: unknown } | { path: string; raw: string | null })[];
/** all of it or nothing: checked first, then written, then `kept` writes the row of the save under its mark, in the one transaction with the log. base: what each file was when it was looked at */
export function saveTogether(context: Context, user: User, mark: string, files: Together, base: Record<string, string | null>, kept: () => void): void {
  const { project } = context; mustBeHome(context, project);
  const all = files.map((f) => {
    const file = f.path, raw = 'raw' in f ? f.raw : undefined, { full } = placeOf(project, file), area = areaOf(file)!, now = readFile(project, file);
    if (area.writes !== 'again' || area.note) throw new Refusal('This is not saved here.');
    if (now?.reason) throw conflict(now.reason, now);
    if ((now?.rev ?? null) !== (base[file] ?? null)) throw new Refusal('A file of this project changed in this very moment, so nothing was saved. Try again.', 409, { code: 'draft_stale', stale: true });
    if (raw === null && file === 'project.json') throw new Refusal('This is not saved here.');
    const whole = raw === null ? null : raw !== undefined ? JSON.parse(raw) as object : file === 'project.json' ? { ...JSON.parse(fs.readFileSync(full, 'utf8').replace(/^\uFEFF/, '')) as object, ...(f as { value: object }).value } : { formatVersion: FORMAT, ...(f as { value: object }).value }, why = whole && wrongWith(file, whole);
    if (why) throw new Refusal(why);
    const bytes = Buffer.from(raw ?? (whole ? `${JSON.stringify(whole, null, 2)}\n` : ''));
    if (bytes.length > MOST_BYTES) throw new Refusal(`This is more than the ${MOST_BYTES / 1024} KB one part of a project may be. Nothing was saved.`, 413, { code: 'too_long' });
    return { file, full, bytes, gone: raw === null, value: whole ?? now?.value, was: fs.existsSync(full) ? fs.readFileSync(full, 'utf8') : null };
  });
  const half = path.join(project.dir, HALF);
  writeWhole(half, Buffer.from(JSON.stringify({ mark, files: all.map(({ file, was }) => ({ file, was })) })), false);
  try {
    for (const f of all) if (f.gone) fs.rmSync(f.full, { force: true }); else writeWhole(f.full, f.bytes, false);
    inTransaction(context.db, () => {
      for (const f of all) {
        const name = f.file === 'project.json' ? (f.value as { name: string }).name : project.name;
        if (f.file === 'project.json') context.db.prepare('UPDATE projects SET name = ? WHERE id = ?').run(name, project.id);
        if (!f.gone || f.was !== null) record(context.db, user, f.gone ? 'file.remove' : 'file.write', `${project.id}/${f.file}`, { project: name, path: f.file, rev: revOf(f.gone ? Buffer.from(f.was!) : f.bytes), what: wordsOf(f.file, f.value) });
      }
      kept();
    });
  } catch (error) { putBack(project, all); fs.rmSync(half, { force: true }); throw error; }
  fs.rmSync(half, { force: true });
  if (all.some((f) => f.file === CASES)) keepMarksOf(context, user);
}
function putBack(project: Project, files: { file: string; was: string | null }[]): void {
  for (const { file, was } of files) { const { full } = placeOf(project, file); if (was === null) fs.rmSync(full, { force: true }); else if (!fs.existsSync(full) || fs.readFileSync(full, 'utf8') !== was) writeWhole(full, Buffer.from(was), false); }
}
/** a save that the app was stopped in the middle of: whole when its row is there, else as if it had never been pressed */
export function mendHalf(context: Pick<Context, 'db' | 'project'>): void {
  const half = path.join(context.project.dir, HALF); if (!context.project.home || !fs.existsSync(half) || isLink(half)) return;
  let kept: { mark: string; files: { file: string; was: string | null }[] } | null = null;
  try { kept = JSON.parse(fs.readFileSync(half, 'utf8')); } catch { /* written half itself: then no file of the draft was touched yet */ }
  if (kept && !context.db.prepare('SELECT 1 FROM studio_edits WHERE mark = ? UNION ALL SELECT 1 FROM studio_talks WHERE mark = ?').get(kept.mark, kept.mark)) putBack(context.project, kept.files);
  fs.rmSync(half, { force: true });
}

/** moves one file to Deleted; a broken one too, so that it can be put out of the way */
/** the same save from the address any page may call: what is drawn on the canvas is saved at its own address, where it is checked against the draft */
export function saveSent(context: Context, user: User, body: { path?: unknown; value?: unknown; base?: unknown }) { notCanvas(body.path); return saveFile(context, user, body); }
function notCanvas(path: unknown): void { if (path === CANVAS_FILE) throw new Refusal('The canvas is saved with the draft it was drawn on, not as a file.', 400, { code: 'canvas_invalid' }); }
export function removeFile(context: Context, user: User, body: { path?: unknown; base?: unknown }) {
  notCanvas(body.path);
  const { project } = context;
  mustBeHome(context, project);
  const { file } = placeOf(project, body.path);
  if (file === 'project.json' || areaOf(file)!.writes === 'never') throw new Refusal('ชิ้นนี้เอาออกไม่ได้');
  const now = readFile(project, file);
  if (!now) throw conflict('ไม่มีชิ้นนี้แล้ว', null);
  if (now.rev !== body.base) throw conflict('มีคนแก้หลังจากที่คุณเปิดหน้านี้ จึงยังไม่เอาออก ดูของที่อยู่ตอนนี้ก่อน', now);
  const what = wordsOf(file, now.value), entry = putAway(context.config, project, file, user.username, project.company);
  record(context.db, user, 'file.remove', `${project.id}/${file}`, { project: project.name, path: file, rev: now.rev, what, entry });
  if (file === CASES) keepMarksOf(context, user);
  return { ok: true, entry, has: hasOf(project) };
}

// ---------- what was put away ----------

/** the parts this person may bring back: of the projects they build, open and in the Projects folder */
function partsFor(context: AppContext, user: User): (Away & { file: string; of: Project })[] {
  const mine = visibleProjects(context.db, user, context.projects()).filter((p) => p.home && !isPaused(context.db, p.id) && actionsIn(context, user, p.id, p.role).includes('workflow.edit'));
  return away(context.config).flatMap((a) => { const of = mine.find((p) => p.id === a.project); return a.file && of ? [{ ...a, file: a.file, of }] : []; });
}
const wordsAway = (a: Away & { file: string }): string => { let value: unknown = null; try { value = JSON.parse(fs.readFileSync(path.join(a.dir, a.file), 'utf8')); } catch { /* a note, or broken: its path says enough */ } return wordsOf(a.file, value); };

export function deletedList(context: AppContext, user: User) {
  const nameOf = (username: string) => (context.db.prepare('SELECT display_name AS name FROM users WHERE username = ?').get(username) as { name: string } | undefined)?.name ?? null;
  return { entries: user.role === 'admin'
    ? removedProjects(context).map(({ entry, project, name, by, at }) => ({ entry, project, name, path: null, by: nameOf(by), at }))
    : [...removedOwn(context, user).map(({ entry, project, name, by, at }) => ({ entry, project, name, path: null, by: nameOf(by), at })),
      ...partsFor(context, user).map((a) => ({ entry: a.entry, project: a.project, projectName: a.of.name, name: wordsAway(a), path: a.file, by: nameOf(a.by), at: a.at }))] };
}

export function restore(context: AppContext, user: User, entry: unknown) {
  if (user.role === 'admin') return bringBackProject(context, user, entry);
  const whole = bringBackOwn(context, user, entry);
  if (whole) return whole;
  const one = partsFor(context, user).find((a) => a.entry === entry);
  if (!one) throw new Refusal('ไม่พบสิ่งที่เอาออกไว้ชิ้นนี้', 404);
  const { file, full } = placeOf(one.of, one.file), what = wordsAway(one);
  bringPart(one, full);
  record(context.db, user, 'file.restore', `${one.project}/${file}`, { project: one.of.name, path: file, rev: readFile(one.of, file)?.rev ?? null, what });
  if (file === CASES) keepMarksOf({ ...context, project: one.of }, user);
  return { ok: true, project: one.project, path: file };
}
