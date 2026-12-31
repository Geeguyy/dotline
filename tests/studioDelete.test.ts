// Delete permanently (server/projectDelete.ts): the one press that nobody can take back. Only its owner, only what was put away, only as it was seen; all of it or nothing; and no byte of anything else.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { startApp } from '../server/app.ts';
import { enter } from '../server/atWork.ts';
import { TOOLS } from '../server/mcpTools.ts';
import { JOB_TOOLS } from '../server/capability/tools.ts';
import { alone } from '../server/owner/backup.ts';
import { asideOf, KEPT, ROWS_OF_PROJECT } from '../server/projectDelete.ts';
import { startTestApp, type Client } from './helpers.ts';

const FAKES = path.join(import.meta.dirname, 'fakes'), OVER = { latest: true, claudeBin: path.join(FAKES, 'claude.mjs'), codexBin: path.join(FAKES, 'codex.mjs'), pretendAi: true };
let app: Awaited<ReturnType<typeof startTestApp>>, me: Client, other: Client, admin: Client, by: { id: number; company: string };
const ok = (r: { status: number; data: any }) => { assert.equal(r.status, 200, JSON.stringify(r.data).slice(0, 400)); return r.data; };
const no = async (p: Promise<{ status: number; data: any }>, code: string | undefined, status = 409) => { const r = await p; assert.deepEqual([r.status, r.data.code], [status, code], JSON.stringify(r.data).slice(0, 300)); return r.data; };
const at = (x: string, what: string) => `/api/studio/projects/${x}/${what}`, db = () => app.context.db, data = () => app.context.config.dataDir, homes = () => app.context.config.projectsDir, dirOf = (x: string) => path.join(homes(), x);
const look = async (x: string) => ok(await me.get(at(x, 'delete'))), press = (x: string, body: object, who = me) => who.post(at(x, 'delete'), body);
const put = (file: string, text: string) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, text); };
const fresh = async (name: string, away = true) => { const id = ok(await me.post('/api/projects', { name, about: 'About', goal: 'Goal', from: 'draft' })).id as string; put(path.join(dirOf(id), 'brain', 'One.md'), `# One\n\nA note of ${name}.`); if (away) ok(await me.post(at(id, 'archive'))); return id; };
const gone = async (x: string) => { const l = await look(x); assert.equal(l.why, null); return ok(await press(x, { name: l.name, print: l.print })); };

type Table = Map<number, string>;
const tables = (): string[] => (db().prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all() as { name: string }[]).map((t) => t.name);
/** every row of the whole database, as it stands */
const all = (): Map<string, Table> => new Map(tables().map((t) => [t, new Map((db().prepare(`SELECT rowid AS "rowid!", * FROM ${t}`).all() as Record<string, unknown>[]).map((r) => [Number(r['rowid!']), JSON.stringify(r)]))]));
/** every file under a folder: name, length, time and bytes; a link by what it says */
const under = (dir: string, at = ''): string[] => fs.readdirSync(path.join(dir, at), { withFileTypes: true }).flatMap((e) => { const f = path.join(at, e.name); return e.isDirectory() ? [f, ...under(dir, f)] : [f]; }); // `recursive` of node goes into links
const tree = (dir: string, skip: (f: string) => boolean = () => false): string[] => (!fs.existsSync(dir) ? [] : under(dir).sort().filter((f) => !skip(f)).map((f) => { const s = fs.lstatSync(path.join(dir, f)); return `${f} ${s.isSymbolicLink() ? `→ ${fs.readlinkSync(path.join(dir, f))}` : s.isFile() ? `${s.mtimeMs} ${fs.readFileSync(path.join(dir, f), 'base64')}` : 'dir'}`; }));
const whole = (x: string) => JSON.stringify([tree(dirOf(x)), [...all()].filter(([t]) => !['audit_log', 'app_starts', 'sessions'].includes(t)).map(([t, r]) => [t, [...r]])]);

/** one row in every table that a project can have one in, made from the schema itself: a new table, or a new column, is met here without being told */
function rowsFor(p: string, tag: string, skip: string[] = []): Map<string, number[]> {
  const made = new Map<string, number[]>(), idOf = new Map<string, unknown>(), left = Object.keys(ROWS_OF_PROJECT).filter((t) => t !== 'projects' && t !== 'project_members' && !skip.includes(t)), sql = (t: string) => (db().prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = ?").get(t) as { sql: string }).sql;
  const OWN: Record<string, Record<string, unknown>> = { quotas: { scope: 'project', scope_id: p }, studio_sessions: { ended_at: 'x' }, brain_questions: { scope: p }, mcp_calls: { app: p, arguments: '{}', notes_out: '[]' }, requests: { data: '{}' }, matters: { kind: 'report' }, made_versions: { tool: tag, version: 1 }, made_results: { tool: tag, version: 1 }, made_approvals: { tool: tag, version: 1 }, made_runs: { tool: tag, version: 1 }, made_tools: { id: tag }, jobs: { id: `J-${tag}`, state: 'waiting' }, uploads: { id: `U-${tag}` }, batches: { state: 'paused' }, schedules: { state: 'off' }, studio_talks: { held: '{}', asks: '[]' }, studio_tests: { state: 'done', version: '{}' }, studio_test_cases: { held: '{}' }, job_tasks: { state: 'done' }, compare_runs: { state: 'done' }, notices: { user_id: null }, app_grants: { dept: 'x', user_id: null } };
  const POINTS: Record<string, string> = { job_id: 'jobs', batch_id: 'batches', connector_id: 'connectors', task_id: 'job_tasks' };
  for (let round = 0; left.length; round += 1) {
    assert.ok(round < 20, `no row could be made for ${left.join(', ')}`);
    for (const t of [...left]) {
      const fks = db().prepare(`PRAGMA foreign_key_list(${t})`).all() as { table: string; from: string }[], cols = db().prepare(`PRAGMA table_info(${t})`).all() as { name: string; type: string; notnull: number; pk: number; dflt_value: unknown }[], text = sql(t), row: Record<string, unknown> = {};
      const need = (c: string) => (t === 'compare_cells' && c === 'run_id' ? 'compare_runs' : t === 'agent_run_steps' && c === 'run_id' ? 'agent_runs' : c === 'run_id' && t !== 'studio_edits' && t !== 'studio_asks' ? 'runs' : POINTS[c] ?? fks.find((f) => f.from === c)?.table);
      const waits = cols.some((c) => { const n = need(c.name); return n && n !== t && left.includes(n) && c.notnull; }); if (waits) continue;
      for (const c of cols) {
        const n = need(c.name), one = new RegExp(`\\b${c.name}\\b[^,]*?CHECK\\s*\\(\\s*${c.name}\\s+IN\\s*\\(\\s*('[^']*'|\\d+)`, 'i').exec(text)?.[1];
        if (OWN[t] && c.name in OWN[t]) row[c.name] = OWN[t][c.name];
        else if (c.name === 'project' || c.name === 'project_id') row[c.name] = p;
        else if (c.name === 'company_id') row[c.name] = by.company;
        else if (n === 'users') row[c.name] = by.id;
        else if (n === 'mcp_keys') row[c.name] = 'K-0';
        else if (n && idOf.has(n)) row[c.name] = idOf.get(n);
        else if (n) row[c.name] = null;
        else if (c.pk && /INT/.test(c.type) && cols.filter((k) => k.pk).length === 1) continue;
        else if (one) row[c.name] = one.startsWith("'") ? one.slice(1, -1) : Number(one);
        else if (!c.notnull && !c.pk) continue;
        else row[c.name] = /INT|REAL/.test(c.type) ? 1 : `${tag}-${t}-${c.name}`;
      }
      const names = Object.keys(row), r = db().prepare(`INSERT INTO ${t} (${names.map((k) => `"${k}"`).join(', ')}) VALUES (${names.map(() => '?').join(', ')})`).run(...names.map((k) => row[k]) as never[]);
      made.set(t, [Number(r.lastInsertRowid)]); const id = cols.some((c) => c.name === 'id') ? (db().prepare(`SELECT id FROM ${t} WHERE rowid = ?`).get(r.lastInsertRowid) as { id: unknown }).id : null; idOf.set(t, id); left.splice(left.indexOf(t), 1);
    }
  }
  return made;
}
/** and something in every place of the disk that has files of a project */
function filesFor(p: string, tag: string): void {
  const upload = (db().prepare('SELECT id FROM uploads WHERE project = ?').get(p) as { id: string }).id, tried = (db().prepare('SELECT id FROM tool_tries WHERE project = ?').get(p) as { id: number }).id;
  for (const f of [`outputs/J-${tag}/a.txt`, `work/J-${tag}/in/b.txt`, `uploads/${upload}`, `tries/${tried}/c.txt`, `compare/${p}-v1-v2.json`, `allowed/${p}.run.json`, `made/tries/${p}~r1/d.txt`]) put(path.join(data(), f), `${tag} ${f}`);
  const note = (e: string, file: string | null) => put(path.join(path.dirname(homes()), 'Deleted', e, 'deleted.json'), JSON.stringify({ by: 'builder', at: 'x', company: by.company, project: p, path: file }));
  note(`20260101-000000__${p}__part`, 'brain/Two.md'); put(path.join(path.dirname(homes()), 'Deleted', `20260101-000000__${p}__part`, 'brain', 'Two.md'), 'two');
}

before(async () => {
  app = await startTestApp(OVER); [me, other, admin] = await Promise.all((['builder', 'builder2', 'admin'] as const).map((n) => app.login(n)));
  by = db().prepare("SELECT id, company_id AS company FROM users WHERE username = 'builder'").get() as typeof by; ok(await me.get('/api/studio/world'));
  db().prepare("INSERT INTO mcp_keys (id, user_id, label, key_hash, hint, created_by, created_at, expires_at, scopes) VALUES ('K-0', ?, 'A key of somebody', 'h0', 'h', ?, 'x', '2999-01-01', '[\"brain:read\"]')").run(by.id, by.id);
});
let again = false; // the app was started again in here: what `stop` of the helper knows is the first one
after(async () => { if (!again) return app.stop(); await app.context.queue.idle(); await new Promise((r) => { app.server.close(r); app.server.closeAllConnections(); }); app.context.db.close(); fs.rmSync(app.temp, { recursive: true, force: true }); });

test('every table of the app is either in the list of what goes, or said to stay and why; and none that names a project is said to stay', () => {
  const real = tables(); assert.deepEqual([...Object.keys(ROWS_OF_PROJECT), ...Object.keys(KEPT)].sort(), real); assert.equal(Object.keys(ROWS_OF_PROJECT).filter((t) => t in KEPT).length, 0);
  for (const t of Object.keys(KEPT)) {
    const cols = (db().prepare(`PRAGMA table_info(${t})`).all() as { name: string }[]).map((c) => c.name), fks = (db().prepare(`PRAGMA foreign_key_list(${t})`).all() as { table: string }[]).map((f) => f.table);
    assert.deepEqual(cols.filter((c) => /project|^job|^scope$|^scope_id$/.test(c)), [], t); assert.deepEqual(fks.filter((f) => f in ROWS_OF_PROJECT), [], t);
  }
});

test('two projects side by side, each with a row in every table and a file in every place: one goes whole, and not a byte of the other, or of anything else, is another', async () => {
  const a = await fresh('The one that goes'), b = await fresh('The one that stays', false), c = await fresh(`Third`, false), outside = path.join(app.temp, 'outside'); put(path.join(outside, 'mine.txt'), 'not of the app');
  const made = rowsFor(a, 'AAAA2222', ['app_grants', 'live_versions']); rowsFor(b, 'BBBB3333'); filesFor(a, 'AAAA2222'); filesFor(b, 'BBBB3333');
  put(path.join(data(), 'compare', `${a}-v1-v2-v3.json`), 'of a project whose name only begins alike'); put(path.join(data(), 'allowed', `${a}-x.run.json`), 'so is this');
  fs.symlinkSync(outside, path.join(dirOf(a), 'media')); fs.symlinkSync(path.join(outside, 'mine.txt'), path.join(dirOf(a), 'brain', 'Linked.md')); // links in it go, what they point at stays
  db().prepare("INSERT INTO company_settings (company_id, key, value, updated_at) VALUES (?, 'releasePolicy', ?, 'x')").run(by.company, JSON.stringify({ mode: 'risk', projects: [b, a] }));
  // two conversations: the one that stands, and one that was deleted and still can come back
  const l = await look(a); assert.equal(l.why, null); assert.deepEqual([l.name, l.numbers.steps, l.numbers.notes, l.numbers.conversations, l.numbers.messages, l.numbers.runs], ['The one that goes', 0, 1, 2, 2, 4]);
  const was = all(), others = (f: string) => f.includes(a) && !f.includes(`${a}-v1-v2-v3`) && !f.includes(`${a}-x.`), mine = (f: string) => others(f) || f.includes('J-AAAA2222') || f.includes('U-AAAA2222') || f.startsWith(`tries/${(db().prepare('SELECT id FROM tool_tries WHERE project = ?').get(a) as any)?.id ?? triedA}`), triedA = (db().prepare('SELECT id FROM tool_tries WHERE project = ?').get(a) as any).id;
  const noDb = (f: string) => /dotline\.db|^logs/.test(f), disk = () => [tree(homes(), mine), tree(data(), (f) => noDb(f) || mine(f)), tree(path.join(path.dirname(homes()), 'Deleted'), mine), tree(outside)], before = disk(), counted = [tree(homes()), tree(data(), noDb), tree(path.join(path.dirname(homes()), 'Deleted'))].flat().filter(mine).filter((f) => !f.endsWith(' dir')).length;
  assert.equal(l.numbers.files, counted, 'the number of files that was said is the number that goes');
  const r = ok(await press(a, { name: l.name, print: l.print })); assert.deepEqual([r.ok, r.left, r.numbers], [true, false, l.numbers]);
  const now = all(), went: string[] = [], came: string[] = [];
  for (const [t, rows] of was) for (const [id, row] of rows) {
    const left = now.get(t)!.get(id);
    if (left === undefined) { went.push(t); assert.ok(row.includes(a) || made.get(t)?.includes(id), `${t}: a row that is not of it is gone: ${row}`); }
    else if (t === 'company_settings' && row.includes('releasePolicy') && row.includes(a)) assert.deepEqual(JSON.parse(JSON.parse(left).value), { mode: 'risk', projects: [b] });
    else assert.equal(left, row, t);
  }
  for (const [t, rows] of now) for (const [id, row] of rows) if (!was.get(t)!.has(id)) came.push(`${t} ${row}`);
  assert.deepEqual([...new Set(went)].sort(), Object.keys(ROWS_OF_PROJECT).filter((t) => !['app_grants', 'live_versions'].includes(t)).sort(), 'a row of every table went');
  assert.equal(came.length, 1); const line = JSON.parse(came[0].slice('audit_log '.length)); assert.deepEqual([line.action, line.target, line.actor_id, JSON.parse(line.detail)], ['project.delete', a, by.id, { name: 'The one that goes', numbers: l.numbers }]);
  for (const [t, rows] of now) if (t !== 'audit_log') for (const row of rows.values()) assert.ok(!row.includes(a) && !row.includes('AAAA2222'), `${t} still names it: ${row}`);
  assert.deepEqual(disk(), before); assert.deepEqual([tree(homes()), tree(data(), noDb), tree(path.join(path.dirname(homes()), 'Deleted'))].flat().filter(mine), []); assert.equal(fs.existsSync(path.join(data(), `deleting-${a}.json`)), false);
  assert.equal(db().prepare('PRAGMA foreign_key_check').get(), undefined);
  // and the pages that look back over everything still open
  for (const p of ['/api/admin/log', '/api/admin/projects', '/api/admin/usage', '/api/admin/access', '/api/release-policy']) assert.ok([200, 404].includes((await admin.get(p)).status), p);
  const list = ok(await me.get('/api/studio/world')).projects.map((p: any) => p.id); assert.ok(!list.includes(a) && list.includes(b) && list.includes(c)); await no(me.get(at(a, 'delete')), undefined, 404);
});

test('who: its owner alone. Not an editor, not the admin, not somebody else', async () => {
  const x = await fresh('Mine', false), id2 = (db().prepare("SELECT id FROM users WHERE username = 'builder2'").get() as any).id; await no(press(x, { name: 'Mine' }, other), undefined, 404);
  ok(await admin.post(`/api/admin/projects/${x}/members`, { userId: id2, role: 'builder' })); ok(await other.post(at(x, 'archive'))); const l = await look(x), was = whole(x);
  await no(other.get(at(x, 'delete')), 'not_yours', 403); await no(press(x, { name: 'Mine', print: l.print }, other), 'not_yours', 403); assert.equal((await press(x, { name: 'Mine', print: l.print }, admin)).status, 403); assert.equal((await press(x, { name: 'Mine', print: l.print }, await app.login('owner'))).status, 404);
  assert.equal((await press(x, { name: 'Mine', print: l.print }, app.anonymous())).status, 401); assert.equal(whole(x), was);
  // the address says which project: the page's own header moves nothing to another one
  const y = await fresh('Not this one'); ok(await press(x, { name: 'Mine', print: l.print }, me.in(y))); assert.ok(fs.existsSync(dirOf(y)));
});

test('no agent has a way to it', () => { for (const t of [...TOOLS, ...JOB_TOOLS]) assert.doesNotMatch(`${t.name} ${t.description}`.replace(/Nothing here[^.]*\./g, ''), /delete|archive|remove/i); });

test('only what was put away, under its very name, and as it was seen: everything else changes nothing', async () => {
  const x = await fresh('Same Name', false); await no(press(x, { name: 'Same Name', print: 'x' }), 'not_archived'); assert.match((await look(x)).why, /Archive this project first/);
  ok(await admin.post(`/api/admin/projects/${x}/status`, { status: 'archived', reason: 'Something is wrong' })); assert.ok((await press(x, { name: 'Same Name' })).status >= 400); ok(await admin.post(`/api/admin/projects/${x}/status`, { status: 'active' }));
  ok(await me.post(at(x, 'archive'))); const l = await look(x), was = whole(x);
  for (const name of ['same name', 'Same Name ', '', undefined, null, 'Same', ['Same Name']]) await no(press(x, { name, print: l.print }), 'wrong_name', 400);
  await no(press(x, { name: l.name }), 'changed'); assert.equal(whole(x), was);
  put(path.join(dirOf(x), 'brain', 'New.md'), 'came by hand'); const r = await no(press(x, { name: l.name, print: l.print }), 'changed'); assert.equal(r.look.numbers.notes, 2); assert.equal(r.look.print, (await look(x)).print); assert.ok(fs.existsSync(dirOf(x)));
  db().prepare("INSERT INTO plan_switches (project, target, off, changed_by, changed_at) VALUES (?, 't', 1, ?, 'x')").run(x, by.id); await no(press(x, { name: l.name, print: r.look.print }), 'changed'); await gone(x);
});

test('nothing running, no version in use, no access or key open, no other project that uses a tool made here: each is said, with its name', async () => {
  const x = await fresh('Held back'), y = await fresh('The other one', false), d = db(), t = new Date().toISOString();
  const said = async (code: string, words: RegExp) => { const l = await look(x), was = whole(x); assert.equal(l.code, code); assert.match(l.why, words); assert.match((await no(press(x, { name: l.name, print: l.print }), code)).error, words); assert.equal(whole(x), was); };
  const done = enter(d, [x], '/api/architect/ask'); await said('working', /Architect is answering/); done();
  d.prepare("INSERT INTO jobs (id, project, message, state, created_by, created_at, updated_at) VALUES ('J-RUNNING2', ?, 'm', 'running', ?, ?, ?)").run(x, by.id, t, t); await said('working', /run of this project/); d.prepare("UPDATE jobs SET state = 'waiting' WHERE id = 'J-RUNNING2'").run();
  d.prepare("INSERT INTO live_versions (project, workflow, version, set_by, set_at) VALUES (?, 'made', 'v3', 'x', 'x')").run(x); await said('in_use', /Version v3/); d.prepare('DELETE FROM live_versions WHERE project = ?').run(x);
  d.prepare("INSERT INTO app_grants (company_id, project, dept, door, set_by, set_at) VALUES (?, ?, 'sales', 'web', ?, 'x')").run(by.company, x, by.id); await said('granted', /One access/); d.prepare('DELETE FROM app_grants WHERE project = ?').run(x);
  d.prepare("INSERT INTO mcp_keys (id, user_id, label, key_hash, hint, created_by, created_at, expires_at, scopes) VALUES ('K-1', ?, 'My laptop', 'h', 'h', ?, 'x', '2999-01-01', ?)").run(by.id, by.id, JSON.stringify([`capability:${x}:run`])); await said('key_open', /My laptop/); d.prepare("UPDATE mcp_keys SET revoked_at = 'x' WHERE id = 'K-1'").run();
  d.prepare("INSERT INTO made_tools (company_id, id, project_id, requirement, created_by, created_at) VALUES (?, 'counter', ?, '', ?, 'x')").run(by.company, x, by.id);
  const flow = path.join(dirOf(y), 'draft', 'flow.json'), had = fs.readFileSync(flow); fs.writeFileSync(flow, JSON.stringify({ steps: [{ id: 's1', tool: 'made:counter@1' }] })); assert.deepEqual((await look(x)).code, 'used_elsewhere'); await said('used_elsewhere', /The other one/); fs.writeFileSync(flow, had);
  d.prepare("INSERT INTO made_runs (id, company_id, tool, version, print, project_id, sort, inputs, ms, ended, at) VALUES ('M-1', ?, 'counter', 1, 'p', ?, 'job', '{}', 1, 'done', 'x')").run(by.company, y); await said('used_elsewhere', /The other one/); d.prepare("DELETE FROM made_runs WHERE id = 'M-1'").run();
  let free = () => {}; const backup = alone('backup', 'x', () => new Promise<void>((r) => { free = r; })); await said('app_busy', /backup/); free(); await backup;
  await gone(x); assert.equal(d.prepare("SELECT 1 FROM made_tools WHERE id = 'counter'").get(), undefined);
});

test('a folder that lies elsewhere, or is a link, is not touched', async () => {
  const x = await fresh('Elsewhere'), far = path.join(app.temp, 'far'); fs.renameSync(dirOf(x), far); fs.symlinkSync(far, dirOf(x)); const was = tree(far), l = await me.get(at(x, 'delete')), r = await press(x, { name: 'Elsewhere', print: l.data.print ?? 'x' });
  assert.ok(r.status >= 400); assert.deepEqual(tree(far), was); assert.ok(db().prepare('SELECT 1 FROM projects WHERE id = ?').get(x)); fs.unlinkSync(dirOf(x)); fs.renameSync(far, dirOf(x));
  const away = path.join(app.temp, 'far-outputs'), here = path.join(data(), 'outputs'), kept = path.join(app.temp, 'outputs-kept'); fs.mkdirSync(away); if (fs.existsSync(here)) fs.renameSync(here, kept); fs.symlinkSync(away, here);
  assert.equal((await look(x)).code, 'elsewhere'); await no(press(x, { name: 'Elsewhere', print: (await look(x)).print }), 'elsewhere'); fs.unlinkSync(here); if (fs.existsSync(kept)) fs.renameSync(kept, here); await gone(x);
});

test('the disk or the database fails in the middle: all is there as before, and the next press goes through', async () => {
  const x = await fresh('Fails', false); rowsFor(x, 'CCCC4444', ['app_grants', 'live_versions']); filesFor(x, 'CCCC4444'); ok(await me.post(at(x, 'archive'))); const l = await look(x), was = whole(x), send = () => press(x, { name: l.name, print: l.print });
  const quiet = console.error; console.error = () => {}; try {
    fs.chmodSync(homes(), 0o555); try { await no(send(), 'failed'); } finally { fs.chmodSync(homes(), 0o755); } assert.equal(whole(x), was); assert.equal(fs.existsSync(path.join(data(), `deleting-${x}.json`)), false);
    for (const t of ['steps', 'jobs', 'projects']) { db().exec(`CREATE TRIGGER stop_it BEFORE DELETE ON ${t} BEGIN SELECT RAISE(ABORT, 'the disk is full'); END`); await no(send(), 'failed'); db().exec('DROP TRIGGER stop_it'); assert.equal(whole(x), was, t); assert.equal(fs.existsSync(asideOf(homes(), x)), false); }
    db().exec("CREATE TRIGGER stop_it BEFORE INSERT ON audit_log WHEN NEW.action = 'project.delete' BEGIN SELECT RAISE(ABORT, 'no line'); END"); await no(send(), 'failed'); db().exec('DROP TRIGGER stop_it'); assert.equal(whole(x), was, 'no delete without its line in the log');
  } finally { console.error = quiet; }
  assert.equal((await look(x)).print, l.print); ok(await send()); assert.equal(fs.existsSync(dirOf(x)), false);
});

test('stopped dead in the middle: moved aside but not deleted, it is back at the next start; deleted but not erased, the rest goes at the next start', async () => {
  const x = await fresh('Stopped at the move', false), y = await fresh('Stopped at the rows', false), z = await fresh('Beside them', false); rowsFor(x, 'DDDD5555', ['app_grants', 'live_versions']); filesFor(x, 'DDDD5555'); rowsFor(y, 'EEEE6666', ['app_grants', 'live_versions']); filesFor(y, 'EEEE6666'); for (const p of [x, y]) ok(await me.post(at(p, 'archive')));
  const setup = path.join(app.temp, 'stop.json'), { config } = app.context, user = { id: by.id, username: 'builder', displayName: 'b', role: 'builder', companyId: by.company }, start = async () => { again = true; const next = await startApp({ ...config, port: 0 }); Object.assign(app, { server: next.server, context: next.context, url: next.url }); me = await signIn(); };
  const signIn = async () => { const c = app.anonymous(); c.url = app.url; ok(await c.post('/api/login', { username: 'builder', password: app.passwords.builder })); return c; };
  const stop = async () => { await app.context.queue.idle(); await new Promise((r) => { app.server.close(r); app.server.closeAllConnections(); }); app.context.db.close(); }, die = (project: string, where: string) => { fs.writeFileSync(setup, JSON.stringify({ config: { ...config, port: 0 }, project, user })); const r = spawnSync(process.execPath, [path.join(FAKES, 'stopped.mjs'), setup, where], { encoding: 'utf8' }); assert.equal(r.signal, 'SIGKILL', r.stdout + r.stderr); };
  const beside = tree(dirOf(z)), was = tree(dirOf(x)), rows = (p: string) => JSON.stringify([...all()].flatMap(([t, r]) => [...r.values()].filter((v) => v.includes(p) && t !== 'audit_log').map((v) => `${t} ${v}`))), had = rows(x);
  await stop(); die(x, 'aside'); assert.equal(fs.existsSync(dirOf(x)), false); assert.ok(fs.existsSync(asideOf(homes(), x))); await start();
  assert.deepEqual(tree(dirOf(x)), was); assert.equal(rows(x), had); assert.equal(fs.existsSync(asideOf(homes(), x)), false); assert.equal(fs.existsSync(path.join(data(), `deleting-${x}.json`)), false); assert.ok((await look(x)).print);
  await stop(); die(y, 'rows'); assert.ok(fs.existsSync(asideOf(homes(), y)) && fs.existsSync(path.join(data(), 'outputs', 'J-EEEE6666'))); await start();
  assert.equal(db().prepare('SELECT 1 FROM projects WHERE id = ?').get(y), undefined); for (const f of [asideOf(homes(), y), dirOf(y), ...[`outputs/J-EEEE6666`, `work/J-EEEE6666`, 'uploads/U-EEEE6666', `compare/${y}-v1-v2.json`, `allowed/${y}.run.json`, `made/tries/${y}~r1`, `deleting-${y}.json`].map((q) => path.join(data(), q)), path.join(path.dirname(homes()), 'Deleted', `20260101-000000__${y}__part`)]) assert.equal(fs.existsSync(f), false, f);
  assert.deepEqual(tree(dirOf(z)), beside); assert.deepEqual(tree(dirOf(x)), was); assert.equal((await me.get(at(y, 'delete'))).status, 404);
  // a note that is not one of this app touches nothing
  put(path.join(data(), `deleting-${z}.json`), JSON.stringify({ format: 1, project: z, home: '/tmp', createdAt: 'other', ids: {}, deleted: [], secrets: [] })); const quiet = console.error; console.error = () => {}; await stop(); await start(); console.error = quiet; assert.deepEqual(tree(dirOf(z)), beside); fs.rmSync(path.join(data(), `deleting-${z}.json`));
  // a file that cannot be erased is said, and goes at the next start
  const l = await look(x), lock = path.join(dirOf(x), 'brain'); fs.chmodSync(lock, 0o555); console.error = () => {}; const r = ok(await press(x, { name: l.name, print: l.print })); assert.equal(r.left, true); fs.chmodSync(path.join(asideOf(homes(), x), 'brain'), 0o755); await stop(); await start(); console.error = quiet;
  assert.equal(fs.existsSync(asideOf(homes(), x)), false); assert.equal(fs.existsSync(path.join(data(), `deleting-${x}.json`)), false); assert.ok(!ok(await me.get('/api/studio/world')).projects.some((p: any) => [x, y].includes(p.id)));
});
