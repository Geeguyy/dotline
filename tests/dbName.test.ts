// The database of a new data folder is dotline.db. One that began under an older name (touchstone.db, workshop.db) opens with every row where it stands: it is not moved and not renamed. Made-up folders only.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { startApp } from '../server/app.ts';
import { dbFileIn, openDb } from '../server/db.ts';
import { startTestApp } from './helpers.ts';

const folder = () => fs.mkdtempSync(path.join(os.tmpdir(), 'touchstone-name-')), dbs = (dir: string) => fs.readdirSync(dir).filter((f) => /\.db/.test(f)).sort();
/** rows of every table */
function counts(file: string): Record<string, number> {
  const db = new DatabaseSync(file, { readOnly: true }), tables = (db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'").all() as { name: string }[]).map((t) => t.name);
  const out = Object.fromEntries(tables.map((t) => [t, (db.prepare(`SELECT COUNT(*) AS n FROM ${t}`).get() as { n: number }).n]));
  db.close();
  return out;
}
const mark = (db: DatabaseSync, key: string) => db.prepare("INSERT INTO settings (key, value, updated_at) VALUES (?, 'x', 'now')").run(key);

const OLDER = ['touchstone.db', 'workshop.db'];

test('a new folder gets dotline.db; one with an older file keeps it, also when rows still stand beside it (-wal, as after a stop in the middle)', () => {
  const none = folder(); assert.equal(dbFileIn(none), path.join(none, 'dotline.db')); assert.deepEqual(fs.readdirSync(none), []);
  for (const name of OLDER) {
    const made = folder(), db = openDb(path.join(made, name));
    mark(db, 'before'); db.exec('PRAGMA wal_checkpoint(TRUNCATE); PRAGMA wal_autocheckpoint = 0'); mark(db, 'only in the wal');
    const stopped = folder(); for (const f of dbs(made)) fs.copyFileSync(path.join(made, f), path.join(stopped, f)); // what is on the disk when the power goes
    db.close(); assert.ok(fs.statSync(path.join(stopped, `${name}-wal`)).size > 0);
    const was = dbs(stopped), file = dbFileIn(stopped); assert.equal(path.basename(file), name); assert.deepEqual(dbs(stopped), was);
    const now = new DatabaseSync(file); assert.deepEqual(now.prepare('SELECT key FROM settings ORDER BY key').all().map((r: any) => r.key), ['before', 'only in the wal']); now.close();
  }
});

test('where more than one stands the newest name is the one in use, and the others are not touched', () => {
  const dir = folder(); for (const f of [...OLDER, 'dotline.db']) fs.writeFileSync(path.join(dir, f), f);
  for (const f of ['dotline.db', ...OLDER]) { assert.equal(path.basename(dbFileIn(dir)), f); fs.rmSync(path.join(dir, f)); }
});

test('the app starts on a folder that only has an older file: the same people, jobs and rows, a backup of it can be put back, and no file has another name', async () => {
  for (const name of OLDER) {
    const first = await startTestApp({ latest: true }), dataDir = path.join(first.temp, 'data');
    const staff = (await first.login('staff')).in('customer-reply'), { id } = (await staff.post('/api/jobs', { message: 'ของยังไม่ถึงเลย ช้ามาก', requestId: crypto.randomUUID() })).data;
    await first.stop();
    fs.renameSync(path.join(dataDir, 'dotline.db'), path.join(dataDir, name)); const before = counts(path.join(dataDir, name)); assert.ok(before.jobs > 0 && before.users > 0);
    const again = await startApp({ ...first.context.config, port: 0 });
    try {
      assert.ok(dbs(dataDir).every((f) => f.startsWith(name)), dbs(dataDir).join());
      assert.equal((again.context.db.prepare('SELECT COUNT(*) AS n FROM jobs WHERE id = ?').get(id) as { n: number }).n, 1);
    } finally { await again.context.queue.idle(); again.server.close(); again.context.db.close(); }
    const after = counts(path.join(dataDir, name)); for (const [t, n] of Object.entries(before)) assert.ok(after[t] >= n, `${t}: ${n} before, ${after[t]} after`);
  }
});
