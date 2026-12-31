// Changes to the database after M0: one file each in server/migrations/, "010-what-it-does.sql", run once and written down in schema_version.
// The numbers say who made them (L 005–009, M1 010–019, M2 020–029 ...), so they may arrive out of order: whatever is not written down yet runs, lowest first.
// Safety: a copy of the database first, beside it (dotline.db.before-010) · everything that is new in one transaction · any error keeps nothing and says so.
import fs from 'node:fs';
import type { Db } from './db.ts';
import { nowIso } from './util.ts';

const DIR = new URL('./migrations/', import.meta.url);
export type Migration = { id: string; name: string; sql: string };

export const migrationsIn = (dir: URL | string = DIR): Migration[] => fs.readdirSync(dir).filter((f) => /^\d{3}-[a-z0-9-]+\.sql$/.test(f)).sort()
  .map((f) => ({ id: f.slice(0, 3), name: f.slice(4, -4), sql: fs.readFileSync(typeof dir === 'string' ? `${dir}/${f}` : new URL(f, dir), 'utf8') }));

const hasTable = (db: Db, name: string): boolean => db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(name) !== undefined;

/** what this database does not have yet. Data that a newer app wrote is not opened: it would be read wrongly and written over */
export function pending(db: Db, all: Migration[]): Migration[] {
  const done = hasTable(db, 'schema_version') ? (db.prepare('SELECT id FROM schema_version').all() as { id: string }[]).map((r) => r.id) : [];
  const unknown = done.filter((id) => !all.some((m) => m.id === id));
  if (unknown.length) throw new Error(`ข้อมูลนี้มาจาก dotline รุ่นใหม่กว่า (มีการเปลี่ยน ${unknown.join(', ')} ที่แอปนี้ไม่รู้จัก) จึงไม่เปิด และไม่ได้เปลี่ยนอะไร อัปเดตแอปก่อน`);
  return all.filter((m) => !done.includes(m.id));
}

/** a whole copy beside the file, before anything of it changes; null for a new or a memory database, which has nothing to lose. VACUUM INTO takes in what is still in the WAL file */
export function copyBefore(db: Db, file: string, first: string): string | null {
  if (file === ':memory:' || !hasTable(db, 'users') || !db.prepare('SELECT 1 FROM users').get()) return null;
  const plain = `${file}.before-${first}`, copy = fs.existsSync(plain) ? `${plain}-${Date.now()}` : plain;
  db.exec(`VACUUM INTO '${copy.replaceAll("'", "''")}'`);
  return copy;
}

/** runs what is new; copy: the file made by copyBefore, which goes away again when nothing changed */
export function migrate(db: Db, all: Migration[], copy: string | null): string[] {
  const next = pending(db, all);
  if (!next.length) return [];
  let at = next[0];
  db.exec('BEGIN IMMEDIATE');
  try {
    db.exec('CREATE TABLE IF NOT EXISTS schema_version (id TEXT PRIMARY KEY, name TEXT NOT NULL, at TEXT NOT NULL)');
    for (at of next) {
      db.exec(at.sql);
      db.prepare('INSERT INTO schema_version (id, name, at) VALUES (?, ?, ?)').run(at.id, at.name, nowIso());
    }
    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    if (copy) fs.rmSync(copy, { force: true }); // the same as the file itself, which did not change
    throw new Error(`ปรับฐานข้อมูลไม่สำเร็จที่ ${at.id}-${at.name}: ${(error as Error).message} · ไม่มีอะไรเปลี่ยน ข้อมูลเดิมอยู่ครบ`, { cause: error });
  }
  return next.map((m) => m.id);
}
