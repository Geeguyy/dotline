// Makes tests/fixtures/<name>/: a data folder and a Projects folder as the app of today writes them, on made-up data only.
//   node scripts/make-fixture.mjs m1
// Run it once, with the code of the milestone it is named after, before the code moves on. tests/opensOld.test.ts opens every one of them with the newest code.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { startApp } from '../server/app.ts';
import { loadLatestConfig, ROOT } from '../server/config.ts';

const name = process.argv[2];
if (!/^m\d+$/.test(name ?? '')) throw new Error('say which milestone: node scripts/make-fixture.mjs m1');
const target = path.join(ROOT, 'tests', 'fixtures', name);
if (fs.existsSync(target)) throw new Error(`${target} is there already: a fixture is made once`);

const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'dotline-fixture-')), projects = path.join(temp, 'projects');
// two samples without their made-up month, which no code of a job reads: the folder stays small
const IDS = ['customer-reply', 'clinic-faq', 'vase-clip'];
for (const id of IDS) fs.cpSync(path.join(ROOT, 'samples', id), path.join(projects, id), { recursive: true, filter: (from) => path.basename(from) !== 'demo' });
fs.writeFileSync(path.join(projects, '.samples.json'), `${JSON.stringify(Object.fromEntries(IDS.map((id) => [id, { version: 1, at: '2026-12-28T00:00:00.000Z' }])), null, 2)}\n`);

// since M2 · the programs a script of this machine asks for, as two small stand-ins: the rows are what the app writes, the pictures and clips are not kept
const program = (name, text) => { const file = path.join(temp, name); fs.writeFileSync(file, `#!/bin/sh\n${text}`, { mode: 0o755 }); return file; };
const runners = { sh: '/bin/sh', blender: program('blender', 'while [ "$1" != -- ]; do shift; done; from=$5; to=$7; out=${11}; while [ $from -le $to ]; do echo x > "$out/$from.png"; echo "done $from"; from=$((from + 1)); done\n'), ffmpeg: program('ffmpeg', 'for last; do :; done; echo clip > "$last"\n') };
const app = await startApp(loadLatestConfig({ localScripts: true, runners, leastFree: 0, port: 0, dataDir: path.join(temp, 'data'), projectsDir: projects, privateProjectsDir: null, samples: true }));
const enter = async (username) => {
  const headers = { 'content-type': 'application/json' };
  const call = async (method, address, body, project) => {
    const r = await fetch(app.url + address, { method, headers: { ...headers, ...(project ? { 'x-touchstone-project': project } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
    if (r.headers.get('set-cookie')) headers.cookie = r.headers.get('set-cookie').split(';')[0];
    const data = await r.json();
    if (!r.ok) throw new Error(`${username} ${method} ${address}: ${r.status} ${data.error}`);
    return data;
  };
  await call('POST', '/api/login/trial', { username });
  return call;
};
const settle = () => app.context.queue.idle();
const staff = await enter('staff'), builder = await enter('builder'), maker = await enter('builder2'), REPLY = 'customer-reply';

// jobs in every state a person leaves them in
const send = async (message) => { const { id } = await staff('POST', '/api/jobs', { message }, REPLY); await settle(); return id; };
const read = (id) => staff('GET', `/api/jobs/${id}/draft`, undefined, REPLY);
const decide = async (id, body) => { await staff('POST', `/api/jobs/${id}/decision`, { draftHash: (await read(id)).draftHash, ...body }, REPLY); await settle(); };
const used = await send('ของยังไม่ถึงเลย เลขคำสั่งซื้อ 100901');
await decide(used, { decision: 'edit', text: 'ทีมงานจะตรวจกับขนส่งแล้วแจ้งภายใน 1 วันทำการค่ะ', confirm: true });
await staff('POST', `/api/jobs/${used}/sent`, {}, REPLY);
const back = await send('มีหน้าร้านให้ไปดูของจริงไหมคะ');
await decide(back, { decision: 'return', reason: 'ขอสั้นกว่านี้' });
await send('ขอเปลี่ยนที่อยู่จัดส่งได้ไหม เลขคำสั่งซื้อ 100902');
const cut = await send('สินค้าส่งช้ามาก เลขคำสั่งซื้อ 100903');

// a version that is tested and waits for a second person, and a try
await builder('POST', '/api/evals', { version: 'v3' }, REPLY);
await builder('POST', '/api/reviews', { version: 'v3', note: 'ถามข้อมูลที่ขาดก่อนร่าง' }, REPLY);
await builder('POST', '/api/workflows/draft/try', { version: 'v3', message: 'มีหน้าร้านให้ไปดูของจริงไหมคะ' }, REPLY);

// a project that is only drawn: its brief, steps, form, cases and a note, as the pages write them
const { id: drawn } = await maker('POST', '/api/projects', { name: 'ถามเรื่องที่จอดรถ', about: 'ตอบพนักงานเรื่องที่จอดรถ', from: 'draft' });
const lay = async (file, value) => { const now = (await maker('GET', `/api/project-files/${drawn}`, undefined, drawn)).files[file]; await maker('PUT', `/api/project-files/${drawn}`, { path: file, value, base: now?.rev ?? null }, drawn); };
await lay('draft/flow.json', { steps: [{ id: 's1', kind: 'ai', name: 'ร่างคำตอบ', what: 'ตอบจากโน้ตเรื่องที่จอดรถ' }, { id: 's2', kind: 'person', name: 'คนอ่านก่อนใช้', what: 'อ่านแล้วกดผ่าน' }] });
await lay('brain/ที่จอดรถ.md', '---\nที่มา: ประกาศฝ่ายอาคาร\n---\n\n- **ชั้น B1:** จอดได้ 7:00 ถึง 20:00\n');
await settle();

// since M1 · a drawn project that became an app: tested, kept as a version, approved, on as a trial, asked for by an employee; one job used, one that waits at a step in the middle; and a request nobody answered yet
const admin = await enter('admin'), { id: made } = await maker('POST', '/api/projects', { name: 'ถามเรื่องวันลา', about: 'ตอบพนักงานเรื่องวันลา', from: 'draft' }), step = (id, stepName, who, more) => ({ id, name: stepName, who, does: '', agent: null, skills: [], tools: [], notes: [], ...more });
const put = async (file, value) => { const now = (await maker('GET', `/api/project-files/${made}`, undefined, made)).files[file]; await maker('PUT', `/api/project-files/${made}`, { path: file, value, base: now?.rev ?? null }, made); };
await put('brain/ลาพักร้อน.md', '- ปีละ 10 วันทำการ เมื่อทำงานครบ 1 ปี\n');
await put('draft/flow.json', { steps: [step('s1', 'ตอบจากโน้ต', 'ai', { does: 'Answer the question from the notes.', notes: ['*'], onFail: { do: 'answer', text: 'ไม่รู้ ถามฝ่ายบุคคล' } }), step('s2', 'คนที่สองอ่าน', 'person', { to: { who: 'sender' } }), step('s3', 'คนถามอ่าน', 'person', { to: { who: 'sender' } })] });
await put('draft/form.json', { fields: [{ id: 'question', name: 'คำถาม', kind: 'long', must: true, max: 500 }] });
await put('draft/cases.json', { cases: [{ id: 'C-1', name: 'ลาพักร้อน', given: 'ลาพักร้อนได้กี่วัน', expect: '10 วัน', off: null }] });
await maker('POST', '/api/draft/test', {}, made); await maker('POST', '/api/draft/publish', {}, made);
const { id: review } = await maker('POST', '/api/reviews', { version: 'v1', note: 'รุ่นแรก' }, made); await admin('POST', `/api/admin/reviews/${review}/approve`, { against: '' });
await maker('POST', '/api/versions/live', { version: 'v1', reason: 'พร้อมแล้ว', against: '' }, made);
const { id: asked } = await staff('POST', '/api/requests', { kind: 'access', project: made, why: 'พนักงานถามบ่อย' }); await admin('POST', `/api/admin/requests/${asked}`, { answer: 'yes' });
await maker('POST', '/api/requests', { kind: 'tool', project: made, words: 'นับวันลา', why: 'AI คิดเลขพลาด' });
for (let i = 0; i < 2; i += 1) { await staff('POST', '/api/jobs', { app: 'main', input: { question: 'ลาพักร้อนได้กี่วัน' } }, made); await settle(); }

// since M2 · work on this machine: a clip that was made, one shot again, and passed; one that was held because a script changed after it was allowed; one cut off in the middle
const VASE = 'vase-clip', team = await enter('owner'), clips = await enter('marketing'), calm = async () => { for (let i = 0; i < 5; i += 1) { await settle(); await app.context.lane.idle(); await new Promise((r) => { setTimeout(r, 30); }); } };
const allow = async () => { for (const s of (await team('GET', '/api/owner/scripts')).projects.find((p) => p.id === VASE).scripts) if (!s.allowed) await team('POST', `/api/owner/scripts/${VASE}/${s.id}/allow`, { sha: s.sha }); };
await allow(); await maker('POST', '/api/evals', { version: 'v1' }, VASE); await maker('POST', '/api/versions/live', { version: 'v1', reason: 'รุ่นแรก', against: '' }, VASE);
const film = async () => { const { id } = await clips('POST', '/api/jobs', { app: 'main', input: { glaze: 'celadon', seconds: '3' } }, VASE); await calm(); return id; };
const seen = async (id) => (await clips('GET', `/api/jobs/${id}/draft`, undefined, VASE)).draftHash, passes = async (id) => { await clips('POST', `/api/jobs/${id}/decision`, { decision: 'approve', draftHash: await seen(id) }, VASE); await calm(); };
const one = await film(); await clips('POST', `/api/jobs/${one}/again`, { part: 'neck', reason: 'แสงแรงไป', draftHash: await seen(one) }, VASE); await calm(); await passes(one); await passes(one);
const broken = await film(), join = path.join(projects, VASE, 'local', 'join.sh'), was = fs.readFileSync(join);
fs.appendFileSync(join, '# changed\n'); // the door refuses such a job by now, so it is laid in line as one that was sent a moment before the change
app.context.db.prepare("INSERT INTO jobs (id, project, message, state, created_by, created_at, updated_at, queued_at, input_json, app) SELECT 'J-HELD2222', project, message, 'queued', created_by, updated_at, updated_at, updated_at, input_json, app FROM jobs WHERE id = ?").run(one); app.context.queue.kick(); await calm(); fs.writeFileSync(join, was);
app.context.db.prepare("UPDATE job_tasks SET state = 'running', unit_done = 5, pid = 999999, born = 'then' WHERE id = (SELECT MIN(id) FROM job_tasks WHERE job_id = ?)").run(broken);
app.context.db.prepare("UPDATE runs SET at_step = 'frames', wait = 'task' WHERE job_id = ?").run(broken); app.context.db.prepare("UPDATE jobs SET state = 'running' WHERE id = ?").run(broken);

// since M3 · one's own AI: an app open to a department in both ways, a key and one that was cancelled, a job that waits for the client, one that was handed in and waits for a person, one set to rest, a call that was refused
await admin('POST', `/api/admin/access/${made}`, { dept: 'cs', doors: 'both' }); await admin('POST', `/api/admin/access/${REPLY}`, { dept: 'cs', doors: 'web' });
const { key } = await staff('POST', '/api/my/mcp-keys', { label: 'Claude ของฉัน' }), { id: gone } = await staff('POST', '/api/my/mcp-keys', { label: 'เครื่องเก่า' }); await staff('POST', `/api/my/mcp-keys/${gone}/revoke`, {});
const tool = async (name, args) => JSON.parse((await (await fetch(`${app.url}/api/mcp/call`, { method: 'POST', headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' }, body: JSON.stringify({ tool: name, arguments: args, client: 'pretend-ai', clientVersion: '1.0' }) })).json()).text);
const own = async () => (await tool('job_start', { app: made, schema_version: 1, inputs: { question: 'ลาพักร้อนได้กี่วัน' } })).job;
await own(); const handed = await own(), { turn } = await tool('step_next', { job: handed }); await tool('step_submit', { job: handed, turn, answer: { known: true, answer: 'ปีละ 10 วันทำการค่ะ', notes: ['ลาพักร้อน'] } }); await tool('step_submit', { job: handed, turn, answer: {} });
await staff('POST', `/api/jobs/${await own()}/stop`, {}, made);

// since M5 · a case that matters, three ways compared, a case held back, a note with two versions, a rule that waits for the admin, a skill with two versions, reasons put together, a wish that was answered
await builder('POST', '/api/evals/important', { id: 'c10', on: true }, REPLY);
await builder('POST', '/api/evals/important', { id: 'r1', on: true }, REPLY); await builder('POST', '/api/evals/important', { id: 'r1', on: false, why: 'ไม่ใช่เรื่องใหญ่แล้ว' }, REPLY);
await admin('POST', `/api/admin/holdout/${REPLY}`, { jobs: [{ id: used, must: 'วันทำการ' }] });
const { id: compared } = await builder('POST', '/api/ways', { next: 'v4', live: 'v2', rounds: 1, way: 'stand-in' }, REPLY);
for (let i = 0; i < 400 && (await builder('GET', `/api/ways?run=${compared}`, undefined, REPLY)).run.state === 'running'; i += 1) await new Promise((r) => { setTimeout(r, 25); });
const noteNow = async (named) => (await builder('GET', '/api/notes', undefined, REPLY)).notes.find((n) => n.name === named), shop = await noteNow('เวลาทำการ'), promise = await noteNow('สิ่งที่ห้ามสัญญา');
await builder('POST', '/api/notes', { name: shop.name, text: `${shop.text}\n- วันหยุดยาวแจ้งล่วงหน้า 7 วัน`, why: 'ลูกค้าถามบ่อย', seen: shop.hash }, REPLY);
await builder('POST', '/api/proposals', { note: promise.name, text: `${promise.text}\n- ห้ามรับปากว่าเสร็จภายในวันนี้`, why: 'พนักงานขอ' }, REPLY);
const { id: skill } = await maker('POST', '/api/project-skills', { name: 'บอกที่มา', text: 'Name the note the answer comes from.', why: 'เริ่ม', steps: ['s1'] }, made); await maker('POST', '/api/project-skills', { id: skill, seen: 1, name: 'บอกที่มา', text: 'Name the note the answer comes from, in one line.', why: 'สั้นลง', steps: ['s1'] }, made);
await staff('POST', '/api/wishes', { text: 'อยากให้ถามเลขคำสั่งซื้อก่อน' }, REPLY); const [wish] = (await builder('GET', '/api/wishes', undefined, REPLY)).wishes; await builder('POST', `/api/wishes/${wish.id}/answer`, { answer: 'taken' }, REPLY);
// since M4 · many rows at once (some done, one that lacks something, some still to come), a system of the company with a call, a try of a tool, work by the clock; and a step that uses a tool
const pricing = (await maker('POST', '/api/projects', { name: 'เช็กราคา', about: 'ราคาล้างแอร์ตามรุ่น', from: 'draft' })).id, set = async (file, value) => { const now = (await maker('GET', `/api/project-files/${pricing}`, undefined, pricing)).files[file]; await maker('PUT', `/api/project-files/${pricing}`, { path: file, value, base: now?.rev ?? null }, pricing); };
const { code: prices } = await admin('POST', '/api/admin/systems', { kind: 'file-table', name: 'ราคาล้าง', about: 'ราคาตามรุ่น', project: pricing, key: 'รุ่น', table: 'รุ่น,ราคา\nFTKM12,600\nIG13R,700' }); await admin('POST', `/api/admin/systems/${prices}/test`, { given: { value: 'IG13R' } });
await set('draft/flow.json', { steps: [step('s1', 'ขอรุ่นเครื่อง', 'code', { kind: 'ask', asks: [{ when: [], has: 'model', ask: 'เครื่องรุ่นอะไรคะ' }] }), step('s2', 'อ่านราคา', 'code', { kind: 'tool', tool: `system:${prices}`, put: 'answer', with: { value: 'field:model' } }), step('s3', 'คนถามอ่าน', 'person', { kind: 'gate', to: { who: 'sender' } })] });
await set('draft/form.json', { fields: [{ id: 'model', name: 'รุ่น', kind: 'text', must: true, max: 60 }] }); await set('draft/cases.json', { cases: [{ id: 'C-1', name: 'ไดกิ้น', given: 'FTKM12', expect: '600', off: null }] });
await maker('POST', '/api/draft/test', {}, pricing); await maker('POST', '/api/draft/publish', {}, pricing); const { id: second } = await maker('POST', '/api/reviews', { version: 'v1', note: 'รุ่นแรก' }, pricing); await admin('POST', `/api/admin/reviews/${second}/approve`, { against: '' }); await maker('POST', '/api/versions/live', { version: 'v1', reason: 'พร้อมแล้ว', against: '' }, pricing);
const { id: want } = await staff('POST', '/api/requests', { kind: 'access', project: pricing, why: 'ลูกค้าถามราคา' }); await admin('POST', `/api/admin/requests/${want}`, { answer: 'yes' });
await maker('POST', `/api/tools/system:${prices}/try`, { given: { value: 'FTKM12' } }, pricing); await maker('PUT', '/api/schedule', { state: 'on', days: [1, 2, 3, 4, 5], at: '08:30', input: { model: 'FTKM12' } }, pricing);
const { id: rows } = await staff('POST', '/api/batches', { text: 'FTKM12\nไม่บอก\nIG13R\nFTKM12X', as: 'lines', name: 'ราคาวันนี้' }, pricing); await staff('POST', `/api/batches/${rows}/act`, { do: 'pause' }, pricing); await settle();

// one job as a stop in the middle leaves it: taken by the worker, its round begun and not ended
const { db } = app.context, at = '2026-12-28T01:00:00.000Z';
db.prepare("UPDATE jobs SET state = 'running', step_now = 'AI ร่าง' WHERE id = ?").run(cut);
db.prepare("INSERT INTO runs (id, job_id, round, workflow, version, notes_used, llm_mode, state, started_at) SELECT 'R-CUT22222', job_id, round + 1, workflow, version, notes_used, llm_mode, 'running', ? FROM runs WHERE job_id = ? ORDER BY round DESC LIMIT 1").run(at, cut);
db.exec('DELETE FROM sessions');
db.exec('PRAGMA journal_mode = DELETE');
await new Promise((done) => app.server.close(done));
db.close();

fs.mkdirSync(path.join(target, 'data'), { recursive: true });
fs.copyFileSync(path.join(temp, 'data', 'dotline.db'), path.join(target, 'data', 'touchstone.db'));
fs.cpSync(projects, path.join(target, 'projects'), { recursive: true });
fs.rmSync(temp, { recursive: true, force: true });
console.log(`made ${path.relative(ROOT, target)}`);
