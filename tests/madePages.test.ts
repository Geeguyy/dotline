// The pages of made tools (part T3) and what they need of the server: a tool the Architect wanted is proposed as it was asked for and this machine pins what runs it; the first press,
// a repair of at most two, the second press by the admin, and the step that waited names the registered version by code; a step chooses its version, where it runs and its files;
// an AI step that the person's own AI does keeps that at publish; the Architect hears that made tools are on. No AI is asked: the Architect's answer and the two tools are written by hand
// (tests/fixtures/skills/lecture-tidy, tests/fixtures/made/handTools.ts), and every run of them says 'recorded'.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { settled, useAgents } from '../server/made/build.ts';
import { companyOf } from '../server/access.ts';
import { madeHere } from '../server/architect/madeHere.ts';
import { handAgents } from './fixtures/made/handTools.ts';
import { meansPlain } from '../server/architect/means.ts';
import { CAN_MEDIA, FFMPEG, FFMPEG_VERSION, madeTools, RUNTIME } from './fakes/madeMachine.ts';
import { fakeAi, layFiles, startTestApp, type Client } from './helpers.ts';

/** the spec a tool the Architect asks for is proposed with; the server pins this machine's runtime and program versions (made/registry.ts pinned) */
const proposalOf = (w: any) => ({ form: 'touchstone.tool/1', id: w.id, version: 1, name: w.name, purpose: w.purpose, inputs: w.inputs, outputs: w.outputs, language: 'python', programs: w.programs ?? [], packages: w.packages ?? [], ...(w.seconds ? { limits: { seconds: w.seconds } } : {}) });

const SKILL = path.join(import.meta.dirname, 'fixtures', 'skills', 'lecture-tidy'), RECORDED = JSON.parse(fs.readFileSync(path.join(SKILL, 'architect-answer.json'), 'utf8'));
const FILES = ['SKILL.md', 'references/review-steps.md'].map((name) => ({ name, text: fs.readFileSync(path.join(SKILL, name), 'utf8') }));
const ok = (r: { status: number; data: any }) => { assert.equal(r.status, 200, JSON.stringify(r.data).slice(0, 600)); return r.data; };
let app: Awaited<ReturnType<typeof startTestApp>>, maker: Client, admin: Client, pid = '', company = '';
const wait = async (id: string) => { await settled(company, id); return ok(await maker.in(pid).get(`/api/made/${id}`)); };

before(async () => {
  app = await startTestApp({ latest: true, madeTools: madeTools() });
  [maker, admin] = await Promise.all((['builder2', 'admin'] as const).map((w) => app.login(w)));
  pid = ok(await maker.post('/api/projects', { name: 'บทเรียน', about: 'x', from: 'draft', kind: 'app' })).id;
  company = companyOf(app.context.db, pid)!;
});
after(async () => { useAgents(null); await app.stop(); });

test('the Architect is told made tools are on when the machine says { on: true }, as config.ts reads it (it read only the word true before)', () => {
  const context = { ...app.context, project: app.context.projects().find((p) => p.id === pid)! } as never;
  assert.equal(madeHere(context, []).on, true);
  assert.equal(madeHere({ ...(context as object), config: { ...app.context.config, madeTools: { on: false, python: null, programs: {} } } } as never, []).on, false);
  // what the Architect is told comes from the same switch, with the programs the box itself has (28 Dec: a real machine was told "cannot be built" and "no ffmpeg")
  const told = meansPlain(app.context.config);
  assert.deepEqual([told.made.on, told.made.programs], [true, Object.keys(madeTools().programs)]);
  assert.equal(meansPlain({ runners: { ffmpeg: '/opt/x/ffmpeg' }, madeTools: { on: false, python: null, programs: {} } } as never).made.on, false);
});

test('the brief with a whole skill, a card per wanted tool, the first press, a repair, the admin\'s press, and the step that waited names the version', { skip: !CAN_MEDIA && 'no sandbox-exec, Python or ffmpeg here' }, async () => {
  const m = maker.in(pid);
  // the Architect's answer to the made-up skill, written by hand: it asks for two tools
  const ai = fakeAi(app, () => RECORDED), was = app.context.llm;
  app.context.llm = { ...app.context.llm, status: async () => ({ ok: true as const }) };
  let d: any; try { d = ok(await m.post('/api/architect/draft', { brief: 'ทำ skill นี้ให้เป็นงานของครูทุกคน', skill: { files: FILES } })); } finally { app.context.llm = was; ai.restore(); }
  assert.deepEqual(d.wanted.map((w: any) => w.id), ['find-quiet', 'keep-spans']);
  assert.equal(typeof d.wanted[0].inputs[0], 'object', 'inputs of a wanted tool are objects {id, name, kind}: the card names each');
  await layFiles(m, pid, { 'draft/flow.json': { steps: d.steps }, 'draft/form.json': { fields: d.fields }, 'draft/cases.json': { cases: d.cases } });

  // a card proposes what the Architect asked for, by name: this machine's exact runtime and programs are pinned, and its limit of time is kept
  const row = ok(await m.post('/api/made/propose', { spec: proposalOf(d.wanted[0]), requirement: 'from the brief' }));
  const page = ok(await m.get('/api/made/find-quiet'));
  assert.equal(page.tool.runtime, RUNTIME); assert.deepEqual(page.tool.programs.map((p: any) => [p.name, p.version]), [['ffmpeg', FFMPEG_VERSION], ['ffprobe', page.tool.programs[1].version]]);
  assert.equal(page.tool.limits.seconds, 300);
  // without a machine there is nothing to pin: refused with the words of why, before anything is kept
  const config = app.context.config, held = config.madeTools;
  config.madeTools = { on: false, python: null, programs: {} };
  try { const no = await m.post('/api/made/propose', { spec: proposalOf(d.wanted[1]) }); assert.equal(no.status, 409); assert.match(no.data.error, /madeTools/); } finally { config.madeTools = held; }
  assert.equal(ok(await m.get('/api/made')).tools.length, 1);
  ok(await m.post('/api/made/propose', { spec: proposalOf(d.wanted[1]), requirement: 'from the brief' }));

  // the first press, by the print the card read; keep-spans is written wrong once, so one repair of the two happens
  const hand = handAgents({ broken: ['keep-spans'] }), told: Record<string, { builder?: string; evaluator?: string }> = {};
  useAgents({ ...hand, writeTool: async (c, a, tr) => { (told[a.spec.id] ??= {}).builder ??= a.requirement; return hand.writeTool(c, a, tr); }, writeTests: async (c, a, tr) => { (told[a.spec.id] ??= {}).evaluator ??= a.requirement; return hand.writeTests(c, a, tr); } });
  const runs: Record<string, string> = {};
  for (const id of ['find-quiet', 'keep-spans']) { const r = ok(await m.get(`/api/made/${id}`)).row; runs[id] = ok(await m.post(`/api/made/${id}/build`, { print: r.print })).runId; await wait(id); }
  const quiet = await wait('find-quiet'), keep = await wait('keep-spans');
  assert.equal(quiet.tool.state, 'tested', JSON.stringify(quiet.tests.map((t: any) => [t.name, t.got])));
  assert.equal(keep.tool.state, 'tested', JSON.stringify(keep.tests.map((t: any) => [t.name, t.got])));
  assert.ok(keep.tests.every((t: any) => typeof t.ms === 'number' && t.got !== null && ['builder', 'evaluator'].includes(t.by)), 'every test shows by whom, what it got and its time');
  // both agents were told the same of the steps beside the tool, with a value the step before really gave; of the tool itself neither code nor a test stands there
  assert.equal(told['keep-spans'].builder, told['keep-spans'].evaluator);
  assert.match(told['keep-spans'].builder!, /THE STEPS BESIDE THIS TOOL[\s\S]*is the tool find-quiet[\s\S]*It really gave, in a test that passed: [\s\S]*is an AI step/);
  assert.match(told['find-quiet'].builder!, /is the tool keep-spans[\s\S]*not built yet: nobody knows the exact form/);
  assert.ok(!/def run\(/.test(Object.values(told).map((x) => `${x.builder}${x.evaluator}`).join('')), 'no code in it');
  const trace = ok(await m.get(`/api/architect/runs/${runs['keep-spans']}`));
  assert.equal(trace.evidence, 'recorded', 'marked: not an AI asked now');
  assert.deepEqual(trace.steps.filter((s: any) => /^ซ่อมครั้งที่/.test(s.name)).map((s: any) => s.name), ['ซ่อมครั้งที่ 1'], 'the page reads "repair 1 of 2" from here');
  assert.ok(keep.runs.length >= 8 && keep.approvals.some((a: any) => a.press === 'build'));

  // the second press is the admin's; after it every draft of the company that waited names the version, by code
  assert.equal((await m.post('/api/made/find-quiet/register', { print: quiet.tool.print })).status, 403);
  const reg = ok(await admin.in(pid).post('/api/made/find-quiet/register', { print: quiet.tool.print }));
  assert.equal(reg.state, 'registered');
  assert.deepEqual(reg.bound.map((b: any) => [b.project, b.rows.length]), [[pid, 1]]);
  ok(await admin.in(pid).post('/api/made/keep-spans/register', { print: keep.tool.print }));
  const steps = ok(await m.get(`/api/project-files/${pid}`)).files['draft/flow.json'].value.steps;
  assert.deepEqual(steps.filter((s: any) => s.kind === 'tool').map((s: any) => s.tool), ['made:find-quiet@1', 'made:keep-spans@1', 'compare-numbers']);
  assert.ok(steps.every((s: any) => !s.tool?.startsWith('wanted:')), 'nothing waits any more');
  assert.equal(steps[0].with.recording, d.steps[0].with.recording, 'what a step reads stays where it was');

  // the panel of a step reads the registered versions from GET /api/draft, and the box on the map says the version
  const seen = ok(await m.get('/api/draft'));
  assert.deepEqual(seen.made.map((t: any) => t.ref), ['made:find-quiet@1', 'made:keep-spans@1']);
  // a test of the draft finishes; a step with a file and no file in the test says what a real job would run
  // the AI step reads every note and this project has none: the owner ticks that off, as on the page
  await layFiles(m, pid, { 'draft/flow.json': { steps: steps.map((s: any) => (s.who === 'ai' ? { ...s, notes: [] } : s)) } });
  const tested = ok(await m.post('/api/draft/test'));
  assert.equal(tested.total, 1); assert.match(tested.results[0].why, /Lecture recording/, 'the test finishes and says that its case has no recording (the next test gives one)');
});

test('an AI step the person\'s own AI does keeps where: client at publish, so a job from the web page stops before it begins; a word that is neither is said', async () => {
  const m = maker.in(pid), flow = (where?: string) => ({ 'draft/flow.json': { steps: [{ id: 's1', name: 'ร่างคำตอบ', who: 'ai', kind: 'ai', does: 'Answer the question in one line.', agent: null, skills: [], tools: [], notes: [], ...(where ? { where } : {}) }] },
    'draft/form.json': { fields: [{ id: 'q', name: 'คำถาม', kind: 'long', must: true, max: 1000 }] }, 'draft/cases.json': { cases: [{ id: 'C-1', name: 'หนึ่ง', given: 'สวัสดี', expect: '', off: null }] } });
  await layFiles(m, pid, flow('cloud'));
  assert.ok(ok(await m.get('/api/draft')).lacks.some((l: any) => /where/.test(l.words ?? l)), 'a where that is neither app nor client is a lack');
  await layFiles(m, pid, flow('client'));
  ok(await m.post('/api/draft/test'));
  const v = ok(await m.post('/api/draft/publish', { why: 'ให้ AI ของผู้ใช้ทำ' })).version;
  const kept = JSON.parse(fs.readFileSync(path.join(app.context.projects().find((p) => p.id === pid)!.workflowDir, `${v}.json`), 'utf8'));
  assert.equal((kept.flow ?? kept).steps[0].where, 'client');
});

test('a try with an uploaded recording and a case with its own file run the registered tools in the box: the file the try made plays and saves from the page; another project cannot fetch it', { skip: !CAN_MEDIA && 'no sandbox-exec, Python or ffmpeg here' }, async () => {
  const m = maker.in(pid), mp4 = path.join(app.temp, 'lecture.mp4');
  // five seconds of tone with two seconds of quiet in the middle
  execFileSync(FFMPEG!, ['-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i', 'testsrc=duration=5:size=160x90:rate=25', '-f', 'lavfi', '-i', "sine=frequency=440:duration=5,volume=enable='between(t,1.5,3.5)':volume=0", '-shortest', '-pix_fmt', 'yuv420p', '-y', mp4]);
  const base = { agent: null, skills: [], tools: [], notes: [] };
  await layFiles(m, pid, { 'draft/flow.json': { steps: [
    { ...base, id: 's1', name: 'หาช่วงเงียบ', who: 'code', kind: 'tool', tool: 'made:find-quiet@1', with: { recording: 'field:f1', least_seconds: 'text:1.2' }, put: 'facts' },
    { ...base, id: 's2', name: 'ตัดช่วงเงียบ', who: 'code', kind: 'tool', tool: 'made:keep-spans@1', with: { recording: 'field:f1', remove: 'fact:spans' }, put: 'answer' }] },
    'draft/form.json': { fields: [{ id: 'f1', name: 'Lecture recording', kind: 'file', accept: 'video', must: true }] }, 'draft/cases.json': { cases: [] } });
  const send = (q: string) => fetch(`${app.url}/api/uploads?project=${pid}&field=f1&name=lecture.mp4&${q}`, { method: 'POST', headers: { cookie: maker.cookie, 'content-type': 'application/octet-stream' }, body: new Uint8Array(fs.readFileSync(mp4)) }).then(async (r) => ({ status: r.status, data: await r.json() as any }));
  const up = ok(await send('version=draft'));
  const tried = ok(await m.post('/api/draft/try', { input: { f1: up.id } }));
  assert.equal(tried.stopped, null, JSON.stringify(tried.steps.map((s: any) => s.detail)));
  assert.match(tried.draft, /seconds_after: 3\.\d/, 'two quiet seconds of five were taken out');
  assert.deepEqual(tried.files.map((f: any) => [f.step, f.output, f.name, f.kind]), [['s2', 'export', 'export.mp4', 'video']]);
  const got = await fetch(`${app.url}${tried.files[0].href}`, { headers: { cookie: maker.cookie } });
  assert.deepEqual([got.status, got.headers.get('content-type'), got.headers.get('content-disposition')], [200, 'video/mp4', null], 'it plays where it stands');
  assert.match((await fetch(`${app.url}${tried.files[0].href}&save`, { headers: { cookie: maker.cookie } })).headers.get('content-disposition') ?? '', /attachment; filename\*=UTF-8''export\.mp4/);
  const other = ok(await maker.post('/api/projects', { name: 'อื่น', about: 'x', from: 'draft', kind: 'app' })).id;
  assert.equal((await fetch(`${app.url}${tried.files[0].href.replace(`/made-try/${pid}/`, `/made-try/${other}/`)}`, { headers: { cookie: maker.cookie } })).status, 404, 'the round is the project\'s own');
  // a case keeps its own file in the project, and the draft's test gives it to the tools
  const kept = ok(await send('for=case'));
  await layFiles(m, pid, { 'draft/cases.json': { cases: [{ id: 'C-1', name: 'สองวินาทีเงียบ', given: 'lecture.mp4', input: { f1: 'lecture.mp4' }, files: { f1: { id: kept.id, name: kept.name, bytes: kept.bytes } }, expect: 'seconds_after: 3', off: null }] } });
  const run = ok(await m.post('/api/draft/test'));
  assert.deepEqual([run.right, run.total], [1, 1], JSON.stringify(run.results));
});
