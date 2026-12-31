// Made tools over HTTP on scratch data (CONTRACT-TOOLS.md): propose → build (the test's own fake agents, no AI) → tested → register → used in the flows of two projects;
// version 1 stays when version 2 is registered; and each forbidden thing is refused with words.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { listOutputs } from '../server/outputs.ts';
import { after, before, test } from 'node:test';
import { companyOf } from '../server/access.ts';
import { settled, useAgents, type Agents } from '../server/made/build.ts';
import { printOf, type Test } from '../server/made/spec.ts';
import { CAN, CAN_MEDIA, FFMPEG, FFMPEG_VERSION, madeTools, RUNTIME } from './fakes/madeMachine.ts';
import { layFiles, sendAndSetLive, settle, startTestApp, type Client } from './helpers.ts';

const ok = (r: any) => { assert.equal(r.status, 200, JSON.stringify(r.data)); return r.data; };
let app: Awaited<ReturnType<typeof startTestApp>>, maker: Client, admin: Client, a = '', b = '', company = '';

const CODE = (end = '') => `def run(inputs, files, out):
    text = inputs['text']
    if not isinstance(text, str) or not text.strip():
        raise ValueError('text is empty')
    return {'loud': text.upper() + '${end}', 'words': len(text.split())}
`;
const SHOUT = () => ({ form: 'touchstone.tool/1', id: 'shout', name: 'Shout', purpose: 'Writes the text in capitals and counts its words.',
  inputs: [{ id: 'text', name: 'Text', about: 'any words', must: true, kind: 'text' }], outputs: [{ id: 'loud', name: 'Loud', about: '', kind: 'text' }, { id: 'words', name: 'Words', about: '', kind: 'number' }],
  language: 'python', runtime: RUNTIME, programs: [], packages: [], limits: { seconds: 10, memoryMb: 256, outMb: 5 } });
const EVALUATOR: Test[] = [
  { id: 'x', name: 'usual', by: 'evaluator', given: { text: 'hello world' }, expect: [{ of: 'loud', is: 'equals', value: 'HELLO WORLD' }, { of: 'words', is: 'equals', value: 2 }] },
  { id: 'y', name: 'one word', by: 'evaluator', given: { text: 'a' }, expect: [{ of: 'words', is: 'near', value: 1, within: 0 }] },
  { id: 'z', name: 'nothing given', by: 'evaluator', given: { text: '' }, expect: [{ of: 'error', is: 'fails' }] },
];
/** the agents of this test: hand-written code; seen records what each was given */
function fake({ code = CODE(), mended = code, simulated = false } = {}) {
  const seen: { tool: any[]; tests: any[] } = { tool: [], tests: [] };
  const agents: Agents = {
    evidence: 'recorded',
    async writeTool(c, asked) { seen.tool.push({ ...asked, by: (c as any).user?.username }); return { code: asked.failures ? mended : code, tests: [{ id: 'q', name: 'three words', by: 'builder', given: { text: 'x y z' }, expect: [{ of: 'words', is: 'equals', value: 3 }] }], simulated }; },
    async writeTests(_c, asked) { seen.tests.push(asked); return { tests: EVALUATOR, simulated }; },
  };
  return { agents, seen };
}
const flow = (tool: string) => ({ 'draft/flow.json': { steps: [{ id: 's1', name: 'ตะโกน', who: 'code', kind: 'tool', tool, with: { text: 'field:text' }, put: 'answer', agent: null, skills: [], tools: [], notes: [] }] },
  'draft/form.json': { fields: [{ id: 'text', name: 'ข้อความ', kind: 'long', must: true, max: 1000 }] },
  'draft/cases.json': { cases: [{ id: 'C-1', name: 'สองคำ', given: 'hello world', expect: 'HELLO WORLD', off: null }] } });
async function release(who: Client, project: string, tool: string) {
  await layFiles(who, project, flow(tool));
  ok(await who.post('/api/draft/test'));
  const v = ok(await who.post('/api/draft/publish', { why: 'ใช้เครื่องมือ' })).version; ok(await sendAndSetLive(who, admin, v));
  return v;
}
async function job(who: Client, text: string) {
  const { id } = ok(await who.post('/api/jobs', { app: 'main', input: { text } })); await settle(app);
  return { ...ok(await who.get(`/api/jobs/${id}`)), draft: ok(await who.get(`/api/jobs/${id}/draft`)) };
}
const wait = async (id: string) => { await settled(company, id); return ok(await maker.in(a).get(`/api/made/${id}`)); };

before(async () => {
  app = await startTestApp({ latest: true, madeTools: madeTools() });
  [maker, admin] = await Promise.all((['builder2', 'admin'] as const).map((w) => app.login(w)));
  a = ok(await maker.post('/api/projects', { name: 'ตะโกน ก', about: 'x', from: 'draft' })).id;
  b = ok(await maker.post('/api/projects', { name: 'ตะโกน ข', about: 'x', from: 'draft' })).id;
  company = companyOf(app.context.db, a)!;
});
after(async () => { useAgents(null); await app.stop(); });

test('propose → build → tested → register → two projects use it; version 1 stays when version 2 is registered', { skip: !CAN && 'no sandbox-exec or Python here' }, async () => {
  const m = maker.in(a), { agents, seen } = fake({ code: CODE().replace('text.upper()', 'text.lower()'), mended: CODE() });
  useAgents(agents);
  const row = ok(await m.post('/api/made/propose', { spec: SHOUT(), requirement: 'ทำให้ข้อความเป็นตัวใหญ่' }));
  assert.deepEqual([row.state, row.version], ['proposed', 1]);
  assert.equal((await m.post('/api/made/shout/build', { print: 'f'.repeat(64) })).status, 409, 'a press names the print it says yes to');
  const { runId } = ok(await m.post('/api/made/shout/build', { print: row.print }));
  assert.match(runId, /^R-/);
  let page = await wait('shout');
  assert.equal(page.tool.state, 'tested', JSON.stringify(page.tests));
  assert.equal(page.tests.length, 4); assert.ok(page.tests.every((t: any) => t.passed));
  assert.deepEqual(page.tests.map((t: any) => t.by).sort(), ['builder', 'evaluator', 'evaluator', 'evaluator']);
  // the Evaluator read the request only; the repair changed the code and no test
  assert.equal('code' in seen.tests[0].spec, false); assert.equal('tests' in seen.tests[0].spec, false);
  assert.equal(seen.tool.length, 2, 'one repair'); assert.equal(seen.tool[0].by, 'builder2', 'the agents know who pressed'); assert.equal(seen.tool[1].failures.length > 0, true);
  const trace = ok(await m.get(`/api/architect/runs/${runId}`));
  assert.deepEqual([trace.agent, trace.state, trace.evidence], ['tool-builder', 'done', 'recorded']);
  assert.equal(trace.steps.filter((s: any) => s.kind === 'tool').length, 8, 'each run of a test is a step of the trace: 4 before the repair, 4 after');
  assert.ok(trace.steps.some((s: any) => s.kind === 'decision' && /ซ่อม/.test(s.name)));
  // the second press is the admin's: a builder, even the owner of the project, is refused
  assert.equal((await m.post('/api/made/shout/register', { print: page.tool.print })).status, 403, 'a builder does not register');
  const boss = admin.in(a);
  assert.equal((await boss.post('/api/made/shout/register', { print: 'f'.repeat(64) })).status, 409);
  const reg = ok(await boss.post('/api/made/shout/register', { print: page.tool.print }));
  assert.equal(reg.state, 'registered');
  // used in the flows of two projects of the company
  await release(m, a, 'made:shout@1');
  await release(maker.in(b), b, 'made:shout@1');
  assert.match(JSON.stringify(await job(m, 'hello there')), /HELLO THERE/);
  assert.match(JSON.stringify(await job(maker.in(b), 'two words')), /TWO WORDS/);
  page = ok(await m.get('/api/made'));
  assert.deepEqual(page.tools[0].usedBy.filter((u: string) => !u.includes('ร่าง')).length >= 2, true, JSON.stringify(page.tools[0].usedBy));
  // a person's own code: version 2, all tests again, registered; the flows stay on version 1 until a person moves them
  const v2 = ok(await m.post('/api/made/shout/code', { code: CODE('!'), from: page.tools[0].print }));
  assert.deepEqual([v2.version, v2.state], [2, 'built'], 'the old tests expect no "!", so version 2 does not pass them');
  const edited = ok(await m.get('/api/made/shout'));
  assert.ok(edited.diff.lines.some((l: string) => l.startsWith('+') && l.includes("'!'")));
  const v2b = ok(await m.post('/api/made/shout/code', { code: CODE().replace("len(text.split())}", "len(text.split()), }"), from: v2.print }));
  assert.deepEqual([v2b.version, v2b.state], [2, 'tested']);
  ok(await admin.in(a).post('/api/made/shout/register', { print: v2b.print }));
  assert.deepEqual(ok(await m.get('/api/made/shout')).versions.map((v: any) => [v.version, v.registered]), [[1, true], [2, true]]);
  assert.match(JSON.stringify(await job(m, 'still one')), /STILL ONE/, 'the live flow names version 1 and runs it');
  const runs = app.context.db.prepare("SELECT version, sort, ended FROM made_runs WHERE company_id = ? AND sort = 'job'").all(company) as any[];
  assert.ok(runs.length >= 3 && runs.every((r) => r.version === 1 && r.ended === 'ok'), 'every run is a row, of the version the flow names');
});

test('each forbidden thing is refused: no right, another company, an unregistered or switched-off version, a stand-in, a package, a web job at a client step', { skip: !CAN && 'no sandbox-exec or Python here' }, async () => {
  const m = maker.in(a), staff = (await app.login('staff')).in('customer-reply');
  assert.equal((await staff.post('/api/made/propose', { spec: { ...SHOUT(), id: 'x1' } })).status, 403, 'a user proposes nothing');
  const other = (await app.login('clinic-builder')).in('clinic-faq');
  assert.equal((await other.get('/api/made/shout')).status, 404, 'another company does not see that it exists');
  assert.ok(!JSON.stringify(ok(await other.get('/api/made'))).includes('shout'));
  const pkg = await m.post('/api/made/propose', { spec: { ...SHOUT(), id: 'x2', packages: ['numpy'] } });
  assert.equal(pkg.status, 400); assert.match(pkg.data.error, /แพ็กเกจ/);
  // a stand-in's work is never registered
  useAgents(fake({ simulated: true }).agents);
  const sim = ok(await m.post('/api/made/propose', { spec: { ...SHOUT(), id: 'sim' } }));
  ok(await m.post('/api/made/sim/build', { print: sim.print })); const page = await wait('sim');
  assert.equal(page.tool.state, 'tested'); assert.equal(page.tool.simulated, true);
  const refused = await admin.in(a).post('/api/made/sim/register', { print: page.tool.print });
  assert.equal(refused.status, 409); assert.match(refused.data.error, /Simulated/);
  // a release that names a version that is not registered is refused
  await layFiles(m, a, flow('made:sim@1'));
  const lack = await m.post('/api/draft/publish', {});
  assert.notEqual(lack.status, 200); assert.match(JSON.stringify(lack.data), /ยังไม่ได้ลงทะเบียน/);
  // another project of the company cannot press on it
  assert.equal((await maker.in(b).post('/api/made/sim/build', { print: page.tool.print })).status, 403);
  // a step only the person's own AI may do: a job from the web page stops before it begins
  await layFiles(m, a, { 'draft/flow.json': { steps: [{ ...flow('made:shout@2')['draft/flow.json'].steps[0], where: 'client' }] } });
  ok(await m.post('/api/draft/test')); const vc = ok(await m.post('/api/draft/publish', { why: 'ให้ AI ของผู้ใช้ทำ' })).version; ok(await sendAndSetLive(m, admin, vc));
  const web = await m.post('/api/jobs', { app: 'main', input: { text: 'by the web' } });
  assert.equal(web.status, 409); assert.match(web.data.error, /AI ของผู้ใช้/);
  // switched off: a live flow says so when it comes to the step; a new release is refused
  ok(await admin.in(a).post('/api/made/shout/off', { why: 'พบปัญหา' }));
  const off = await maker.in(b).post('/api/jobs', { app: 'main', input: { text: 'after off' } });
  assert.equal(off.status, 409, 'said before the job is taken, not half way'); assert.match(off.data.error, /ปิดใช้แล้ว/);
  await layFiles(m, a, flow('made:shout@1'));
  assert.match(JSON.stringify((await m.post('/api/draft/publish', {})).data), /ปิดใช้/);
  const log = ok(await admin.get('/api/admin/log')), said = JSON.stringify(log);
  for (const action of ['made.propose', 'made.build', 'made.register', 'made.code', 'made.off']) assert.ok(said.includes(action) || said.includes('เครื่องมือ'), action);
});

test('a media tool: the test makes its own video by ffmpeg, the tool trims it with ffmpeg in the box, and the judge measures seconds', { skip: !CAN_MEDIA && 'no ffmpeg here' }, async () => {
  const m = maker.in(a), code = `import os, subprocess
def run(inputs, files, out):
    src = files.get('clip')
    if not src:
        raise ValueError('no clip given')
    keep = float(inputs.get('keep') or 1)
    r = subprocess.run(['ffprobe', '-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', src], capture_output=True, text=True, check=True)
    dst = os.path.join(out, 'short.mp4')
    subprocess.run(['ffmpeg', '-hide_banner', '-loglevel', 'error', '-nostdin', '-i', src, '-t', str(keep), '-y', dst], check=True)
    return {'seconds': round(float(r.stdout.strip()), 2), 'short': 'short.mp4'}
`;
  const spec = { ...SHOUT(), id: 'trim', name: 'Trim', purpose: 'Keeps the first seconds of a clip.', programs: [{ name: 'ffmpeg', version: FFMPEG_VERSION }, { name: 'ffprobe', version: FFMPEG_VERSION }], limits: { seconds: 60, memoryMb: 1024, outMb: 100 },
    inputs: [{ id: 'clip', name: 'Clip', about: '', must: true, kind: 'video' }, { id: 'keep', name: 'Keep', about: 'seconds', must: false, kind: 'number' }], outputs: [{ id: 'seconds', name: 'Seconds', about: '', kind: 'number' }, { id: 'short', name: 'Short', about: '', kind: 'video' }] };
  const tests: Test[] = [
    { id: 'u', name: 'three seconds to one', by: 'evaluator', given: { clip: { make: 'video', seconds: 3 }, keep: 1 }, expect: [{ of: 'seconds', is: 'near', value: 3, within: 0.2 }, { of: 'short', is: 'seconds', value: 1, within: 0.2 }] },
    { id: 'v', name: 'keep more than there is', by: 'evaluator', given: { clip: { make: 'video', seconds: 1 }, keep: 5 }, expect: [{ of: 'short', is: 'exists' }] },
    { id: 'w', name: 'no clip', by: 'evaluator', given: {}, expect: [{ of: 'error', is: 'fails' }] },
  ];
  useAgents({ evidence: 'recorded', writeTool: async () => ({ code, tests: [] }), writeTests: async () => ({ tests }) });
  const row = ok(await m.post('/api/made/propose', { spec }));
  ok(await m.post('/api/made/trim/build', { print: row.print }));
  const page = await wait('trim');
  assert.equal(page.tool.state, 'tested', JSON.stringify(page.tests.map((t: any) => [t.name, t.got])));
  assert.equal(printOf({ ...spec, code, tests: [] } as never), page.tool.print);
});

test('files through a job: a video field goes into the first tool, its file output stays with the job, and the next step reads it as file:s1.short', { skip: !CAN_MEDIA && 'no ffmpeg here' }, async () => {
  const m = maker.in(a), trim = ok(await m.get('/api/made/trim'));
  ok(await admin.in(a).post('/api/made/trim/register', { print: trim.tool.print }));
  const len = { ...SHOUT(), id: 'length', name: 'Length', purpose: 'Says how long a clip is.', programs: [{ name: 'ffprobe', version: FFMPEG_VERSION }], inputs: [{ id: 'clip', name: 'Clip', about: '', must: true, kind: 'video' }], outputs: [{ id: 'seconds', name: 'Seconds', about: '', kind: 'number' }] };
  const code = `import subprocess
def run(inputs, files, out):
    r = subprocess.run(['ffprobe', '-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', files['clip']], capture_output=True, text=True, check=True)
    return {'seconds': round(float(r.stdout.strip()))}
`;
  useAgents({ evidence: 'recorded', writeTool: async () => ({ code, tests: [] }), writeTests: async () => ({ tests: [
    { id: 'a', name: 'two seconds', by: 'evaluator', given: { clip: { make: 'video', seconds: 2 } }, expect: [{ of: 'seconds', is: 'equals', value: 2 }] },
    { id: 'b', name: 'half a second', by: 'evaluator', given: { clip: { make: 'video', seconds: 0.4 } }, expect: [{ of: 'seconds', is: 'equals', value: 0 }] },
    { id: 'c', name: 'no clip', by: 'evaluator', given: {}, expect: [{ of: 'error', is: 'fails' }] }] }) });
  const row = ok(await m.post('/api/made/propose', { spec: len })); ok(await m.post('/api/made/length/build', { print: row.print }));
  const page = await wait('length'); assert.equal(page.tool.state, 'tested', JSON.stringify(page.tests)); ok(await admin.in(a).post('/api/made/length/register', { print: page.tool.print }));
  const c = ok(await maker.post('/api/projects', { name: 'ตัดคลิป', about: 'x', from: 'draft' })).id, mc = maker.in(c), base = { agent: null, skills: [], tools: [], notes: [] };
  await layFiles(mc, c, { 'draft/flow.json': { steps: [
    { ...base, id: 's1', name: 'ตัด', who: 'code', kind: 'tool', tool: 'made:trim@1', with: { clip: 'field:clip', keep: 'text:1' }, put: 'facts' },
    { ...base, id: 's2', name: 'วัด', who: 'code', kind: 'tool', tool: 'made:length@1', with: { clip: 'file:s1.short' }, put: 'answer' }] },
    'draft/form.json': { fields: [{ id: 'clip', name: 'คลิป', kind: 'file', accept: 'video', must: false }, { id: 'note', name: 'หมายเหตุ', kind: 'text', must: true }] }, 'draft/cases.json': { cases: [{ id: 'C-1', name: 'ไม่มีไฟล์ในการลอง', given: 'ตัด', input: { note: 'ตัด' }, expect: 'งานจริงจะรัน', off: null }] } });
  const tried = ok(await mc.post('/api/draft/test')); assert.match(JSON.stringify(tried), /งานจริงจะรัน/, JSON.stringify(tried).slice(0, 1500));
  const v = ok(await mc.post('/api/draft/publish', { why: 'ตัดแล้ววัด' })).version; ok(await sendAndSetLive(mc, admin, v));
  const mp4 = path.join(app.temp, 'clip.mp4');
  execFileSync(FFMPEG!, ['-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i', 'testsrc=duration=3:size=160x90:rate=25', '-pix_fmt', 'yuv420p', '-y', mp4]);
  const up = await fetch(`${app.url}/api/uploads?project=${c}&field=clip&name=clip.mp4`, { method: 'POST', headers: { cookie: maker.cookie, 'content-type': 'application/octet-stream' }, body: new Uint8Array(fs.readFileSync(mp4)) }).then(async (r) => ({ status: r.status, data: await r.json() as any }));
  const { id } = ok(await mc.post('/api/jobs', { app: 'main', input: { clip: ok(up).id, note: 'ตัดหนึ่งวินาที' } })); await settle(app);
  const draft = JSON.stringify(ok(await mc.get(`/api/jobs/${id}/draft`)));
  assert.match(draft, /seconds: 1/, draft.slice(0, 600));
  assert.deepEqual(listOutputs(app.context.config, id).map((f) => f.name), ['short.mp4'], 'the file the first tool made stays with the job');
  const rows = app.context.db.prepare('SELECT tool, ended FROM made_runs WHERE job_id = ? ORDER BY at').all(id) as any[];
  assert.deepEqual(rows.map((r) => [r.tool, r.ended]), [['trim', 'ok'], ['length', 'ok']]);
});
