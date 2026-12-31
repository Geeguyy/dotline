// ลบบริษัท, for the owner of the app: what goes in numbers; the company as a file of its own first (companyFile.ts), read back and compared; then its rows in one go, its project folders moved aside, its other files away.
// Nothing outside the app's own folders is touched. The log stays, since nobody can change it, and so do the backups that were made before; the page says both. The test company is cleared elsewhere (lab.ts).
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { appVersion } from '../appFacts.ts';
import { record } from '../audit.ts';
import type { User } from '../auth.ts';
import type { Config } from '../config.ts';
import type { AppContext } from '../context.ts';
import { inTransaction, type Db } from '../db.ts';
import { nowIso, Refusal } from '../util.ts';
import { alone } from './backup.ts';
import { ENDS, makeFile, MOST, MOST_FILES, rowsOf, type InFile } from './companyFile.ts';
import { dropFiles, idsOf, ROWS_OF, type Ids } from './lab.ts';

export const exportsDir = (config: Pick<Config, 'dataDir'>): string => path.join(config.dataDir, 'exports');
/** not "deleted": beside the Projects folder there is one called Deleted (deleted.ts), and where both are in the data folder a Mac takes the two for one */
export const goneDir = (config: Pick<Config, 'dataDir'>): string => path.join(config.dataDir, 'deleted-companies');

const openOne = (db: Db, id: string): { name: string; status: string } => {
  const one = db.prepare('SELECT name, status FROM companies WHERE id = ? AND lab = 0 AND deleted_at IS NULL').get(id) as { name: string; status: string } | undefined;
  if (!one) throw new Refusal('ไม่พบบริษัทนี้', 404);
  return one;
};
type Folder = { id: string; dir: string; mine: boolean; link: boolean }; // mine: in the app's own Projects folder, so it is moved. One of another place of this machine is only let go
/** where the projects of a company lie now. One that is gone from the disk has no folder */
function foldersOf({ config, projects }: AppContext, ids: string[]): Folder[] {
  const known = new Map(projects().map((p) => [p.id, p.dir]));
  return ids.flatMap((id): Folder[] => {
    const own = path.join(config.projectsDir, id), dir = known.get(id) ?? own, at = path.basename(id) === id ? fs.lstatSync(dir, { throwIfNoEntry: false }) : undefined;
    return at ? [{ id, dir, mine: path.resolve(dir) === path.resolve(own), link: at.isSymbolicLink() }] : [];
  });
}
/** the plain files under a folder; no link is followed */
function filesUnder(dir: string, name: string): InFile[] {
  const at = fs.lstatSync(dir, { throwIfNoEntry: false }); if (!at) return [];
  if (at.isFile()) return [{ name, from: dir, bytes: at.size, changed: at.mtimeMs }];
  return !at.isDirectory() ? [] : fs.readdirSync(dir).sort().flatMap((f) => (f === '.DS_Store' ? [] : filesUnder(path.join(dir, f), `${name}/${f}`)));
}
const plain = (id: string): boolean => /^[\w-]+$/.test(id);
function filesOf(context: AppContext, ids: Ids, folders: Folder[]): InFile[] {
  const { dataDir } = context.config, of = (dir: string, list: string[]) => list.filter(plain).flatMap((id) => filesUnder(path.join(dataDir, dir, id), `${dir}/${id}`));
  return [...folders.flatMap((f) => (f.link ? [] : filesUnder(f.dir, `projects/${f.id}`))), ...of('uploads', ids.uploads), ...of('outputs', ids.jobs), ...of('tries', ids.tries)];
}
const sum = (files: InFile[]): number => files.reduce((n, f) => n + f.bytes, 0);
const count = (db: Db, table: 'users' | 'projects', id: string): number => (db.prepare(`SELECT COUNT(*) AS n FROM ${table} WHERE company_id = ?`).get(id) as { n: number }).n;
/** what goes, in numbers, for the question before the press */
export function whatGoes(context: AppContext, id: string) {
  openOne(context.db, id); const ids = idsOf(context.db, id), files = filesOf(context, ids, foldersOf(context, ids.projects));
  return { people: count(context.db, 'users', id), projects: ids.projects.length, jobs: ids.jobs.length, files: files.length, bytes: sum(files) };
}
const works = (db: Db, id: string): boolean => db.prepare(`SELECT 1 FROM jobs JOIN projects ON projects.id = jobs.project WHERE projects.company_id = ?1 AND jobs.state = 'running' AND NOT EXISTS (SELECT 1 FROM runs WHERE runs.job_id = jobs.id AND runs.state = 'running' AND runs.wait = 'client')
  UNION ALL SELECT 1 FROM compare_runs JOIN projects ON projects.id = compare_runs.project WHERE projects.company_id = ?1 AND compare_runs.state = 'running'`).get(id) !== undefined;
const plainName = (name: string): string => name.replace(/[/\\:*?"<>|\x00-\x1f]/g, '-').replace(/^\.+/, '').slice(0, 60).trim() || 'company';

/** body.name: the name of the company, typed · body.keep false: no file is made. Everything that can refuse comes before the first row goes */
export async function deleteCompany(context: AppContext, owner: User, id: string, body: { name?: unknown; keep?: unknown }) {
  const { db, config } = context, { name, status } = openOne(db, id), keep = body.keep !== false;
  if (String(body.name ?? '').replace(/\s+/g, ' ').trim() !== name) throw new Refusal(`พิมพ์ชื่อ ${name} ให้ตรงก่อน`);
  return alone('delete', id, async () => {
    if (status === 'active') inTransaction(db, () => { db.prepare("UPDATE companies SET status = 'closed' WHERE id = ?").run(id); record(db, owner, 'company.rest', id, { name, why: 'ก่อนลบบริษัท' }); });
    if (works(db, id)) throw new Refusal('มีงานของบริษัทนี้กำลังทำอยู่ พักบริษัทไว้ให้แล้ว รอให้งานจบ แล้วกดลบอีกครั้ง', 409);
    try { return await go(context, owner, id, name, keep); } catch (error) {
      if (status === 'active' && !db.prepare('SELECT 1 FROM companies WHERE id = ? AND deleted_at IS NOT NULL').get(id)) { inTransaction(db, () => { db.prepare("UPDATE companies SET status = 'active' WHERE id = ?").run(id); record(db, owner, 'company.open', id, { name, why: 'ลบไม่สำเร็จ' }); }); context.queue.kick(); }
      if (error instanceof Refusal) throw error;
      console.error('ลบบริษัทไม่สำเร็จ:', error); throw new Refusal('ลบบริษัทไม่สำเร็จ ข้อมูลยังอยู่ครบเหมือนก่อนกด', 409);
    }
  });
}
async function go(context: AppContext, owner: User, id: string, name: string, keep: boolean) {
  const { db, config } = context, ids = idsOf(db, id), folders = foldersOf(context, ids.projects), files = filesOf(context, ids, folders), rows = rowsOf(db, id), goes = whatGoes(context, id), at = nowIso(), day = new Date(Date.now() + 7 * 3_600_000).toISOString().slice(0, 10);
  const moves = folders.filter((f) => f.mine), gone = goneDir(config); fs.mkdirSync(gone, { recursive: true, mode: 0o700 });
  if (moves.some((f) => fs.lstatSync(path.dirname(f.dir)).dev !== fs.statSync(gone).dev)) throw new Refusal('โฟลเดอร์ Projects อยู่คนละดิสก์กับข้อมูลของแอป จึงย้ายโฟลเดอร์โปรเจกต์ไม่ได้ ยังไม่ได้ลบอะไร', 409);
  let file: string | null = null;
  if (keep) {
    const texts = [...rows.values()].reduce((n, t) => n + Buffer.byteLength(t), 0), all = sum(files) + texts;
    if (all > MOST || files.length > MOST_FILES) throw new Refusal('ข้อมูลของบริษัทนี้ใหญ่เกินกว่าจะทำเป็นไฟล์เดียว (4 GB) ยังไม่ได้ลบอะไร', 409);
    const disk = fs.statfsSync(config.dataDir); if (disk.bavail * disk.bsize < all + config.leastFree) throw new Refusal('ที่ว่างในเครื่องไม่พอสำหรับไฟล์แยก ยังไม่ได้ลบอะไร', 409);
    file = await makeFile(exportsDir(config), `${plainName(name)}-${day}${ENDS}`, files, rows, { format: 1, company: name, at, app: appVersion(), leftOut: 'รหัสผ่าน การเข้าสู่ระบบ และรหัสสำหรับ AI ภายนอก', links: folders.filter((f) => f.link).map((f) => f.id) });
    // what is deleted is what stands in the file: anything that came meanwhile stops it here
    const same = (a: InFile[], b: InFile[]) => JSON.stringify(a) === JSON.stringify(b), now = rowsOf(db, id);
    if (!same(files, filesOf(context, idsOf(db, id), foldersOf(context, ids.projects))) || now.size !== rows.size || [...now].some(([t, text]) => rows.get(t) !== text)) { fs.rmSync(path.join(exportsDir(config), file), { force: true }); throw new Refusal('ข้อมูลของบริษัทเปลี่ยนระหว่างที่ทำไฟล์แยก ยังไม่ได้ลบอะไร ลองอีกครั้ง', 409); }
  }
  let to: string | null = null;
  if (moves.length) { to = `${day}-${plainName(name)}`; for (let n = 2; fs.existsSync(path.join(gone, to)); n += 1) to = `${day}-${plainName(name)}-${n}`; fs.mkdirSync(path.join(gone, to), { mode: 0o700 }); }
  // from here to the end nothing waits, so nobody else is answered in between
  try {
    inTransaction(db, () => {
      db.exec('PRAGMA defer_foreign_keys = ON');
      for (const [table, where] of Object.entries(ROWS_OF)) if (where) db.prepare(`DELETE FROM ${table} WHERE ${where}`).run({ c: id });
      // who stands in the log stays as a number without a name; the others go. The names they came in with are free again
      db.prepare('DELETE FROM users WHERE company_id = ? AND NOT EXISTS (SELECT 1 FROM audit_log WHERE actor_id = users.id)').run(id);
      db.prepare("UPDATE users SET active = 0, username = 'gone-' || id, display_name = 'คนของบริษัทที่ลบแล้ว', password_hash = 'gone', department = '', temp_until = NULL WHERE company_id = ?").run(id);
      db.prepare("UPDATE companies SET status = 'closed', front_title = NULL, front_welcome = NULL, deleted_at = ?, deleted_to = ?, export_file = ? WHERE id = ?").run(at, to, file, id);
      record(db, owner, 'company.delete', id, { name, words: `คน ${goes.people} โปรเจกต์ ${goes.projects} งาน ${goes.jobs} ไฟล์ ${goes.files} ${file ? 'เก็บเป็นไฟล์แยกไว้' : 'ไม่ได้เก็บไฟล์แยก'}` });
    });
  } catch (error) {
    if (to) fs.rmdirSync(path.join(gone, to)); if (file) fs.rmSync(path.join(exportsDir(config), file), { force: true });
    throw error;
  }
  const stuck: string[] = [];
  for (const f of moves) try { fs.renameSync(f.dir, path.join(gone, to!, f.id)); } catch (error) { stuck.push(f.id); console.error(`ย้ายโฟลเดอร์ ${f.id} ไม่ได้:`, error); }
  try { dropFiles(config, ids, id); } catch (error) { console.error('ไฟล์ของบริษัทที่ลบแล้วบางไฟล์ยังอยู่:', error); }
  const at2 = context.companies.findIndex((c) => c.id === id); if (at2 >= 0) context.companies.splice(at2, 1);
  return { ok: true, name, file, to, stuck: stuck.length };
}

/** the companies that were deleted: when, where their projects lie now, and the file, if it is still there */
export function goneCompanies({ db, config }: AppContext) {
  return (db.prepare('SELECT id, name, deleted_at AS at, deleted_to AS folder, export_file AS file FROM companies WHERE deleted_at IS NOT NULL ORDER BY deleted_at DESC').all() as { id: string; name: string; at: string; folder: string | null; file: string | null }[])
    .map(({ folder, file, ...c }) => ({ ...c, folder: folder && `deleted-companies/${folder}`, file: file && fs.existsSync(path.join(exportsDir(config), file)) ? { name: file, bytes: fs.statSync(path.join(exportsDir(config), file)).size } : null, kept: file !== null }));
}
/** GET /api/owner/exports/:company: the file as it is, for the owner of the app */
export function sendExport({ db, config }: AppContext, company: string, res: http.ServerResponse, headers: Record<string, string>): void {
  const { file } = (db.prepare('SELECT export_file AS file FROM companies WHERE id = ? AND deleted_at IS NOT NULL').get(company) as { file: string | null } | undefined) ?? { file: null }, at = file && path.join(exportsDir(config), path.basename(file));
  if (!at || !fs.existsSync(at)) throw new Refusal('ไม่พบไฟล์นี้', 404);
  res.writeHead(200, { 'Content-Type': 'application/zip', 'Content-Length': String(fs.statSync(at).size), 'Cache-Control': 'no-store', ...headers, 'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(file!)}` });
  fs.createReadStream(at).on('error', () => res.destroy()).pipe(res);
}
