// Archive and Restore (server/studio/archive.ts): a plain act of who builds a project, kept by the server. What was put away can be read and takes no change from any address; what is brought back is as it was.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { enter } from '../server/atWork.ts';
import { COMPANY_WRITES } from '../server/companyWrites.ts';
import { OWNER_ROUTES, ROUTES } from '../server/routes.ts';
import { startTestApp, type Client } from './helpers.ts';

const FAKES = path.join(import.meta.dirname, 'fakes');
let app: Awaited<ReturnType<typeof startTestApp>>, me: Client, other: Client, admin: Client, staff: Client, id: string;
const ok = (r: { status: number; data: any }) => { assert.equal(r.status, 200, JSON.stringify(r.data).slice(0, 400)); return r.data; };
const no = async (p: Promise<{ status: number; data: any }>, code: string | undefined, status = 409) => { const r = await p; assert.deepEqual([r.status, r.data.code], [status, code], JSON.stringify(r.data).slice(0, 300)); return r.data; };
const at = (x: string, what: string) => `/api/studio/projects/${x}/${what}`;
const see = async (x = id, who = me) => ok(await who.get('/api/studio/world')).projects.find((p: any) => p.id === x);
const fresh = async (name = 'Put away') => ok(await me.post('/api/projects', { name, about: '', goal: 'A goal', from: 'draft' })).id as string;
const dirOf = (x: string) => path.join(app.context.config.projectsDir, x);
const bytes = (dir: string): string => fs.readdirSync(dir, { recursive: true, encoding: 'utf8' }).sort().map((f) => { const s = fs.statSync(path.join(dir, f)); return `${f} ${s.isFile() ? `${s.mtimeMs} ${fs.readFileSync(path.join(dir, f), 'base64')}` : ''}`; }).join('\n');
const rowsOf = (x: string) => JSON.stringify(['studio_edits', 'studio_asks', 'jobs'].map((t) => app.context.db.prepare(`SELECT * FROM ${t} WHERE project = ?`).all(x)));
const step = (n: number) => ({ id: `s${n}`, name: `Step ${n}`, who: 'ai', kind: 'ai', does: 'Write.' });
const draw = async (x: string, n: number) => { const p = await see(x); return ok(await me.in(x).post('/api/studio/draft', { base: p.seen, draft: { steps: Array.from({ length: n }, (_, i) => step(i + 1)), fields: [] }, canvas: p.canvas, label: `made ${n}`, act: `Drew ${n}` })); };

before(async () => {
  app = await startTestApp({ latest: true, claudeBin: path.join(FAKES, 'claude.mjs'), codexBin: path.join(FAKES, 'codex.mjs'), pretendAi: true });
  [me, other, admin, staff] = await Promise.all((['builder', 'builder2', 'admin', 'staff'] as const).map((n) => app.login(n))); id = await fresh();
});
after(() => app.stop());

test('put away: who and when, one line in the log and in Recent activity, still there to read, and Restore gives all of it back, the way back too', async () => {
  await draw(id, 1); await draw(id, 2); await draw(id, 3); ok(await me.in(id).post('/api/studio/turn', { what: 'undo' }));
  const was = await see(), folder = bytes(dirOf(id)), rows = rowsOf(id); assert.equal(was.archived, null); assert.deepEqual([was.edits.past.length, was.edits.future.length], [2, 1]);
  const done = ok(await me.post(at(id, 'archive'))); assert.equal(done.archived.name, was.ownerName); assert.ok(Date.now() - Date.parse(done.archived.at) < 60_000);
  const now = await see(), { archived, moves, ...rest } = now, { archived: _, moves: __, ...before } = was;
  assert.deepEqual(archived, done.archived); assert.deepEqual(moves.map((m: any) => [m.text, m.name]), [['Archived the project', was.ownerName]]); assert.deepEqual(rest, before, 'all else is read as it was');
  assert.equal((app.context.db.prepare("SELECT COUNT(*) AS n FROM audit_log WHERE action = 'project.archive' AND target = ?").get(id) as { n: number }).n, 1);
  assert.equal(bytes(dirOf(id)), folder); assert.equal(rowsOf(id), rows);
  await no(me.post(at(id, 'archive')), 'archived'); // twice is not two lines
  ok(await me.post(at(id, 'restore'))); await no(me.post(at(id, 'restore')), 'not_archived');
  const back = await see(); assert.equal(back.archived, null); assert.deepEqual({ ...back, moves: 0 }, { ...was, moves: 0 }); assert.deepEqual(back.moves.map((m: any) => m.text), ['Archived the project', 'Restored the project']);
  assert.equal(bytes(dirOf(id)), folder); assert.equal(rowsOf(id), rows);
  ok(await me.in(id).post('/api/studio/turn', { what: 'redo' })); assert.equal((await see()).draft.steps.length, 3);
});

test('its owner or an editor, nobody else; and no reason is asked', async () => {
  const x = await fresh('Whose'); await no(other.post(at(x, 'archive')), undefined, 404);
  await no(admin.post(at(x, 'archive')), undefined, 403); await no(staff.post(at(x, 'archive')), undefined, 404); await no((await app.login('clinic-builder')).post(at(x, 'archive')), undefined, 404);
  ok(await admin.post(`/api/admin/projects/${x}/members`, { userId: (app.context.db.prepare("SELECT id FROM users WHERE username = 'marketing'").get() as any).id, role: 'user' }));
  assert.equal((await (await app.login('marketing')).post(at(x, 'archive'))).status, 403); assert.equal((await see(x)).archived, null);
  ok(await admin.post(`/api/admin/projects/${x}/members`, { userId: (app.context.db.prepare("SELECT id FROM users WHERE username = 'builder2'").get() as any).id, role: 'builder' }));
  ok(await other.post(at(x, 'archive'))); assert.equal((await see(x, me)).archived.name, (await see(x, other)).archived.name); ok(await me.post(at(x, 'restore')));
});

test('the emergency stop of the admin is another thing: neither ends the other by mistake', async () => {
  const x = await fresh('Stopped'), stop = (status: string, more = {}) => admin.post(`/api/admin/projects/${x}/status`, { status, ...more });
  ok(await stop('archived', { reason: 'Something is wrong here' })); await no(me.post(at(x, 'archive')), undefined); await no(me.post(at(x, 'restore')), undefined); assert.equal(await see(x), undefined, 'a stopped one is not among the archived');
  ok(await stop('active')); ok(await me.post(at(x, 'archive'))); ok(await stop('archived', { reason: 'Stop it all the same' })); await no(me.post(at(x, 'restore')), undefined);
  ok(await stop('active')); assert.equal((await see(x)).archived, null); ok(await me.post(at(x, 'archive'))); ok(await stop('active')); assert.equal((await see(x)).archived, null);
});

test('every address that writes to a project refuses one that was put away, and no byte of it moves', async () => {
  const x = 'customer-reply'; ok(await me.get('/api/studio/world')); ok(await me.post(at(x, 'archive')));
  const folder = bytes(dirOf(x)), all = () => { const { db } = app.context, out: Record<string, string> = {}; for (const { name } of db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'").all() as { name: string }[]) out[name] = JSON.stringify(db.prepare(`SELECT * FROM ${name}`).all()); return out; };
  const now = all(), fill = (p: string, project = x) => p.replace(':project', project).replace(/:\w+/g, 'x1');
  const writes = ROUTES.filter((r) => r.method !== 'GET' && !r.company && !r.onArchived); assert.ok(writes.length > 60);
  for (const r of writes) for (const who of [me, admin]) {
    const a = await who.in(x).call(r.method, fill(r.path), { words: 'x', text: 'x', base: null }); assert.deepEqual([a.status, a.data.code], [409, 'archived'], `${r.method} ${r.path} · ${JSON.stringify(a.data).slice(0, 200)}`);
  }
  assert.deepEqual(ROUTES.filter((r) => r.onArchived).map((r) => `${r.method} ${r.path}`), ['archive', 'restore', 'delete'].map((w) => `POST /api/studio/projects/:project/${w}`), 'and these are all that are open to one');
  // of the owner of the app: what names a project
  const owner = await app.login('owner'); for (const r of OWNER_ROUTES.filter((q) => q.method !== 'GET' && q.path.includes(':project'))) await no(owner.call(r.method, fill(r.path), {}), 'archived');
  // a file for its form, which comes as bytes
  const up = await fetch(`${app.url}/api/uploads?project=${x}&field=f&name=a.txt`, { method: 'POST', headers: { cookie: me.cookie, 'content-type': 'application/octet-stream' }, body: 'x' }); assert.deepEqual([up.status, (await up.json() as any).code], [409, 'archived']);
  // of the company, but about this project
  for (const r of ROUTES.filter((q) => q.method !== 'GET' && q.company && q.path.includes(':project') && q.path !== '/api/admin/projects/:project/status')) { const a = await (r.path.startsWith('/api/admin') ? admin : me).call(r.method, fill(r.path), { userId: 1, role: 'user', doors: 'web', reason: 'because' }); assert.deepEqual([a.status, a.data.code], [409, 'archived'], r.path); }
  await no(admin.put('/api/admin/usage', { scope: 'project', id: x, per: 'day', jobs: 3 }), 'archived'); await no(admin.post('/api/admin/systems', { name: 'S', project: x, kind: 'http-get' }), 'archived');
  const quiet = (t: Record<string, string>) => { const { app_starts: _, sessions: __, ...rest } = t; return rest; }; assert.deepEqual(quiet(all()), quiet(now)); assert.equal(bytes(dirOf(x)), folder);
  // and it can be read
  for (const p of ['/api/studio/world', '/api/notes', '/api/project-skills', `/api/project-files/${x}`, '/api/versions', '/api/workflow']) { const a = await me.in(x).get(p); assert.ok([200, 404].includes(a.status), `${p} ${a.status} ${JSON.stringify(a.data).slice(0, 200)}`); }
  assert.equal(ok(await me.in(x).get(`/api/project-files/${x}`)).writes, false); assert.ok((await see(x)).draft);
  const mine = ok(await me.get('/api/me')).projects.find((p: any) => p.id === x); assert.deepEqual([mine.actions, mine.mends, mine.pause.archived], [['job.readOwn'], undefined, true]);
  ok(await me.post(at(x, 'restore')));
});

test('every write of the company says which project it is about, or why it is about none', () => {
  const writes = [...new Set(ROUTES.filter((r) => r.method !== 'GET' && r.company).map((r) => r.path))].sort();
  assert.deepEqual(Object.keys(COMPANY_WRITES).sort(), writes);
  for (const p of writes.filter((q) => q.includes(':project') && !q.endsWith('/status'))) assert.equal(typeof COMPANY_WRITES[p], 'function', p);
});

test('by its row: a review, a request, a rule, a system and a key that are about a project that was put away', async () => {
  const x = await fresh('By row'), { db } = app.context, by = (db.prepare("SELECT id, company_id AS c FROM users WHERE username = 'builder'").get() as { id: number; c: string }), t = new Date().toISOString();
  db.prepare("INSERT INTO requests (company_id, kind, project, words, asked_by, asked_at) VALUES (?, 'change', ?, 'w', ?, ?)").run(by.c, x, by.id, t); const req = (db.prepare('SELECT MAX(id) AS id FROM requests').get() as any).id;
  db.prepare("INSERT INTO version_reviews (project, workflow, version, version_hash, note, sent_by, sent_at) VALUES (?, 'made', 'v1', 'h', 'n', ?, ?)").run(x, by.id, t); const rev = (db.prepare('SELECT MAX(id) AS id FROM version_reviews').get() as any).id;
  db.prepare("INSERT INTO connectors (company_id, code, name, about, kind, project, spec, made_by, made_at, updated_at) VALUES (?, 'system-9', 'n', 'a', 'http-get', ?, '{}', ?, ?, ?)").run(by.c, x, by.id, t, t);
  ok(await me.post(at(x, 'archive')));
  await no(admin.post(`/api/admin/reviews/${rev}/approve`, {}), 'archived'); await no(admin.post('/api/admin/systems/system-9/test', {}), 'archived'); await no(me.post('/api/my/mcp-keys', { apps: [x] }), 'archived'); await no(me.post('/api/my/connections', { client: 'claude', engineering: true, projects: [x] }), 'archived'); assert.ok(!ok(await me.get('/api/my/connections')).projects.some((p: any) => p.id === x), 'an archived project is not offered');
});

test('it is not put away while something of it runs or is being answered, and the reason is said', async () => {
  const x = await fresh('At work'), { db } = app.context, t = new Date().toISOString(), by = (db.prepare("SELECT id FROM users WHERE username = 'builder'").get() as any).id;
  const said = async (p: RegExp) => { assert.match((await no(me.post(at(x, 'archive')), 'working')).error, p); assert.equal((await see(x)).archived, null); };
  let done = enter(db, [x], '/api/architect/propose'); await said(/Architect is answering/); done(); done = enter(db, [x], '/api/studio/draft'); await said(/still being saved/); done();
  db.prepare("INSERT INTO jobs (id, project, message, state, created_by, created_at, updated_at) VALUES ('J-AAAAAAA2', ?, 'm', 'running', ?, ?, ?)").run(x, by, t, t); await said(/run of this project is going on/);
  db.prepare("UPDATE jobs SET state = 'queued', queued_at = ? WHERE id = 'J-AAAAAAA2'").run(t); ok(await me.post(at(x, 'archive')));
  app.context.queue.kick(); await app.context.queue.idle(); assert.equal((db.prepare("SELECT state FROM jobs WHERE id = 'J-AAAAAAA2'").get() as any).state, 'queued', 'a job in line rests');
  db.prepare("DELETE FROM jobs WHERE id = 'J-AAAAAAA2'").run();
});
