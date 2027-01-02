// Does the data survive? A clone of this repo (the committed HEAD) is started for real on a data folder outside it. A person and their AI make one of everything over HTTP and MCP; the app is stopped, started, killed in the middle
// of work, and the data is then opened by a second clone in another folder. What is there after each is held against what was there before.
//   npm run test:persistence            about ten seconds; exit code 1 when anything fails
//   node tests/persistence/run.mjs --keep    leaves the temporary folder and says where it is
// No AI is asked. What is pretend is said at the end of the output.
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { filesIn, freePort, git, killAll, mcp, Person, readDb, sha, startApp, until } from './app.mjs';

const REPO = path.resolve(import.meta.dirname, '..', '..'), KEEP = process.argv.includes('--keep'), began = Date.now();
const TEMP = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'dotline-persistence-')), at = (...x) => path.join(TEMP, ...x);
const home = at('home'), machine = at('machine'), dataDir = at('data'), ONE = at('clone-one'), TWO = at('clone-two');
for (const d of [home, path.join(home, 'tmp'), machine, at('scratch')]) fs.mkdirSync(d, { recursive: true });
// also when it is stopped by hand: what was started ends (app.mjs), and the folder goes
for (const [name, code] of [['SIGINT', 130], ['SIGTERM', 143], ['SIGHUP', 129]]) process.once(name, () => process.exit(code));
process.once('exit', () => { if (!KEEP) fs.rmSync(TEMP, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); });

// ---------- the table ----------
const rows = []; let stage = '';
class Halt extends Error {}
const line = (state, name, evidence) => { rows.push({ state, stage, name, evidence }); console.log(`${state.padEnd(12)} | ${stage.padEnd(14)} | ${name} | ${String(evidence).replace(/\s*\n\s*/g, ' ⏎ ')}`); };
/** one line of the table: what `look` gives back is the evidence, what it throws is the reason of the FAIL */
async function check(name, look) { try { const e = await look(); line('PASS', name, e); return true; } catch (error) { line('FAIL', name, error?.message ?? error); return false; } }
/** the same, for what everything after it stands on */
async function must(name, look) { if (!await check(name, look)) throw new Halt(`stopped at “${name}”`); }
const that = (is, words) => { if (!is) throw new Error(words); };
const same = (is, was, what) => { const [a, b] = [is, was].map((x) => JSON.stringify(x)); if (a !== b) { let i = 0; while (a?.[i] === b?.[i]) i += 1; throw new Error(`${what} differs: was …${b?.slice(Math.max(0, i - 60), i + 120)}… and is …${a?.slice(Math.max(0, i - 60), i + 120)}…`); } };
const short = (x) => String(x).slice(0, 10), printOf = (x) => short(sha(JSON.stringify(x))), many = (o) => Object.keys(o).length;

// ---------- git ----------
const WRITTEN = /(\.db($|[-.])|\.sqlite|\.log$|\.jsonl$|(^|\/)(logs|uploads|data[^/]*|local|projects)(\/|$))/i;
const gitClean = (clone) => check(`git status of ${path.basename(clone)}`, () => {
  const changed = git(clone, home, 'status', '--porcelain'), ignored = git(clone, home, 'status', '--porcelain', '--ignored', '--untracked-files=all').trim();
  that(changed === '', `--porcelain is not empty: ${changed}`); const bad = ignored.split('\n').filter((l) => WRITTEN.test(l.slice(3))); that(!bad.length, `data in the repo: ${bad.join(', ')}`);
  return `--porcelain: empty · --ignored: ${ignored || 'empty'}`;
});

// ---------- what is on the disk while the app is stopped ----------
/** the last look at the sign-in of the AI is written again at every start, and the first one of a program may come after the second start; every other row has to stay as it is, letter for letter */
const MAY_MOVE = new Set(['ai_connections']);
const disk = () => ({ ...readDb(dataDir, at('scratch')), projects: filesIn(path.join(dataDir, 'projects')), uploads: filesIn(path.join(dataDir, 'uploads')) });
const countsOf = (d) => Object.entries(d.tables).filter(([, r]) => r.length).map(([t, r]) => `${t} ${r.length}`).join(', ');
const total = (d) => Object.values(d.tables).reduce((n, r) => n + r.length, 0);
/** every row that was there is there unchanged. grows: the only tables with new rows, and how many */
function sameDisk(is, was, grows, moves = MAY_MOVE) {
  that(is.sound === 'ok', `the database is damaged: ${is.sound}`); same(Object.keys(is.tables), Object.keys(was.tables), 'the list of tables');
  const more = {};
  for (const [t, old] of Object.entries(was.tables)) {
    const now = is.tables[t], n = now.length - old.length; if (n) more[t] = n; if (moves.has(t)) continue;
    const have = new Map(); for (const r of now) have.set(r, (have.get(r) ?? 0) + 1); const lost = old.filter((r) => { const k = have.get(r) ?? 0; have.set(r, k - 1); return k < 1; });
    that(!lost.length, `${lost.length} of ${old.length} rows of ${t} are gone or changed, as ${lost[0]?.slice(0, 200)}`);
  }
  if (grows) same({ ...more, ai_connections: undefined }, { ...grows, ai_connections: undefined }, 'what grew');
  return `all ${total(was)} rows of ${many(was.tables)} tables are there unchanged, integrity ok; new: ${Object.entries(more).map(([t, n]) => `${t} +${n}`).join(', ') || 'nothing'}`;
}
const sameFiles = (is, was) => { same(is.projects, was.projects, 'a project file'); same(is.uploads, was.uploads, 'an upload'); return `${many(is.projects)} project files sha ${printOf(is.projects)}, ${many(is.uploads)} upload sha ${short(Object.values(is.uploads)[0])}`; };

// ---------- the made-up content ----------
const word = () => crypto.randomBytes(12).toString('hex'), PASS = word(), WHO = 'first.person';
const RECORDING = Buffer.concat([Buffer.from('RIFF'), Buffer.from([0x24, 0x08, 0, 0]), Buffer.from('WAVEfmt '), Buffer.alloc(2048, 7)]), CLIP = Buffer.concat([RECORDING.subarray(0, 16), Buffer.alloc(512, 9)]);
const handed = (name, bytes) => ({ name, kind: 'sound', bytes: bytes.length, sha256: sha(bytes) });
const FIELDS = [{ id: 'rec', name: 'Recording', kind: 'file', accept: 'sound', must: true }, { id: 'topic', name: 'Topic', kind: 'long', must: true }];
const GATE = { id: 'read', name: 'Read it', who: 'person', kind: 'gate', does: 'Is it right?' };
const MEETING = { fields: FIELDS, steps: [{ id: 'cut', name: 'Cut', who: 'ai', kind: 'ai', where: 'client', does: 'Cut the recording and say what it is about.', notes: ['House style'], outputs: [{ id: 'clip', name: 'Clip', kind: 'sound' }, { id: 'seconds', name: 'Seconds', kind: 'number' }, { id: 'summary', name: 'Summary', kind: 'text' }] }, GATE] };
const CAPTION = { fields: [{ id: 'note', name: 'Note', kind: 'long', must: true }], steps: [{ id: 'write', name: 'Write', who: 'ai', kind: 'ai', does: 'Write a caption.' }, GATE, { id: 'last', name: 'Finish', who: 'ai', kind: 'ai', does: 'Make it short.' }] };
const answerOf = (topic) => ({ answer: `Cut: ${topic}.`, known: true, notes: ['House style'], outputs: { clip: handed('clip.wav', CLIP), seconds: 12, summary: `About ${topic}.` } });

let app, me; const id = {}, P = (p, more = '') => `/api/studio/projects/${p}${more}`;
/** always on the one port, as a person's own app: the cookie of the sign-in is named after it */
const port = await freePort(), start = async (clone) => { app = await startApp({ clone, dataDir, home, machine, port }); me ??= new Person(app.url); };
const row = async (p) => (await me.get('/api/studio/world')).projects.find((x) => x.id === p);
/** a press of Save on the canvas or on the test cases: on the revision the page read */
const save = async (p, body, label) => me.in(p).post('/api/studio/draft', { base: (await row(p)).seen, label, ...body });
async function project(name, draft, cases) {
  const { id: p } = await me.post('/api/projects', { name, about: 'Made by the persistence test', from: 'draft' }), { canvas } = await row(p);
  await save(p, { draft: { steps: draft.steps, fields: draft.fields }, canvas }, 'Drew the workflow'); if (cases) await save(p, { cases }, 'Wrote the cases'); return p;
}
const session = async () => me.get(P(id.meeting, `/sessions/${id.session}`)), work = async (job) => (await session()).work.find((w) => w.id === job);
const begin = async (ai, topic) => { const [a] = (await ai.call('apps_list')).apps, j = await ai.call('job_start', { app: a.app, schema_version: a.schema_version, inputs: { rec: handed('meeting.wav', RECORDING), topic } }); that(j.state === 'step_due', JSON.stringify(j)); return j.job; };
const approve = async (job) => { const w = await work(job); that(w.waits, `nothing waits for the person: ${w.state}`); await me.post(P(id.meeting, `/sessions/${id.session}`), { what: 'approve', job, hash: w.waits.hash }); };
const round = (run) => me.get(P(id.caption, `/tests/${run}`));
const press = (run, body) => me.post(P(id.caption, `/tests/${run}`), body);
const roundTo = (run, state) => until(`round ${run} to be ${state}`, async () => { const r = await round(run); return r.state === state && r; });
const claude = (...x) => path.join(dataDir, 'local', 'ai', 'claude', ...x), HOLD = () => claude('home', 'hold'), asked = () => fs.readFileSync(claude('home', 'asked.jsonl'), 'utf8').trim().split('\n').length;

/** everything that was made, as the app itself says it */
async function told() {
  const who = await me.get('/api/me'), m = await row(id.meeting), f = me.in(id.meeting), s = await session(), r = await round(id.round), up = await me.in(id.desk).raw('GET', `/api/job-files/${id.fileJob}/${id.upload}`), bytes = Buffer.from(await up.arrayBuffer());
  return { workspace: { company: who.company, role: who.role, projects: (await me.get('/api/studio/world')).projects.map((p) => [p.id, p.name]).sort() }, workflow: { seen: m.seen, print: m.print, draft: m.draft, canvas: m.canvas }, brain: (await f.get('/api/notes')).notes, version: await me.get(P(id.meeting, '/versions/1')),
    upload: { status: up.status, sha256: sha(bytes), job: await me.in(id.desk).get(`/api/jobs/${id.fileJob}`) }, run: { session: s.id, revision: s.revision, job: s.work.find((w) => w.id === id.job) }, round: { id: r.id, state: r.state, verdict: r.verdict, cases: r.cases, done: r.done } };
}
const EVERY = { workspace: 'workspace', workflow: 'workflow', brain: 'Brain note', version: 'version', upload: 'upload', run: 'test run, proof and approval', round: 'finished round of tests' };
async function sameTold(was) { const is = await told(); for (const [k, name] of Object.entries(EVERY)) await check(`${name}: the app says the same`, () => { same(is[k], was[k], name); return `sha ${printOf(is[k])}`; }); }
const applied = (d) => d.tables.schema_version.map((r) => JSON.parse(r).id).sort(), shipped = (clone) => fs.readdirSync(path.join(clone, 'server', 'migrations')).map((f) => f.slice(0, 3)).sort();

// ---------- the story ----------
async function story() {
  stage = '1 make';
  await must('clone of the committed HEAD', () => {
    git(TEMP, home, 'clone', '-q', REPO, ONE); const loose = git(REPO, home, 'status', '--porcelain', '--', ':!tests/persistence').trim();
    fs.writeFileSync(path.join(machine, 'config.json'), JSON.stringify({ claudeBin: path.join(ONE, 'tests', 'fakes', 'claude.mjs'), codexBin: path.join(ONE, 'tests', 'fakes', 'codex.mjs'), pretendAi: true }));
    return `${short(git(ONE, home, 'rev-parse', 'HEAD'))}${loose ? ` (${loose.split('\n').length} changed files of the working folder are not committed, so not tested)` : ''}`;
  });
  await must('workspace: setup with the one-time secret, sign in', async () => {
    await start(ONE); const secret = fs.readFileSync(path.join(dataDir, 'local', 'setup-secret.txt'), 'utf8').trim();
    await me.post('/api/setup', { secret, name: 'First Person', username: WHO, password: PASS, company: 'Small Workshop' }); await me.post('/api/login', { username: WHO, password: PASS }); await me.post('/api/session/role', { role: 'engineer' });
    const who = await me.get('/api/me'); that(who.company === 'Small Workshop', JSON.stringify(who)); return `“${who.company}” ${who.companyId}, port ${port}`;
  });
  await must('workflow: drawn and saved', async () => { id.meeting = await project('Meeting clips', MEETING); const m = await row(id.meeting); that(m.draft.steps.length === 2 && m.draft.fields.length === 2, JSON.stringify(m.draft)); return `${id.meeting}, 2 steps, 2 inputs, revision ${short(m.print)}`; });
  await must('Brain note: written as a draft, then approved', async () => {
    const p = me.in(id.meeting), text = '- One clip is at most a minute.\n- Name the topic first.', kept = await me.post(P(id.meeting, '/words'), { what: 'save', kind: 'note', id: 'house-style', name: 'House style', content: text, seen: null, begun: null, base: null, mark: crypto.randomUUID() });
    that(!(await p.get('/api/notes')).notes.length, 'a draft counts as a note'); await p.post('/api/notes', { name: 'House style', text, seen: null, approve: true, words: { id: 'house-style', rev: kept.rev } });
    const [n] = (await p.get('/api/notes')).notes, yes = n.history[0].approved; that(yes?.by === 'First Person', JSON.stringify(n)); return `${n.id} version ${n.version}, approved by ${yes.by}, file rev ${short(n.rev)}`;
  });
  await must('version: Save version', async () => { const v = await me.post(P(id.meeting, '/versions'), { note: 'The first one that works', base: (await row(id.meeting)).seen }); that(v.name === 'V1', JSON.stringify(v)); return `${v.name}, print ${short(v.print)}`; });
  await must('upload: one file, in a job a person passed with words of their own', async () => {
    id.desk = await project('File desk', { fields: FIELDS, steps: [GATE] }); const p = me.in(id.desk), r = await p.raw('POST', `/api/uploads?project=${id.desk}&field=rec&name=meeting.wav&version=draft`, { body: RECORDING, headers: { 'content-type': 'application/octet-stream' } }), up = await r.json(); that(r.status === 200, JSON.stringify(up)); id.upload = up.id;
    const { version } = await p.post('/api/draft/publish', {});
    // put in use by a row: this checks that a file is kept, not how a version is approved
    const db = new DatabaseSync(path.join(dataDir, 'dotline.db')); db.prepare("INSERT INTO live_versions (project, workflow, version, set_by, set_at) VALUES (?, 'main', ?, 'test', ?)").run(id.desk, version, new Date().toISOString()); db.close();
    id.fileJob = (await p.post('/api/jobs', { app: 'main', input: { rec: up.id, topic: 'A file to keep' } })).id;
    const d = await until('the job to wait for the person', async () => { const x = await p.get(`/api/jobs/${id.fileJob}/draft`); return x.ready && x; }); await p.post(`/api/jobs/${id.fileJob}/decision`, { decision: 'edit', text: 'The recording is here.', confirm: true, draftHash: d.draftHash });
    const back = sha(Buffer.from(await (await p.raw('GET', `/api/job-files/${id.fileJob}/${up.id}`)).arrayBuffer())); that(back === sha(RECORDING), 'the app gives back other bytes'); return `${up.id} in job ${id.fileJob}, ${up.bytes} bytes, sha ${short(back)} (older routes /api/uploads and /api/jobs)`;
  });
  let ai;
  await must('test run: the pretend client does the step and hands back a file', async () => {
    const s = await me.post(P(id.meeting, '/sessions')); id.session = s.id; id.key = s.key; ai = await mcp({ clone: ONE, home, url: app.url, key: s.key });
    id.job = await begin(ai, 'the launch'); const step = await ai.call('step_next', { job: id.job }), next = await ai.call('step_submit', { job: id.job, turn: step.turn, answer: answerOf('the launch') }); const w = await work(id.job); that(w.state === 'waiting' && w.dueFrom === 'person', JSON.stringify([next, w.state]));
    that(step.content.includes('at most a minute') || step.instructions.includes('at most a minute'), 'the approved note did not reach the step'); return `session ${s.id}, job ${id.job}, the approved note was in the step, now waits for the person`;
  });
  { const no = await ai.call('file_slot', { app: id.meeting, field: 'rec', name: 'meeting.wav' }).then(() => null, (e) => e.message); line(no ? 'NOT POSSIBLE' : 'FAIL', 'upload of the file itself inside a test session', no ?? 'it is possible now: this test should use it'); }
  await must('proof and approval of that run', async () => {
    await approve(id.job); const w = await until('the job to be approved', async () => { const x = await work(id.job); return x.state === 'approved' && x; }), proof = w.proof.map((p) => `${p.rule}: ${p.verdict}`); that(proof.length === 3 && w.decisions[0]?.decision === 'approve', JSON.stringify([w.proof, w.decisions]));
    that(JSON.stringify(w).includes(sha(CLIP)), 'the fingerprint of the file that came back is not kept'); return `${proof.join('; ')} · ${w.decisions[0].decision} by ${w.decisions[0].by} · clip sha ${short(sha(CLIP))}`;
  });
  await must('a round of tests with the pretend Claude Code', async () => {
    await me.post('/api/session/role', { role: 'owner' }); await me.post('/api/owner/ai-connection/connect', { provider: 'claude' }); fs.writeFileSync(claude('config', 'finish'), 'ok');
    await until('the pretend sign-in', async () => (await me.get('/api/owner/ai-connection')).providers.find((p) => p.id === 'claude').state === 'connected'); await me.post('/api/session/role', { role: 'engineer' }); fs.writeFileSync(claude('home', 'answer.json'), JSON.stringify({ answer: 'A blue cup.' }));
    id.caption = await project('Captions', CAPTION, [{ id: 'C-1', name: 'A cup', input: { note: 'A blue cup' }, expect: 'cup' }]); id.round = (await me.post(P(id.caption, '/tests'))).id; const r = await roundTo(id.round, 'waiting'); await press(id.round, { what: 'approve', n: r.waits.n, step: r.waits.step });
    const d = await roundTo(id.round, 'done'); that(d.right === 1 && d.verdict === 'simulated', JSON.stringify(d).slice(0, 600)); return `${id.round}: 1 of 1 case right, verdict “${d.verdict}”, ${d.done.length} steps kept`;
  });
  await gitClean(ONE);
  const before = await told(); ai.close();

  stage = '2 restart';
  const end = await app.stop(), was = disk();
  await must('SIGTERM ends the app; counts and prints are written down', () => { that(end.code === 0, JSON.stringify(end)); that(was.sound === 'ok', was.sound); same(was.uploads[id.upload], sha(RECORDING), 'the upload on the disk'); return `exit 0 · ${countsOf(was)} · ${many(was.projects)} project files sha ${printOf(was.projects)}`; });
  await must('starts again on the same data; the person is still signed in', async () => { await start(ONE); const who = await me.get('/api/me'); return `${who.displayName}, ${who.role}`; });
  await sameTold(before);
  await check('AI Connection: still connected', async () => { await me.post('/api/session/role', { role: 'owner' }); const p = await until('the look at the sign-in', async () => { const x = (await me.get('/api/owner/ai-connection')).providers.find((y) => y.id === 'claude'); return x.state !== 'checking' && x; }); await me.post('/api/session/role', { role: 'engineer' }); that(p.state === 'connected', p.state); return 'claude: connected'; });
  await app.stop(); const again = disk();
  await check('database: every row as before', () => sameDisk(again, was, { app_starts: 1 }));
  await check('project files and uploads: every byte as before', () => sameFiles(again, was));
  await gitClean(ONE);

  stage = '3 kill';
  await start(ONE); let turn, made;
  await must('three pieces of work are under way', async () => {
    ai = await mcp({ clone: ONE, home, url: app.url, key: id.key }); id.client = await begin(ai, 'the client was busy'); turn = (await ai.call('step_next', { job: id.client })).turn;
    id.person = await begin(ai, 'the person was away'); const s = await ai.call('step_next', { job: id.person }); await ai.call('step_submit', { job: id.person, turn: s.turn, answer: answerOf('the person was away') });
    id.cut = (await me.post(P(id.caption, '/tests'))).id; const r = await roundTo(id.cut, 'waiting'); fs.writeFileSync(HOLD(), ''); const n = asked(); await press(id.cut, { what: 'approve', n: r.waits.n, step: r.waits.step }); await until('the question to be out', () => asked() === n + 1); made = asked();
    const [a, b, c] = [await work(id.client), await work(id.person), await round(id.cut)]; that(a.dueFrom === 'client' && b.dueFrom === 'person' && c.state === 'running', JSON.stringify([a.state, b.state, c.state])); return `${id.client} waits for the client, ${id.person} waits for the person, round ${id.cut} runs with a question out`;
  });
  const dead = await app.kill(); ai.close(); const fell = disk();
  await check('SIGKILL: the database is whole', () => { that(dead.signal === 'SIGKILL', JSON.stringify(dead)); return sameDisk(fell, again, null, new Set([...MAY_MOVE, 'mcp_keys'])); }); // the key of the session was used again, and says when
  await gitClean(ONE); await must('starts after the kill', async () => { await start(ONE); return `port ${port}`; });
  await check('what was done before the kill is as it was', async () => { const is = await told(); for (const k of Object.keys(EVERY)) same(is[k], before[k], EVERY[k]); return Object.values(EVERY).join(', '); });
  await check('job that waited for the client: says so, goes on, ends', async () => {
    const w = await work(id.client); that(w.state === 'running' && w.dueFrom === 'client' && w.due === 'cut', JSON.stringify([w.state, w.due, w.dueFrom])); ai = await mcp({ clone: ONE, home, url: app.url, key: id.key });
    await ai.call('step_submit', { job: id.client, turn, answer: answerOf('the client was busy') }); await approve(id.client); const z = await work(id.client); that(z.state === 'approved' && z.proof.length === 3, z.state); return `${id.client}: “running, due from client” → the answer to the turn from before the kill was taken → approved`;
  });
  await check('job that waited for a person: says so, goes on, ends', async () => { const w = await work(id.person); that(w.state === 'waiting' && w.dueFrom === 'person', JSON.stringify([w.state, w.dueFrom])); await approve(id.person); const z = await work(id.person); that(z.state === 'approved', z.state); return `${id.person}: “waiting, due from person” → approved`; });
  await check('round of tests that was cut off: says so, goes on, asks nothing twice that was answered', async () => {
    const r = await round(id.cut); that(r.state === 'held' && r.code === 'cut', JSON.stringify([r.state, r.code])); that(r.done.length === 2, `${r.done.length} steps kept`); fs.rmSync(HOLD());
    await until('the look at the sign-in', async () => (await me.get('/api/ai/runtime')) && (await me.ask('POST', P(id.caption, `/tests/${id.cut}`), { what: 'continue' })).status === 200); const d = await roundTo(id.cut, 'done'); that(d.right === 1, JSON.stringify(d.cases)); same(asked(), made + 1, 'the number of questions');
    return `${id.cut}: “${r.state}: ${r.why}” → Continue → done, 1 of 1 right; one new question, for the step that was cut off`;
  });
  ai?.close(); const full = await told(); await app.stop(); const late = disk(); await gitClean(ONE);

  stage = '4 second clone';
  await must('clone in another folder, started on the same data', async () => { git(TEMP, home, 'clone', '-q', REPO, TWO); await start(TWO); return `${path.basename(TWO)}, port ${port}`; });
  await sameTold(full);
  await check('signs in with the same password', async () => { const p = new Person(app.url), r = await p.post('/api/login', { username: WHO, password: PASS }); await p.post('/api/logout'); return r.username; });
  await app.stop(); const moved = disk();
  await check('migrations: all of this clone are applied, none twice', () => { same(applied(moved), shipped(TWO), 'the list of migrations'); same(moved.tables.schema_version, was.tables.schema_version, 'schema_version'); return `${applied(moved).length} applied, ${applied(moved)[0]}–${applied(moved).at(-1)}`; });
  await check('database: every row as before', () => sameDisk(moved, late, { app_starts: 1, sessions: 1 }));
  await check('project files and uploads: every byte as before', () => sameFiles(moved, late));
  await gitClean(TWO); await gitClean(ONE);

  stage = '5 old data';
  const old = at('old'); fs.cpSync(path.join(TWO, 'tests', 'fixtures', 'm5'), old, { recursive: true }); const had = readDb(path.join(old, 'data'), at('scratch')), files = filesIn(path.join(old, 'projects'));
  await must('data of an older app (tests/fixtures/m5) opens in the second clone', async () => {
    const o = await startApp({ clone: TWO, dataDir: path.join(old, 'data'), home, machine, port, env: { DOTLINE_PROJECTS_DIR: path.join(old, 'projects'), DOTLINE_SAMPLES: '0' } }), p = new Person(o.url); await p.post('/api/login/trial', { username: 'staff' });
    const jobs = had.tables.jobs.map((r) => JSON.parse(r)).filter((j) => j.project === 'customer-reply'), q = p.in('customer-reply'); for (const j of jobs) await q.get(`/api/jobs/${j.id}`); await o.stop(); return `${jobs.length} old jobs open: ${jobs.map((j) => j.id).join(', ')}`;
  });
  await check('its migrations pass, a copy from before lies beside it, no row and no project file is lost', () => {
    const now = readDb(path.join(old, 'data'), at('scratch')), less = Object.entries(had.tables).filter(([t, r]) => (now.tables[t]?.length ?? -1) < r.length).map(([t]) => t), copies = fs.readdirSync(path.join(old, 'data')).filter((f) => f.startsWith('touchstone.db.before-')); that(now.sound === 'ok' && !less.length, `${now.sound}; fewer rows in ${less.join(', ')}`);
    same(applied(now), shipped(TWO), 'the list of migrations'); that(copies.length === 1, `${copies.length} copies`); const then = filesIn(path.join(old, 'projects')), gone = Object.keys(files).filter((f) => then[f] !== files[f]); that(!gone.length, `project files changed: ${gone.join(', ')}`); return `${had.tables.schema_version.length} → ${applied(now).length} migrations, ${total(had)} → ${total(now)} rows, ${many(files)} project files the same, copy ${copies[0]}`;
  });
  await gitClean(TWO);
}

try { await story(); } catch (error) { if (!(error instanceof Halt)) line('FAIL', 'the test itself went on', error?.stack ?? error); else line('FAIL', 'the rest was not reached', error.message); if (app) console.log(`\nLast words of the app:\n${app.said()}`); } finally { await killAll(); fs.rmSync(HOLD(), { force: true }); }
const bad = rows.filter((r) => r.state === 'FAIL').length;
console.log(`
PRETEND: the client that does the steps over MCP (scripted; mcp.ts itself is real), the Claude Code of the round of tests (tests/fakes/claude.mjs, with its sign-in), the recording and the clip. No AI was asked. The person's approvals are presses of this script over HTTP.
NOT POSSIBLE in Engineering of this version: attaching a file to a workflow, and an upload in a test session (it keeps name, kind, size and sha256, not the file). The upload above went the nearest real way: POST /api/uploads, then a job of a version in use.
${rows.length - bad} PASS, ${bad} FAIL, ${((Date.now() - began) / 1000).toFixed(1)} s${KEEP ? `, kept in ${TEMP}` : ''}`);
process.exitCode = bad ? 1 : 0;
