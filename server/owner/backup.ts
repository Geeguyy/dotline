// สำรอง · ซ้อมกู้ · กู้คืน. A copy is a folder <data>/backups/<id>: the database as it was at one moment (VACUUM INTO), every file of the data folder, the Projects folder and what was put away beside it, and list.json with the
// hash of each file and the count of every table. A rehearsal opens a copy again in a folder of its own, by the code of this app, and compares every hash and every count. Restoring is open only for a copy whose rehearsal
// passed, asks for the name of the copy, and makes a copy of now first. Nothing outside the app's own folders is read or written: a link is not followed, and the second place of private projects is left alone.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { backup as intoOpen, DatabaseSync } from 'node:sqlite';
import { appVersion } from '../appFacts.ts';
import { record } from '../audit.ts';
import type { User } from '../auth.ts';
import { DB_NAMES, type Config } from '../config.ts';
import type { AppContext } from '../context.ts';
import { dbFileIn, inTransaction, openDb, type Db } from '../db.ts';
import { companyFiles, notDeleted } from '../companies.ts';
import { deletedDir } from '../deleted.ts';
import { shaOfFile } from '../local/allow.ts';
import { freeBytes } from '../local/run.ts';
import { scanProjects } from '../project.ts';
import { recoverInterrupted } from '../queue.ts';
import { nowIso, Refusal } from '../util.ts';
import { knowLab } from './lab.ts';
import { labProjects } from './labAi.ts';

const ID = /^B-[2-9A-Z]{5}$/, LETTERS = '23456789ABCDEFGHJKMNPQRSTUVWXYZ', FORMAT = 1;
const homeOf = (config: Config): string => path.join(config.dataDir, 'backups'), dirOf = (config: Config, id: string): string => { if (!ID.test(id)) throw new Refusal('ไม่พบสำเนานี้', 404); return path.join(homeOf(config), id); };
const halfRestore = (config: Config): string => path.join(config.dataDir, 'restoring.json');
// of the data folder: the database goes its own way; the log and the count of real calls tell what happened and never go back; claude-home is the sign-in of a program, not data; what was kept of a company that was deleted (companyDelete.ts) stays where it is, whatever is put back
const NOT_DATA = /^(?:dotline\.db.*|touchstone\.db.*|workshop\.db.*|backups|rehearsal-.*|\.half-.*|\.old-.*|restoring\.json|deleting-.*|logs|exports|deleted-companies|real-calls\.json|\.DS_Store)$/, NEVER = (rel: string): boolean => /^local\/claude-home(?:\/|$)|(?:^|\/)\.DS_Store$/.test(rel);
type Part = { name: 'data' | 'projects' | 'deleted'; root: string; mine: (child: string) => boolean };
function partsOf(config: Config): Part[] {
  const data = path.resolve(config.dataDir), projects = path.resolve(config.projectsDir), deleted = path.resolve(deletedDir(config)), other = [projects, deleted];
  return [{ name: 'data', root: data, mine: (c) => !NOT_DATA.test(c) && !other.includes(path.join(data, c)) }, { name: 'projects', root: projects, mine: (c) => !/^\.(?:half|old|gone)-/.test(c) && c !== '.DS_Store' }, { name: 'deleted', root: deleted, mine: (c) => !/^\.(?:half|old)-/.test(c) && c !== '.DS_Store' }];
}
type File = [file: string, bytes: number, sha: string]; // file: <part>/<path in it>
type List = { format: number; id: string; at: string; app: string; tables: Record<string, number>; files: File[] };

let busy: { what: 'backup' | 'rehearse' | 'restore' | 'delete'; id: string; since: string } | null = null;
/** while data is put back nobody else is answered (app.ts), and the clock and the notices rest */
export const isRestoring = (): boolean => busy?.what === 'restore';
/** is one of these going on */
export const isAlone = (): boolean => busy !== null;
/** one of these at a time; a company is deleted (companyDelete.ts) while no copy is made */
export async function alone<T>(what: NonNullable<typeof busy>['what'], id: string, work: () => Promise<T>): Promise<T> {
  if (busy) throw new Refusal(busy.what === 'delete' ? 'กำลังลบบริษัทอยู่ รอให้เสร็จก่อน' : 'กำลังสำรองหรือซ้อมกู้อยู่ รอให้เสร็จก่อน', 409);
  busy = { what, id, since: nowIso() };
  try { return await work(); } finally { busy = null; }
}
const tablesOf = (db: Db | DatabaseSync): string[] => (db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all() as { name: string }[]).map((t) => t.name);
const countAll = (db: Db | DatabaseSync, tables = tablesOf(db)): Record<string, number> => Object.fromEntries(tables.map((t) => [t, (db.prepare(`SELECT COUNT(*) AS n FROM "${t}"`).get() as { n: number }).n]));

/** the plain files under root, as paths with /; no link is followed */
function* filesUnder(root: string, mine: (child: string) => boolean): Generator<string> {
  const walk = function* (rel: string): Generator<string> {
    let list: fs.Dirent[]; try { list = fs.readdirSync(path.join(root, rel), { withFileTypes: true }); } catch { return; } // taken away meanwhile
    for (const d of list) { const at = rel ? `${rel}/${d.name}` : d.name; if ((!rel && !mine(d.name)) || NEVER(at)) continue; if (d.isDirectory()) yield* walk(at); else if (d.isFile()) yield at; }
  };
  yield* walk('');
}
/** shares its room with the first where the disk can (APFS) */
async function copyOne(from: string, to: string): Promise<boolean> {
  await fs.promises.mkdir(path.dirname(to), { recursive: true, mode: 0o700 });
  try { await fs.promises.copyFile(from, to, fs.constants.COPYFILE_FICLONE); return true; } catch (error) { if ((error as NodeJS.ErrnoException).code === 'ENOENT') return false; throw error; }
}
const word = (error: unknown): string => (error as NodeJS.ErrnoException)?.code ?? (error instanceof Refusal ? 'refused' : error instanceof Differs ? error.what : 'error');
class Differs extends Error { what: string; constructor(what: string) { super(what); this.what = what; } }

async function make(context: AppContext, owner: number, kind: 'pressed' | 'before-restore', id: string): Promise<void> {
  const { config, db } = context, dir = dirOf(config, id), began = Date.now(), at = nowIso(), keep = db.prepare('INSERT INTO backups (id, at, kind, app, result, why, files, bytes, rows_kept, ms, by_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)');
  try {
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    const file = path.join(dir, DB_NAMES[0]); db.exec(`VACUUM INTO '${file.replaceAll("'", "''")}'`); fs.chmodSync(file, 0o600);
    const files: File[] = [];
    for (const part of partsOf(config)) if (fs.existsSync(part.root)) for (const rel of filesUnder(part.root, part.mine)) {
      if (freeBytes(config) < 500 * 1024 ** 2) throw new Differs('disk-full');
      const to = path.join(dir, part.name, rel); if (await copyOne(path.join(part.root, rel), to)) files.push([`${part.name}/${rel}`, fs.statSync(to).size, await shaOfFile(to, true)]); // of the copy: a file that changes meanwhile is still told right
    }
    const copy = new DatabaseSync(file, { readOnly: true }), tables = countAll(copy); copy.close();
    files.push([DB_NAMES[0], fs.statSync(file).size, await shaOfFile(file, true)]);
    const list: List = { format: FORMAT, id, at, app: appVersion(), tables, files }; fs.writeFileSync(path.join(dir, 'list.json'), JSON.stringify(list), { mode: 0o600 });
    keep.run(id, at, kind, appVersion(), 'whole', null, files.length, files.reduce((n, f) => n + f[1], 0), Object.values(tables).reduce((n, x) => n + x, 0), Date.now() - began, owner);
  } catch (error) {
    fs.rmSync(dir, { recursive: true, force: true }); // half a copy is none
    keep.run(id, at, kind, appVersion(), 'failed', word(error), 0, 0, 0, Date.now() - began, owner);
    console.error('สำรองข้อมูลไม่สำเร็จ:', error);
    throw new Refusal(word(error) === 'disk-full' ? 'ที่ว่างในเครื่องไม่พอสำหรับสำเนา ไม่มีสำเนาใหม่ ของเดิมอยู่ครบ' : 'สำรองไม่สำเร็จ ไม่มีสำเนาใหม่ ข้อมูลเดิมอยู่ครบ', 409);
  }
}
function newId(config: Config): string { for (;;) { const id = `B-${[...crypto.randomBytes(5)].map((b) => LETTERS[b % LETTERS.length]).join('')}`; if (!fs.existsSync(path.join(homeOf(config), id))) return id; } }
export async function makeBackup(context: AppContext, owner: User): Promise<void> {
  const id = newId(context.config); await alone('backup', id, () => make(context, owner.id, 'pressed', id)); record(context.db, owner, 'backup.make', id, { words: id });
}

type Row = { id: string; at: string; kind: string; app: string; result: 'whole' | 'failed'; why: string | null; files: number; bytes: number; rows: number; ms: number; rehearsedAt: string | null; ok: number | null; rehearsedMs: number | null; rehearsedWhy: string | null };
export function backupsPage({ db, config }: AppContext) {
  const rows = db.prepare('SELECT id, at, kind, app, result, why, files, bytes, rows_kept AS rows, ms, rehearsed_at AS rehearsedAt, rehearsed_ok AS ok, rehearsed_ms AS rehearsedMs, rehearsed_why AS rehearsedWhy FROM backups ORDER BY at DESC LIMIT 50').all() as Row[], half = (() => { try { return JSON.parse(fs.readFileSync(halfRestore(config), 'utf8')) as { safe: string }; } catch { return null; } })();
  const backups = rows.map(({ ok, ...r }) => ({ ...r, there: r.result === 'whole' && fs.existsSync(path.join(homeOf(config), r.id, 'list.json')), rehearsedOk: ok === null ? null : ok === 1 }));
  return { at: nowIso(), busy, backups, last: backups.find((b) => b.there)?.at ?? null, rehearsed: backups.filter((b) => b.rehearsedOk).map((b) => b.rehearsedAt!).sort().at(-1) ?? null, privatePlace: config.privateProjectsDir !== null, half: busy?.what === 'restore' ? null : half?.safe ?? null };
}
function wholeOf(context: AppContext, id: string): { dir: string; list: List } {
  const dir = dirOf(context.config, id), row = context.db.prepare("SELECT 1 FROM backups WHERE id = ? AND result = 'whole'").get(id); let list: List;
  try { list = JSON.parse(fs.readFileSync(path.join(dir, 'list.json'), 'utf8')) as List; } catch { throw new Refusal('ไม่พบไฟล์ของสำเนานี้แล้ว', 404); }
  if (!row || list.id !== id) throw new Refusal('ไม่พบสำเนานี้', 404);
  if (list.format !== FORMAT) throw new Refusal('สำเนานี้ทำจากแอปรุ่นใหม่กว่า', 409);
  return { dir, list };
}
/** lays the files of a copy into a folder and looks at each by its hash; a name that would leave the folder stops it */
async function layOut(dir: string, list: List, to: (file: string) => string): Promise<void> {
  for (const [file, bytes, sha] of list.files) {
    if (file.split('/').some((x) => x === '..' || x === '') || path.isAbsolute(file)) throw new Differs('list');
    const at = to(file); if (!(await copyOne(path.join(dir, file), at))) throw new Differs('file-missing');
    if (fs.statSync(at).size !== bytes || await shaOfFile(at, true) !== sha) throw new Differs('file-changed');
  }
}

/** the copy opened again by this app's own code, in a folder of its own that goes away after: nothing of it runs, no job and no clock */
async function tryOut(context: AppContext, id: string): Promise<void> {
  const { config } = context, { dir, list } = wholeOf(context, id), room = path.join(config.dataDir, `rehearsal-${id}`);
  fs.rmSync(room, { recursive: true, force: true }); fs.mkdirSync(room, { recursive: true, mode: 0o700 });
  try {
    await layOut(dir, list, (file) => path.join(room, file));
    const db = openDb(dbFileIn(room), []); // an older one is brought up to today, as at a start
    try {
      if ((db.prepare('PRAGMA integrity_check').get() as { integrity_check: string }).integrity_check !== 'ok' || db.prepare('PRAGMA foreign_key_check').get()) throw new Differs('database');
      const now = countAll(db, Object.keys(list.tables)), wrote = ['schema_version', 'app_ai', 'company_settings']; // what opening an older one adds to
      for (const [table, n] of Object.entries(list.tables)) if (wrote.includes(table) ? now[table] < n : now[table] !== n) throw new Differs(`rows-${table}`);
      const places = [path.join(room, 'projects'), labProjects({ dataDir: path.join(room, 'data') })], folders = (list.files.map(([f]) => /^(?:projects|data\/lab\/Projects)\/([^/]+)\/project\.json$/.exec(f)?.[1]).filter(Boolean)).length, seen = scanProjects(places, places);
      if (seen.projects.length + seen.leftOut.length < folders) throw new Differs('projects');
    } finally { db.close(); }
  } finally { fs.rmSync(room, { recursive: true, force: true }); }
}
export async function rehearse(context: AppContext, owner: User, id: string): Promise<void> {
  wholeOf(context, id); const began = Date.now(), { db } = context, keep = (ok: 0 | 1, why: string | null) => db.prepare('UPDATE backups SET rehearsed_at = ?, rehearsed_ok = ?, rehearsed_ms = ?, rehearsed_why = ? WHERE id = ?').run(nowIso(), ok, Date.now() - began, why, id);
  await alone('rehearse', id, async () => { try { await tryOut(context, id); keep(1, null); } catch (error) { keep(0, word(error)); console.error('ซ้อมกู้ไม่ผ่าน:', error); } });
  const { ok, why } = db.prepare('SELECT rehearsed_ok AS ok, rehearsed_why AS why FROM backups WHERE id = ?').get(id) as { ok: number; why: string | null };
  record(db, owner, 'backup.rehearse', id, { words: `${id} ${ok ? 'ผ่าน' : `ไม่ผ่าน (${why})`}` });
}

/** what stands in root now goes aside, what was laid ready comes in; any error puts everything back. Only renames: it is over in a moment */
function swap(root: string, half: string, old: string, mine: (child: string) => boolean): () => void {
  const out: string[] = [], came: string[] = [], back = () => { for (const c of came) fs.renameSync(path.join(root, c), path.join(half, c)); for (const c of out) fs.renameSync(path.join(old, c), path.join(root, c)); };
  fs.mkdirSync(root, { recursive: true, mode: 0o700 }); fs.mkdirSync(old, { recursive: true, mode: 0o700 });
  try {
    for (const c of fs.readdirSync(root).filter((x) => mine(x))) { fs.renameSync(path.join(root, c), path.join(old, c)); out.push(c); }
    for (const c of fs.existsSync(half) ? fs.readdirSync(half) : []) { fs.renameSync(path.join(half, c), path.join(root, c)); came.push(c); }
  } catch (error) { back(); throw error; }
  return back;
}
/** asked: what the owner typed: the name of the copy. token: their session, which goes on in the data that was put back */
export async function restore(context: AppContext, owner: User, id: string, asked: unknown): Promise<{ safe: string }> {
  const { config, db } = context, { dir, list } = wholeOf(context, id), passed = (db.prepare('SELECT rehearsed_ok AS ok FROM backups WHERE id = ?').get(id) as { ok: number | null }).ok === 1;
  if (!passed) throw new Refusal('ซ้อมกู้สำเนานี้ให้ผ่านก่อน จึงกู้คืนได้', 409);
  if (String(asked ?? '').trim().toUpperCase() !== id) throw new Refusal(`พิมพ์ ${id} ให้ตรงก่อน`);
  const works = () => db.prepare("SELECT 1 FROM jobs WHERE state = 'running' AND NOT EXISTS (SELECT 1 FROM runs WHERE runs.job_id = jobs.id AND runs.state = 'running' AND runs.wait = 'client')").get();
  if (works()) throw new Refusal('มีงานกำลังทำอยู่ รอให้เสร็จก่อน แล้วกดอีกครั้ง', 409);
  return alone('restore', id, async () => {
    await context.queue.idle();
    const safe = newId(config); await make(context, owner.id, 'before-restore', safe);
    const parts = partsOf(config), half = `.half-${id}`, old = `.old-${id}`, clean = () => { for (const p of parts) for (const x of [half, old]) fs.rmSync(path.join(p.root, x), { recursive: true, force: true }); }, room = path.join(config.dataDir, `rehearsal-${id}`);
    clean(); fs.rmSync(room, { recursive: true, force: true }); const undo: (() => void)[] = [], kept = db.prepare('SELECT * FROM backups').all() as Record<string, any>[], acts = db.prepare('SELECT actor_id, action, target, detail, at FROM audit_log WHERE company_id IS NULL ORDER BY id').all() as Record<string, any>[], starts = db.prepare('SELECT at, version, code FROM app_starts ORDER BY id').all() as Record<string, any>[], mine = db.prepare('SELECT * FROM sessions WHERE user_id = ? AND expires_at > ?').all(owner.id, nowIso()) as Record<string, any>[];
    try {
      for (const p of parts) fs.mkdirSync(path.join(p.root, half), { recursive: true, mode: 0o700 });
      await layOut(dir, list, (file) => { const [name, ...rest] = file.split('/'), part = parts.find((p) => p.name === name); return part && rest.length ? path.join(part.root, half, ...rest) : path.join(room, file); });
      const ready = openDb(dbFileIn(room), []); ready.exec('PRAGMA wal_checkpoint(TRUNCATE)');
      fs.writeFileSync(halfRestore(config), JSON.stringify({ id, safe, at: nowIso() }), { mode: 0o600 }); // stands only while things change places: a stop in the middle is told at the next look
      for (const p of parts) undo.push(swap(p.root, path.join(p.root, half), path.join(p.root, old), p.mine));
      try { await intoOpen(ready, dbFileIn(config.dataDir)); } finally { ready.close(); }
    } catch (error) {
      for (const back of undo.reverse()) back();
      fs.rmSync(halfRestore(config), { force: true }); clean(); fs.rmSync(room, { recursive: true, force: true }); console.error('กู้คืนไม่สำเร็จ:', error);
      throw new Refusal('กู้คืนไม่สำเร็จ ข้อมูลตอนนี้ยังอยู่ครบเหมือนก่อนกด', 409);
    }
    const home = path.join(config.dataDir, old, 'local', 'claude-home'); // it is in no copy, so the one of now stays
    if (fs.existsSync(home)) { fs.mkdirSync(path.join(config.dataDir, 'local'), { recursive: true, mode: 0o700 }); fs.renameSync(home, path.join(config.dataDir, 'local', 'claude-home')); }
    // what is known of the copies, the log of the owner and the starts, and the session of who pressed, are of now and go on: what was done is not undone by putting data back. The test room asks no real AI until it is told to again: its count began anew
    inTransaction(db, () => {
      for (const b of kept) db.prepare(`INSERT OR REPLACE INTO backups (${Object.keys(b).join(', ')}) VALUES (${Object.keys(b).map(() => '?').join(', ')})`).run(...Object.values(b));
      if (db.prepare("SELECT 1 FROM users WHERE id = ? AND role = 'owner' AND active = 1").get(owner.id)) for (const s of mine) db.prepare(`INSERT OR REPLACE INTO sessions (token_hash, user_id, created_at, expires_at, trial) VALUES (?, ?, ?, ?, ?)`).run(s.token_hash, s.user_id, s.created_at, s.expires_at, s.trial);
      const has = db.prepare('SELECT 1 FROM audit_log WHERE company_id IS NULL AND action = ? AND target = ? AND at = ?'), who = db.prepare('SELECT 1 FROM users WHERE id = ?'); for (const a of acts) if (!has.get(a.action, a.target, a.at)) db.prepare('INSERT INTO audit_log (company_id, actor_id, action, target, detail, at) VALUES (NULL, ?, ?, ?, ?, ?)').run(who.get(a.actor_id) ? a.actor_id : null, a.action, a.target, a.detail, a.at);
      for (const s of starts) if (!db.prepare('SELECT 1 FROM app_starts WHERE at = ?').get(s.at)) db.prepare('INSERT INTO app_starts (at, version, code) VALUES (?, ?, ?)').run(s.at, s.version, s.code);
      db.prepare("DELETE FROM company_settings WHERE key = 'labAi'").run();
    });
    context.companies.splice(0, context.companies.length, ...notDeleted(db, companyFiles(config.privateProjectsDir, !config.setup))); // one that was deleted since the copy is there again, and the test room is told anew
    knowLab(context); context.projects(); recoverInterrupted(context); context.lane.recover(); // as at a start: what was under way when the copy was made goes on
    fs.rmSync(halfRestore(config), { force: true }); clean(); fs.rmSync(room, { recursive: true, force: true });
    return { safe };
  }).then((done) => { record(db, owner, 'backup.restore', id, { words: `${id} ก่อนกู้เก็บไว้เป็น ${done.safe}` }); context.queue.kick(); return done; });
}
