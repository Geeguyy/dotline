// One change to a table that SQLite cannot make in place: the list of job states (a CHECK) grew.
// SQLite cannot change a CHECK, so the jobs table is made again and every row copied across.
// Safety, in this order: a copy of the whole database file first · all of it in one transaction ·
// the rows are counted before and after, and every row must still point at one that exists; if not, nothing is kept (ROLLBACK),
// so the next start finds the old table and says the same again.
import fs from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import type { Db } from './db.ts';

/** true when the jobs table is from before the user loop (its states have no 'asking') */
export function jobsNeedRebuild(db: Db): boolean {
  const row = db.prepare(`SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'jobs'`).get() as { sql: string } | undefined;
  return Boolean(row && !row.sql.includes("'asking'"));
}

/** a row that points at one that does not exist stops the move: the message names the tables, and nothing has changed */
export function refuseDangling(db: Db, table: string): void {
  const broken = db.prepare('PRAGMA foreign_key_check').all() as { table: string }[];
  if (broken.length) throw new Error(`มี ${broken.length} แถวที่ชี้ไปหาแถวที่ไม่มี (ตาราง ${[...new Set(broken.map((b) => b.table))].join(', ')}) จึงไม่ย้ายตาราง ${table} และไม่เปลี่ยนอะไร แก้แถวเหล่านั้นก่อนแล้วเปิดใหม่`);
}

const OLD_COLUMNS = 'id, project, message, masked_count, state, created_by, created_at, updated_at, error';

/**
 * schema: the whole schema.sql, which makes the new jobs table.
 * afterCopy: for the test only, to prove that a wrong count keeps the old table.
 * Returns the backup file, or null when nothing had to change.
 */
export function rebuildJobs(db: Db, file: string, schema: string, afterCopy?: () => void): string | null {
  if (!jobsNeedRebuild(db)) return null;
  refuseDangling(db, 'jobs'); // before the backup: a start that is refused leaves no copy behind
  const backup = file === ':memory:' ? null : `${file}.before-user-loop-${Date.now()}.bak`;
  const count = (table: string, from: Db = db) => (from.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get() as { n: number }).n;
  if (backup) {
    if (fs.existsSync(backup)) throw new Error(`มีไฟล์สำรอง ${backup} อยู่แล้ว`);
    // VACUUM INTO writes a whole copy through SQLite, with what is still in the WAL file (copying the file alone can miss it)
    db.exec(`VACUUM INTO '${backup.replaceAll("'", "''")}'`);
    const copy = new DatabaseSync(backup, { readOnly: true });
    const inCopy = count('jobs', copy);
    copy.close();
    if (inCopy !== count('jobs')) throw new Error(`ไฟล์สำรอง ${backup} มีงาน ${inCopy} แถว ไม่เท่ากับ ${count('jobs')} จึงไม่ย้ายตาราง`);
  }
  // other tables point at jobs(id): the checks are turned off while the table is swapped, and run by hand before COMMIT
  db.exec('PRAGMA foreign_keys = OFF');
  db.exec('PRAGMA legacy_alter_table = ON'); // renaming must not rewrite "jobs" in the tables that point at it
  try {
    db.exec('BEGIN IMMEDIATE');
    try {
      const before = count('jobs');
      db.exec('ALTER TABLE jobs RENAME TO jobs_old');
      db.exec('DROP INDEX IF EXISTS jobs_by_state');
      db.exec('DROP INDEX IF EXISTS jobs_by_owner');
      db.exec(schema); // every statement is IF NOT EXISTS: only the new jobs table and its indexes are made
      db.exec(`INSERT INTO jobs (${OLD_COLUMNS}, queued_at) SELECT ${OLD_COLUMNS}, created_at FROM jobs_old`);
      afterCopy?.();
      const after = count('jobs');
      if (after !== before) throw new Error(`ย้ายตาราง jobs ไม่ครบ: ก่อน ${before} แถว หลัง ${after} แถว จึงไม่เปลี่ยนอะไร`);
      db.exec('DROP TABLE jobs_old');
      refuseDangling(db, 'jobs');
      db.exec('COMMIT');
    } catch (error) {
      db.exec('ROLLBACK');
      if (backup) fs.rmSync(backup); // nothing changed, so the copy is the same as the file itself
      throw error;
    }
  } finally {
    db.exec('PRAGMA legacy_alter_table = OFF');
    db.exec('PRAGMA foreign_keys = ON');
  }
  return backup;
}
