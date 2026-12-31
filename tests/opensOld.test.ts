// Every data folder an older app has made (tests/fixtures/<milestone>/, scripts/make-fixture.mjs) is opened by the newest one: nothing is lost, an old job opens, what was cut off goes on, a new job runs.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { startApp } from '../server/app.ts';
import { ROOT } from '../server/config.ts';
import { openDb } from '../server/db.ts';
import { migrationsIn } from '../server/migrations.ts';
import { Client } from './helpers.ts';

const FIXTURES = path.join(ROOT, 'tests', 'fixtures'), names = fs.readdirSync(FIXTURES).filter((n) => /^m\d+$/.test(n)).sort();
const fresh = (name: string): string => { const temp = fs.mkdtempSync(path.join(os.tmpdir(), `touchstone-old-${name}-`)); fs.cpSync(path.join(FIXTURES, name), temp, { recursive: true }); return temp; };
const counts = (file: string): Record<string, number> => {
  const db = new DatabaseSync(file, { readOnly: true });
  const all = (db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'").all() as { name: string }[]).map(({ name }) => [name, (db.prepare(`SELECT COUNT(*) AS n FROM ${name}`).get() as { n: number }).n]);
  db.close();
  return Object.fromEntries(all);
};
export const enter = async (url: string, username: string): Promise<Client> => { const c = new Client(url), r = await c.post('/api/login/trial', { username }); assert.equal(r.status, 200, username); return c; };

for (const name of names) {
  test(`the data of ${name} opens: a copy from before beside it, every count the same`, () => {
    const temp = fresh(name), file = path.join(temp, 'data', 'touchstone.db'), was = counts(file);
    const db = openDb(file), done = (db.prepare('SELECT id FROM schema_version ORDER BY id').all() as { id: string }[]).map((r) => r.id);
    db.close();
    const now = counts(file);
    assert.deepEqual(Object.fromEntries(Object.keys(was).filter((t) => t !== 'schema_version').map((t) => [t, now[t]])), Object.fromEntries(Object.entries(was).filter(([t]) => t !== 'schema_version')));
    assert.deepEqual(done, migrationsIn().map((m) => m.id));
    const copies = fs.readdirSync(path.join(temp, 'data')).filter((f) => f.startsWith('touchstone.db.before-'));
    if (done.length > (was.schema_version ?? 0)) { assert.equal(copies.length, 1); assert.deepEqual(counts(path.join(temp, 'data', copies[0])), was, 'the copy is the data as it was'); }
    openDb(file).close();
    assert.deepEqual(fs.readdirSync(path.join(temp, 'data')).filter((f) => f.startsWith('touchstone.db.before-')), copies, 'opened again: nothing new, so no copy');
  });

  test(`the app works on the data of ${name}: an old job opens, the one that was cut off goes on, a new one runs`, async () => {
    const temp = fresh(name), app = await startApp({ port: 0, latest: true, trialLogin: true, dataDir: path.join(temp, 'data'), localDir: path.join(temp, 'data', 'local'), projectsDir: path.join(temp, 'projects'), privateProjectsDir: null, llmMode: 'recorded', realCallShare: null, samples: false });
    try {
      const old = app.context.db.prepare("SELECT id, state FROM jobs WHERE project = 'customer-reply' ORDER BY created_at").all() as { id: string; state: string }[];
      await app.context.queue.idle();
      const staff = (await enter(app.url, 'staff')).in('customer-reply'), builder = (await enter(app.url, 'builder')).in('customer-reply');
      const seen = await Promise.all(old.map(async (j) => [(await staff.get(`/api/jobs/${j.id}`)), (await staff.get(`/api/jobs/${j.id}/draft`))] as const));
      assert.ok(seen.every(([s, d]) => s.status === 200 && d.status === 200 && d.data.ready), 'every job reads as before');
      assert.ok(old.some((j) => j.state === 'sent') && seen.every(([s]) => !['queued', 'running', 'held'].includes(s.data.state)));
      assert.equal((await builder.get(`/api/jobs/${old[0].id}/trace`)).status, 200);
      const made = await staff.post('/api/jobs', { message: 'ของยังไม่ถึงเลย เลขคำสั่งซื้อ 100990' });
      await app.context.queue.idle();
      assert.equal((await staff.get(`/api/jobs/${made.data.id}`)).data.state, 'waiting');
    } finally { await app.context.queue.idle(); await new Promise((r) => app.server.close(r)); app.context.db.close(); }
  });
}

test('a change that fails keeps nothing: the data is as it was, and the words say so; data of a newer app is not opened', () => {
  const temp = fresh('m0'), file = path.join(temp, 'data', 'touchstone.db'), was = counts(file);
  const bad = new DatabaseSync(file);
  bad.exec('CREATE TABLE notices (id INTEGER)'); // the first change cannot make its own
  bad.close();
  assert.throws(() => openDb(file), /ปรับฐานข้อมูลไม่สำเร็จที่ 010[\s\S]*ไม่มีอะไรเปลี่ยน/);
  const { notices, ...now } = counts(file);
  assert.deepEqual([notices, now], [0, was]);
  assert.ok(!(new DatabaseSync(file, { readOnly: true }).prepare('PRAGMA table_info(runs)').all() as { name: string }[]).some((c) => c.name === 'at_step'), 'also not the part that went well');
  const next = fresh('m0'), newer = path.join(next, 'data', 'touchstone.db');
  openDb(newer).close();
  const db = new DatabaseSync(newer); db.exec("INSERT INTO schema_version VALUES ('999', 'from-later', 'now')"); db.close();
  assert.throws(() => openDb(newer), /รุ่นใหม่กว่า[\s\S]*999/);
});

test('the data of m4: a batch that was resting, its system and its clock are there after a start', async () => {
  const temp = fresh('m4'), app = await startApp({ port: 0, latest: true, trialLogin: true, dataDir: path.join(temp, 'data'), localDir: path.join(temp, 'data', 'local'), projectsDir: path.join(temp, 'projects'), privateProjectsDir: null, llmMode: 'recorded', realCallShare: null, samples: false });
  try {
    const { db } = app.context, count = (sql: string) => (db.prepare(sql).get() as { n: number }).n;
    assert.deepEqual({ ...db.prepare('SELECT state FROM batches').get() }, { state: 'paused' }); assert.ok(count('SELECT COUNT(*) AS n FROM batch_rows') > 0);
    assert.equal(count("SELECT COUNT(*) AS n FROM schedules WHERE state = 'on'"), 1);
    const admin = await enter(app.url, 'admin'), [system] = (await admin.get('/api/admin/systems')).data.systems; assert.ok(system.total >= 2 && system.spec.rows === 2, JSON.stringify(system));
  } finally { await app.context.queue.idle(); await new Promise((r) => app.server.close(r)); app.context.db.close(); }
});

test('the data of m3: a job that waits for the AI of its sender still waits for it after a start, and the doors that were open are open', async () => {
  const temp = fresh('m3'), app = await startApp({ port: 0, latest: true, trialLogin: true, dataDir: path.join(temp, 'data'), localDir: path.join(temp, 'data', 'local'), projectsDir: path.join(temp, 'projects'), privateProjectsDir: null, llmMode: 'recorded', realCallShare: null, samples: false });
  try {
    const { id, project } = app.context.db.prepare("SELECT id, project FROM jobs WHERE door = 'mcp' AND state = 'running'").get() as { id: string; project: string }; await app.context.queue.idle();
    const staff = await enter(app.url, 'staff'), job = (await staff.in(project).get(`/api/jobs/${id}`)).data; assert.deepEqual([job.state, job.client.doorOpen, job.client.name], ['running', true, 'pretend-ai 1.0']); assert.ok(job.client.waitsSince);
    const mine = (await staff.get('/api/my/mcp')).data; assert.deepEqual([mine.apps.find((a: any) => a.id === project).mcp, mine.keys.map((k: any) => k.state).sort()], [true, ['open', 'revoked']]);
  } finally { await app.context.queue.idle(); await new Promise((r) => app.server.close(r)); app.context.db.close(); }
});
