// ลบบริษัท (server/owner/companyDelete.ts, companyFile.ts), on folders of their own: nothing goes before the name is right, no job runs and the file was read back; then no row of the company is left in any table, its project
// folders lie aside, the file opens elsewhere and holds no password, session or key; the other companies are as they were; and a start brings nothing back.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { startApp } from '../server/app.ts';
import { PROVES, readBack, rowsOf } from '../server/owner/companyFile.ts';
import { ROWS_OF } from '../server/owner/lab.ts';
import { newId } from '../server/util.ts';
import { oldKey, settle, startTestApp, type Client } from './helpers.ts';

let app: Awaited<ReturnType<typeof startTestApp>>, owner: Client, staff: Client, admin: Client, other: Client; let data = '', projects = '', copy = '';
const C = 'home', NAME = 'Baan Lamai Living', P = 'customer-reply', ok = (r: any) => { assert.equal(r.status, 200, JSON.stringify(r.data)); return r.data; }, no = (r: any, status: number, words: RegExp) => { assert.equal(r.status, status, JSON.stringify(r.data)); assert.match(r.data.error, words); };
const rows = (sql: string, ...of: any[]) => app.context.db.prepare(sql).all(...of) as any[], drop = (body: object, id = C) => owner.post(`/api/owner/companies/${id}/delete`, body);
/** every row that is not of this company, table by table, but for what the owner's own press writes */
const others = () => JSON.stringify(Object.entries({ ...ROWS_OF, users: 'company_id = :c', companies: 'id = :c' }).filter(([t]) => !['schema_version', 'app_starts', 'sessions'].includes(t)).map(([t, where]) => [t, where ? app.context.db.prepare(`SELECT * FROM ${t} WHERE ${t === 'audit_log' ? '1' : `NOT COALESCE((${where}), 0)`}`).all({ c: C }) : t === 'audit_log' ? rows('SELECT * FROM audit_log WHERE company_id IS NOT NULL') : rows(`SELECT * FROM ${t}`)]));
const tree = (dir: string) => (fs.readdirSync(dir, { recursive: true }) as string[]).sort().map((f) => `${f} ${fs.lstatSync(path.join(dir, f)).size}`);
before(async () => {
  app = await startTestApp({ latest: true, trialLogin: true, leastFree: 1 }); ({ dataDir: data, projectsDir: projects } = app.context.config);
  owner = await app.login('owner'); staff = (await app.login('staff')).in(P); admin = await app.login('admin'); other = await app.login('clinic-admin');
  const job = ok(await staff.post('/api/jobs', { message: 'แจกันแตกมา คำของบ้านละมัย', requestId: newId('q') })).id; await settle(app);
  fs.mkdirSync(path.join(data, 'outputs', job), { recursive: true }); fs.writeFileSync(path.join(data, 'outputs', job, 'ผล ๑.txt'), 'ผลของงาน'); fs.mkdirSync(path.join(data, 'outputs', 'J-OTHERS11'), { recursive: true }); fs.writeFileSync(path.join(data, 'outputs', 'J-OTHERS11', 'x.txt'), 'ของคนอื่น');
  oldKey(app, rows("SELECT id FROM users WHERE username = 'staff'")[0].id, 'รหัส'); ok(await admin.put('/api/admin/usage', { scope: 'company', id: C, per: 'day', jobs: 900 }));
  copy = ok(await owner.post('/api/owner/backups')).backups[0].id;
});
after(() => app.stop());

test('every table is spoken for, and no column that proves who somebody is goes into the file', () => {
  const tables = rows("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'").map((t) => t.name); assert.deepEqual(tables.filter((t) => !(t in ROWS_OF)), [], 'say in ROWS_OF (owner/lab.ts) whose the rows of this table are');
  const withCompany = tables.filter((t) => rows(`PRAGMA table_info(${t})`).some((c) => c.name === 'company_id')); assert.deepEqual(withCompany.filter((t) => !ROWS_OF[t] && !['users', 'audit_log'].includes(t)), []);
  const hashes = tables.flatMap((t) => rows(`PRAGMA table_info(${t})`).filter((c) => /password|secret|token(?!s)|key_hash/.test(c.name)).map((c) => `${t}.${c.name}`)); assert.deepEqual(hashes.filter((x) => !PROVES.test(x.split('.')[1]) && !/^(?:sessions|mcp_keys|file_slots)\./.test(x) && !/tokens?_(?:in|out)|max_tokens/.test(x)), []);
  assert.ok(![...rowsOf(app.context.db, C).keys()].some((t) => ['sessions', 'mcp_keys', 'file_slots'].includes(t)));
});

test('refused before anything goes: a wrong name, somebody who is not the owner, the test company, a job that runs (the company rests then), a file that cannot be written', async () => {
  const before = others(), mine = JSON.stringify([...rowsOf(app.context.db, C)]), folders = tree(projects);
  no(await drop({ name: 'Baan' }), 400, /ให้ตรงก่อน/); for (const who of [staff, admin]) assert.equal((await who.post(`/api/owner/companies/${C}/delete`, { name: NAME })).status, 403); assert.equal((await staff.get(`/api/owner/exports/${C}`)).status, 403);
  app.context.db.exec("INSERT INTO companies (id, name, created_at, lab) VALUES ('lab', 'บริษัททดลอง', 'x', 1)"); assert.equal((await drop({ name: 'บริษัททดลอง' }, 'lab')).status, 404); no(await drop({ name: 'x' }, 'none'), 404, /ไม่พบ/);
  const [{ id }] = rows('SELECT id FROM jobs WHERE project = ? LIMIT 1', P), was = rows('SELECT state FROM jobs WHERE id = ?', id)[0].state;
  app.context.db.prepare("UPDATE jobs SET state = 'running' WHERE id = ?").run(id); no(await drop({ name: NAME }), 409, /กำลังทำอยู่.*พักบริษัทไว้ให้แล้ว/); assert.equal(ok(await owner.get('/api/owner/companies')).companies.find((c: any) => c.id === C).rests, true);
  app.context.db.prepare('UPDATE jobs SET state = ? WHERE id = ?').run(was, id); ok(await owner.post(`/api/owner/companies/${C}`, { rests: false }));
  fs.writeFileSync(path.join(data, 'exports'), 'in the way'); no(await drop({ name: NAME }), 409, /ยังอยู่ครบ/); fs.rmSync(path.join(data, 'exports')); assert.equal(ok(await owner.get('/api/owner/companies')).companies.find((c: any) => c.id === C).rests, false, 'it is open as before');
  assert.equal(JSON.stringify([...rowsOf(app.context.db, C)]), mine); assert.deepEqual(tree(projects), folders); assert.equal(JSON.stringify(JSON.parse(others()).filter(([t]: any) => !/^(?:companies|users|projects|live_versions|project_members|company_settings|notices)$/.test(t))), JSON.stringify(JSON.parse(before).filter(([t]: any) => !/^(?:companies|users|projects|live_versions|project_members|company_settings|notices)$/.test(t))));
});

test('deleted: the file is whole and opens elsewhere, no row is left, the folders lie aside, the links are only let go, the others are as they were', async () => {
  // a folder of another place of this machine, brought in by a link: it is read by nobody and touched by nobody
  const outside = path.join(app.temp, 'outside'); fs.mkdirSync(outside); fs.writeFileSync(path.join(outside, 'mine.txt'), 'x'); fs.symlinkSync(outside, path.join(projects, P, 'linked'));
  const goes = ok(await owner.get(`/api/owner/companies/${C}/goes`)), text = Object.fromEntries(rowsOf(app.context.db, C)), was = others(), mine = rows('SELECT id FROM projects WHERE company_id = ?', C).map((p) => p.id).sort(), json = path.join(projects, P, 'project.json'), info = fs.readFileSync(json, 'utf8');
  assert.ok(goes.people > 3 && goes.projects === mine.length && goes.jobs >= 1 && goes.files > 20 && goes.bytes > 1000, JSON.stringify(goes));
  const done = ok(await drop({ name: NAME })), file = path.join(data, 'exports', done.file); assert.match(done.file, /^Baan Lamai Living-\d{4}-\d\d-\d\d\.dotline-company\.zip$/); assert.equal(done.stuck, 0);
  assert.equal(fs.statSync(file).mode & 0o077, 0); assert.equal(fs.statSync(path.dirname(file)).mode & 0o077, 0); assert.deepEqual(fs.readdirSync(path.dirname(file)), [done.file], 'nothing half written stays');
  // read by another program than ours
  execFileSync('unzip', ['-tqq', file]); const out = path.join(app.temp, 'opened'); if (process.platform === 'darwin') execFileSync('ditto', ['-xk', file, out]); /* what Finder uses; the unzip of a Mac cannot write a Thai name */ else execFileSync('unzip', ['-qq', file, '-d', out]); const list = JSON.parse(fs.readFileSync(path.join(out, 'list.json'), 'utf8')), names = (await readBack(file)).map((f) => f.name);
  assert.equal(list.company, NAME); assert.equal(list.files.length + 1, names.length); assert.equal(names.filter((n) => !/^(?:tables\/|list\.json)/.test(n)).length, goes.files); assert.equal(fs.readFileSync(path.join(out, 'projects', P, 'project.json'), 'utf8'), info); assert.ok(names.some((n) => n.endsWith('/ผล ๑.txt'))); assert.ok(!names.some((n) => /linked|OTHERS/.test(n)));
  for (const [table, rowsText] of Object.entries(text)) if (table !== 'companies') assert.equal(fs.readFileSync(path.join(out, 'tables', `${table}.json`), 'utf8'), rowsText, table);
  const tables = fs.readdirSync(path.join(out, 'tables')).map((f) => fs.readFileSync(path.join(out, 'tables', f), 'utf8')).join('\n'); assert.match(tables, /คำของบ้านละมัย/); assert.doesNotMatch(tables, /scrypt\$|password_hash|token_hash|key_hash/); assert.ok(!fs.existsSync(path.join(out, 'tables', 'sessions.json')) && !fs.existsSync(path.join(out, 'tables', 'mcp_keys.json')));
  // the rows
  for (const [table, where] of Object.entries(ROWS_OF)) if (where) assert.equal(app.context.db.prepare(`SELECT COUNT(*) AS n FROM ${table} WHERE ${where}`).get({ c: C })!.n, 0, table);
  assert.deepEqual(rows('PRAGMA foreign_key_check'), []); assert.ok(rows('SELECT * FROM users WHERE company_id = ?', C).every((u) => u.active === 0 && /^gone-\d+$/.test(u.username) && u.password_hash === 'gone' && u.display_name === 'คนของบริษัทที่ลบแล้ว'));
  const gone = JSON.parse(was), now = JSON.parse(others()); for (const [i, [table, list2]] of gone.entries()) assert.deepEqual(now[i][1], list2, `rows of others in ${table}`);
  // the folders
  const aside = path.join(data, 'deleted-companies', done.to); assert.deepEqual(fs.readdirSync(aside).sort(), mine); assert.equal(fs.readFileSync(path.join(aside, P, 'project.json'), 'utf8'), info); assert.ok(mine.every((id) => !fs.existsSync(path.join(projects, id)))); assert.equal(fs.readFileSync(path.join(outside, 'mine.txt'), 'utf8'), 'x');
  assert.ok(fs.existsSync(path.join(data, 'outputs', 'J-OTHERS11', 'x.txt'))); assert.deepEqual(fs.readdirSync(path.join(data, 'outputs')), ['J-OTHERS11']);
  // its people
  assert.equal((await staff.get('/api/me')).status, 401); assert.equal((await app.anonymous().post('/api/login', { username: 'staff', password: app.passwords.staff })).status, 401); assert.equal((await app.anonymous().post('/api/login/trial', { username: 'staff' })).status, 404);
  assert.ok(!JSON.stringify(ok(await app.anonymous().get('/api/login/options'))).includes(NAME));
  // what the page and the log say, and the file from the page
  const page = ok(await owner.get('/api/owner/companies')); assert.ok(!page.companies.some((c: any) => c.id === C)); assert.deepEqual([page.gone[0].name, page.gone[0].file.name, page.gone[0].folder], [NAME, done.file, `deleted-companies/${done.to}`]);
  const got = await fetch(`${app.url}/api/owner/exports/${C}`, { headers: { cookie: owner.cookie } }); assert.equal(got.status, 200); assert.ok(Buffer.from(await got.arrayBuffer()).equals(fs.readFileSync(file))); assert.equal((await other.get(`/api/owner/exports/${C}`)).status, 403);
  no(await drop({ name: NAME }), 404, /ไม่พบ/);
});

test('without a file: said so, and nothing is written; a name that was used is free again; a start brings neither the company, its people nor its samples back', async () => {
  const made = ok(await owner.post('/api/owner/companies', { name: NAME, admin: 'คนใหม่', username: 'staff' })); assert.ok(made.id); const done = ok(await drop({ name: NAME, keep: false }, made.id)); assert.deepEqual([done.file, done.to], [null, null]); assert.equal(fs.readdirSync(path.join(data, 'exports')).length, 1);
  const { config } = app.context, folders = fs.readdirSync(projects).sort(), second = await startApp({ ...config, port: 0, samples: true });
  try { assert.deepEqual((second.context.db.prepare('SELECT id FROM companies WHERE deleted_at IS NULL AND lab = 0').all() as any[]).map((c) => c.id).includes(C), false); assert.equal(second.context.db.prepare('SELECT COUNT(*) AS n FROM users WHERE company_id = ? AND active = 1').get(C)!.n, 0); assert.ok(!second.context.companies.some((c) => c.id === C)); assert.deepEqual(fs.readdirSync(projects).sort(), folders); assert.ok(!second.context.projects().some((p) => p.company === C)); } finally { await new Promise((r) => { second.server.close(r); }); second.context.db.close(); }
});

test('a byte that changed on the disk is noticed; an older backup that is put back brings the company again, and leaves the kept file and folders where they are', async () => {
  const [file] = fs.readdirSync(path.join(data, 'exports')), whole = path.join(data, 'exports', file), bad = path.join(app.temp, 'bad.zip'), bytes = fs.readFileSync(whole); bytes[5000] ^= 1; fs.writeFileSync(bad, bytes); await assert.rejects(readBack(bad)); fs.writeFileSync(bad, bytes.subarray(0, 9000)); await assert.rejects(readBack(bad));
  const kept = tree(path.join(data, 'deleted-companies')), size = fs.statSync(whole).size; assert.equal(ok(await owner.post(`/api/owner/backups/${copy}/rehearse`)).backups.find((b: any) => b.id === copy).rehearsedOk, true);
  ok(await owner.post(`/api/owner/backups/${copy}/restore`, { name: copy })); assert.ok(ok(await owner.get('/api/owner/companies')).companies.some((c: any) => c.id === C)); assert.ok(fs.existsSync(path.join(projects, P, 'project.json')));
  const again = app.anonymous(); assert.equal(ok(await again.post('/api/login/trial', { username: 'staff' })).company, NAME); assert.equal(fs.statSync(whole).size, size); assert.deepEqual(tree(path.join(data, 'deleted-companies')), kept);
});
