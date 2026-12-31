// What an outside reader found after step 3: limits that count work already accepted, calls of a round that failed, ids that
// mean something else to the app, AI calls that are not jobs, a paused project, and a project that cannot be made.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { after, afterEach, before, test } from 'node:test';
import { sendTry, fakeAi, isThaiSentence, projectOf, settle, startTestApp, type Client } from './helpers.ts';
import { setCompanySetting } from '../server/companyScope.ts';
import { ROOT } from '../server/config.ts';
import { AiTimeout, RouteUnavailable, type AskRequest, type Llm } from '../server/llm.ts';

let app: Awaited<ReturnType<typeof startTestApp>>;
let place: string;
let staff: Client, builder: Client, admin: Client;
let realLlm: Llm;
let letAllGo = () => {}; // opens the gate of the slow AI below, also when a test stopped half way
before(async () => {
  place = fs.mkdtempSync(path.join(os.tmpdir(), 'touchstone-private-'));
  app = await startTestApp({ privateProjectsDir: place, claudeBin: '/usr/bin/false', codexBin: '/usr/bin/false' });
  realLlm = app.context.llm;
  [staff, builder, admin] = [(await app.login('staff')).in('customer-reply'), (await app.login('builder')).in('customer-reply'), (await app.login('admin')).in('customer-reply')];
});
afterEach(async () => {
  letAllGo();
  app.context.db.prepare('DELETE FROM quotas').run();
  app.context.db.prepare("UPDATE projects SET status = 'active'").run();
  app.context.queue.kick();
  await settle(app);
  app.context.llm = realLlm;
});
after(async () => { await app.stop(); });

const LATE = 'สั่งของไปตั้งแต่อาทิตย์ก่อน ยังไม่ถึงเลย ช้ามาก';
const idOf = (username: string) => (app.context.db.prepare('SELECT id FROM users WHERE username = ?').get(username) as { id: number }).id;
const limit = (values: Record<string, unknown>, scope = 'company', id: unknown = null) => admin.put('/api/admin/usage', { scope, id, per: 'day', ...values });
const usage = async () => (await admin.get('/api/admin/usage')).data;
const used = async () => (await usage()).company.used;
const send = (as = staff) => as.post('/api/jobs', { message: LATE });
const sendMany = async (n: number) => { const all = await Promise.all(Array.from({ length: n }, () => send())); return { ok: all.filter((r) => r.status === 200), no: all.filter((r) => r.status !== 200) }; };
const pause = (status: 'archived' | 'active', project = 'customer-reply') => admin.post(`/api/admin/projects/${project}/status`, { status });

/** an AI that answers only when let go, so everything sent meanwhile is really still open */
function slowAi(mode: 'claude-local' | 'claude-api' = 'claude-local') {
  let letGo = () => {};
  const gate = new Promise<void>((r) => { letGo = r; });
  letAllGo = letGo;
  const fake = fakeAi(app, (r) => (r.purpose === 'judge' ? { result: 'pass', reason: 'ผ่าน' } : { answer: 'สวัสดีค่ะ' }));
  const ask = app.context.llm.ask;
  const way = mode === 'claude-api' ? 'api' : 'account';
  app.context.llm = { ...app.context.llm, mode, route: { brand: 'claude', way }, ask: async (r: AskRequest) => { await gate; return { ...(await ask(r)), mode }; } };
  return { letGo, sent: fake.sent };
}
/** an AI that fails at one kind of call */
function failing(purpose: string, error: () => Error) {
  fakeAi(app, () => ({ answer: 'สวัสดีค่ะ' }));
  const ask = app.context.llm.ask;
  app.context.llm = { ...app.context.llm, ask: async (r: AskRequest) => { if (r.purpose === purpose) throw error(); return ask(r); } };
}

test('1 · a limit on tokens nobody has a measure for yet lets one job in at a time, and says to wait', async () => {
  const ai = slowAi();
  await limit({ tokens: 100_000 });
  const { ok, no } = await sendMany(5);
  assert.deepEqual([ok.length, no.length], [1, 4]);
  assert.equal(no[0].status, 429);
  assert.match(no[0].data.error, /กันไว้ให้งานที่กำลังทำอยู่แล้ว ลองส่งอีกครั้งเมื่องานก่อนหน้าเสร็จ/);
  ai.letGo();
  await settle(app);
  assert.equal((await send()).status, 200, 'the first one is done: there is room again');
});

test('1 · room for one call: of 30 jobs sent at once one is accepted; a wider limit takes as many as it has room for and is never passed', async () => {
  let ai = slowAi();
  let had = (await used()).calls;
  await limit({ calls: had + 1 });
  let { ok, no } = await sendMany(30);
  assert.deepEqual([ok.length, no.length], [1, 29]);
  ai.letGo();
  await settle(app);
  assert.ok((await used()).calls <= had + 2, 'at most the one job that was accepted goes over');
  app.context.llm = realLlm;
  ai = slowAi();
  had = (await used()).calls;
  await limit({ calls: had + 20 });
  ({ ok, no } = await sendMany(30));
  assert.equal(ok.length, 10, 'a job of the version in use asks the AI twice');
  ai.letGo();
  await settle(app);
  assert.equal((await used()).calls, had + 20);
});

test('1 · tokens and API money are held for open jobs too, by the largest of the last calls', async () => {
  let ai = slowAi();
  const { tokens } = await used();
  const biggest = (app.context.db.prepare('SELECT MAX(tokens_in + tokens_out) AS n FROM steps').get() as { n: number }).n;
  await limit({ tokens: tokens + biggest * 6 });
  assert.equal((await sendMany(20)).ok.length, 3, 'two calls a job, room for six');
  ai.letGo();
  await settle(app);
  app.context.db.prepare('DELETE FROM quotas').run();
  app.context.llm = realLlm;
  ai = slowAi('claude-api');
  await limit({ apiUsd: 5 });
  assert.equal((await sendMany(10)).ok.length, 1, 'no API call has been made yet, so its price is not known: one at a time');
  ai.letGo();
  await settle(app);
  // an account has no API money to hold
  app.context.llm = realLlm;
  ai = slowAi();
  assert.equal((await sendMany(10)).ok.length, 10);
  ai.letGo();
  await settle(app);
});

test('1 · a job that waits for a person holds nothing', async () => {
  const { calls } = await used();
  assert.ok((app.context.db.prepare("SELECT COUNT(*) AS n FROM jobs WHERE state = 'waiting'").get() as { n: number }).n > 3);
  await limit({ calls: calls + 1 });
  assert.equal((await send()).status, 200);
});

test('2 · a round that fails keeps the steps it finished and the call that failed; it counts, and does not look finished', async () => {
  const had = await used();
  failing('judge', () => new Error('AI พังกลางทาง'));
  const { data } = await send();
  await settle(app);
  assert.equal((await builder.get(`/api/jobs/${data.id}`)).data.state, 'held');
  assert.equal((await used()).calls, had.calls + 2, 'the draft that was answered and the check that was not');
  assert.equal((await used()).tokens, had.tokens + 120, 'the tokens of a call that failed are not known: none are made up');
  const [run] = (await builder.get(`/api/jobs/${data.id}/trace`)).data.runs;
  const last = run.steps.at(-1);
  assert.deepEqual([run.state, last.kind, last.failed, last.ok], ['failed', 'llm-judge', true, null]);
  assert.match(last.detail, /AI พังกลางทาง/);
  assert.ok(run.steps.slice(0, -1).every((s: any) => s.failed === false));
  assert.equal((await builder.get(`/api/jobs/${data.id}/draft`)).data.ready, false);
});

test('2 · every try that ran out of time counts; a call that was never made does not', async () => {
  let had = (await used()).calls;
  failing('draft', () => new AiTimeout('AI ไม่ตอบ (หมดเวลา)'));
  await send();
  await settle(app);
  assert.equal((await used()).calls, had + 3);
  had += 3;
  app.context.llm = realLlm;
  failing('draft', () => new RouteUnavailable('ปิดอยู่'));
  const { data } = await send();
  await settle(app);
  assert.equal((await used()).calls, had);
  assert.equal((await builder.get(`/api/jobs/${data.id}/trace`)).data.runs[0].steps.at(-1).failed, true, 'the trace still says where it stopped');
});

test('3 · ids that mean something to the app are refused, in the same words as one that is taken', async () => {
  const make = (id: string) => admin.post('/api/admin/projects', { id, name: 'ทดสอบ', about: 'ทดสอบ', ownerId: idOf('builder') });
  for (const id of ['all', 'system', 'shop', 'ai', 'api', 'brain', 'workflow', 'project', 'home', 'clinic', 'template', 'empty', 'null', 'undefined']) {
    const r = await make(id);
    assert.equal(r.status, 409, id);
    assert.match(r.data.error, /รหัสนี้ใช้ไม่ได้/);
  }
  assert.deepEqual(fs.readdirSync(place), []);
});

test('4 · tries and test runs count on a line of their own, and the company\'s limit stops them with the same sentence', async () => {
  const had = await used();
  assert.equal((await builder.post('/api/workflows/draft/try', { version: 'v2', message: LATE })).status, 200);
  const tried = await used();
  assert.equal(tried.other.calls, had.other.calls + 2);
  assert.equal(tried.calls, had.calls + 2, 'in the whole too');
  assert.equal((await builder.post('/api/evals', { version: 'v2' })).status, 200);
  const tested = await used();
  assert.ok(tested.other.calls > tried.other.calls);
  assert.equal(tested.jobs, had.jobs);
  await limit({ calls: tested.calls });
  const words = (await send()).data.error;
  assert.match(words, /^วันนี้ใช้ AI ครบจำนวนที่บริษัทตั้งไว้แล้ว/);
  for (const r of [await builder.post('/api/workflows/draft/try', { version: 'v2', message: LATE }), await builder.post('/api/evals', { version: 'v2' })]) assert.deepEqual([r.status, r.data.error], [429, words]);
  assert.deepEqual((await used()).calls, tested.calls);
});

test('4 · tries sent at the same moment do not all get through, and one that fails counts', async () => {
  const ai = slowAi();
  await limit({ calls: (await used()).calls + 1 });
  const all = [1, 2, 3, 4].map(() => builder.post('/api/workflows/draft/try', { version: 'v2', message: LATE }));
  setTimeout(ai.letGo, 100);
  assert.deepEqual((await Promise.all(all)).map((r) => r.status).sort(), [200, 429, 429, 429]);
  app.context.db.prepare('DELETE FROM quotas').run();
  app.context.llm = realLlm;
  const had = (await used()).other.calls;
  failing('judge', () => new Error('พัง'));
  await builder.post('/api/workflows/draft/try', { version: 'v2', message: LATE });
  assert.equal((await used()).other.calls, had + 2);
});

test('5 · while a project is paused its jobs wait in line, the sender reads why, and they go on when it opens again', async () => {
  const ai = slowAi();
  const first = (await send()).data.id, second = (await send()).data.id;
  assert.equal((await pause('archived')).status, 200);
  ai.letGo();
  await settle(app);
  // the round that was running came to its end; the next was not taken
  const [one, two] = [(await staff.get(`/api/jobs/${first}`)), (await staff.get(`/api/jobs/${second}`))];
  assert.deepEqual([one.status, one.data.state, one.data.paused, one.data.canDecide], [200, 'waiting', true, false]);
  assert.deepEqual([two.status, two.data.state, two.data.paused, two.data.queuePosition], [200, 'queued', true, null]);
  assert.equal((await staff.get(`/api/jobs/${first}/draft`)).data.ready, true, 'what is there can be read');
  const decide = await staff.post(`/api/jobs/${first}/decision`, { decision: 'approve' });
  assert.equal(decide.status, 409);
  assert.match(decide.data.error, /พักอยู่/);
  const mine = (await staff.get('/api/me')).data.projects.find((p: any) => p.id === 'customer-reply');
  assert.deepEqual([mine.paused, mine.open, mine.role], [true, false, 'user']);
  // a builder reads their own jobs there and nothing else; someone not in it learns nothing
  assert.equal((await builder.get(`/api/jobs/${first}`)).status, 404);
  assert.equal((await builder.get('/api/workflows/draft')).status, 409);
  assert.equal((await (await app.login('builder2')).in('customer-reply').get(`/api/jobs/${first}`)).status, 404);
  assert.equal((await (await app.login('clinic-staff')).in('customer-reply').get(`/api/jobs/${first}`)).status, 404);
  await pause('active');
  await settle(app);
  assert.deepEqual([(await staff.get(`/api/jobs/${second}`)).data.state, (await staff.get(`/api/jobs/${second}`)).data.paused], ['waiting', false]);
});

test('5 · the queue of other projects goes on past a paused one', async () => {
  const make = await admin.post('/api/admin/projects', { id: 'second', name: 'ที่สอง', about: 'ทดสอบ', ownerId: idOf('builder') });
  assert.equal(make.status, 200);
  const ai = slowAi();
  await send();
  const waits = (await send()).data.id;
  await pause('archived');
  const other = sendTry(app, 'builder', 'second', 'v1', LATE).data.id;
  ai.letGo();
  await settle(app);
  const state = (id: string) => (app.context.db.prepare('SELECT state FROM jobs WHERE id = ?').get(id) as { state: string }).state;
  assert.deepEqual([state(waits), state(other)], ['queued', 'waiting']);
});

test('a paused project for the admin: reading and Brain go on; setting a version live, going back and trying ask to open it first', async () => {
  await builder.post('/api/evals', { version: 'v3' });
  assert.equal((await builder.post('/api/reviews', { version: 'v3', note: 'ขอตรวจ' })).status, 200);
  await pause('archived');
  for (const p of ['/api/jobs', '/api/workflows/draft', '/api/admin/reviews']) assert.equal((await admin.get(p)).status, 200, p);
  const [request] = (await admin.get('/api/admin/reviews')).data.waiting;
  assert.equal(request.paused, true);
  for (const r of [await admin.post(`/api/admin/reviews/${request.id}/live`, { against: request.live }), await admin.post('/api/versions/rollback'), await admin.post('/api/workflows/draft/try', { version: 'v3', message: LATE })]) {
    assert.equal(r.status, 409);
    assert.match(r.data.error, /^เปิดโปรเจกต์ก่อน/);
  }
  assert.equal((await admin.get('/api/admin/reviews')).data.waiting[0].id, request.id, 'the request still waits');
  await pause('active');
  assert.equal((await admin.post(`/api/admin/reviews/${request.id}/return`, { reason: 'ลองดู' })).status, 200);
});

test('6 · a private place that is inside the app by another spelling or through a link is still inside', async () => {
  const { config } = app.context;
  const kept = config.privateProjectsDir;
  const link = path.join(place, '..', `link-${path.basename(place)}`);
  fs.symlinkSync(path.join(ROOT, 'samples'), link);
  try {
  // on a disk that tells capital letters apart this spelling is another folder, and "not found" is the right answer
  for (const dir of [link, path.join(ROOT.toUpperCase(), 'samples'), path.join(ROOT, 'server', '..', 'samples')]) {
    config.privateProjectsDir = dir;
    const { create } = (await admin.get('/api/admin/projects')).data;
    assert.equal(create.ok, false, dir);
    if (fs.existsSync(dir)) assert.match(create.reason, /อยู่ในโฟลเดอร์ของแอป/, dir);
  }
  } finally { config.privateProjectsDir = kept; fs.unlinkSync(link); } // or the next test would write into the repo
});

test('7 · a person\'s limit is kept under their real id, however it was written', async () => {
  const id = idOf('staff');
  for (const written of [`0${id}`, `${id}.0`, ` ${id} `]) await limit({ jobs: 5 }, 'user', written);
  assert.deepEqual((app.context.db.prepare("SELECT scope_id FROM quotas WHERE scope = 'user'").all() as { scope_id: string }[]).map((r) => r.scope_id), [String(id)]);
  assert.equal((await usage()).people.find((p: any) => p.id === String(id)).limit.jobs, 5);
});

test('8 · a folder that cannot be made is a sentence; the project and its line in the log are kept together or not at all', async () => {
  const make = (id: string) => admin.post('/api/admin/projects', { id, name: 'ทดสอบ', about: 'ทดสอบ', ownerId: idOf('builder') });
  fs.chmodSync(place, 0o500);
  const refused = await make('locked');
  fs.chmodSync(place, 0o700);
  assert.equal(refused.status, 409);
  assert.ok(isThaiSentence(refused.data.error) && !refused.data.error.includes(place));
  app.context.db.exec("CREATE TRIGGER no_log BEFORE INSERT ON audit_log WHEN NEW.action = 'project.add' BEGIN SELECT RAISE(ABORT, 'x'); END");
  const half = await make('half');
  app.context.db.exec('DROP TRIGGER no_log');
  assert.equal(half.status, 409);
  assert.ok(isThaiSentence(half.data.error));
  assert.equal(app.context.db.prepare("SELECT id FROM projects WHERE id = 'half'").get(), undefined);
  assert.ok(!fs.existsSync(path.join(place, 'half')));
  assert.equal((await make('half')).status, 200, 'the same id works afterwards');
});

test('9 · trial jobs are not in a real user\'s queue numbers', async () => {
  const ai = slowAi();
  for (let i = 0; i < 3; i++) sendTry(app, 'builder', 'customer-reply', 'v2', LATE);
  const { data } = await send();
  assert.equal((await staff.get(`/api/jobs/${data.id}`)).data.queuePosition, 1);
  ai.letGo();
  await settle(app);
});

// ----- what a second reading of the fixes above found -----

/** one more project of the same company, with the empty template's v1 */
async function another(id: string) {
  assert.equal((await admin.post('/api/admin/projects', { id, name: 'อีกโปรเจกต์', about: 'ทดสอบ', ownerId: idOf('builder') })).status, 200);
  return { try: () => sendTry(app, 'builder', id, 'v1', LATE), v1: path.join(projectOf(app, id).workflowDir, 'v1.json') };
}

test('10 · jobs in line in a paused project hold nothing of a limit shared with other projects; the one that is running still does', async () => {
  const other = await another('beside');
  const ai = slowAi();
  await send();
  const waits = (await send()).data.id;
  await pause('archived');
  const { calls } = await used();
  await limit({ calls: calls + 2 });
  assert.equal((await other.try()).status, 429, 'the running job may still make its two calls');
  ai.letGo();
  await settle(app);
  assert.equal((await staff.get(`/api/jobs/${waits}`)).data.state, 'queued');
  await limit({ calls: (await used()).calls + 1 });
  app.context.llm = realLlm;
  await limit({ calls: (await used()).calls + 1 });
  assert.equal((await other.try()).status, 200);
});

test('11 · the pictures of a paused project are for its admin only, in the same words as the rest of it', async () => {
  const media = path.join(projectOf(app).dir, 'media');
  fs.mkdirSync(media, { recursive: true });
  fs.writeFileSync(path.join(media, 'a.png'), 'x');
  const open = async (who: Client) => { const r = await fetch(`${app.url}/api/files/customer-reply/a.png`, { headers: { cookie: who.cookie } }); return { status: r.status, body: await r.text() }; };
  assert.deepEqual([(await open(staff)).status, (await open(builder)).status], [200, 200]);
  await pause('archived');
  for (const who of [staff, builder]) {
    const r = await open(who);
    assert.equal(r.status, 409);
    assert.match(JSON.parse(r.body).error, /^โปรเจกต์นี้พักอยู่/);
  }
  assert.equal((await open(admin)).status, 200);
  assert.equal((await open(await app.login('clinic-staff'))).status, 404);
});

test('12 · a job whose version file is gone counts as one call, and does not stop other projects', async () => {
  const other = await another('gone');
  const ai = slowAi();
  await send();
  const lost = (await other.try()).data.id;
  const kept = fs.readFileSync(other.v1);
  fs.rmSync(other.v1);
  try {
    await limit({ calls: (await used()).calls + 4 }); // two for the running job, one for the lost one: room for one more job
    assert.equal((await send()).status, 200);
    assert.equal((await send()).status, 429);
    ai.letGo();
    await settle(app);
    assert.equal((app.context.db.prepare('SELECT state FROM jobs WHERE id = ?').get(lost) as { state: string }).state, 'held', 'the job itself says what is missing');
  } finally { fs.writeFileSync(other.v1, kept); }
});

test('13 · a test run starts only with room for every call it makes, and says how many are missing', async () => {
  fakeAi(app, (r) => (r.purpose === 'risk' ? { risk: 'high', reason: 'เสี่ยง' } : { result: 'pass', reason: 'ผ่าน' }));
  for (const version of ['v2', 'v3']) {
    let had = (await used()).calls;
    assert.equal((await builder.post('/api/evals', { version })).status, 200);
    const need = (await used()).calls - had;
    assert.ok(need > 1);
    had += need;
    await limit({ calls: had + need - 1 });
    const refused = await builder.post('/api/evals', { version });
    assert.deepEqual([refused.status, refused.data.error], [429, `ทดสอบครั้งนี้ต้องเรียก AI ${need} ครั้ง แต่โควตาวันนี้เหลือ ${need - 1} ครั้ง จึงยังไม่เริ่ม ลองอีกครั้งพรุ่งนี้ หรือแจ้งผู้ดูแลของคุณ`]);
    assert.equal((await used()).calls, had, 'nothing was asked');
    await limit({ calls: had + need });
    assert.equal((await builder.post('/api/evals', { version })).status, 200, 'exactly enough is enough');
    assert.equal((await used()).calls, had + need);
    app.context.db.prepare('DELETE FROM quotas').run();
  }
  // a limit smaller than one test run: waiting until tomorrow would not help
  app.context.db.prepare('DELETE FROM other_ai_calls').run();
  app.context.db.prepare("UPDATE runs SET started_at = '2020-01-01T00:00:00.000Z'").run();
  app.context.db.prepare("UPDATE brain_questions SET created_at = '2020-01-01T00:00:00.000Z'").run();
  await limit({ calls: 1 });
  assert.match((await builder.post('/api/evals', { version: 'v2' })).data.error, /เหลือ 1 ครั้ง จึงยังไม่เริ่ม แจ้งผู้ดูแลของคุณให้เพิ่มโควตา$/);
});

test('14 · an API call that fails or runs out of time counts the money held for it, the same as in the ledger of API money', async () => {
  let hang = false;
  const server = http.createServer((req, res) => { req.resume(); if (!hang) { res.writeHead(500, { 'content-type': 'application/json' }); res.end('{"error":{"message":"overloaded"}}'); } });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()));
  const { config, db } = app.context;
  const kept = { claudeApiBase: config.claudeApiBase, aiTimeoutMs: config.aiTimeoutMs };
  config.claudeApiBase = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  process.env.ANTHROPIC_API_KEY = 'pretend-anthropic-key';
  setCompanySetting(db, 'apiDailyCapUsd', '50', idOf('admin'), 'home');
  const route = { brand: 'claude', way: 'api' } as const;
  app.context.llm = { ...realLlm, mode: 'claude-api', route, ask: (r) => realLlm.ask({ ...r, route }) };
  const ledger = () => (db.prepare('SELECT COALESCE(SUM(usd), 0) AS usd, COUNT(*) AS n FROM api_money').get() as { usd: number; n: number });
  /** what this adds to the limit is what it adds to the ledger, and is not nothing */
  const same = async (what: string, calls: number, work: () => Promise<unknown>) => {
    const before = { limit: (await used()).apiUsd, ledger: ledger() };
    await work();
    await settle(app);
    const now = ledger();
    assert.equal(now.n - before.ledger.n, calls, what);
    assert.ok(now.usd > before.ledger.usd, what);
    assert.ok(Math.abs((await used()).apiUsd - before.limit - (now.usd - before.ledger.usd)) < 1e-9, what);
  };
  try {
    await same('a job', 1, () => send());
    await same('a try', 1, () => builder.post('/api/workflows/draft/try', { version: 'v2', message: LATE }));
    hang = true;
    config.aiTimeoutMs = 300;
    await same('a job, three tries that ran out of time', 3, () => send());
    await limit({ apiUsd: (await used()).apiUsd });
    assert.equal((await send()).status, 429);
  } finally {
    Object.assign(config, kept);
    delete process.env.ANTHROPIC_API_KEY;
    server.closeAllConnections();
    server.close();
  }
});

test('15 · a try with no draft says why: the questions it asks back, or the step it stopped at', async () => {
  const run = async (version: string, message = 'ของยังไม่ถึงเลย ช้ามาก') => (await builder.post('/api/workflows/draft/try', { version, message })).data;
  const drafted = await run('v2');
  assert.deepEqual([Boolean(drafted.draft), drafted.asking, drafted.stopped], [true, [], null]);
  const asks = await run('v3');
  assert.deepEqual([asks.draft, asks.stopped, asks.asking.length], ['', null, 1]);
  assert.match(asks.asking[0], /เลขคำสั่งซื้อ/);
  failing('judge', () => new Error('AI พังกลางทาง'));
  const broke = await run('v2');
  const last = broke.steps.at(-1);
  assert.deepEqual([broke.asking, broke.stopped, last.failed], [[], { step: last.name, why: 'AI พังกลางทาง' }, true]);
  assert.ok(broke.steps.slice(0, -1).every((s: any) => s.failed === false), 'the steps before it are there too');
});
