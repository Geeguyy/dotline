// สำรอง · ซ้อมกู้ · กู้คืน (server/owner/backup.ts), on folders of their own: a copy holds everything of the app and nothing beside it, a rehearsal finds a changed byte and a missing row, nothing is put back before one passed,
// a copy of now is made first, and after it every row and every file is as it was.
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import { settle, startTestApp, type Client } from './helpers.ts';
import { newId } from '../server/util.ts';

let app: Awaited<ReturnType<typeof startTestApp>>, owner: Client, staff: Client, data = '', projects = '';
const ok = (r: any) => { assert.equal(r.status, 200, JSON.stringify(r.data)); return r.data; }, no = (r: any, status: number, words: RegExp) => { assert.equal(r.status, status, JSON.stringify(r.data)); assert.match(r.data.error, words); };
const send = async (message: string) => { const r = ok(await staff.post('/api/jobs', { message, requestId: newId('q') })); await settle(app); return r.id as string; };
/** every file under a folder with its hash, but for what a copy leaves out on purpose */
const seen = (root: string, skip = /^(?:dotline\.db.*|backups|logs|local\/claude-home|outputs\/link)(?:\/|$)/) => Object.fromEntries((fs.readdirSync(root, { recursive: true }) as string[]).filter((f) => !skip.test(f) && fs.lstatSync(path.join(root, f)).isFile()).sort().map((f) => [f, crypto.createHash('sha256').update(fs.readFileSync(path.join(root, f))).digest('hex')]));
const count = (table: string) => (app.context.db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get() as { n: number }).n;
before(async () => { app = await startTestApp({ latest: true, trialLogin: true }); ({ dataDir: data, projectsDir: projects } = app.context.config); owner = await app.login('owner'); staff = (await app.login('staff')).in('customer-reply'); });
after(() => app.stop());
let first = '';

test('no copy yet: the page says so and promises nothing; a copy holds the database, every file of the app and of the projects, for its owner only, and nothing a link points at', async () => {
  const none = ok(await owner.get('/api/owner/backups')); assert.deepEqual([none.backups, none.last, none.rehearsed], [[], null, null]);
  await send('แจกันแตกมา'); fs.mkdirSync(path.join(data, 'outputs', 'J-AAAAAAAA'), { recursive: true }); fs.writeFileSync(path.join(data, 'outputs', 'J-AAAAAAAA', 'ผล.txt'), 'ผลหนึ่ง');
  const outside = path.join(app.temp, 'outside'); fs.mkdirSync(outside); fs.writeFileSync(path.join(outside, 'private.txt'), 'x'); fs.symlinkSync(outside, path.join(data, 'outputs', 'link'));
  for (const f of ['secrets.json', 'claude-home/config/token']) { fs.mkdirSync(path.dirname(path.join(data, 'local', f)), { recursive: true }); fs.writeFileSync(path.join(data, 'local', f), '{}'); }
  const page = ok(await owner.post('/api/owner/backups')), b = page.backups[0]; first = b.id; assert.deepEqual([b.result, b.there, b.rehearsedOk, page.last], ['whole', true, null, b.at]);
  const dir = path.join(data, 'backups', first), list = JSON.parse(fs.readFileSync(path.join(dir, 'list.json'), 'utf8')), files = list.files.map((f: any) => f[0]);
  assert.equal(b.files, files.length); assert.ok(files.includes('dotline.db') && files.includes('data/outputs/J-AAAAAAAA/ผล.txt') && files.includes('data/local/secrets.json') && files.includes('projects/customer-reply/project.json'));
  assert.ok(!files.some((f: string) => /private\.txt|logs\/|backups\/|claude-home/.test(f))); assert.equal(fs.statSync(dir).mode & 0o077, 0); assert.equal(fs.statSync(path.join(dir, 'dotline.db')).mode & 0o077, 0);
  assert.equal(list.tables.jobs, count('jobs'));
});

test('it cannot be put back before a rehearsal passed; one with a changed byte, a missing file or a missing row does not pass, and says what', async () => {
  no(await owner.post(`/api/owner/backups/${first}/restore`, { name: first }), 409, /ซ้อมกู้/); for (const id of ['B-22222', '..', 'x']) assert.equal((await owner.post(`/api/owner/backups/${encodeURIComponent(id)}/rehearse`)).status, 404, id);
  const dir = path.join(data, 'backups', first), file = path.join(dir, 'data/outputs/J-AAAAAAAA/ผล.txt'), look = async () => { const b = ok(await owner.post(`/api/owner/backups/${first}/rehearse`)).backups.find((x: any) => x.id === first); return [b.rehearsedOk, b.rehearsedWhy]; };
  fs.writeFileSync(file, 'ผลสอง__'); assert.equal((await look())[0], false); fs.writeFileSync(file, 'ผลหนึ่ง'); fs.renameSync(file, `${file}.x`); assert.deepEqual(await look(), [false, 'file-missing']); fs.renameSync(`${file}.x`, file);
  const listAt = path.join(dir, 'list.json'), whole = fs.readFileSync(listAt, 'utf8'), list = JSON.parse(whole); fs.writeFileSync(listAt, JSON.stringify({ ...list, tables: { ...list.tables, jobs: list.tables.jobs + 1 } })); assert.deepEqual(await look(), [false, 'rows-jobs']);
  fs.writeFileSync(listAt, JSON.stringify({ ...list, files: [['../../../stolen', 1, 'x'], ...list.files] })); assert.deepEqual(await look(), [false, 'list']); fs.writeFileSync(listAt, whole);
  no(await owner.post(`/api/owner/backups/${first}/restore`, { name: first }), 409, /ซ้อมกู้/);
  const before = seen(data), rows = count('jobs'); assert.deepEqual(await look(), [true, null]); assert.deepEqual(seen(data), before, 'a rehearsal leaves nothing behind'); assert.equal(count('jobs'), rows); assert.match(ok(await owner.get('/api/owner/backups')).rehearsed, /^\d{4}-/);
});

test('put back: the name is asked, a copy of now is made first, and rows, files and projects are as they were; who pressed stays signed in, and the app goes on without a new start', async () => {
  const then = { data: seen(data), projects: seen(projects, /^$/), jobs: count('jobs'), users: count('users') };
  const late = await send('ของหายระหว่างส่ง'); fs.writeFileSync(path.join(data, 'outputs', 'J-AAAAAAAA', 'ผล.txt'), 'ถูกเขียนทับ'); fs.writeFileSync(path.join(data, 'outputs', 'new.txt'), 'ใหม่'); fs.rmSync(path.join(projects, 'staff-leave'), { recursive: true });
  ok(await owner.post('/api/owner/companies', { name: 'Later Shop', admin: 'Nok Test', username: 'nok-admin' }));
  no(await owner.post(`/api/owner/backups/${first}/restore`, { name: 'B-XXXXX' }), 400, /พิมพ์/); no(await staff.post(`/api/owner/backups/${first}/restore`, { name: first }), 403, /เจ้าของแอป/);
  const done = ok(await owner.post(`/api/owner/backups/${first}/restore`, { name: first.toLowerCase() })); assert.match(done.safe, /^B-/);
  assert.deepEqual(seen(data), then.data); assert.deepEqual(seen(projects, /^$/), then.projects); assert.deepEqual([count('jobs'), count('users')], [then.jobs, then.users]); assert.equal(app.context.db.prepare('SELECT 1 FROM jobs WHERE id = ?').get(late), undefined);
  assert.equal(fs.readFileSync(path.join(app.temp, 'outside', 'private.txt'), 'utf8'), 'x', 'what a link points at is nobody\'s here'); assert.equal(fs.readFileSync(path.join(data, 'local', 'claude-home', 'config', 'token'), 'utf8'), '{}');
  assert.equal(ok(await owner.get('/api/me')).role, 'owner'); assert.deepEqual(app.context.db.prepare('PRAGMA foreign_key_check').all(), []); assert.equal((app.context.db.prepare('PRAGMA journal_mode').get() as any).journal_mode, 'wal');
  const page = ok(await owner.get('/api/owner/backups')); assert.deepEqual(page.backups.map((b: any) => [b.id, b.kind]), [[done.safe, 'before-restore'], [first, 'pressed']]); assert.equal(page.half, null);
  staff = (await app.login('staff')).in('customer-reply'); assert.ok(await send('แจกันแตกมา ขอคืนเงิน')); assert.equal(count('jobs'), then.jobs + 1, 'and work goes on');
  // the copy of before is whole: with it one is back where one was
  ok(await owner.post(`/api/owner/backups/${done.safe}/rehearse`)); ok(await owner.post(`/api/owner/backups/${done.safe}/restore`, { name: done.safe }));
  assert.ok(app.context.db.prepare('SELECT 1 FROM jobs WHERE id = ?').get(late)); assert.equal(fs.readFileSync(path.join(data, 'outputs', 'new.txt'), 'utf8'), 'ใหม่'); assert.ok(!fs.existsSync(path.join(projects, 'staff-leave')));
});

test('when it breaks in the middle everything is as before the press; and no job may be running', async () => {
  const now = { data: seen(data), projects: seen(projects, /^$/), jobs: count('jobs') }, id = ok(await owner.get('/api/owner/backups')).backups.find((b: any) => b.rehearsedOk).id, db = path.join(data, 'backups', id, 'dotline.db'), was = fs.readFileSync(db);
  fs.writeFileSync(db, Buffer.concat([was.subarray(0, was.length - 1), Buffer.from([was.at(-1)! ^ 1])])); no(await owner.post(`/api/owner/backups/${id}/restore`, { name: id }), 409, /ยังอยู่ครบ/); fs.writeFileSync(db, was);
  assert.deepEqual(seen(data), now.data); assert.deepEqual(seen(projects, /^$/), now.projects); assert.equal(count('jobs'), now.jobs); assert.ok(!fs.existsSync(path.join(data, 'restoring.json')));
  app.context.db.prepare("UPDATE jobs SET state = 'running' WHERE id = (SELECT id FROM jobs LIMIT 1)").run(); no(await owner.post(`/api/owner/backups/${id}/restore`, { name: id }), 409, /กำลังทำอยู่/);
  const copy = new DatabaseSync(db, { readOnly: true }); assert.ok(copy.prepare('SELECT COUNT(*) AS n FROM users').get()); copy.close();
});

test('a copy made when the database had its older name still passes its rehearsal and can be put back', async () => {
  app.context.db.prepare("UPDATE jobs SET state = 'sent' WHERE state = 'running'").run(); // the test before left one running
  staff = (await app.login('staff')).in('customer-reply'); // putting back a copy signed everybody else out
  const id = ok(await owner.post('/api/owner/backups')).backups[0].id, dir = path.join(data, 'backups', id), file = path.join(dir, 'list.json'), list = JSON.parse(fs.readFileSync(file, 'utf8')), jobs = count('jobs');
  fs.renameSync(path.join(dir, 'dotline.db'), path.join(dir, 'touchstone.db')); fs.writeFileSync(file, JSON.stringify({ ...list, files: list.files.map((f: any) => (f[0] === 'dotline.db' ? ['touchstone.db', ...f.slice(1)] : f)) }));
  assert.equal(ok(await owner.post(`/api/owner/backups/${id}/rehearse`)).backups.find((b: any) => b.id === id).rehearsedOk, true);
  await send('ส่งหลังทำสำเนา'); assert.equal(count('jobs'), jobs + 1); ok(await owner.post(`/api/owner/backups/${id}/restore`, { name: id })); assert.equal(count('jobs'), jobs);
});
