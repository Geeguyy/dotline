// The state table of a job, and the one-time rebuild of the jobs table for databases made before it.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { openDb } from '../server/db.ts';
import { NEXT, move, type JobState } from '../server/jobState.ts';
import { jobsNeedRebuild, rebuildJobs } from '../server/migrate.ts';

const STATES = Object.keys(NEXT) as JobState[];
const SCHEMA_NOW = fs.readFileSync(new URL('../server/schema.sql', import.meta.url), 'utf8');
const SCHEMA_BEFORE = fs.readFileSync(new URL('./fakes/schema-before-user-loop.sql', import.meta.url), 'utf8');

function dbWithJob(state: JobState) {
  const db = openDb(':memory:');
  db.prepare(`INSERT INTO users (id, username, display_name, role, password_hash, created_at, company_id) VALUES (1, 'u', 'U', 'user', 'x', 'now', 'home')`).run();
  db.prepare(`INSERT INTO jobs (id, project, message, state, created_by, created_at, updated_at) VALUES ('J-1', 'p', 'm', ?, 1, 'now', 'now')`).run(state);
  return db;
}
const stateOf = (db: DatabaseSync) => (db.prepare(`SELECT state FROM jobs WHERE id = 'J-1'`).get() as { state: string }).state;

test('every move that is not in the state table is refused, every one that is works', () => {
  for (const from of STATES) {
    for (const to of STATES) {
      const db = dbWithJob(from);
      if (NEXT[from].includes(to)) {
        move(db, 'J-1', [from], to);
        assert.equal(stateOf(db), to, `${from} → ${to}`);
      } else {
        assert.throws(() => move(db, 'J-1', [from], to), `${from} → ${to} must be refused`);
        assert.equal(stateOf(db), from);
      }
    }
  }
});

test('a move from a state the job has already left changes nothing and says so', () => {
  const db = dbWithJob('approved');
  assert.throws(() => move(db, 'J-1', ['waiting'], 'queued'), (e: any) => e.status === 409 && /ผ่านแล้ว/.test(e.message));
  assert.equal(stateOf(db), 'approved');
});

function oldDatabase(dir: string): string {
  const file = path.join(dir, 'touchstone.db');
  const db = new DatabaseSync(file);
  db.exec(SCHEMA_BEFORE);
  db.prepare(`INSERT INTO users (id, username, display_name, role, password_hash, created_at) VALUES (1, 'u', 'U', 'user', 'x', 'now')`).run();
  for (const [id, state] of [['J-1', 'approved'], ['J-2', 'returned'], ['J-3', 'failed']]) {
    db.prepare(`INSERT INTO jobs (id, project, message, state, created_by, created_at, updated_at) VALUES (?, 'p', 'ข้อความ', ?, 1, '2026-12-01', '2026-12-01')`).run(id, state);
    db.prepare(`INSERT INTO runs (id, job_id, round, workflow, version, notes_used, llm_mode, state, started_at) VALUES (?, ?, 1, 'draft', 'v2', '[]', 'recorded', 'done', 'now')`).run(`R-${id}`, id);
  }
  db.close();
  return file;
}

test('an old database: a backup is made, every row comes across, the new states work, and nothing points nowhere', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'touchstone-migrate-'));
  const file = oldDatabase(dir);
  const db = openDb(file);
  assert.equal(jobsNeedRebuild(db), false);
  assert.equal((db.prepare('SELECT COUNT(*) AS n FROM jobs').get() as { n: number }).n, 3);
  assert.equal((db.prepare('SELECT COUNT(*) AS n FROM runs').get() as { n: number }).n, 3);
  assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), []);
  db.prepare(`UPDATE jobs SET state = 'asking' WHERE id = 'J-1'`).run();
  const backups = fs.readdirSync(dir).filter((f) => f.includes('before-user-loop'));
  assert.equal(backups.length, 1);
  const copy = new DatabaseSync(path.join(dir, backups[0]));
  assert.equal((copy.prepare('SELECT COUNT(*) AS n FROM jobs').get() as { n: number }).n, 3, 'the backup has the old rows');
  db.close();
  openDb(file).close();
  assert.equal(fs.readdirSync(dir).filter((f) => f.includes('before-user-loop')).length, 1, 'opening again makes no second backup');
});

test('if the row count after the copy is not the same, nothing changes', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'touchstone-migrate-'));
  const db = new DatabaseSync(oldDatabase(dir));
  assert.throws(() => rebuildJobs(db, path.join(dir, 'touchstone.db'), SCHEMA_NOW, () => db.exec(`DELETE FROM jobs WHERE id = 'J-3'`)), /ไม่ครบ/);
  assert.equal(jobsNeedRebuild(db), true, 'the old table is still there');
  assert.equal((db.prepare('SELECT COUNT(*) AS n FROM jobs').get() as { n: number }).n, 3);
});
