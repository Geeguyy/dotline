// Opens the SQLite file that comes with Node (node:sqlite). No server to install, one file on disk.
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { companyFiles, type CompanyFile } from './companies.ts';
import { DB_NAMES } from './config.ts';
import { rebuildJobs } from './migrate.ts';
import { copyBefore, migrate, migrationsIn, pending } from './migrations.ts';
import { rebuildUsers, seedCompanies } from './migrateUsers.ts';

export type Db = DatabaseSync;

const SCHEMA = fs.readFileSync(new URL('./schema.sql', import.meta.url), 'utf8');

// Columns that came after the first database files were made and before M1; since then a change is a file in server/migrations/. CREATE TABLE IF NOT EXISTS does not add
// columns to a table that is already there, so each is added here when it is missing.
// fill: what the rows already there get, once, in the same step that adds the column.
const COLUMNS_ADDED_LATER: { table: string; column: string; type: string; fill?: string }[] = [
  { table: 'steps', column: 'input_text', type: 'TEXT' },
  { table: 'steps', column: 'output_text', type: 'TEXT' },
  { table: 'steps', column: 'offset_ms', type: 'INTEGER NOT NULL DEFAULT 0' },
  { table: 'steps', column: 'price_in_per_mtok', type: 'REAL' },
  { table: 'steps', column: 'price_out_per_mtok', type: 'REAL' },
  { table: 'steps', column: 'model', type: 'TEXT' },
  // which Brain a question searched: a project id, 'all', or 'system'
  { table: 'brain_questions', column: 'scope', type: "TEXT NOT NULL DEFAULT 'customer-reply'" },
  // an MCP key stops working on this date; keys made before expiry existed get none (NULL) and should be cancelled
  { table: 'mcp_keys', column: 'expires_at', type: 'TEXT' },
  // which brand answered and at what effort (the way is in llm_mode); rows from before have none
  { table: 'steps', column: 'brand', type: 'TEXT' },
  { table: 'steps', column: 'effort', type: 'TEXT' },
  { table: 'brain_questions', column: 'brand', type: 'TEXT' },
  { table: 'brain_questions', column: 'effort', type: 'TEXT' },
  // which company a project and an API call belong to; rows from before companies belong to the first one
  { table: 'projects', column: 'company_id', type: "TEXT NOT NULL DEFAULT 'home'" },
  { table: 'api_money', column: 'company_id', type: "TEXT NOT NULL DEFAULT 'home'" },
  // the user loop: what a person asked the AI to change in this round, and which policy each sentence came from
  { table: 'runs', column: 'feedback', type: 'TEXT' },
  { table: 'runs', column: 'citations', type: 'TEXT' },
  // a person may change the words before approving: their text, what changed, and that the AI did not check it
  { table: 'approvals', column: 'edited_text', type: 'TEXT' },
  { table: 'approvals', column: 'diff', type: 'TEXT' },
  { table: 'approvals', column: 'ai_checked', type: 'INTEGER NOT NULL DEFAULT 1' },
  // whose test run it is: two projects may both have a workflow "draft". Before this only one project had one with tests;
  // a row of any other workflow stays without a project and counts for none, so that version is simply tested again
  { table: 'eval_runs', column: 'project', type: 'TEXT', fill: "UPDATE eval_runs SET project = 'customer-reply' WHERE workflow = 'draft'" },
  // came in through the "เข้าดูเป็น ..." button with no password: such a session cannot change the account's password
  { table: 'sessions', column: 'trial', type: 'INTEGER NOT NULL DEFAULT 0' },
  // a job sent while looking at the front page with a draft version (trial.ts): it runs pinned_version, never the one in use
  { table: 'jobs', column: 'trial', type: 'INTEGER NOT NULL DEFAULT 0' },
  { table: 'jobs', column: 'pinned_version', type: 'TEXT' },
  // the step where a round stopped; ok stays NULL, so it is never read as a check that passed or failed
  { table: 'steps', column: 'failed', type: 'INTEGER NOT NULL DEFAULT 0' },
  // what a company's admin says on the front page (NULL = the company's own name, the app's own sentence), and which cards are there, in what order
  { table: 'companies', column: 'front_title', type: 'TEXT' },
  { table: 'companies', column: 'front_welcome', type: 'TEXT' },
  { table: 'projects', column: 'front_order', type: 'INTEGER' },
  { table: 'projects', column: 'front_visible', type: 'INTEGER NOT NULL DEFAULT 1' },
  // why a call of an AI outside was refused, in the words it was told (mcpTools.ts); NULL = it was answered, or it is from before this was kept
  { table: 'mcp_calls', column: 'reason', type: 'TEXT' },
  // the latest app: the second person said yes, against this version in use. The request stays open (result NULL) until the owner turns the version on (reviews.ts)
  { table: 'version_reviews', column: 'approved_by', type: 'INTEGER REFERENCES users(id)' },
  { table: 'version_reviews', column: 'approved_at', type: 'TEXT' },
  { table: 'version_reviews', column: 'approved_against', type: 'TEXT' },
  // the language of the menus and buttons for this person; everybody starts in Thai
  { table: 'users', column: 'lang', type: "TEXT NOT NULL DEFAULT 'th' CHECK (lang IN ('th', 'en'))" },
];

/** The database file of a data folder: the one that is there, under whichever name the app had when it was begun; it is never moved or renamed. A new folder gets the name of today */
export const dbFileIn = (dataDir: string): string => path.join(dataDir, DB_NAMES.find((f) => fs.existsSync(path.join(dataDir, f))) ?? DB_NAMES[0]);

export function openDb(file: string, companies: CompanyFile[] = companyFiles()): Db {
  if (file !== ':memory:') fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec('PRAGMA journal_mode = WAL');
  db.exec('PRAGMA foreign_keys = ON');
  rebuildJobs(db, file, SCHEMA); // an old jobs table first (it backs the file up), before the schema adds indexes to it
  rebuildUsers(db, file, SCHEMA, companies); // users from before companies and the owner role: same safety (backup, one transaction, counts)
  const all = migrationsIn(), next = pending(db, all), copy = next.length ? copyBefore(db, file, next[0].id) : null; // before anything else is changed in it
  db.exec(SCHEMA);
  addMissingColumns(db);
  migrate(db, all, copy);
  seedCompanies(db, companies);
  return db;
}

function addMissingColumns(db: Db): void {
  for (const { table, column, type, fill } of COLUMNS_ADDED_LATER) {
    const existing = (db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[]).map((c) => c.name);
    if (existing.includes(column)) continue;
    inTransaction(db, () => {
      db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${type}`);
      if (fill) db.exec(fill);
    });
  }
}

/** all or nothing: if any statement inside fails, none of them stay */
export function inTransaction<T>(db: Db, work: () => T): T {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = work();
    db.exec('COMMIT');
    return result;
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}
