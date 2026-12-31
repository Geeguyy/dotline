// What the review of companies, roles, the log and people (C1–C3) found, one test for each point, numbered as in the review.
// The sweep over every GET route is in sweep.test.ts; the table moves (point 7) are in migrateCompanies.test.ts.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { startApp } from '../server/app.ts';
import { ROOT } from '../server/config.ts';
import { TABLES } from '../server/dbView.ts';
import { Client, isThaiSentence, projectOf, settle, startTestApp } from './helpers.ts';

type App = Awaited<ReturnType<typeof startTestApp>>;
const NO_AI = { codexBin: '/usr/bin/false', claudeBin: '/usr/bin/false' }; // never the real programs on this machine
let app: App;
before(async () => { app = await startTestApp(NO_AI); });
after(async () => { await app.stop(); });

const idOf = (username: string, on: App = app) => (on.context.db.prepare('SELECT id FROM users WHERE username = ?').get(username) as { id: number }).id;
const loginWith = async (username: string, password: string, on: App = app) => { const c = on.anonymous(); return { c, r: await c.post('/api/login', { username, password }) }; };
/** a new person with a password of their own; their client */
async function newPerson(admin: Client, username: string, role: string, on: App = app): Promise<Client> {
  const made = await admin.post('/api/admin/people', { username, displayName: `คน ${username}`, role });
  const { c } = await loginWith(username, made.data.tempPassword, on);
  assert.equal((await c.post('/api/me/password', { password: `${username}-own-password` })).status, 200);
  return c;
}

/** a second company with a project made from the same template: same workflow id, versions and cases */
async function twinProjects() {
  const twin = await startTestApp(NO_AI);
  const { dir } = projectOf(twin);
  const copy = path.join(path.dirname(dir), 'clinic-reply');
  fs.cpSync(dir, copy, { recursive: true });
  fs.writeFileSync(path.join(copy, 'project.json'), JSON.stringify({ name: 'ตอบคนไข้', about: 'สมมติ', workflow: 'draft', order: 10, company: 'clinic', owner: 'clinic-builder', members: { 'clinic-builder': 'builder', 'clinic-staff': 'user' } }));
  const { config } = twin.context;
  await twin.stop();
  return { config, copy, passwords: twin.passwords, temp: twin.temp };
}
async function reopen(config: App['context']['config'], passwords: Record<string, string>) {
  const again = await startApp({ ...config, port: 0 });
  return {
    ...again,
    async login(username: string) { const c = new Client(again.url); assert.equal((await c.post('/api/login', { username, password: passwords[username] })).status, 200); return c; },
    async stop() { await again.context.queue.idle(); await new Promise((r) => { again.server.close(r); again.server.closeAllConnections(); }); again.context.db.close(); },
  };
}

test('2 · a builder made a user builds nothing in any project; whoever owns a project is replaced first', async () => {
  const admin = await app.login('admin');
  const owns = await admin.post(`/api/admin/people/${idOf('builder')}/role`, { role: 'user' });
  assert.equal(owns.status, 409);
  assert.match(owns.data.error, /เจ้าของโปรเจกต์.*ย้ายเจ้าของก่อน/);
  const person = await newPerson(admin, 'demoted', 'builder');
  assert.equal((await admin.post('/api/admin/projects/customer-reply/members', { userId: idOf('demoted'), role: 'builder' })).status, 200);
  const mine = person.in('customer-reply');
  assert.equal((await admin.post(`/api/admin/people/${idOf('demoted')}/role`, { role: 'user' })).status, 200);
  assert.equal((await mine.put('/api/workflows/draft', { why: 'x', changes: { prompt: 'x' } })).status, 403);
  assert.equal((app.context.db.prepare("SELECT role FROM project_members WHERE user_id = ?").get(idOf('demoted')) as { role: string }).role, 'user', 'the project\'s row says the same');
  // a row left over from before says builder: the person's role in the company still decides
  app.context.db.prepare("UPDATE project_members SET role = 'builder' WHERE user_id = ?").run(idOf('demoted'));
  assert.equal((await mine.get('/api/me')).data.projects[0].role, 'user');
});

test('3 · someone taken out of a project does not come back when the app starts again; a new project still brings its people', async () => {
  const one = await startTestApp(NO_AI);
  const admin = await one.login('admin');
  assert.equal((await admin.post(`/api/admin/projects/customer-reply/members/${idOf('staff', one)}/remove`)).status, 200);
  assert.equal((await admin.post(`/api/admin/projects/customer-reply/members/${idOf('builder', one)}/remove`, { newOwner: idOf('builder2', one) })).status, 200);
  const members = (db: App['context']['db'], id: string) => db.prepare('SELECT username FROM project_members JOIN users ON users.id = user_id WHERE project_id = ? ORDER BY 1').all(id).map((r: any) => r.username);
  assert.deepEqual(members(one.context.db, 'customer-reply'), ['builder2']);
  const added = path.join(one.temp, 'projects', 'added-later');
  fs.mkdirSync(path.join(added, 'brain'), { recursive: true });
  fs.writeFileSync(path.join(added, 'project.json'), JSON.stringify({ name: 'ใหม่', about: 'สมมติ', owner: 'builder', members: { builder: 'builder', staff: 'user' } }));
  const { config } = one.context;
  await one.stop();
  const two = await reopen(config, one.passwords);
  try {
    assert.deepEqual(members(two.context.db, 'customer-reply'), ['builder2'], 'still out');
    assert.deepEqual(members(two.context.db, 'added-later'), ['builder', 'staff']);
  } finally { await two.stop(); }
});

test('4 + 5 · a test run counts for its own project only; a job whose project is gone is set aside, never run with another project', async () => {
  const twin = await twinProjects();
  const two = await reopen(twin.config, twin.passwords);
  try {
    const home = (await two.login('builder')).in('customer-reply');
    const clinic = (await two.login('clinic-builder')).in('clinic-reply');
    assert.equal((await home.post('/api/evals', { version: 'v3' })).data.passed, true);
    assert.ok((await home.get('/api/evals?version=v3')).data.latest);
    assert.equal((await clinic.get('/api/evals?version=v3')).data.latest, null, 'the other project was never tested');
    const live = await clinic.post('/api/reviews', { version: 'v3', note: 'x' });
    assert.equal(live.status, 409);
    assert.match(live.data.error, /ยังไม่เคยทดสอบ/);

    // the project's folder disappears between sending and running
    const { db, queue } = two.context;
    fs.renameSync(path.join(twin.copy, 'project.json'), path.join(twin.copy, 'project.off'));
    db.prepare("INSERT INTO jobs (id, project, message, state, created_by, created_at, updated_at, queued_at) SELECT 'J-GONE', 'clinic-reply', 'แก้วแตก', 'queued', id, '2026', '2026', '2026' FROM users WHERE username = 'clinic-staff'").run();
    queue.kick();
    await queue.idle();
    const job = db.prepare("SELECT state, error FROM jobs WHERE id = 'J-GONE'").get() as { state: string; error: string };
    assert.equal(job.state, 'held');
    assert.match(job.error, /ไม่พบโปรเจกต์ "clinic-reply".*กดลองใหม่/);
    assert.equal(db.prepare("SELECT 1 FROM runs WHERE job_id = 'J-GONE'").get(), undefined, 'nothing was drafted');
    // the folder is back: "try again" runs it with its own project
    fs.renameSync(path.join(twin.copy, 'project.off'), path.join(twin.copy, 'project.json'));
    assert.equal((await clinic.post('/api/jobs/J-GONE/retry')).status, 200);
    await queue.idle();
    assert.equal((db.prepare("SELECT state FROM jobs WHERE id = 'J-GONE'").get() as { state: string }).state, 'waiting');
  } finally { await two.stop(); }
});

test('5 · nothing in the code falls back to "the first project": the app has none outside a request, and no line picks one', () => {
  assert.equal('project' in app.context, false);
  const files = ['server', 'server/ai', 'server/steps', 'scripts'].flatMap((d) => fs.readdirSync(path.join(ROOT, d)).filter((f) => f.endsWith('.ts')).map((f) => path.join(d, f)));
  const found = files.flatMap((f) => fs.readFileSync(path.join(ROOT, f), 'utf8').split('\n').filter((line) => /\?\?\s*[\w.]*\bproject\b(?!\w|\.\w|s)/.test(line) || /[pP]rojects\([^()]*\)\s*(\[0\]|\.at\(0\))/.test(line) || /\?\?\s*FIRST_COMPANY/.test(line) && !/info\.company \?\? FIRST_COMPANY/.test(line)).map((line) => `${f}: ${line.trim()}`));
  // a project file from before companies says none, and is of the first one; and one known place: outside any request or job (a script), the AI door counts for the first company
  assert.deepEqual(found.filter((l) => !l.startsWith('server/companyScope.ts: export const currentCompany')), []);
});

test('6 · the owner\'s database page lists its columns one by one: no text that a person, a project or an AI wrote', async () => {
  const columns = Object.fromEntries(TABLES.map((t) => [t.name, t.columns]));
  const written: Record<string, string[]> = {
    jobs: ['message', 'error', 'risk_why', 'step_now'], job_questions: ['question', 'answer'], wishes: ['text'], runs: ['draft', 'feedback', 'error', 'citations', 'notes_used'],
    steps: ['name', 'detail', 'input_text', 'output_text'], approvals: ['reason', 'edited_text', 'diff'], brain_questions: ['question', 'answer', 'person_answer', 'note', 'result', 'notes_cited'],
    users: ['username', 'display_name', 'password_hash'], projects: ['name'], mcp_keys: ['label', 'key_hash', 'hint'], mcp_calls: ['client', 'tool', 'arguments', 'notes_out'],
    audit_log: ['target', 'detail'], live_versions: ['set_by'], company_settings: ['value'], settings: ['value'], eval_runs: ['results'], sessions: ['token_hash'],
  };
  for (const [table, never] of Object.entries(written)) for (const c of never) assert.ok(!columns[table].includes(c), `${table}.${c} is shown`);
  // a column added to any table later stays away until someone lists it
  const owner = await app.login('owner');
  for (const t of TABLES) app.context.db.exec(`ALTER TABLE ${t.name} ADD COLUMN added_later TEXT DEFAULT 'do-not-show'`);
  for (const t of TABLES) assert.ok(!JSON.stringify((await owner.get(`/api/owner/db/${t.name}`)).data).match(/do-not-show|added_later/), t.name);
});

test('9 · a role in a project is builder or user, nothing else; the project\'s owner is never made a user, a user never a builder', async () => {
  const admin = await app.login('admin');
  const set = (who: string, role?: string) => admin.post('/api/admin/projects/customer-reply/members', { userId: idOf(who), role });
  const roleOf = (who: string) => (app.context.db.prepare("SELECT role FROM project_members WHERE project_id = 'customer-reply' AND user_id = ?").get(idOf(who)) as { role: string }).role;
  for (const bad of ['viewer', 'admin', 'owner', undefined]) assert.equal((await set('staff', bad)).status, 400, String(bad));
  assert.equal(roleOf('staff'), 'user');
  const owner = await set('builder', 'user');
  assert.equal(owner.status, 409);
  assert.match(owner.data.error, /เลือกเจ้าของใหม่ก่อน/);
  assert.equal(roleOf('builder'), 'builder');
  assert.equal((await set('staff', 'builder')).status, 409, 'their role in the company is user');
  assert.equal(roleOf('staff'), 'user');
});

test('10 + 11 · a password of one\'s own: not the temporary one, needs the current one, closes other sessions, is in the log', async () => {
  const admin = await app.login('admin');
  const made = (await admin.post('/api/admin/people', { username: 'pass-one', displayName: 'หนึ่ง', role: 'user' })).data;
  const { c } = await loginWith('pass-one', made.tempPassword);
  const same = await c.post('/api/me/password', { password: made.tempPassword });
  assert.equal(same.status, 400);
  assert.match(same.data.error, /รหัสชั่วคราวเดิม/);
  assert.equal((await c.get('/api/me')).data.mustChangePassword, true, 'still has to set one');
  assert.equal((await c.post('/api/me/password', { password: 'first-own-password' })).status, 200, 'after a temporary password no other is asked for');

  const other = (await loginWith('pass-one', 'first-own-password')).c;
  for (const body of [{ password: 'second-own-password' }, { password: 'second-own-password', current: 'wrong-password' }]) {
    const r = await c.post('/api/me/password', body);
    assert.equal(r.status, 403);
    assert.match(r.data.error, /รหัสผ่านปัจจุบันไม่ถูก/);
  }
  assert.equal((await other.get('/api/me')).status, 200, 'nothing changed yet');
  assert.equal((await c.post('/api/me/password', { password: 'second-own-password', current: 'first-own-password' })).status, 200);
  assert.equal((await other.get('/api/me')).status, 401, 'the other session is closed');
  assert.equal((await c.get('/api/me')).status, 200, 'this one stays');
  assert.equal((await loginWith('pass-one', 'first-own-password')).r.status, 401);
  assert.equal((await loginWith('pass-one', 'second-own-password')).r.status, 200);
  const rows = (await admin.get('/api/admin/log?kind=person')).data.rows.filter((r: any) => r.action === 'person.password' && r.target === 'pass-one');
  assert.equal(rows.length, 2);
  assert.ok(!JSON.stringify(rows).includes('own-password'), 'the log never holds a password');
});

test('11 · the button that needs no password cannot set one; the owner\'s own change is in no company\'s log', async () => {
  const trial = await startTestApp({ ...NO_AI, trialLogin: true });
  try {
    const c = trial.anonymous();
    assert.equal((await c.post('/api/login/trial', { username: 'admin' })).status, 200);
    for (const body of [{ password: 'taken-over-123' }, { password: 'taken-over-123', current: trial.passwords.admin }]) {
      const r = await c.post('/api/me/password', body);
      assert.equal(r.status, 403);
      assert.ok(isThaiSentence(r.data.error));
    }
    const admin = await trial.login('admin'); // the real password still works
    // also when the account has a temporary password waiting
    assert.equal((await admin.post(`/api/admin/people/${idOf('staff', trial)}/temp-password`)).status, 200);
    const s = trial.anonymous();
    assert.equal((await s.post('/api/login/trial', { username: 'staff' })).data.mustChangePassword, true);
    assert.equal((await s.post('/api/me/password', { password: 'taken-over-123' })).status, 403);
    const owner = await trial.login('owner');
    assert.equal((await owner.post('/api/me/password', { password: 'owner-new-password', current: trial.passwords.owner })).status, 200);
    assert.ok(!JSON.stringify((await admin.get('/api/admin/log')).data.rows).includes('เจ้าของแอป'));
  } finally { await trial.stop(); }
});

test('12 · an MCP key stops working while its person has a temporary password, and works again after they set their own', async () => {
  const admin = await app.login('admin');
  const person = (await admin.post('/api/admin/people', { username: 'key-one', displayName: 'คีย์', role: 'admin' })).data;
  const { key } = (await admin.post('/api/mcp-keys', { userId: person.person.id, label: 'ทดสอบ' })).data;
  const read = async () => (await app.anonymous().call('POST', '/api/mcp/call', { tool: 'brain_map', client: 'x', arguments: {} }, { authorization: `Bearer ${key}` })).status;
  assert.equal(await read(), 401);
  const { c } = await loginWith('key-one', person.tempPassword);
  assert.equal((await c.post('/api/me/password', { password: 'key-one-password' })).status, 200);
  assert.equal(await read(), 200);
  assert.equal((await admin.post(`/api/admin/people/${person.person.id}/temp-password`)).status, 200);
  assert.equal(await read(), 401);
});

test('13 · the log also has: AI settings and money, MCP keys, a new draft version, a new test case', async () => {
  const admin = await app.login('admin');
  const builder = (await app.login('builder')).in('customer-reply');
  const kinds = async () => (await admin.get('/api/admin/log')).data.rows as { action: string; target: string; detail: any; actor: string; what: string }[];
  assert.equal((await admin.put('/api/ai/settings', { allowed: ['claude'], apiDailyCapUsd: 5 })).status, 200);
  let [top] = await kinds();
  assert.equal(top.action, 'ai.settings');
  assert.deepEqual(top.detail, { from: { allowed: ['claude', 'codex'], apiDailyCapUsd: 0 }, to: { allowed: ['claude'], apiDailyCapUsd: 5 } });
  // one of the two is wrong: nothing changes, and nothing is logged
  assert.equal((await admin.put('/api/ai/settings', { allowed: ['codex'], apiDailyCapUsd: 5000 })).status, 400);
  assert.deepEqual((await admin.get('/api/ai/settings')).data.allowed, ['claude']);
  const made = (await admin.post('/api/mcp-keys', { userId: idOf('builder'), label: 'เครื่องบ้าน' })).data;
  assert.equal((await admin.post(`/api/mcp-keys/${made.id}/revoke`)).status, 200);
  const version = await builder.put('/api/workflows/draft', { why: 'ลองคำสั่งใหม่', changes: { maxLength: 400 } });
  assert.equal(version.status, 200);
  assert.equal((await builder.post('/api/evals/cases', { message: 'ข้อความใหม่', reply: 'คำตอบใหม่', expect: 'pass', name: 'เคสใหม่' })).status, 200);
  const rows = (await kinds()).filter((r) => !r.action.startsWith('person.') && !r.action.startsWith('project.'));
  assert.deepEqual(rows.slice(0, 4).map((r) => r.action), ['workflow.case', 'version.draft', 'mcp.cancel', 'mcp.make']);
  assert.equal(rows[1].target, `customer-reply/${version.data.id}`);
  assert.equal(rows[1].detail.why, 'ลองคำสั่งใหม่');
  assert.equal(rows[3].target, 'เครื่องบ้าน');
  assert.ok(!JSON.stringify(rows).includes(made.key), 'never the key');
  for (const r of rows) assert.ok(isThaiSentence(r.what) && r.actor, r.action);
});

test('14 · a row of the log cannot be written over with INSERT OR REPLACE either; new rows still go in', () => {
  const { db } = app.context;
  const first = db.prepare('SELECT * FROM audit_log ORDER BY id LIMIT 1').get() as { id: number; target: string };
  const count = () => (db.prepare('SELECT COUNT(*) AS n FROM audit_log').get() as { n: number }).n;
  const n = count();
  assert.throws(() => db.prepare("INSERT OR REPLACE INTO audit_log (id, company_id, action, target, at) VALUES (?, 'home', 'x', 'overwritten', 'x')").run(first.id), /เขียนทับไม่ได้/);
  assert.deepEqual(db.prepare('SELECT * FROM audit_log WHERE id = ?').get(first.id), first as any);
  db.exec("INSERT INTO audit_log (id, company_id, action, target, at) VALUES (-1, 'home', 'x', 'x', 'x')"); // an odd id by hand must not stop the log
  db.exec("INSERT INTO audit_log (company_id, action, target, at) VALUES ('home', 'x', 'x', 'x')");
  assert.equal(count(), n + 2);
});

test('15 · an admin of a company with no project yet reaches the back office; a builder in no project is refused, not "not found"', async () => {
  const { db } = app.context;
  const admin = await app.login('admin');
  const newAdmin = await newPerson(admin, 'third-admin', 'admin');
  const newBuilder = await newPerson(admin, 'third-builder', 'builder');
  assert.equal((await newBuilder.get('/api/admin/people')).status, 403, 'in a company with projects, but in none of them');
  db.exec("INSERT INTO companies (id, name, created_at) VALUES ('third', 'บริษัทที่สาม', 'now')");
  db.exec("UPDATE users SET company_id = 'third' WHERE username LIKE 'third-%'");
  const people = await newAdmin.get('/api/admin/people');
  assert.equal(people.status, 200, JSON.stringify(people.data));
  assert.deepEqual(people.data.map((p: any) => p.username).sort(), ['third-admin', 'third-builder']);
  for (const url of ['/api/admin/log']) assert.equal((await newAdmin.get(url)).status, 200, url);
  assert.equal((await newAdmin.post('/api/admin/people', { username: 'third-staff', displayName: 'คนใหม่', role: 'user' })).status, 200);
  assert.equal((await newBuilder.get('/api/admin/people')).status, 403);
});

test('16 · queue numbers count the person\'s own company only', async () => {
  const twin = await twinProjects();
  const two = await reopen(twin.config, twin.passwords);
  try {
    const { db } = two.context;
    const add = (id: string, project: string, who: string, state: string, at: string) => db.prepare('INSERT INTO jobs (id, project, message, state, created_by, created_at, updated_at, queued_at) SELECT ?, ?, ?, ?, id, ?, ?, ? FROM users WHERE username = ?').run(id, project, 'ข้อความ', state, at, at, at, who);
    // the worker is not woken: the rows stay as they are
    add('J-H1', 'customer-reply', 'staff', 'running', '2026-01-01');
    for (const n of [2, 3, 4]) add(`J-H${n}`, 'customer-reply', 'staff', 'queued', `2026-01-0${n}`);
    add('J-C1', 'clinic-reply', 'clinic-staff', 'queued', '2026-01-05');
    add('J-C2', 'clinic-reply', 'clinic-staff', 'queued', '2026-01-06');
    const clinic = (await two.login('clinic-staff')).in('clinic-reply');
    assert.equal((await clinic.get('/api/jobs/J-C1')).data.queuePosition, 1);
    assert.equal((await clinic.get('/api/jobs/J-C2')).data.queuePosition, 2);
    assert.deepEqual((await clinic.get('/api/jobs')).data.map((j: any) => j.queuePosition).sort(), [1, 2]);
    const home = (await two.login('staff')).in('customer-reply');
    assert.equal((await home.get('/api/jobs/J-H4')).data.queuePosition, 4);
    db.exec("UPDATE jobs SET state = 'held'");
  } finally { await two.stop(); }
});

test('17 · a badly written project header or address is the sender\'s mistake (400), not the server\'s (500)', async () => {
  const admin = await app.login('admin');
  const header = await admin.call('GET', '/api/jobs', undefined, { 'x-touchstone-project': '%E0%A4%A' });
  assert.equal(header.status, 400);
  assert.ok(isThaiSentence(header.data.error));
  for (const url of ['/api/jobs/%E0%A4%A', '/api/files/%E0%A4%A/x.png']) assert.equal((await admin.get(url)).status, 400, url);
  await settle(app);
});
