// Companies came after the first users: the users table gets a company and the role 'owner', which a CHECK
// cannot gain in place, so the table is made again and every row copied, the same way as jobs (migrate.ts):
// a copy of the whole file first · one transaction · rows counted before and after · foreign keys checked before the copy and before COMMIT.
// Every person who was there belongs to the first company.
import fs from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import type { Db } from './db.ts';
import { FIRST_COMPANY, type CompanyFile } from './companies.ts';
import { refuseDangling } from './migrate.ts';
import { nowIso } from './util.ts';

/**
 * The companies, what the app offers its admins (every brand and way, until the owner says otherwise), and settings carried over.
 * The sample companies come only to a database that has none yet: one from before keeps the companies it has, by the names it has. One of the private place of this machine
 * comes whenever it is not there. A company that is there is never changed.
 */
export function seedCompanies(db: Db, files: CompanyFile[]): void {
  const none = !db.prepare('SELECT 1 FROM companies').get();
  for (const c of files.filter((f) => none || f.own)) {
    const { changes } = db.prepare('INSERT OR IGNORE INTO companies (id, name, created_at) VALUES (?, ?, ?)').run(c.id, c.name, nowIso());
    if (changes && c.second === 'always') db.prepare("INSERT INTO company_settings (company_id, key, value, updated_at) VALUES (?, 'releasePolicy', ?, ?)").run(c.id, JSON.stringify({ mode: 'always', projects: [] }), nowIso()); // read by releasePolicy.ts
  }
  for (const brand of ['claude', 'codex']) for (const way of ['account', 'api', 'recorded']) {
    db.prepare("INSERT OR IGNORE INTO app_ai (brand, way, model, state, changed_at) VALUES (?, ?, '*', 'on', ?)").run(brand, way, nowIso());
  }
  // the brands and API limit were set for the whole install before: they become the first company's
  for (const key of ['allowedBrands', 'apiDailyCapUsd']) {
    const old = db.prepare('SELECT value, updated_by, updated_at FROM settings WHERE key = ?').get(key) as { value: string; updated_by: number | null; updated_at: string } | undefined;
    if (old) db.prepare('INSERT OR IGNORE INTO company_settings (company_id, key, value, updated_by, updated_at) VALUES (?, ?, ?, ?, ?)').run(FIRST_COMPANY, key, old.value, old.updated_by, old.updated_at);
  }
}

/** true when the users table is from before companies (no 'owner' in its roles) */
export function usersNeedRebuild(db: Db): boolean {
  const row = db.prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'users'").get() as { sql: string } | undefined;
  return Boolean(row && !row.sql.includes("'owner'"));
}

const OLD_COLUMNS = 'id, username, display_name, role, password_hash, active, created_at';

/** returns the backup file, or null when nothing had to change; afterCopy is for the test that proves a wrong count keeps the old table */
export function rebuildUsers(db: Db, file: string, schema: string, files: CompanyFile[], afterCopy?: () => void): string | null {
  if (!usersNeedRebuild(db)) return null;
  refuseDangling(db, 'users'); // before the backup: a start that is refused leaves no copy behind
  const count = (table: string, from: Db = db) => (from.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get() as { n: number }).n;
  const backup = file === ':memory:' ? null : `${file}.before-companies-${Date.now()}.bak`;
  if (backup) {
    db.exec(`VACUUM INTO '${backup.replaceAll("'", "''")}'`);
    const copy = new DatabaseSync(backup, { readOnly: true });
    const inCopy = count('users', copy);
    copy.close();
    if (inCopy !== count('users')) throw new Error(`ไฟล์สำรอง ${backup} มีคน ${inCopy} แถว ไม่เท่ากับ ${count('users')} จึงไม่ย้ายตาราง`);
  }
  db.exec('PRAGMA foreign_keys = OFF');
  db.exec('PRAGMA legacy_alter_table = ON'); // the tables that point at users keep pointing at "users"
  try {
    db.exec('BEGIN IMMEDIATE');
    try {
      const before = count('users');
      db.exec('ALTER TABLE users RENAME TO users_old');
      db.exec(schema); // IF NOT EXISTS everywhere: only the new users table (and companies) are made
      seedCompanies(db, files);
      db.prepare('INSERT OR IGNORE INTO companies (id, name, created_at) VALUES (?, ?, ?)').run(FIRST_COMPANY, 'บริษัทแรก', nowIso()); // no file of it: the people below still need one
      db.prepare(`INSERT INTO users (${OLD_COLUMNS}, company_id) SELECT ${OLD_COLUMNS}, ? FROM users_old`).run(FIRST_COMPANY);
      afterCopy?.();
      const after = count('users');
      if (after !== before) throw new Error(`ย้ายตาราง users ไม่ครบ: ก่อน ${before} แถว หลัง ${after} แถว จึงไม่เปลี่ยนอะไร`);
      db.exec('DROP TABLE users_old');
      refuseDangling(db, 'users');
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
