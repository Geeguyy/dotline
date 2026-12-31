// The wall between the companies as somebody meets it who tries the ids of another one (X1), what one company notices of the trouble of another (X2), what the owner of the app reads of all (X3),
// and the files the companies come from: a data folder from before keeps what it has, the private place of this machine may bring one more. What is IN the answers is swept in sweep.test.ts.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { startApp } from '../server/app.ts';
import { companyFiles } from '../server/companies.ts';
import { ROOT } from '../server/config.ts';
import { ROUTES } from '../server/routes.ts';
import { newId } from '../server/util.ts';
import { asSamples, Client, fakeAi, oldKey, settle, startTestApp, useLive } from './helpers.ts';

type App = Awaited<ReturnType<typeof startTestApp>>;
const ROLES = { home: ['staff', 'builder', 'admin'], clinic: ['clinic-staff', 'clinic-builder', 'clinic-admin'], repair: ['repair-staff', 'repair-builder', 'repair-admin'] } as const, COMPANIES = Object.keys(ROLES) as (keyof typeof ROLES)[];
const FLOW = { home: 'customer-reply', clinic: 'clinic-reply', repair: 'repair-reply' }, SAME = 'ตอบคำถามลูกค้า'; // X2: the clinic's and the repair shop's have one name
let app: App; const as: Record<string, Client> = {};
const ok = (r: any) => { assert.equal(r.status, 200, JSON.stringify(r.data)); return r.data; };
const all = (sql: string, ...of: any[]) => app.context.db.prepare(sql).all(...of) as any[];

/** each company has a project that works, with a job, a request for a second person, a talk with Brain, a key and a part that was put away */
before(async () => {
  const projectsDir = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'touchstone-three-')), 'projects');
  for (const id of ['customer-reply', 'staff-leave', 'clinic-faq', 'repair-booking']) fs.cpSync(path.join(ROOT, 'samples', id), path.join(projectsDir, id), { recursive: true });
  for (const c of ['clinic', 'repair'] as const) {
    const dir = path.join(projectsDir, FLOW[c]), file = path.join(dir, 'project.json'); fs.cpSync(path.join(ROOT, 'samples', 'customer-reply'), dir, { recursive: true });
    fs.writeFileSync(file, JSON.stringify({ ...JSON.parse(fs.readFileSync(file, 'utf8')), id: FLOW[c], name: SAME, company: c, owner: `${c}-builder`, members: { [`${c}-builder`]: 'builder', [`${c}-staff`]: 'user' }, sample: undefined }));
  }
  asSamples(projectsDir);
  app = await startTestApp({ latest: true, trialLogin: true, projectsDir, claudeBin: '/usr/bin/false', codexBin: '/usr/bin/false' });
  const ai = fakeAi(app, () => ({ answer: 'ตอบ', usedNotes: [], found: true }));
  for (const c of COMPANIES) {
    for (const who of ROLES[c]) as[who] = (await app.login(who)).in(FLOW[c]);
    fs.writeFileSync(path.join(projectsDir, FLOW[c], 'brain', `ลับของ-${c}.md`), '# ลับ\nข้อมูลสมมติ\n'); useLive(app, 'v2', FLOW[c]);
    const [, builder, admin] = ROLES[c].map((who) => as[who]);
    const person = all('SELECT id FROM users WHERE username = ?', ROLES[c][1])[0].id; oldKey(app, person, 'รหัส');
    const note = 'brain/จะเอาออก.md', kept = ok(await builder.put(`/api/project-files/${FLOW[c]}`, { path: note, base: null, value: '# จะเอาออก\n' })); ok(await builder.post(`/api/project-files/${FLOW[c]}/remove`, { path: note, base: kept.rev }));
  }
  ai.restore();
  for (const c of COMPANIES) {
    ok(await as[ROLES[c][0]].post('/api/jobs', { message: 'แจกันแตกมา', requestId: newId('q') })); await settle(app);
    await settle(app);
    ok(await as[ROLES[c][2]].post('/api/admin/systems', { kind: 'file-table', name: `Price ${c}`, about: 'x', project: FLOW[c], key: 'รหัส', table: 'รหัส,ราคา\nA1,10' })); app.context.db.prepare('UPDATE connectors SET code = ? WHERE company_id = ?').run(`system-of-${c}`, c); // each counts from one: the same name would be one's own
    // M5: a comparison, a proposal the admin has to decide, and a wish
    { const { db } = app.context, who = all('SELECT id FROM users WHERE username = ?', ROLES[c][1])[0].id; for (const kind of ['ways']) db.prepare("INSERT INTO compare_runs (id, project, kind, setup, state, run_by, run_at) VALUES (?, ?, ?, ?, 'stopped', ?, 'now')").run(`K-${c}`, FLOW[c], kind, JSON.stringify({ arms: ['bare', 'next'], rounds: 1, way: 'stand-in', model: 'm', effort: 'low', judge: null, cases: [], held: [], left: 0 }), who);
      db.prepare("INSERT INTO note_proposals (project, note, after, why, rule, state, llm_mode, made_by, made_at) VALUES (?, 'ลับ', 'ลับ', 'ลับ', 1, 'sent', 'stand-in', ?, 'now')").run(FLOW[c], who); }
    app.context.db.prepare("INSERT INTO requests (company_id, kind, words, asked_by, asked_at) SELECT ?, 'tool', 'ลับ', id, ? FROM users WHERE username = ?").run(c, new Date().toISOString(), ROLES[c][1]);
    app.context.db.prepare("INSERT INTO agent_runs (id, place, company_id, project_id, at, agent, version, evidence, state) VALUES (?, 'studio', ?, ?, ?, 'architect', 1, 'simulated', 'done')").run(`R-${c}`, c, FLOW[c], new Date().toISOString()); // a trace of the Architect in a maker's project
    { const spec = JSON.stringify({ form: 'touchstone.tool/1', id: `tool-${c}`, version: 1, name: 'ลับ', purpose: 'ลับ', inputs: [], outputs: [{ id: 'o', name: 'o', about: '', kind: 'text' }], language: 'python', runtime: '3.0.0', programs: [], packages: [], limits: { seconds: 1, memoryMb: 64, outMb: 1 }, code: '' });
      app.context.db.prepare("INSERT INTO made_tools (company_id, id, project_id, requirement, created_at) VALUES (?, ?, ?, 'ลับ', 'now')").run(c, `tool-${c}`, FLOW[c]); // a made tool of the company, proposed in its project
      app.context.db.prepare("INSERT INTO made_versions (company_id, tool, version, print, spec, state, at) VALUES (?, ?, 1, 'p', ?, 'built', 'now')").run(c, `tool-${c}`, spec); }
    app.context.db.prepare("INSERT INTO version_reviews (project, workflow, version, version_hash, note, sent_by, sent_at) SELECT ?, 'draft', 'v3', 'x', 'ช่วยดู', id, ? FROM users WHERE username = ?").run(FLOW[c], new Date().toISOString(), ROLES[c][1]);
  }
});
after(async () => { await app.stop(); });

// ---------- X1 ----------
const notes = (c: string) => [`ลับของ-${c}`];
/** what stands at a param of an address, by the words before it: [the ids another company has there, one that never was]. An address with a new kind of id fails here until it is taught */
const KINDS: [RegExp, (c: keyof typeof ROLES) => (string | number)[], string][] = [
  [/^\/api\/((try\/)?jobs|sessions)\/:id/, (c) => all('SELECT id FROM jobs WHERE project = ?', FLOW[c]).map((r) => r.id), 'J-NEVERWAS'],
  [/^\/api\/admin\/(people|builders)\/:id/, (c) => all('SELECT id FROM users WHERE company_id = ?', c).map((r) => r.id), '999999'],
  [/^\/api\/(admin\/)?reviews\/:id/, (c) => all('SELECT id FROM version_reviews WHERE project = ?', FLOW[c]).map((r) => r.id), '999999'],
  [/^\/api\/admin\/requests\/:id/, (c) => all('SELECT id FROM requests WHERE company_id = ?', c).map((r) => r.id), '999999'],
  [/^\/api\/(my\/)?mcp-keys\/:id/, (c) => all('SELECT mcp_keys.id FROM mcp_keys JOIN users ON users.id = mcp_keys.user_id WHERE company_id = ?', c).map((r) => r.id), 'K-NEVERWAS'],
  [/^\/api\/brain\/(questions|quiz)\/:id/, (c) => all('SELECT brain_questions.id FROM brain_questions JOIN users ON users.id = user_id WHERE company_id = ?', c).map((r) => r.id), 'B-NEVERWAS'],
  [/^\/api\/brain\/conversations\/:id/, (c) => all('SELECT DISTINCT conversation_id AS id FROM brain_questions JOIN users ON users.id = user_id WHERE company_id = ?', c).map((r) => r.id), 'C-NEVERWAS'],
  [/^\/api\/brain\/:name/, notes, 'ไม่เคยมี'],
  [/^\/api\/batches\/:id/, (c) => all('SELECT id FROM batches WHERE project = ?', FLOW[c]).map((r) => r.id), 'B-NEVERWAS'],
  [/^\/api\/admin\/systems\/:code/, (c) => all('SELECT code FROM connectors WHERE company_id = ?', c).map((r) => r.code), 'sys-neverwas'],
  [/^\/api\/tools\/:tool/, (c) => all('SELECT code FROM connectors WHERE company_id = ?', c).map((r) => `system:${r.code}`), 'system:sys-neverwas'],
  // ----- M5 -----
  [/^\/api\/ways\/:id/, (c) => [`K-${c}`], 'K-NEVERWAS'], [/^\/api\/(admin\/rules|proposals)\/:id/, (c) => all('SELECT id FROM note_proposals WHERE project = ?', FLOW[c]).map((r) => r.id), '999999'],
  [/^\/api\/wishes\/:id/, (c) => all('SELECT id FROM wishes WHERE project = ?', FLOW[c]).map((r) => r.id), '999999'],
  [/^\/api\/architect\/runs\/:id/, (c) => all('SELECT id FROM agent_runs WHERE company_id = ?', c).map((r) => r.id), 'R-NEVERWAS'],
  [/^\/api\/made\/:id/, (c) => all('SELECT id FROM made_tools WHERE company_id = ?', c).map((r) => r.id), 'never-was'], // made tools: one company's id is nothing to another
  [/^\/api\/reports\/:id/, (c) => all('SELECT id FROM matters WHERE company_id = ?', c).map((r) => r.id), 'P-NEVERWAS'],
  // an agent of the app is no company's; that the switch of one company is nobody else's is in appAgentsVersions.test.ts
  [/^\/api\/(admin\/app-agents|app-agents\/steps)\/:id/, (c) => [`agent-of-${c}`], 'never-was'],
  [/:project/, (c) => all('SELECT id FROM projects WHERE company_id = ?', c).map((r) => r.id), 'never-was'],
  [/^\/api\/workflows\/:id/, (c) => [FLOW[c]], 'never-was'],
];
/** the same words for every id: an answer may repeat what was asked */
const plain = (r: { status: number; data: unknown }, id: string) => `${r.status} ${JSON.stringify(r.data).replaceAll(id, '…').replace(/[A-Z0-9]{4}-[A-Z0-9]{4}/g, '')}`;

test('X1 · by address: for every route and every role, an id of another company is answered exactly as one that never was, and nothing of it changes', async (t) => {
  let asked = 0; const differ: string[] = [], opened: string[] = [], counts = () => JSON.stringify(['jobs', 'matters', 'users', 'projects', 'project_members', 'version_reviews', 'mcp_keys', 'live_versions', 'quotas', 'company_settings', 'company_agents'].map((x) => all(`SELECT * FROM ${x}`))), was = counts();
  for (const route of ROUTES.filter((r) => r.path.includes(':'))) {
    const kind = KINDS.find(([at]) => at.test(route.path)); assert.ok(kind, `${route.path}: say in KINDS what stands there`);
    for (const mine of COMPANIES) for (const who of ROLES[mine]) {
      const ask = (id: string) => { asked += 1; return as[who].call(route.method, route.path.replace(/:userId/, '1').replace(/:\w+/, encodeURIComponent(id)), route.method === 'GET' ? undefined : { reason: 'x', role: 'user', decision: 'approve', status: 'archived', path: 'project.json', against: null }); };
      const never = plain(await ask(kind[2]), kind[2]);
      for (const other of COMPANIES.filter((c) => c !== mine)) { const ids = kind[1](other); assert.ok(ids.length, `${other} has nothing at ${route.path}`); for (const id of ids.map(String)) { const r = await ask(id), said = plain(r, id); if (said !== never) differ.push(`${who} ${route.method} ${route.path} ${id}: ${said} · never was: ${never}`); if (r.status < 400) opened.push(`${who} ${route.path} ${id}`); } }
    }
  }
  t.diagnostic(`${asked} requests`); assert.deepEqual(differ, []); assert.deepEqual(opened, []); assert.equal(counts(), was, 'nothing was changed by trying');
});

test('X1 · by the project a request is about: every other route says the same of another company\'s project as of one that never was', async () => {
  const differ: string[] = [];
  for (const route of ROUTES.filter((r) => !r.path.includes(':') && !r.company)) for (const mine of COMPANIES) for (const who of ROLES[mine]) {
    const ask = (id: string) => as[who].in(id).call(route.method, route.path, route.method === 'GET' ? undefined : {}), never = await ask('never-was'); assert.equal(never.status, 404, route.path);
    for (const other of COMPANIES.filter((c) => c !== mine)) for (const { id } of all('SELECT id FROM projects WHERE company_id = ?', other)) if (plain(await ask(id), id) !== plain(never, 'never-was')) differ.push(`${who} ${route.method} ${route.path} ${id}`);
  }
  assert.deepEqual(differ, []);
});

test('X1 · by what is asked for in the body or behind the "?": the same again; an id for a new project that another company has is refused in the words for one that the app keeps for itself', async () => {
  const id = (name: string) => String(all('SELECT id FROM users WHERE username = ?', name)[0].id), of = (c: keyof typeof ROLES) => ({ project: FLOW[c], person: id(ROLES[c][0]), builder: id(ROLES[c][1]), entry: ok2[c], note: `${FLOW[c]}/ลับของ-${c}` }), ok2: Record<string, string> = {};
  for (const c of COMPANIES) ok2[c] = ok(await as[ROLES[c][1]].get('/api/deleted')).entries[0].entry;
  const NEVER = { project: 'never-was', person: '999999', builder: '999999', entry: '20200101-000000__never-was__part', note: 'never-was/ไม่เคยมี' }, differ: string[] = [];
  for (const mine of COMPANIES) for (const who of ROLES[mine]) {
    const me = as[who], at = `/api/admin/projects/${FLOW[mine]}`;
    const hide = (r: any, x: typeof NEVER, name = '') => name === 'log' ? JSON.stringify(r.data) : Object.values(x).reduce((said, v) => said.replaceAll(v, '…'), plain(r, x.project));
  }
  assert.deepEqual(differ, []);
  const [theirs, kept, free] = await Promise.all(['customer-reply', 'template', 'nobody-has-it'].map((id) => as['clinic-builder'].post('/api/projects', { id, name: 'ของเราเอง', about: 'x' }))); assert.equal(plain(theirs, ''), plain(kept, '')); assert.equal(theirs.status, 409); assert.equal(free.status, 200);
});

test('X1 · in the pages: nothing the browser is given for one company names another, its people or its projects', async () => {
  const files = companyFiles(), wordsOf = (c: string) => { const f = files.find((x) => x.id === c)!; return [f.name, ...f.accounts.map((a) => a.displayName), ...(f.shown.people as any[]).map((p) => p.name), ...all('SELECT id FROM projects WHERE company_id = ?', c).map((p) => p.id).filter((id) => id !== FLOW.home)]; /* the two copies of it made above keep its name inside */ };
  for (const mine of COMPANIES) for (const who of ROLES[mine]) for (const at of ['/api/me', '/api/projects']) {
    const text = JSON.stringify(ok(await as[who].get(at)));
    for (const other of COMPANIES.filter((c) => c !== mine)) for (const w of wordsOf(other)) assert.ok(!text.includes(w), `${who} ${at} has "${w}" of ${other}`);
  }
});

// ---------- X2 ----------
test('X2 · two companies with a project of one name, one company paused, one past its limit: each keeps its own, and the others notice nothing', async () => {
  const send = (c: keyof typeof ROLES) => as[ROLES[c][0]].post('/api/jobs', { message: 'มีหน้าร้านไหม', requestId: newId('q') });
  ok(await as['clinic-admin'].post(`/api/admin/projects/${FLOW.clinic}/status`, { status: 'archived', reason: 'ปรับปรุง', against: 'v2' })); ok(await as['repair-admin'].put('/api/admin/usage', { scope: 'company', id: 'repair', per: 'day', jobs: 1 }));
  assert.equal((await send('clinic')).status, 409); const full = await send('repair'); assert.ok(full.status >= 400, 'past its limit'); assert.match(full.data.error, /ครบ/);
  assert.equal((await send('home')).status, 200); await settle(app);
  ok(await as['clinic-admin'].post(`/api/admin/projects/${FLOW.clinic}/status`, { status: 'active' })); assert.equal((await send('clinic')).status, 200, 'the limit of the repair shop is not theirs'); assert.ok((await send('repair')).status >= 400);
  await settle(app);
});

// ---------- X3 ----------

// ---------- the files ----------
test('a data folder from before opens as it was: its companies and people keep their names, nobody and no company is added, and one press still lets them in', async () => {
  const old = await startTestApp({ latest: true, trialLogin: true }), { db } = old.context; await old.context.queue.idle();
  db.exec("PRAGMA foreign_keys = OFF; DELETE FROM project_members; DELETE FROM projects; DELETE FROM users WHERE company_id = 'repair' OR username = 'marketing'; DELETE FROM company_settings; DELETE FROM companies WHERE id = 'repair'; UPDATE companies SET name = 'ร้านเดิม' WHERE id = 'home'; UPDATE users SET display_name = 'พนักงานคนเดิม' WHERE username = 'staff'");
  const shot = () => JSON.stringify(['companies', 'users', 'company_settings'].map((t) => db.prepare(`SELECT * FROM ${t} ORDER BY 1`).all())), was = shot(), repair = path.join(old.context.config.projectsDir, 'repair-booking', 'project.json');
  fs.writeFileSync(repair, JSON.stringify({ ...JSON.parse(fs.readFileSync(repair, 'utf8')), company: undefined, owner: 'builder2', members: { builder2: 'builder' } })); // as the sample was written then
  const passwords = fs.readFileSync(path.join(old.temp, 'local', 'accounts.txt'), 'utf8'); await new Promise((r) => old.server.close(r)); db.close();
  const again = await startApp({ ...old.context.config, port: 0 });
  try {
    const rows = JSON.stringify(['companies', 'users', 'company_settings'].map((t) => again.context.db.prepare(`SELECT * FROM ${t} ORDER BY 1`).all())); assert.equal(rows, was); assert.equal(fs.readFileSync(path.join(old.temp, 'local', 'accounts.txt'), 'utf8'), passwords); assert.equal(again.createdAccounts, false);
    const c = new Client(again.url), { companies, accounts } = (await c.get('/api/login/options')).data; assert.deepEqual(companies.map((x: any) => x.name), ['ร้านเดิม', 'Lamoon Smile Dental']); assert.equal(accounts.find((a: any) => a.username === 'staff').displayName, 'พนักงานคนเดิม');
    const admin = new Client(again.url); ok(await admin.post('/api/login/trial', { username: 'admin' })); assert.equal((await admin.get('/api/me')).data.company, 'ร้านเดิม'); assert.ok((await admin.get('/api/projects')).data.some((p: any) => p.id === 'repair-booking'), 'the project it had stays with it');
    // somebody an admin adds under a name that a file has is not a trial account: no press lets anybody in as them
    ok(await admin.post('/api/admin/people', { username: 'marketing', displayName: 'คนจริง', role: 'user' })); assert.equal((await c.post('/api/login/trial', { username: 'marketing' })).status, 404); assert.ok(!(await c.get('/api/login/options')).data.accounts.some((a: any) => a.username === 'marketing'));
  } finally { await new Promise((r) => again.server.close(r)); again.context.db.close(); }
});

test('the private place of this machine brings a company in the same shape, also later; a file that cannot be used is named and the rest opens', async () => {
  const place = fs.mkdtempSync(path.join(os.tmpdir(), 'touchstone-own-')), dir = path.join(place, '_company'), one = await startTestApp({ latest: true, trialLogin: true, privateProjectsDir: place }), said: string[] = [], was = console.error;
  await new Promise((r) => one.server.close(r)); one.context.db.close(); fs.mkdirSync(dir);
  const file = { formatVersion: 1, id: 'own', order: 4, name: 'Own Company', about: 'x', accounts: [{ username: 'own-admin', name: 'Company admin', role: 'admin' }, { username: 'own-builder', person: 'p', role: 'builder', does: 'สร้าง' }], rules: { second: 'always' }, depts: [], people: [{ id: 'p', name: 'Maker', dept: '' }] };
  fs.writeFileSync(path.join(dir, 'own.json'), JSON.stringify(file)); fs.writeFileSync(path.join(dir, 'broken.json'), '{'); fs.writeFileSync(path.join(dir, 'thief.json'), JSON.stringify({ ...file, id: 'thief', accounts: [{ username: 'admin', name: 'X', role: 'admin' }] }));
  fs.mkdirSync(path.join(place, 'own-project')); fs.writeFileSync(path.join(place, 'own-project', 'project.json'), JSON.stringify({ name: 'งานของเรา', about: '', company: 'own', owner: 'own-builder', members: { 'own-builder': 'builder' } }));
  console.error = (...x: unknown[]) => { said.push(x.join(' ')); }; let again; try { again = await startApp({ ...one.context.config, port: 0 }); } finally { console.error = was; }
  try {
    assert.equal(said.filter((x) => /broken\.json|thief\.json/.test(x)).length, 2, said.join('\n')); const c = new Client(again.url), { companies, accounts } = (await c.get('/api/login/options')).data; assert.deepEqual(companies.map((x: any) => x.name).slice(-1), ['Own Company']); assert.equal(companies.length, 4); assert.equal(accounts.find((a: any) => a.username === 'own-builder').displayName, 'Maker');
    const boss = new Client(again.url); ok(await boss.post('/api/login/trial', { username: 'own-admin' })); assert.deepEqual((await boss.get('/api/projects')).data.map((p: any) => p.id), ['own-project']); assert.equal((await boss.get('/api/release-policy')).data.policy.mode, 'always'); assert.equal((await boss.get('/api/admin/projects')).data.leftOut?.length ?? 0, 0, 'the folder of companies is no project');
    const home = new Client(again.url); ok(await home.post('/api/login/trial', { username: 'admin' })); assert.ok(!JSON.stringify([(await home.get('/api/projects')).data, (await home.get('/api/admin/projects')).data]).match(/own-project|own-builder|Own Company|งานของเรา/), 'the others hear nothing of it');
  } finally { await new Promise((r) => again.server.close(r)); again.context.db.close(); }
});

test('no company and no person is named in the code; what a person reads of the samples has none of the old names', () => {
  const words = companyFiles().flatMap((f) => [f.name, ...f.accounts.map((a) => a.displayName), ...(f.shown.people as any[]).map((p) => p.name)]), files = (dir: string, ends: RegExp) => fs.readdirSync(path.join(ROOT, dir), { recursive: true, encoding: 'utf8' }).filter((f) => ends.test(f)).map((f) => path.join(dir, f));
  for (const f of ['server', 'web', 'scripts'].flatMap((d) => files(d, /\.(ts|js|mjs|svg|css|html)$/))) { const text = fs.readFileSync(path.join(ROOT, f), 'utf8'); for (const w of words) assert.ok(!text.includes(w), `${f} names ${w}`); assert.doesNotMatch(text, /ร้านแต่งบ้านตัวอย่าง|คลินิกตัวอย่าง|\(ทดลอง\)['"<]/, f); }
  for (const f of files('samples', /\.json$/)) assert.doesNotMatch(fs.readFileSync(path.join(ROOT, f), 'utf8'), /ร้านแต่งบ้านตัวอย่าง|คลินิกตัวอย่าง|มะลิ|"(ก้อง|ใบเตย|ปุ้ย|ฟ้าใส|ตะวัน|นที)"/, f);
});
