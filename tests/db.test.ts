import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { openDb } from '../server/db.ts';

test('a database file from before the new trace columns gets them when opened', () => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'db-')), 'old.db');
  const old = new DatabaseSync(file);
  old.exec(`CREATE TABLE steps (id INTEGER PRIMARY KEY, run_id TEXT NOT NULL, position INTEGER NOT NULL, step TEXT NOT NULL, name TEXT NOT NULL,
            kind TEXT NOT NULL, ok INTEGER, detail TEXT, ms INTEGER NOT NULL, tokens_in INTEGER NOT NULL DEFAULT 0,
            tokens_out INTEGER NOT NULL DEFAULT 0, cost_usd REAL NOT NULL DEFAULT 0, llm_mode TEXT)`);
  old.exec(`INSERT INTO steps (run_id, position, step, name, kind, ms) VALUES ('R-1', 0, 'draft', 'AI ร่าง', 'llm-draft', 5)`);
  old.close();
  const db = openDb(file);
  const columns = (db.prepare('PRAGMA table_info(steps)').all() as { name: string }[]).map((c) => c.name);
  for (const c of ['input_text', 'output_text', 'offset_ms', 'price_in_per_mtok', 'price_out_per_mtok', 'model']) assert.ok(columns.includes(c), c);
  assert.equal((db.prepare('SELECT name FROM steps').get() as { name: string }).name, 'AI ร่าง', 'old rows stay');
  db.close();
});
