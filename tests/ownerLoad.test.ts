// GET /api/owner/load and the app's own failures: who waits now and for how long, the longest wait of each day, what broke. Counts and times only, for the owner of the app alone; and a failure of
// the server is written down once, with a code the person is told and nothing of what they sent.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { after, before, test } from 'node:test';
import { openDb } from '../server/db.ts';
import { startTestApp, useLive } from './helpers.ts';

let app: Awaited<ReturnType<typeof startTestApp>>, owner: any, b: ReturnType<typeof openBrowser>;
const MIN = 60_000, ago = (ms: number) => new Date(Date.now() - ms).toISOString(), SECRET = 'แจกันของคุณป้าข้างบ้าน', run = (sql: string, ...of: any[]) => app.context.db.prepare(sql).run(...of);
const who = (name: string) => (app.context.db.prepare('SELECT id FROM users WHERE username = ?').get(name) as any).id;
const job = (id: string, project: string, state: string, sent: string, more: { began?: string; failed?: boolean; trial?: number } = {}) => {
  run('INSERT INTO jobs (id, project, message, state, created_by, created_at, updated_at, queued_at, error, trial) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)', id, project, SECRET, state, who(project === 'clinic-faq' ? 'clinic-staff' : 'staff'), sent, sent, sent, SECRET, more.trial ?? 0);
  if (more.began) run("INSERT INTO runs (id, job_id, round, workflow, version, notes_used, llm_mode, state, draft, started_at) VALUES (?, ?, 1, 'draft', 'v2', '[]', 'recorded', ?, ?, ?)", `R-${id}`, id, more.failed ? 'failed' : 'done', SECRET, more.began);
};
before(async () => {
  app = await startTestApp({ latest: true, trialLogin: true }); useLive(app, 'v2'); owner = await app.login('owner');
  job('J-A1', 'customer-reply', 'waiting', ago(30 * MIN), { began: ago(29 * MIN) }); job('J-A2', 'customer-reply', 'held', ago(20 * MIN), { began: ago(8 * MIN), failed: true });
});
after(async () => { b?.close(); await app.stop(); });

test('a data folder from before opens and gets the table; what was there stays', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ts-before-')), file = path.join(dir, 'touchstone.db');
  try {
    openDb(file).close(); const old = new DatabaseSync(file); old.exec('DROP TABLE app_failures'); old.exec("INSERT INTO companies (id, name, created_at) VALUES ('kept', 'ร้านเดิม', '2026-01-01T00:00:00Z')"); old.close();
    const now = openDb(file); assert.equal((now.prepare('SELECT COUNT(*) AS n FROM app_failures').get() as any).n, 0); assert.equal((now.prepare("SELECT name FROM companies WHERE id = 'kept'").get() as any).name, 'ร้านเดิม'); now.close();
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
