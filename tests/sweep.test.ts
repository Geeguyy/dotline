// The wall between companies, checked as a whole: two companies hold different secret words everywhere text is stored,
// in their projects' files and in every text column of SQL. Then every GET address is asked by every role of both companies
// and by the owner. No answer may hold the other company's word, and the owner sees neither.
// Nothing is listed by hand that could be forgotten: the addresses come from the route tables and the server's own code,
// the ids to try from the database, and a table or address this test does not know makes it fail until it is taught.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { ROOT } from '../server/config.ts';
import * as routeTables from '../server/routes.ts';
import { addTask, note } from '../server/local/tasks.ts';
import { oldKey, settle, startTestApp, useLive, type Client } from './helpers.ts';

type Company = { id: string; word: string; project: string; staff: string; builder: string; admin: string };
const HOME: Company = { id: 'home', word: 'zebrahome', project: 'home-reply', staff: 'staff', builder: 'builder', admin: 'admin' };
const CLINIC: Company = { id: 'clinic', word: 'quokkaclinic', project: 'clinic-reply', staff: 'clinic-staff', builder: 'clinic-builder', admin: 'clinic-admin' };
const SHARED = 'ของร่วม'; // a harmless word both companies have next to their secret, so a search finds something to give away

// ---------- secret words in the files ----------
const readJson = (file: string) => JSON.parse(fs.readFileSync(file, 'utf8'));
/** the word added to every text a person wrote; ids, kinds and other words the code reads stay */
const CODE_WORDS = new Set(['id', 'kind', 'who', 'shows', 'ai', 'model', 'effort', 'expect', 'step', 'mapStep', 'strictMapStep', 'onlyWhen', 'version', 'createdAt', 'basedOn', 'hash', 'has', 'setAt', 'previous', 'files', 'fit', 'at', 'flows', 'back', 'testedVersion', 'foundAt']);
function planted(value: unknown, word: string, key = ''): unknown {
  if (CODE_WORDS.has(key)) return value;
  if (typeof value === 'string') return `${value} ${word}`;
  if (Array.isArray(value) && value.length && value.every((v) => typeof v === 'string')) return key === 'notes' ? value : [...value, `${word}-more`]; // a list of words gets one more, which no message or reply here has
  if (Array.isArray(value)) return value.map((v) => planted(v, word, key));
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, planted(v, word, k)]));
  return value;
}
function writeProject(root: string, c: Company): void {
  const dir = path.join(root, c.project);
  fs.cpSync(path.join(ROOT, 'samples', 'customer-reply'), dir, { recursive: true });
  const edit = (name: string, change: (x: any) => unknown) => { const file = path.join(dir, name); fs.writeFileSync(file, JSON.stringify(change(readJson(file)))); };
  edit('project.json', (p) => ({ ...p, id: c.project, name: `ตอบลูกค้า ${c.word}`, about: `สมมติ ${c.word}`, company: c.id, owner: c.builder, members: { [c.builder]: 'builder', [c.staff]: 'user' } }));
  for (const f of ['map.json', 'evals/draft/cases.json', 'evals/draft/holes-found.json', 'workflows/draft/flow.json', 'workflows/draft/live.json', ...['v1', 'v2', 'v3'].map((v) => `workflows/draft/${v}.json`)]) edit(f, (x) => planted(x, c.word));
  fs.writeFileSync(path.join(dir, 'todo.json'), JSON.stringify([{ group: 'fix', title: `รายการ ${c.word}`, detail: c.word }]));
  for (const f of fs.readdirSync(path.join(dir, 'brain'))) fs.appendFileSync(path.join(dir, 'brain', f), `\n${SHARED} ${c.word}\n`);
  fs.writeFileSync(path.join(dir, 'brain', `โน้ต ${c.word}.md`), `# โน้ต ${c.word}\n${SHARED} ${c.word}\n`);
  fs.writeFileSync(path.join(dir, 'video.json'), JSON.stringify({ title: `วิดีโอ ${c.word}` }));
  fs.mkdirSync(path.join(dir, 'media'));
  fs.writeFileSync(path.join(dir, 'media', 'picture.png'), `not a real picture ${c.word}`);
}

// ---------- secret words in SQL ----------
/** which rows of each table are a company's (? = the company's id). A new table must be added here, or to APP_LEVEL when it belongs to no company */
const JOBS = 'SELECT jobs.id FROM jobs JOIN projects ON projects.id = jobs.project WHERE projects.company_id = ?';
const PEOPLE = 'SELECT id FROM users WHERE company_id = ?';
const PROJECTS = 'SELECT id FROM projects WHERE company_id = ?';
const ROWS_OF: Record<string, string> = {
  users: 'company_id = ?', projects: 'company_id = ?', company_settings: 'company_id = ?', api_money: 'company_id = ?', quotas: 'company_id = ?', other_ai_calls: `user_id IN (${PEOPLE})`, audit_log: 'company_id = ?',
  version_reviews: `project IN (${PROJECTS})`,
  sessions: `user_id IN (${PEOPLE})`, project_members: `project_id IN (${PROJECTS})`, live_versions: `project IN (${PROJECTS})`, plan_switches: `project IN (${PROJECTS})`,
  jobs: `id IN (${JOBS})`, job_questions: `job_id IN (${JOBS})`, runs: `job_id IN (${JOBS})`, approvals: `job_id IN (${JOBS})`, steps: `run_id IN (SELECT id FROM runs WHERE job_id IN (${JOBS}))`,
  wishes: `project IN (${PROJECTS})`, eval_runs: `run_by IN (${PEOPLE})`, brain_questions: `user_id IN (${PEOPLE})`, mcp_keys: `user_id IN (${PEOPLE})`, mcp_calls: `user_id IN (${PEOPLE})`,
  notices: 'company_id = ?', requests: 'company_id = ?', matters: 'company_id = ?',
  local_approvals: `project IN (${PROJECTS})`, job_tasks: `job_id IN (${JOBS})`, job_events: `job_id IN (${JOBS})`, uploads: `project IN (${PROJECTS})`,
  studio_asks: `project IN (${PROJECTS})`, studio_talks: `project IN (${PROJECTS})`, studio_edits: `project IN (${PROJECTS})`, studio_words: `project IN (${PROJECTS})`, studio_choices: `project IN (${PROJECTS})`, studio_tests: `project IN (${PROJECTS})`, studio_test_cases: `run IN (SELECT id FROM studio_tests WHERE project IN (${PROJECTS}))`, studio_test_steps: `run IN (SELECT id FROM studio_tests WHERE project IN (${PROJECTS}))`, studio_sessions: `project IN (${PROJECTS})`, studio_versions: `project IN (${PROJECTS})`, studio_requests: `project IN (${PROJECTS})`, batches: `project IN (${PROJECTS})`, batch_rows: `batch_id IN (SELECT id FROM batches WHERE project IN (${PROJECTS}))`, batch_events: `batch_id IN (SELECT id FROM batches WHERE project IN (${PROJECTS}))`, connectors: 'company_id = ?', connector_calls: 'connector_id IN (SELECT id FROM connectors WHERE company_id = ?)', allowed_hosts: 'company_id = ?', tool_tries: `project IN (${PROJECTS})`, schedules: `project IN (${PROJECTS})`, schedule_starts: `project IN (${PROJECTS})`,
  compare_runs: `project IN (${PROJECTS})`, important_marks: `project IN (${PROJECTS})`, compare_cells: `run_id IN (SELECT id FROM compare_runs WHERE project IN (${PROJECTS}))`, holdout_cases: `project IN (${PROJECTS})`, note_proposals: `project IN (${PROJECTS})`, reason_groups: `project IN (${PROJECTS})`,
  made_tools: 'company_id = ?', made_versions: 'company_id = ?', made_approvals: 'company_id = ?', made_results: 'company_id = ?', made_runs: 'company_id = ?',
  company_agents: 'company_id = ?', company_reads_notes: 'company_id = ?', app_agent_calls: 'company_id = ?', agent_runs: 'company_id = ?', agent_run_steps: 'run_id IN (SELECT id FROM agent_runs WHERE company_id = ?)',
  app_grants: 'company_id = ?', file_slots: `project IN (${PROJECTS})`,
};
// app_agent_*: the versions of the app's own agents, who has which, and what their owner measured and tried by hand on made-up words; appAgentsVersions.test.ts asks their addresses as everybody
const APP_LEVEL = ['companies', 'ai_connections', 'ai_events', 'ai_operator_codes', 'ai_operators', 'operators', 'lab_link', 'lab_link_versions', 'lab_link_refusals', 'lab_link_withdrawn', 'lab_link_events', 'app_agent_teams', 'app_ai', 'settings', 'app_failures', 'schema_version', 'app_agent_versions', 'app_agent_sets', 'app_agent_set_uses', 'app_agent_set_draft', 'app_agent_stops', 'app_agent_measures', 'app_agent_measure_cells', 'app_agent_tries', 'app_agent_try_turns', 'app_agent_cases', 'app_subagents', 'lab_marks', 'app_starts', 'trouble_marks', 'backups']; // app_failures: written by the app about itself, no word of a request is in it (ownerLoad.test.ts) · lab_marks: the owner's own (labRoom.test.ts)
// // the owner's own; a company's name is given by the owner, and what its admin writes on it (front_title, front_welcome) comes in through the app below
// columns that hold an id, a time, a hash, a word the code reads, or JSON (their words come in through the app itself)
const NOT_WRITTEN = /(^|_)id$|_at$|_until$|_since$|_hash$|^(agent|people|mode|at|per|project|workflow|version|pinned_version|previous|scope|target|key|value|username|role|state|step|kind|model|brand|effort|llm_mode|route|layer|fingerprint|hint|risk|risk_by|decision|package|status|lang|rule|why_code|follow|sha256|runner|ended_why|tree|born|at_step|wait|path|app|waits_dept|door|way|result|department|dept|tool|sort|days|at_time|code|print|release|spec|input|output|more|host)$|^(notes_used|notes_found|notes_cited|notes_out|citations|citations_dropped|results?|arguments|diff|kept|input_json|scopes|setup|print|live|next|arm|verdict|judge|jobs|must|never|input|groups|result_version|what|about)$/;

let app: Awaited<ReturnType<typeof startTestApp>>;
const clients: { who: string; company: Company | null; client: Client; key: string }[] = [];
before(async () => {
  const projectsDir = fs.mkdtempSync(path.join(os.tmpdir(), 'touchstone-sweep-'));
  for (const c of [HOME, CLINIC]) writeProject(projectsDir, c);
  app = await startTestApp({ projectsDir, codexBin: '/usr/bin/false', claudeBin: '/usr/bin/false' });
  for (const c of [HOME, CLINIC]) await work(c);
  await settle(app);
  for (const c of [HOME, CLINIC]) plantSql(c);
  clients.push({ who: 'owner', company: null, client: await app.login('owner'), key: '' });
});
after(async () => { await app.stop(); });

const ok = <T extends { status: number; data: any }>(r: T): T => { assert.equal(r.status, 200, JSON.stringify(r.data)); return r; };

/** each company really uses the app: jobs, questions back, decisions, wishes, versions, tests, Brain, keys, people */
async function work(c: Company): Promise<void> {
  const as: Record<string, Client> = {};
  for (const who of [c.staff, c.builder, c.admin]) as[who] = await app.login(who as 'staff');
  const [staff, builder, admin] = [as[c.staff], as[c.builder], as[c.admin]];
  const send = async () => { const { id } = ok(await staff.post('/api/jobs', { message: `แจกันแตกมา ${c.word}` })).data; await settle(app); return id as string; };
  const [approved, , held] = [await send(), await send(), await send()];
  const draft = ok(await staff.get(`/api/jobs/${approved}/draft`)).data;
  ok(await staff.post(`/api/jobs/${approved}/decision`, { decision: 'return', reason: `ขอสั้นลง ${c.word}`, draftHash: draft.draftHash }));
  await settle(app);
  const second = ok(await staff.get(`/api/jobs/${approved}/draft`)).data;
  ok(await staff.post(`/api/jobs/${approved}/decision`, { decision: 'edit', text: `ขออภัยค่ะ ${c.word}`, draftHash: second.draftHash, confirm: true }));
  app.context.db.prepare("UPDATE jobs SET state = 'held', error = 'x' WHERE id = ?").run(held);
  ok(await admin.post('/api/versions/rollback'));
  useLive(app, 'v3', c.project);
  assert.equal(ok(await staff.get(`/api/jobs/${await send()}`)).data.state, 'asking');
  useLive(app, 'v2', c.project);
  await settle(app);
  app.context.db.prepare("INSERT INTO wishes (project, user_id, text, created_at) SELECT ?, id, ?, 'now' FROM users WHERE company_id = ? LIMIT 1").run(c.project, `อยากได้ ${c.word}`, c.id);
  ok(await builder.put('/api/workflows/draft', { why: `ลอง ${c.word}`, changes: { maxLength: 500 } }));
  ok(await builder.post('/api/evals/cases', { message: `ถาม ${c.word}`, reply: `ตอบ ${c.word}`, expect: 'pass', name: `เคส ${c.word}` }));
  ok(await builder.post('/api/evals', { version: 'v1' }));
  ok(await builder.post('/api/workflows/draft/try', { version: 'v1', message: `ถาม ${c.word}` }));
  // the planted words make v2 fail its cases; here only the sending matters, so its run is marked passed
  const { id: run } = ok(await builder.post('/api/evals', { version: 'v2' })).data;
  app.context.db.prepare('UPDATE eval_runs SET passed = 1 WHERE id = ?').run(run);
  useLive(app, 'v1', c.project);
  // sent, sent back with a reason, and sent again: the last one waits, so the admin's page has something to compare
  const sent = ok(await builder.post('/api/reviews', { version: 'v2', note: `ช่วยตรวจ ${c.word}` })).data;
  ok(await admin.post(`/api/admin/reviews/${sent.id}/return`, { reason: `แก้ก่อน ${c.word}` }));
  ok(await builder.post('/api/reviews', { version: 'v2', note: `แก้แล้ว ${c.word}` }));
  app.context.db.prepare('INSERT INTO plan_switches (project, target, off, changed_by, changed_at) SELECT ?, ?, 1, id, ? FROM users WHERE username = ?').run(c.project, 'S9', 'now', c.admin);
  app.context.db.prepare("INSERT INTO api_money (route, model, held_usd, usd, state, created_at, company_id) VALUES ('claude-api', 'm', 1, 1, 'done', 'now', ?)").run(c.id);
  ok(await admin.put('/api/admin/usage', { scope: 'project', id: c.project, per: 'day', jobs: 1000 }));
  ok(await admin.put('/api/ai/settings', { allowed: ['claude'], apiDailyCapUsd: 1 }));
  app.context.db.prepare("INSERT INTO company_reads_notes (company_id, by_user, at) SELECT ?, id, 'now' FROM users WHERE username = ?").run(c.id, c.admin);
  app.context.db.prepare("INSERT INTO company_agents (company_id, agent, changed_by, changed_at) SELECT ?, 'architect', id, 'now' FROM users WHERE username = ?").run(c.id, c.admin);
  app.context.db.prepare("INSERT INTO agent_runs (id, place, company_id, project_id, at, agent, version, evidence, state) VALUES (?, 'studio', ?, ?, 'now', 'architect', 1, 'simulated', 'done')").run(`R-${c.id}`, c.id, c.project); // the trace of a maker's run: its words are planted, the owner reads none
  app.context.db.prepare("INSERT INTO agent_run_steps (run_id, seq, kind, name, evidence, state, at, input, output, error, by_name) VALUES (?, 1, 'agent', ?, 'simulated', 'done', 'now', ?, ?, ?, ?)").run(`R-${c.id}`, `ร่าง ${c.word}`, `โจทย์ ${c.word}`, `ตอบ ${c.word}`, `พัง ${c.word}`, `คน ${c.word}`);
  app.context.db.prepare("INSERT INTO notices (rule, key, company_id, words, at) VALUES ('planted', ?, ?, ?, 'now')").run(c.id, c.id, `เรื่องของ ${c.word}`);
  { // a made tool of the company (made/): its words planted in what a person wrote and what its runs said
    const { db } = app.context, spec = JSON.stringify({ form: 'touchstone.tool/1', id: 'planted', version: 1, name: 'planted', purpose: 'planted', inputs: [], outputs: [{ id: 'o', name: 'o', about: '', kind: 'text' }], language: 'python', runtime: '3.0.0', programs: [], packages: [], limits: { seconds: 1, memoryMb: 64, outMb: 1 }, code: '' });
    db.prepare("INSERT INTO made_tools (company_id, id, project_id, requirement, created_at) VALUES (?, 'planted', ?, ?, 'now')").run(c.id, c.project, `อยากได้ ${c.word}`);
    db.prepare("INSERT INTO made_versions (company_id, tool, version, print, spec, tests, state, why, at) VALUES (?, 'planted', 1, 'p', ?, '[]', 'built', ?, 'now')").run(c.id, spec, `ไม่ผ่าน ${c.word}`);
    db.prepare("INSERT INTO made_approvals (company_id, tool, version, print, press, by_user, at, words) SELECT ?, 'planted', 1, 'p', 'repair', id, 'now', ? FROM users WHERE username = ?").run(c.id, `ซ่อม ${c.word}`, c.admin);
    db.prepare("INSERT INTO made_results (company_id, tool, version, print, tests_print, test, passed, got, ms, at) VALUES (?, 'planted', 1, 'p', '', 't', 0, ?, 1, 'now')").run(c.id, `ได้ ${c.word}`);
    db.prepare("INSERT INTO made_runs (id, company_id, tool, version, print, sort, inputs, outputs, ms, ended, error, at) VALUES (?, ?, 'planted', 1, 'p', 'test', '{}', '{}', 1, 'failed', ?, 'now')").run(`MR-${c.id}`, c.id, `พัง ${c.word}`);
  }
  app.context.db.prepare("INSERT INTO requests (company_id, kind, words, asked_by, asked_at) SELECT ?, 'tool', ?, id, 'now' FROM users WHERE username = ?").run(c.id, `ขอ ${c.word}`, c.staff);
  app.context.db.prepare("INSERT INTO matters (id, kind, company_id, project, role, page, words, app, by_id, at) SELECT ?, 'report', ?, ?, 'user', '#/preview/use', ?, 'x', id, 'now' FROM users WHERE username = ?").run(`P-${c.id}`, c.id, c.project, `พังที่ ${c.word}`, c.staff); // แจ้งปัญหา
  // work on this machine (M2): a part of a job, what happened to it, a file that was given, and a script that was allowed
  { const { db } = app.context, run = db.prepare('SELECT id, job_id AS job FROM runs WHERE job_id = ?').get(approved) as { id: string; job: string };
    db.prepare("INSERT INTO local_approvals (project, entry, sha256, runner, approved_by, approved_at) SELECT ?, 'frames', 'x', 'node', id, 'now' FROM users WHERE role = 'owner'").run(c.project);
    addTask(db, { job: run.job, run: run.id, step: 'frames', entry: 'frames', sha: 'x', unitName: 'เฟรม', seq: 0, asked: null, part: { id: 'one', name: `ช็อต ${c.word}`, units: 2 } });
    db.prepare("UPDATE job_tasks SET state = 'done' WHERE job_id = ?").run(run.job);
    note(db, run.job, 'fail', { more: { why: c.word } });
    db.prepare("INSERT INTO uploads (id, project, user_id, field, name, kind, bytes, sha256, created_at) SELECT ?, ?, id, 'photo', ?, 'png', 1, 'x', 'now' FROM users WHERE username = ?").run(`U-${c.id.slice(0, 4)}`, c.project, `ภาพ ${c.word}.png`, c.staff); }
  // many rows at once, systems of the company, tools tried and work by the clock (M4)
  { const { db } = app.context, who = (db.prepare('SELECT id FROM users WHERE username = ?').get(c.staff) as { id: number }).id, p = c.project, put = (sql: string, ...v: (string | number)[]) => db.prepare(sql).run(...v);
    put("INSERT INTO batches (id, project, user_id, name, release, state, created_at, updated_at) VALUES (?, ?, ?, ?, 'v1', 'paused', 'now', 'now')", `B-${c.id}`, p, who, `ชุด ${c.word}`);
    put("INSERT INTO batch_rows (batch_id, n, input, state, release, updated_at) VALUES (?, 1, ?, 'lacks', 'v1', 'now')", `B-${c.id}`, JSON.stringify({ message: c.word }));
    put("INSERT INTO batch_events (batch_id, at, kind, user_id) VALUES (?, 'now', 'start', ?)", `B-${c.id}`, who);
    const { lastInsertRowid } = db.prepare("INSERT INTO connectors (company_id, code, name, about, kind, project, spec, made_by, made_at, updated_at) VALUES (?, ?, ?, ?, 'http-get', ?, ?, ?, 'now', 'now')").run(c.id, `sys-${c.id}`, `ระบบ ${c.word}`, c.word, p, JSON.stringify({ origin: `https://${c.word}.example`, path: '/{sku}', header: 'Authorization' }), who);
    put("INSERT INTO connector_calls (connector_id, project, user_id, sort, host, ms, result, at) VALUES (?, ?, ?, 'test', ?, 1, 'ok', 'now')", Number(lastInsertRowid), p, who, 'stock.example');
    put("INSERT INTO allowed_hosts (company_id, host, allowed_by, at) VALUES (?, ?, ?, 'now')", c.id, 'stock.inside', who); // the owner of the app reads which host: they are the one who allows it
    put("INSERT INTO studio_asks (project, run_id, by_user, at, print, words, answered, answer, mode) VALUES (?, 'x', ?, 'now', 'x', ?, 'now', ?, 'live')", p, who, c.word, c.word);
    put("INSERT INTO studio_edits (mark, project, by_user, at, sort, label, before, after, before_seen, after_seen) VALUES (?, ?, ?, 'now', 'draft', ?, ?, ?, 'x', 'y')", `e-${c.id}`, p, who, c.word, JSON.stringify({ steps: [c.word] }), JSON.stringify({ steps: [] }));
    put("INSERT INTO studio_words (project, kind, id, name, content, seen, rev, by_user, at) VALUES (?, 'note', 'n', ?, ?, 'null', 'r', ?, 'now')", p, c.word, c.word, who);
    put("INSERT INTO studio_versions (project, n, at, by_user, via, note, revision, print, held) VALUES (?, 1, 'now', ?, ?, ?, ?, ?, ?)", p, who, c.word, c.word, c.word, c.word, JSON.stringify({ draft: { steps: [], fields: [], cases: [], outputs: [], note: c.word }, canvas: { branches: [], groups: [], lines: [], steps: {}, places: {} }, requirements: null, version: null, lacks: [], pieces: [], choice: null }));
    put("INSERT INTO studio_requests (by_user, id, project, tool, asked, answer, at) VALUES (?, ?, ?, 'project_read', ?, ?, 'now')", who, `r-${c.id}`, p, c.word, c.word);
    put("INSERT INTO studio_choices (project, provider, model, effort, by_user, at) VALUES (?, 'claude', ?, 'low', ?, 'now')", p, c.word, who);
    put("INSERT INTO studio_tests (id, project, by_user, at, ended_at, state, why, revision, print, version, most) VALUES (?, ?, ?, 'now', 'now', 'done', ?, 'r', 'p', ?, 1)", `T-${c.id}`, p, who, c.word, JSON.stringify({ flow: { steps: [{ id: 's', name: c.word, kind: 'ai' }] } }));
    put("INSERT INTO studio_test_cases (run, n, held, state, got, ok, why) VALUES (?, 1, ?, 'done', 'pass', 1, ?)", `T-${c.id}`, JSON.stringify({ id: 'C', name: c.word }), c.word);
    put("INSERT INTO studio_test_steps (run, n, step, name, kind, ok, said, input, output, evidence, ms, at) VALUES (?, 1, 's', ?, 'ai', 1, ?, ?, ?, 'simulated', 1, 'now')", `T-${c.id}`, c.word, c.word, c.word, c.word);
    put("INSERT INTO mcp_keys (id, user_id, label, key_hash, hint, created_by, created_at, expires_at, revoked_at) VALUES (?, ?, ?, ?, 'x', ?, 'now', 'now', 'now')", `ks-${c.id}`, who, c.word, `ks-${c.id}`, who);
    put("INSERT INTO studio_sessions (id, project, by_user, at, until, revision, key_id) VALUES (?, ?, ?, 'now', 'now', 'r', ?)", `s-${c.id}`, p, who, `ks-${c.id}`);
    put("INSERT INTO studio_talks (id, mark, project, by_user, at, held, asks) VALUES (?, ?, ?, ?, 'now', ?, '[]')", `t-${c.id}`, `t-${c.id}`, p, who, JSON.stringify({ thread: [{ who: 'me', text: c.word }] }));
    put("INSERT INTO tool_tries (project, tool, print, user_id, at, input, ok, output, ms) VALUES (?, 'today', 'x', ?, 'now', ?, 1, ?, 1)", p, who, JSON.stringify({ q: c.word }), JSON.stringify([['ผล', c.word]]));
    put("INSERT INTO schedules (project, days, at_time, input, state, set_by, set_at) VALUES (?, '[1]', '08:30', ?, 'off', ?, 'now')", p, JSON.stringify({ message: c.word }), who);
    put("INSERT INTO schedule_starts (project, due_at, result, why) VALUES (?, 'now', 'missed', ?)", p, c.word); }
  // the quality loop (M5): a comparison with one cell, a case held back, a proposal, reasons put together
  { const { db } = app.context, who = (db.prepare('SELECT id FROM users WHERE username = ?').get(c.admin) as { id: number }).id;
    db.prepare("INSERT INTO compare_runs (id, project, kind, setup, state, run_by, run_at) VALUES (?, ?, 'ways', ?, 'done', ?, 'now')").run(`K-${c.id}`, c.project, JSON.stringify({ arms: ['bare', 'next'], rounds: 1, way: 'stand-in', model: 'm', effort: 'low', judge: null, cases: [], held: [], left: 0 }), who);
    db.prepare("INSERT INTO compare_cells (run_id, case_id, held, arm, round, verdict, why, answer, at) VALUES (?, '1', 1, 'next', 1, 'wrong', ?, ?, 'now')").run(`K-${c.id}`, `เพราะ ${c.word}`, `คำตอบ ${c.word}`);
    db.prepare("INSERT INTO important_marks (project, case_id, name, what, about, asked, why, by_user, at) VALUES (?, 'C-1', ?, 'mark', 'x', ?, ?, ?, 'now')").run(c.project, `เคส ${c.word}`, `ถาม ${c.word}`, `เพราะ ${c.word}`, who);
    db.prepare("INSERT INTO holdout_cases (project, job_id, message, chosen_by, chosen_at) VALUES (?, ?, ?, ?, 'now')").run(c.project, approved, `ถาม ${c.word}`, who);
    db.prepare("INSERT INTO note_proposals (project, note, after, why, llm_mode, made_by, made_at) VALUES (?, 'x', ?, ?, 'stand-in', ?, 'now')").run(c.project, `แก้ ${c.word}`, `เพราะ ${c.word}`, who);
    db.prepare("INSERT INTO reason_groups (project, groups, lines, llm_mode, made_by, made_at) VALUES (?, '[]', 0, 'stand-in', ?, 'now')").run(c.project, who); }
  // questions to the Brain, from the time the app had a page for them
  { const { db } = app.context, who = (db.prepare("SELECT id FROM users WHERE company_id = ? AND role = 'admin'").get(c.id) as { id: number }).id;
    for (const layer of ['shop', 'system']) db.prepare("INSERT INTO brain_questions (id, conversation_id, user_id, layer, kind, question, answer, notes_found, notes_cited, citations_dropped, created_at) VALUES (?, ?, ?, ?, 'ask', ?, ?, '[]', '[]', '[]', '2026-12-28T00:00:00.000Z')").run(`Q-${c.id}-${layer}`, `C-${c.id}`, who, layer, `${SHARED} ${c.word}`, `คำตอบ ${c.word}`); }
  ok(await admin.post('/api/admin/people', { username: `${c.word}-user`, displayName: `คน ${c.word}`, role: 'builder' }));
  for (const who of [c.staff, c.builder, c.admin]) {
    const userId = (app.context.db.prepare('SELECT id FROM users WHERE username = ?').get(who) as { id: number }).id;
    const { key } = oldKey(app, userId, `รหัส ${c.word}`);
    ok(await app.anonymous().call('POST', '/api/mcp/call', { tool: 'brain_search', client: `AI ${c.word}`, arguments: { query: SHARED } }, { authorization: `Bearer ${key}` }));
    clients.push({ who, company: c, client: as[who], key });
  }
  const { id: staffId } = app.context.db.prepare('SELECT id FROM users WHERE username = ?').get(c.staff) as { id: number };
  app.context.db.prepare("INSERT INTO app_grants (company_id, project, user_id, door, set_by, set_at) VALUES (?, ?, ?, 'mcp', ?, 'now')").run(c.id, c.project, staffId, staffId);
  app.context.db.prepare("INSERT INTO file_slots (token_hash, key_id, user_id, way, project, field, name, created_at, expires_at) SELECT id, id, user_id, 'in', ?, 'photo', 'x.png', 'now', 'now' FROM mcp_keys WHERE user_id = ?").run(c.project, staffId);
}

/** the word goes into every text column of the company's rows, a column added later too */
function plantSql(c: Company): void {
  const { db } = app.context;
  const tables = (db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'").all() as { name: string }[]).map((t) => t.name);
  assert.deepEqual(tables.filter((t) => !ROWS_OF[t] && !APP_LEVEL.includes(t)), [], 'a table this test does not know: say in ROWS_OF whose its rows are');
  for (const table of Object.keys(ROWS_OF)) {
    const n = (db.prepare(`SELECT COUNT(*) AS n FROM ${table} WHERE ${ROWS_OF[table]}`).get(c.id) as { n: number }).n;
    assert.ok(n > 0, `${table} has no row of ${c.id}: the sweep would prove nothing about it`);
    if (table === 'audit_log' || table === 'studio_versions') continue; // only added to: the words of the first came in through the app, and a saved version was put in with the word in every text of it
    const columns = (db.prepare(`PRAGMA table_info(${table})`).all() as { name: string; type: string }[]).filter((x) => x.type === 'TEXT' && !NOT_WRITTEN.test(x.name) && !(table === 'studio_choices' && x.name === 'provider') && !(table.startsWith('studio_test') && ['run', 'held', 'evidence', 'provider'].includes(x.name)) && !(table === 'studio_sessions' && x.name === 'until') && !(table === 'matters' && ['answer', 'line', 'codes', 'page'].includes(x.name))); // words the code reads: an answer is seen or done, a line is the id of one of the test list and stands on no report, codes is the JSON of follow codes the app gave itself, page an address of the app without what stands behind it (both: reports.test.ts)
    for (const { name } of columns) db.prepare(`UPDATE ${table} SET ${name} = COALESCE(${name} || ' ', '') || ? WHERE ${ROWS_OF[table]}`).run(c.word, c.id);
  }
}

// ---------- every GET address, with everything there is to ask for ----------
const values = (sql: string) => app.context.db.prepare(sql).all().map((r) => String(Object.values(r as object)[0]));

/** every id in the database, and the names files go by */
function thingsToAskFor(): string[] {
  const { db } = app.context;
  const tables = values("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'");
  const ids = tables.flatMap((t) => (db.prepare(`PRAGMA table_info(${t})`).all() as { name: string }[]).filter((c) => /(^|_)id$/.test(c.name)).flatMap((c) => values(`SELECT DISTINCT ${c.name} FROM ${t} WHERE ${c.name} IS NOT NULL`)));
  return [...new Set([...ids, ...tables, 'draft', 'v1', 'v2', `โน้ต ${HOME.word}`, `โน้ต ${CLINIC.word}`])];
}

type Get = { path: string; reads: string };
/** the GET routes of every route table, and every other /api/ address written in the server's code */
function getAddresses(): Get[] {
  const tables = Object.values(routeTables).filter(Array.isArray).flat() as { method: string; path: string; handle: () => unknown }[];
  const routes = tables.filter((r) => r.method === 'GET').map((r) => ({ path: r.path, reads: r.handle.toString() }));
  const code = fs.readdirSync(path.join(ROOT, 'server'), { recursive: true, encoding: 'utf8' }).filter((f) => f.endsWith('.ts') && f !== 'routes.ts').map((f) => fs.readFileSync(path.join(ROOT, 'server', f), 'utf8')).join('\n');
  const inCode = [...new Set([...code.matchAll(/['"`](\/api\/[^'"`\s$]*)['"`]/g)].map((m) => m[1]))];
  const prefixes = inCode.filter((p) => p.endsWith('/'));
  assert.deepEqual(prefixes.filter((p) => !['/api/', '/api/owner/', '/api/admin/', '/api/mcp/', '/api/files/', '/api/project-files/', '/api/job-files/', '/api/mcp-file/', '/api/take/'].includes(p)), [], 'a new family of addresses: teach the sweep what to ask there');
  return [...routes, ...inCode.filter((p) => !p.endsWith('/')).map((p) => ({ path: p, reads: '' })), ...[HOME, CLINIC].flatMap((c) => [`/api/files/${c.project}/picture.png`]).map((p) => ({ path: p, reads: '' })), { path: '/api/job-files/:id/one.txt', reads: '' }, { path: '/api/mcp-file/no-such-secret', reads: '' }, ...['/api/take/batch/:project/:id/rows.csv', '/api/take/batch/:project/:id/files.zip', '/api/take/set/:project/:id', '/api/take/upload/:id'].map((p) => ({ path: p, reads: '' }))];
}

test('no answer to any GET holds the other company\'s word, for any role; the owner sees neither', async (t) => {
  const things = thingsToAskFor();
  const queryNames = [...new Set(fs.readdirSync(path.join(ROOT, 'server')).filter((f) => f.endsWith('.ts')).flatMap((f) => [...fs.readFileSync(path.join(ROOT, 'server', f), 'utf8').matchAll(/query\.get\('(\w+)'\)/g)].map((m) => m[1])))];
  const queryValues = ['true', 'all', 'system', 'project', 'shop', 'v1', 'v2', 'person', 'today', 'held', SHARED, HOME.project, CLINIC.project, ...values('SELECT id FROM users')];
  const leaks: string[] = [];
  const broken: string[] = [];
  const sawOwn = new Map<string, Set<string>>(clients.map((c) => [c.who, new Set()]));
  let asked = 0;
  const addresses = getAddresses();
  for (const { who, company, client, key } of clients) {
    const forbidden = [HOME, CLINIC].filter((c) => c !== company);
    for (const address of addresses) {
      let urls = [address.path];
      const params = address.path.match(/:\w+/g) ?? [];
      // two ids in one address: the first is a project, and every one there is; each with everything would be tens of thousands
      for (const param of params) urls = urls.flatMap((u) => (params.length > 1 && param === ':project' ? values('SELECT id FROM projects') : things).map((v) => u.replace(param, encodeURIComponent(v))));
      if (/\bquery\b/.test(address.reads)) {
        const named = queryNames.filter((n) => address.reads.includes(`'${n}'`));
        urls = urls.flatMap((u) => [u, ...(named.length ? named : queryNames).flatMap((n) => queryValues.map((v) => `${u}?${n}=${encodeURIComponent(v)}`))]);
      }
      // a plain address is also asked about each project by name, one's own and the other company's
      const headers = address.path.includes(':') ? [''] : ['', HOME.project, CLINIC.project];
      for (const url of urls) for (const project of headers) {
        const response = await fetch(app.url + url, { headers: { cookie: client.cookie, ...(project ? { 'x-touchstone-project': project } : {}), ...(url.startsWith('/api/mcp/') ? { authorization: `Bearer ${key}` } : {}) } });
        const text = await response.text();
        asked += 1;
        if (response.status >= 500) broken.push(`${who} GET ${url} → ${response.status}`);
        for (const c of forbidden) if (text.includes(c.word)) leaks.push(`${who} GET ${address.path}${url.includes('?') ? url.slice(url.indexOf('?')) : ''} shows ${c.id}`);
        if (company && text.includes(company.word)) sawOwn.get(who)?.add(address.path);
      }
    }
  }
  t.diagnostic(`${addresses.length} addresses · ${clients.length} people · ${asked} requests`);
  assert.deepEqual([...new Set(leaks)], []);
  assert.deepEqual([...new Set(broken)], []);
  // the words really are there: each company's own admin meets them on nearly every page that shows text
  for (const c of [HOME, CLINIC]) {
    const own = sawOwn.get(c.admin) as Set<string>;
    const plain = ['/api/projects', '/api/me', '/api/jobs', '/api/evals', '/api/mcp-keys', '/api/admin/log', '/api/admin/people', '/api/admin/reviews', '/api/admin/usage', '/api/admin/projects', '/api/mcp/tools', `/api/files/${c.project}/picture.png`];
    const byId = ['/api/jobs/:id', '/api/jobs/:id/draft', '/api/jobs/:id/trace', '/api/jobs/:id/rows', '/api/workflows/:id', '/api/admin/reviews/:id/evidence'];
    assert.deepEqual([...plain, ...byId].filter((p) => !own.has(p)), [], `${c.admin} did not meet their own word there`);
  }
});
