// The users table made again for companies and the owner, on made-up databases from before.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { ROOT } from '../server/config.ts';
import { openDb } from '../server/db.ts';
import { rebuildUsers, usersNeedRebuild } from '../server/migrateUsers.ts';

const SCHEMA_BEFORE = fs.readFileSync(new URL('./fakes/schema-before-user-loop.sql', import.meta.url), 'utf8');

test('if the row count after the copy is not the same, nothing changes', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'touchstone-companies-'));
  const file = path.join(dir, 'old.db');
  const db = new DatabaseSync(file);
  db.exec(`CREATE TABLE users (id INTEGER PRIMARY KEY, username TEXT NOT NULL UNIQUE, display_name TEXT NOT NULL,
    role TEXT NOT NULL CHECK (role IN ('user', 'builder', 'admin')), password_hash TEXT NOT NULL, active INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL);
    CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL, updated_by INTEGER, updated_at TEXT NOT NULL);`);
  db.exec(`INSERT INTO users (username, display_name, role, password_hash, created_at) VALUES ('a', 'A', 'admin', 'x', 'now'), ('b', 'B', 'user', 'x', 'now')`);
  const schema = fs.readFileSync(path.join(ROOT, 'server', 'schema.sql'), 'utf8');
  assert.throws(() => rebuildUsers(db, file, schema, [], () => db.exec(`DELETE FROM users WHERE username = 'b'`)), /ไม่ครบ/);
  assert.equal(usersNeedRebuild(db), true, 'the old table is still there');
  assert.equal((db.prepare('SELECT COUNT(*) AS n FROM users').get() as { n: number }).n, 2);
  assert.deepEqual(fs.readdirSync(dir).filter((f) => f.endsWith('.bak')), [], 'nothing changed, so no copy is left behind');
});

/** a database from before the user loop, or from after it but before companies, with one session of a person who does not exist */
function withDangling(tables: 'jobs' | 'users'): string {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'touchstone-dangling-')), 'touchstone.db');
  const db = new DatabaseSync(file);
  db.exec(tables === 'jobs' ? SCHEMA_BEFORE : SCHEMA_BEFORE.replace("'returned', 'failed'", "'returned', 'failed', 'asking', 'sent', 'held'"));
  if (tables === 'users') for (const c of ['request_id TEXT', 'queued_at TEXT', 'risk TEXT', 'risk_why TEXT', 'risk_by TEXT', 'attempts INTEGER NOT NULL DEFAULT 0', 'step_now TEXT', 'sent_by INTEGER', 'sent_at TEXT']) db.exec(`ALTER TABLE jobs ADD COLUMN ${c}`);
  db.exec("INSERT INTO users (id, username, display_name, role, password_hash, created_at) VALUES (1, 'u', 'U', 'user', 'x', 'now')");
  db.exec('PRAGMA foreign_keys = OFF');
  db.exec("INSERT INTO sessions VALUES ('gone', 999, 'x', 'z')");
  db.close();
  return file;
}
const tableSql = (file: string, name: string) => { const db = new DatabaseSync(file, { readOnly: true }); const { sql } = db.prepare('SELECT sql FROM sqlite_master WHERE name = ?').get(name) as { sql: string }; db.close(); return sql; };

for (const table of ['jobs', 'users'] as const) {
  test(`a row that points at nothing: the ${table} table is not moved, and every start says so until it is put right`, () => {
    const file = withDangling(table);
    const before = tableSql(file, table);
    for (const start of ['first', 'second']) {
      assert.throws(() => openDb(file), (e: any) => e.message.includes(`จึงไม่ย้ายตาราง ${table}`) && e.message.includes('sessions'), `${start} start`);
      assert.equal(tableSql(file, table), before, `${start} start kept the old table`);
      assert.deepEqual(fs.readdirSync(path.dirname(file)).filter((f) => f.endsWith('.bak')), [], `${start} start left no copy of the whole file behind`);
    }
    const db = new DatabaseSync(file);
    db.exec("DELETE FROM sessions WHERE token_hash = 'gone'");
    db.close();
    const opened = openDb(file);
    assert.deepEqual(opened.prepare('PRAGMA foreign_key_check').all(), []);
    assert.equal(usersNeedRebuild(opened), false);
    opened.close();
  });
}

test('test runs from before projects had their own: "draft" was customer-reply\'s; any other workflow counts for no project', () => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'touchstone-evals-')), 'touchstone.db');
  const db = new DatabaseSync(file);
  db.exec(SCHEMA_BEFORE);
  db.exec("INSERT INTO users (id, username, display_name, role, password_hash, created_at) VALUES (1, 'u', 'U', 'user', 'x', 'now')");
  for (const [id, workflow] of [['E-1', 'draft'], ['E-2', 'other']]) db.prepare("INSERT INTO eval_runs (id, workflow, version, fingerprint, llm_mode, passed, results, run_by, run_at, ms) VALUES (?, ?, 'v2', 'f', 'recorded', 1, '[]', 1, 'now', 1)").run(id, workflow);
  db.close();
  const opened = openDb(file);
  assert.deepEqual(opened.prepare('SELECT id, project FROM eval_runs ORDER BY id').all().map((r: any) => [r.id, r.project]), [['E-1', 'customer-reply'], ['E-2', null]]);
  opened.close();
});
