// Run test (server/studio/tests.ts): all cases of a draft, step by step, on the server. The programs are the pretend ones of tests/fakes, but this start says nothing of that, so their answers count as real ones here, but for the last test.
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { startApp } from '../server/app.ts';
import { makeOperator } from '../server/operator.ts';
import { codexAccount } from '../server/ai/codexAccount.ts';
import { judgeCase } from '../server/evals.ts';
import { executeSteps } from '../server/workflow.ts';
import { layFiles, startTestApp, Client } from './helpers.ts';
import { bridge } from './p1aHelp.ts';

const FAKES = path.join(import.meta.dirname, 'fakes'), PASS = crypto.randomBytes(12).toString('hex'), AI = '/api/owner/ai-connection';
const OVER = { latest: true, claudeBin: path.join(FAKES, 'claude.mjs'), codexBin: path.join(FAKES, 'codex.mjs'), claudeTokenFile: null, codexHome: null, aiOperator: 'test', realCallShare: 200 };
let app: Awaited<ReturnType<typeof startTestApp>>, me: Client;
const ok = (r: { status: number; data: any }) => { assert.equal(r.status, 200, JSON.stringify(r.data).slice(0, 400)); return r.data; };
const home = () => path.join(app.context.config.localDir, 'ai', 'claude', 'home'), hold = () => fs.writeFileSync(path.join(home(), 'hold'), ''), free = () => fs.rmSync(path.join(home(), 'hold'), { force: true });
const asked = () => { const f = path.join(home(), 'asked.jsonl'); return fs.existsSync(f) ? fs.readFileSync(f, 'utf8').trim().split('\n').length : 0; };
const at = (p: string, more = '') => `/api/studio/projects/${p}/tests${more}`, look = async (p: string, id: string) => ok(await me.get(at(p, `/${id}`))), start = async (p: string) => ok(await me.post(at(p))).id as string;
async function until(p: string, id: string, is: (r: any) => boolean) { for (let i = 0; i < 400; i += 1) { const r = await look(p, id); if (is(r)) return r; await new Promise((x) => { setTimeout(x, 25); }); } assert.fail(`it never came: ${JSON.stringify(await look(p, id)).slice(0, 900)}`); }
const over = (r: any) => !['running'].includes(r.state);
const AI1 = { id: 'write', name: 'Write', who: 'ai', kind: 'ai', does: 'Write a caption.' }, SIGN = { id: 'sign', name: 'Sign', who: 'person', kind: 'gate', does: 'Read the caption.' }, CHECK = { id: 'short', name: 'Short enough', who: 'code', kind: 'check', from: 'field:note', check: [{ rule: 'length', max: 20 }], onFail: { do: 'stop' } }, AI2 = { id: 'last', name: 'Finish', who: 'ai', kind: 'ai', does: 'Make it short.' };
const CASES = ['A blue cup', 'A blue cup with a very long story behind it', 'A blue mug'].map((note, i) => ({ id: `C-${i + 1}`, name: `Case ${i + 1}`, input: { note }, expect: 'cup' }));
const fresh = async (steps: object[] = [AI1, SIGN, CHECK, AI2], cases: object[] = CASES) => { const id = ok(await me.post('/api/projects', { name: 'Rounds', about: '', from: 'draft' })).id as string; await layFiles(me, id, { 'draft/flow.json': { steps }, 'draft/form.json': { fields: [{ id: 'note', name: 'Note', kind: 'long', must: true }] }, 'draft/cases.json': { cases } }); return id; };
async function signIn() {
  ok(await me.post('/api/session/role', { role: 'owner' })); ok(await me.post(`${AI}/connect`, { provider: 'claude' })); fs.writeFileSync(path.join(home(), '..', 'config', 'finish'), 'ok');
  for (let i = 0; i < 100; i += 1) { if (ok(await me.get(AI)).providers.find((p: any) => p.id === 'claude').state === 'connected') break; await new Promise((r) => { setTimeout(r, 40); }); }
  ok(await me.post('/api/session/role', { role: 'engineer' }));
}
before(async () => {
  app = await startTestApp(OVER as any); makeOperator(app.context.db, { username: 'test.operator', password: PASS, owner: 'owner', engineer: 'builder' });
  me = app.anonymous(); ok(await me.post('/api/login', { username: 'test.operator', password: PASS })); await signIn();
  fs.writeFileSync(path.join(home(), 'answer.json'), JSON.stringify({ answer: 'A blue cup.' }));
});
after(async () => { free(); await app.stop(); });

test('four steps and three cases run whole; each waits for the person, one fails at step 3 and says so, and everything is kept', async () => {
  const p = await fresh(), was = asked(), before = ok(await me.get(at(p)));
  assert.deepEqual([before.plan.ok, before.plan.cases, before.plan.most, before.runs.length], [true, 3, 6, 0], JSON.stringify(before.plan)); assert.ok(before.plan.left.claude > 6);
  const id = await start(p);
  for (const n of [1, 2, 3]) {
    const r = await until(p, id, (x) => over(x) && (x.state !== 'waiting' || x.waits?.n === n)); assert.deepEqual([r.state, r.waits.n, r.waits.step, r.waits.draft], ['waiting', n, 'sign', 'A blue cup.']);
    assert.equal((await me.post(at(p, `/${id}`), { what: 'approve', n: n + 1, step: 'sign' })).status, 409); ok(await me.post(at(p, `/${id}`), { what: 'approve', n, step: 'sign' }));
    assert.equal((await me.post(at(p, `/${id}`), { what: 'approve', n, step: 'sign' })).status, 409, 'the same press again');
  }
  const r = await until(p, id, over); assert.equal(r.state, 'done'); assert.deepEqual([r.verdict, r.right, r.of, r.old, r.calls], ['fail', 2, 3, false, 5]);
  assert.deepEqual(r.cases.map((c: any) => [c.ok, c.step]), [[true, null], [false, 'short'], [true, null]]); assert.match(r.cases[1].why, /20/);
  assert.deepEqual(r.done.filter((s: any) => s.n === 1).map((s: any) => [s.step, s.evidence, s.ok]), [['write', 'live', null], ['sign', 'person', true], ['short', 'code', true], ['last', 'live', null]]);
  const w = r.done[0]; assert.deepEqual([w.provider, w.tokensIn, w.tokensOut, w.output], ['claude', 200, 30, 'A blue cup.']); assert.ok(w.model && w.effort && w.input && w.ms >= 0); assert.equal(asked(), was + 5);
  // Overview and Runs read the same round
  const ran = ok(await me.get('/api/studio/world')).projects.find((x: any) => x.id === p); assert.ok(ran.ran.rows.some((x: any) => x.id === id && x.kind === 'test' && x.ok === false && x.passed === 2 && x.of === 3), 'the project says it ran'); assert.deepEqual([ran.tests[0].id, ran.tests[0].old, ran.tests[0].verdict, ran.tests[0].failed], [id, false, 'fail', 'short']);
  assert.equal((await me.post(at(p, `/${id}`), { what: 'stop' })).status, 409);
});
test('a test started over MCP asks the same AI as the press of a person, up to the calls that were allowed; without the sign-in it says so', async () => {
  const p = await fresh([AI1], CASES.slice(0, 1)), ai = bridge(app.url, ok(await me.post('/api/my/connections', { client: 'claude', engineering: true, projects: 'all' })).key), go = (max_calls: number, n: number) => ai.call('test_start', { project: p, request_id: `with-an-ai-${n}`, max_calls });
  try {
    const was = asked(), no = await go(0, 1); assert.deepEqual([no.refused, no.details.estimate, asked()], ['OVER_BUDGET', 1, was]);
    const r = await go(1, 2); assert.equal(r.status, 'started', JSON.stringify(r)); const end = await until(p, r.run, over); assert.deepEqual([end.state, end.verdict, end.done[0].evidence, end.done[0].output, asked()], ['done', 'pass', 'live', 'A blue cup.', was + 1]);
    app.context.db.exec("UPDATE ai_operators SET ended_at = 'now' WHERE ended_at IS NULL"); const shut = await go(1, 3); assert.ok(shut.refused, JSON.stringify(shut)); assert.equal(asked(), was + 1);
  } finally { app.context.db.exec("UPDATE ai_operators SET ended_at = NULL WHERE ended_at = 'now'"); ai.stop(); }
});
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAIAAABLbSncAAAAFElEQVR4nGOUCzjBgA0wYRUdtBIA9iIBRuA1iQIAAAAASUVORK5CYII=', 'base64'), HEAD_ONLY = Buffer.concat([PNG.subarray(0, 8), Buffer.from('a made-up cup')]), LOOK = { ...AI1, name: 'Look', does: 'Say what is in the picture.' };
async function pictured(bytes: Buffer, want: object = { expect: 'cup' }, steps: object[] = [LOOK]) {
  const p = await fresh(steps, []); await layFiles(me, p, { 'draft/form.json': { fields: [{ id: 'photo', name: 'Photo', kind: 'file', accept: 'image', must: true }] } }); const res = await fetch(`${app.url}/api/uploads?project=${p}&field=photo&name=cup.png&for=case`, { method: 'POST', headers: { cookie: me.cookie, 'content-type': 'application/octet-stream' }, body: new Uint8Array(bytes) }), file = await res.json(); assert.equal(res.status, 200, JSON.stringify(file));
  await layFiles(me, p, { 'draft/cases.json': { cases: [{ id: 'C-1', name: 'A cup', input: { photo: 'cup.png' }, files: { photo: { id: file.id, name: file.name, bytes: file.bytes } }, ...want }] } });
  return until(p, await start(p), over);
}
const lastAsked = () => JSON.parse(fs.readFileSync(path.join(home(), 'asked.jsonl'), 'utf8').trim().split('\n').at(-1)!);
test('the AI of a step gets the picture of the case, not only its name', async () => {
  const r = await pictured(PNG); assert.deepEqual([r.state, r.verdict], ['done', 'pass'], JSON.stringify(r).slice(0, 900)); const { args, said } = lastAsked(), parts = JSON.parse(said).message.content;
  assert.deepEqual(parts[0], { type: 'image', source: { type: 'base64', media_type: 'image/png', data: PNG.toString('base64') } }); assert.match(parts[1].text, /\[Photo\]: cup\.png/); assert.equal(args[args.indexOf('--input-format') + 1], 'stream-json'); assert.match(JSON.stringify(r.done), /The picture went along/);
});
test('a case does not pass when the AI got only the name of the picture, and it says so', async () => {
  const r = await pictured(Buffer.concat([PNG, Buffer.alloc(4 * 1024 * 1024)])); assert.equal(r.verdict, 'fail', JSON.stringify(r).slice(0, 900)); assert.match(JSON.stringify(r), /got only the file name of “cup\.png”, not the picture/); assert.doesNotMatch(lastAsked().said, /base64/);
});
test('an AI that sorts a picture or asks back about it is shown it too, and it is said when it was not', async () => {
  for (const [kind, more] of [['sort', { by: 'ai', sorts: [{ mark: 'cup', means: 'a cup', words: [] }] }], ['ask', { by: 'ai' }]] as const) for (const sees of [true, false]) {
    const seen: any[] = [], file = path.join(app.temp, 'sorted.png'); fs.writeFileSync(file, PNG);
    const ask = async (q: any) => { seen.push(q); return { answer: { marks: ['cup'], reason: 'a cup', questions: [] }, tokensIn: 1, tokensOut: 1, ms: 1, mode: 'claude-local', brand: 'claude', model: 'm', effort: 'low', note: '', command: '', sent: { system: '', prompt: '' }, ...(sees ? { saw: true } : {}) }; };
    const version: any = { formatVersion: 2, config: { model: 'm', effort: 'low' }, form: { fields: [{ id: 'photo', name: 'Photo', kind: 'file', accept: 'image', must: true }] }, flow: { steps: [{ id: 'look', name: 'Look', kind, orders: 'Look.', ...more }] } };
    const end = await executeSteps({ ...app.context, project: app.context.projects()[0], llm: { ...app.context.llm, ask } } as any, { message: 'cup.png', input: { photo: 'cup.png' }, files: { photo: file }, version } as any);
    assert.deepEqual(seen.map((q) => q.images), [[{ path: file, type: 'image/png' }]], kind); assert.deepEqual(end.state.unseen, sees ? undefined : ['cup.png'], kind);
    if (!sees) for (const [expect, asking] of [['pass', []], ['ask', ['Which cup?']]] as const) { const j = judgeCase({ expect, must: [], not: [] } as any, { ...end, asking: [...asking] } as any); assert.deepEqual([j.right, /got only the file name/.test(j.why)], [false, true], `${kind} ${expect}`); }
  }
});
test('Codex gets a picture as its own flag takes it, and a model that reads text alone gets none', async () => {
  const dir = fs.mkdtempSync(path.join(app.temp, 'codex-')), file = path.join(dir, 'cup.png'), log = path.join(dir, 'args'), bin = path.join(dir, 'codex.mjs'); fs.writeFileSync(file, PNG);
  fs.writeFileSync(bin, `#!/usr/bin/env node\nimport fs from 'node:fs'; const a = process.argv.slice(2); if (a[0] === 'debug') console.log(JSON.stringify({ models: [{ slug: 'sees' }, { slug: 'fails' }, { slug: 'reads', input_modalities: ['text'] }] })); else { fs.writeFileSync(${JSON.stringify(log)}, JSON.stringify(a)); fs.writeFileSync(a[a.indexOf('-o') + 1], '{"answer":"A cup"}'); if (a.includes('model="fails"') && /image_preparation=warn/.test(process.env.RUST_LOG)) console.error(' WARN codex_core::image_preparation: failed to prepare message image error=unsupported image'); }\n`, { mode: 0o755 });
  const { provider } = codexAccount({ ...app.context.config, codexBin: bin, codexHome: dir, localDir: dir } as any), ask = async (model: string) => ({ r: await provider.ask({ purpose: 'step', system: 's', prompt: 'p', schema: {}, model, effort: 'low', recordKey: 'k', images: [{ path: file, type: 'image/png' }] }), args: JSON.parse(fs.readFileSync(log, 'utf8')) as string[] });
  const a = await ask('sees'), b = await ask('reads'), c = await ask('fails'), flag = a.args.find((x) => x.startsWith('--image='))!; assert.deepEqual([a.r.saw, /\/picture-1\.png$/.test(flag), a.args.at(-1)], [true, true, '-'], 'the path goes to the AI as well, so it is one that tells nothing of this computer'); assert.equal(c.r.saw, undefined, 'it could not open the picture'); assert.deepEqual([b.r.saw, b.args.some((x) => x.startsWith('--image'))], [undefined, false]);
});
test('a case that wants the workflow to stop does not pass either when the AI got only the name of the picture', async () => {
  const steps = [LOOK, { ...CHECK, from: 'answer', check: [{ rule: 'length', max: 3 }] }], want = { want: 'reject', expect: '' }, seen = await pictured(PNG, want, steps), not = await pictured(Buffer.concat([PNG, Buffer.alloc(4 * 1024 * 1024)]), want, steps);
  assert.equal(seen.verdict, 'pass', JSON.stringify(seen).slice(0, 900)); assert.equal(not.verdict, 'fail', JSON.stringify(not).slice(0, 900)); assert.match(JSON.stringify(not), /got only the file name of “cup\.png”, not the picture/);
});
test('a picture that Claude could not open, or that was refused and left out, does not count as seen', async () => {
  const no = async (bytes: Buffer, why: string) => { const r = await pictured(bytes); assert.equal(r.verdict, 'fail', why); assert.match(JSON.stringify(r), /got only the file name of “cup\.png”, not the picture/); };
  fs.writeFileSync(path.join(home(), 'refuse-picture'), ''); try { await no(PNG, 'refused'); } finally { fs.rmSync(path.join(home(), 'refuse-picture')); } await no(HEAD_ONLY, 'not opened');
});
test('the picture of a job goes to the AI as the one of a test does, and the check an AI makes sees it too', async () => {
  const project = app.context.projects()[0], dir = path.join(app.context.config.dataDir, 'uploads'), id = 'U-ABCDEFGH', seen: any[] = []; fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(path.join(dir, id), PNG); const { db } = app.context; db.exec('PRAGMA foreign_keys = OFF');
  db.prepare("INSERT INTO uploads (id, project, user_id, field, name, kind, bytes, sha256, created_at, job_id) VALUES (?, ?, 1, 'photo', 'cup.png', 'png', 20, 'x', 'now', 'J-PICTURE')").run(id, project.id);
  const ask = async (q: any) => { seen.push(q); return { answer: { answer: 'A cup', result: 'pass', reason: 'a cup' }, tokensIn: 1, tokensOut: 1, ms: 1, mode: 'claude-local', brand: 'claude', model: 'm', effort: 'low', note: '', command: '', sent: { system: '', prompt: '' }, ...(q.images ? { saw: true } : {}) }; };
  const version: any = { formatVersion: 2, config: { model: 'm', effort: 'low' }, form: { fields: [{ id: 'photo', name: 'Photo', kind: 'file', accept: 'image', must: true }] }, flow: { steps: [{ id: 'look', name: 'Look', kind: 'ai', orders: 'Look.' }] } };
  const go = (job?: string) => executeSteps({ ...app.context, project, llm: { ...app.context.llm, ask } } as any, { message: 'cup.png', input: { photo: 'cup.png' }, version, job });
  const sent = await go('J-PICTURE'); assert.deepEqual(seen[0].images, [{ path: path.join(dir, id), type: 'image/png' }]); assert.equal(sent.state.unseen, undefined);
  const none = await go(); assert.equal(seen[1].images, undefined); assert.deepEqual(none.state.unseen, ['cup.png']); db.exec("DELETE FROM uploads WHERE job_id = 'J-PICTURE'; PRAGMA foreign_keys = ON");
});
test('the most calls are counted from the cases that will run, also in a project that began from a template and has cases of its own there; one case has its own number', async () => {
  const id = ok(await me.post('/api/projects', { name: 'From a template', about: 'Short captions' })).id as string; assert.ok(fs.existsSync(path.join(app.context.config.projectsDir, id, 'evals', 'draft', 'cases.json')), 'it has the cases of the template');
  await layFiles(me, id, { 'draft/flow.json': { steps: [AI1, CHECK, SIGN, AI2] }, 'draft/form.json': { fields: [{ id: 'note', name: 'Note', kind: 'long', must: true }] }, 'draft/cases.json': { cases: [...CASES, { id: 'C-4', name: 'Held reply', input: { note: 'x' }, reply: 'A blue cup' }] } });
  const { plan } = ok(await me.get(at(id))); assert.deepEqual([plan.ok, plan.most, plan.each], [true, 6, { 'C-1': 2, 'C-2': 2, 'C-3': 2, 'C-4': 0 }], JSON.stringify(plan));
  const one = ok(await me.post(at(id), { only: ['C-1'] })).id as string, r = await until(id, one, over); assert.equal(r.most, 2); ok(await me.post(at(id, `/${one}`), { what: 'stop' }));
});
test('what a person writes on a step of the canvas stands in the question as orders, beside what the step does; a try asks the same, and a changed word makes the round old', async () => {
  const p = await fresh([AI1], CASES.slice(0, 1)), file = path.join(app.context.projects().find((x) => x.id === p)!.dir, 'draft', 'canvas.json'), write = (constraints: string) => fs.writeFileSync(file, JSON.stringify({ branches: [], groups: [], lines: [], loose: [], steps: { write: { constraints, instructions: 'Name the colour first.' } } }));
  write('End with the word DONE'); const id = await start(p), r = await until(p, id, over), said = /<orders>\n([\s\S]*?)<\/orders>/.exec(r.done[0].input)?.[1] ?? '';
  assert.match(said, /Write a caption\.[\s\S]*Name the colour first\.[\s\S]*End with the word DONE/); assert.equal(r.done[0].input.split('End with the word DONE').length, 2, 'once, and in the orders only');
  const { versionOf } = await import('../server/publish.ts'), at = { ...app.context, project: app.context.projects().find((x) => x.id === p)! }; assert.match(JSON.stringify(versionOf(at, 'draft').flow), /End with the word DONE/, 'a try takes the draft from here');
  write('End with the word OVER'); assert.equal((await look(p, id)).old, true);
});
test('PASS is of the draft it ran on: a changed draft makes it old', async () => {
  const p = await fresh([AI1], CASES.slice(0, 1)), id = await start(p), r = await until(p, id, over); assert.deepEqual([r.verdict, r.old], ['pass', false], JSON.stringify(r));
  await layFiles(me, p, { 'draft/flow.json': { steps: [{ ...AI1, does: 'Write a longer caption.' }] } }); const now = await look(p, id); assert.deepEqual([now.verdict, now.old], ['pass', true]);
});
test('sent back: words are needed, the case ends there and the next one goes on', async () => {
  const p = await fresh([AI1, SIGN], CASES.slice(0, 2)), id = await start(p); await until(p, id, (r) => r.waits?.n === 1);
  assert.equal((await me.post(at(p, `/${id}`), { what: 'back', n: 1, step: 'sign', words: ' ' })).status, 400); ok(await me.post(at(p, `/${id}`), { what: 'back', n: 1, step: 'sign', words: 'Too plain' }));
  const r = await until(p, id, (x) => x.waits?.n === 2); assert.deepEqual([r.cases[0].ok, r.cases[0].step], [false, 'sign']); assert.match(r.cases[0].why, /Too plain/);
  ok(await me.post(at(p, `/${id}`), { what: 'approve', n: 2, step: 'sign' })); const e = await until(p, id, over); assert.deepEqual([e.state, e.verdict, e.right], ['done', 'fail', 1]);
});
test('a step that gives its result only as its declared output has answered; one that gives neither has not, and what came is kept', async () => {
  const says = (a: object) => fs.writeFileSync(path.join(home(), 'answer.json'), JSON.stringify(a)), one = [CASES[0]], out = (id: string, name: string) => ({ id, name, kind: 'text' });
  const run = async (outputs: object[], from: string) => { const p = await fresh([{ ...AI1, where: 'client', outputs, onFail: { do: 'stop' } }, { ...CHECK, from, check: [{ rule: 'contains', words: ['blue cup'] }] }], one); return until(p, await start(p), over); };
  const first = (r: any) => r.done.find((s: any) => s.step === 'write'), text = [out('caption', 'Caption')], two = [...text, out('tone', 'Tone')];
  try {
    says({ answer: '', outputs: { caption: 'A blue cup.' } });
    for (const from of ['fact:caption', 'answer']) { const r = await run(text, from); assert.equal(r.cases[0].ok, true, `${from}: ${r.cases[0].why}`); assert.equal(first(r).output, '[Caption]: A blue cup.'); }
    says({ answer: '', outputs: { caption: 'A blue cup.', tone: 'calm' } }); assert.equal((await run(two, 'answer')).cases[0].ok, true);
    says({ answer: '', outputs: { caption: 'A blue cup.', tone: '' } }); const part = await run(two, 'answer'); assert.deepEqual([part.cases[0].ok, part.cases[0].step], [false, 'write']); assert.match(first(part).output, /A blue cup/);
    says({ answer: '', outputs: { caption: ' ' } }); const none = await run(text, 'answer'); assert.deepEqual([none.cases[0].ok, none.cases[0].step], [false, 'write']); assert.match(none.cases[0].why, /ตอบว่าง|empty answer/);
  } finally { says({ answer: 'A blue cup.' }); }
});
test('a rule the AI reads is judged beside the notes the step before it read and used, each with its version; with none used there are none, and the whole case comes to the person', async () => {
  const real = app.context.llm.ask, asked: any[] = []; let says: Record<string, any> = {};
  app.context.llm.ask = async (r: any) => { // a judge that is as strict as the real one: a rule it cannot find in <notes> does not pass
    asked.push(r); const notes = /<notes>\n([\s\S]*?)\n<\/notes>/.exec(r.prompt)?.[1] ?? '', cites = /<reply>[\s\S]*Rule: (R\d)[\s\S]*<\/reply>/.exec(r.prompt)?.[1];
    const answer = r.purpose === 'judge' ? (cites && notes.includes(`${cites}. `) ? { result: 'pass', reason: `${cites} is in the notes.` } : { result: 'flagged', reason: `The reply cites ${cites}, but no approved notes are provided to verify it.` }) : r.prompt.includes('Draft the reply.') ? says.reply : says.review;
    return { answer, tokensIn: 1, tokensOut: 1, ms: 1, mode: 'claude-account', brand: 'claude', model: 'x', effort: '', note: '', command: '', sent: { system: r.system, prompt: r.prompt } } as any; };
  const out = (id: string, name: string) => [{ id, name, kind: 'text' }], RULES = ['Terms', 'Extra terms'];
  const project = async (notes: string[], own: string[] = [], from = 'fact:review') => {
    const id = ok(await me.post('/api/projects', { name: 'Judged', about: '', from: 'draft' })).id as string;
    await layFiles(me, id, { 'brain/Terms.md': 'R1. Day 0 is the day of purchase.\nR2. Fourteen days for everybody.', 'brain/Extra terms.md': 'R7. Thirty days for members.', 'brain/Other.md': 'R9. Nobody was given this.',
      'draft/flow.json': { steps: [{ ...AI1, id: 's1', name: 'Review', does: 'Review it.', where: 'client', notes, outputs: out('review', 'Review'), onFail: { do: 'stop' } }, { id: 's2', name: 'Verify', who: 'code', kind: 'check', from, notes: own, check: [{ rule: 'contains', words: ['Status: READY'] }, { rule: 'banned', words: ['Status: BLOCKED'] }, { rule: 'ai-reads', text: 'It cites a rule that is in the approved notes.' }], onFail: { do: 'stop' } }, { ...AI1, id: 's3', name: 'Reply', does: 'Draft the reply.', where: 'client', notes, outputs: out('reply', 'Reply'), onFail: { do: 'stop' } }, { ...SIGN, id: 's4' }], outputs: [{ id: 'review', name: 'Review', kind: 'text', from: 'fact:review' }, { id: 'reply', name: 'Reply', kind: 'text', from: 'fact:reply' }] },
      'draft/form.json': { fields: [{ id: 'note', name: 'Note', kind: 'long', must: true }] }, 'draft/cases.json': { cases: [{ id: 'C-1', name: 'One', input: { note: 'x' }, expect: 'output:Review:Rule:', must: ['output:Review:Status: READY'], not: ['output:Reply:Status: READY'] }] } }); return id; };
  const judged = () => asked.findLast((r) => r.purpose === 'judge').prompt as string, review = (rule: string, notes: string[]) => ({ known: true, answer: '', notes, outputs: { review: `Status: READY\nRule: ${rule}` } });
  try {
    says = { review: review('R2', ['Terms']), reply: { known: true, answer: '', notes: ['Terms'], outputs: { reply: 'You can have it back.' } } };
    for (const from of ['fact:review', 'answer']) {
      const p = await project(RULES, [], from), id = await start(p), r = await until(p, id, over); assert.deepEqual([r.state, r.waits?.step], ['waiting', 's4'], `${from}: ${r.cases[0].why}`);
      for (const n of RULES) assert.match(judged(), new RegExp(`\\[\\[${n}\\]\\] \\(version [a-f0-9]{8,}\\)`), 'each note it read, with its version'); assert.ok(!judged().includes('Nobody was given this')); assert.match(judged(), /says it used: \[\[Terms\]\]\./);
      ok(await me.post(at(p, `/${id}`), { what: 'approve', n: 1, step: 's4' })); const z = await until(p, id, over); assert.deepEqual([z.state, z.cases[0].ok], ['done', true], z.cases[0].why);
    }
    const falls = async (what: string, p: string) => { const r = await until(p, await start(p), over); assert.deepEqual([r.cases[0].ok, r.cases[0].step], [false, 's2'], what); return judged(); };
    says.review = review('R4', ['Terms']); await falls('a rule that no note holds', await project(RULES));
    says.review = review('R9', ['Other', 'Terms']); await falls('a note it says and was never given', await project(RULES));
    says.review = review('R2', []); assert.ok(!(await falls('it read notes and says it used none', await project(RULES))).includes('<notes>'));
    says.review = { answer: '', outputs: { review: 'Status: READY\nRule: R2' } }; assert.ok(!(await falls('a step without notes', await project([]))).includes('<notes>'));
  } finally { app.context.llm.ask = real; }
});
test('Stop works while an answer is out: no further call goes out, and what was done stays', async () => {
  const p = await fresh([AI1, AI2]), was = asked(); hold(); const id = await start(p); for (let i = 0; i < 200 && asked() === was; i += 1) await new Promise((r) => { setTimeout(r, 20); });
  assert.equal((await look(p, id)).cases[0].now, 'Write'); assert.equal((await me.post(at(p))).status, 409, 'one round at a time'); ok(await me.post(at(p, `/${id}`), { what: 'stop' })); free();
  await new Promise((r) => { setTimeout(r, 600); }); const r = await look(p, id); assert.deepEqual([r.state, r.verdict, asked()], ['stopped', null, was + 1]); assert.equal(r.calls, 1, 'the call that was out is counted');
  await start(p).then((n) => until(p, n, over)); // and a new one can begin
});
test('the way to the AI is shut in the middle: it stands at that step with the reason, and Continue goes on from there', async () => {
  const p = await fresh([AI1, SIGN, AI2], CASES.slice(0, 1)), id = await start(p); await until(p, id, (r) => r.state === 'waiting');
  fs.writeFileSync(path.join(home(), 'refuse'), ''); ok(await me.post(at(p, `/${id}`), { what: 'approve', n: 1, step: 'sign' })); const r = await until(p, id, over); fs.rmSync(path.join(home(), 'refuse'));
  assert.deepEqual([r.state, r.code, r.verdict], ['held', 'signin_refused', null]); assert.ok(r.why); assert.equal(JSON.stringify(r).includes('zorblatt'), false); assert.ok(r.done.some((s: any) => s.step === 'write')); assert.equal(r.cases[0].now, 'Finish');
  await signIn(); ok(await me.post(at(p, `/${id}`), { what: 'continue' })); const e = await until(p, id, over); assert.deepEqual([e.state, e.verdict], ['done', 'pass']); assert.equal(e.done.filter((s: any) => s.step === 'write').length, 1, 'nothing is done twice');
});
test('a restart in the middle: the round is found again, asks nothing by itself, and goes on once from where it was', async () => {
  const p = await fresh([AI1, AI2], CASES.slice(0, 2)), was = asked(); const id = await start(p); await until(p, id, (r) => r.cases[0].state === 'done'); hold(); await new Promise((r) => { setTimeout(r, 200); });
  const { config } = app.context, done = (await look(p, id)).done.length, late = app; await app.stop(); free();
  const again = await startApp(config as any); app = { ...late, ...again, anonymous: () => new Client(again.url), login: async (name: string) => { const c = new Client(again.url); ok(await c.post('/api/login', { username: name, password: late.passwords[name] })); return c; }, async stop() { await again.context.queue.idle(); await new Promise((r) => again.server.close(r)); again.context.db.close(); } } as typeof app;
  me = new Client(again.url); ok(await me.post('/api/login', { username: 'test.operator', password: PASS })); ok(await me.post('/api/session/role', { role: 'engineer' })); const n = await new Promise<number>((r) => { setTimeout(() => r(asked()), 500); });
  const r = await look(p, id); assert.deepEqual([r.state, r.code], ['held', 'cut']); assert.equal(r.done.length, done); assert.equal((await me.post(at(p))).status, 409, 'no second round beside it'); assert.equal(asked(), n);
  await signIn(); ok(await me.post(at(p, `/${id}`), { what: 'continue' })); assert.equal((await me.post(at(p, `/${id}`), { what: 'continue' })).status, 409);
  const e = await until(p, id, over); assert.deepEqual([e.state, e.verdict, e.done.length], ['done', 'pass', 4]); assert.ok(asked() <= was + 5, 'only the question that was cut off is asked again');
});
test('before the press: a Condition or a For each is refused with the words it has, a draft that lacks something too, and only the owner may press', async () => {
  const p = await fresh(), flow = ok(await me.get(at(p))).plan; assert.equal(flow.ok, true); const { NOT_RUN } = await import('../server/studio/canvas.ts'), dir = app.context.projects().find((x) => x.id === p)!.dir, f = path.join(dir, 'draft', 'canvas.json');
  fs.writeFileSync(f, JSON.stringify({ branches: [{ id: 'b1', name: 'Is it long?', does: '', after: 'write', paths: [{ label: 'Yes', to: 'sign' }, { label: 'No', to: 'last' }] }], groups: [], lines: [], loose: [], steps: {} })); const c = ok(await me.get(at(p))).plan;
  assert.deepEqual([c.ok, c.code, c.why], [false, 'canvas_not_connected', NOT_RUN]); const r = await me.post(at(p)); assert.deepEqual([r.status, r.data.error], [409, NOT_RUN], JSON.stringify(r.data));
  const q = await fresh([AI1], []), l = ok(await me.get(at(q))).plan; assert.equal(l.ok, false); assert.ok(l.why); assert.equal((await me.post(at(q))).status, 409);
  const other = await app.login('builder2'); assert.notEqual((await other.post(at(p))).status, 200); assert.equal((await other.get(at(p))).status === 200, false);
});
test('a pretend program never makes a PASS', async () => {
  const p = await fresh([AI1], CASES.slice(0, 1)), config = app.context.config as any, was = config.pretendAi; const id = await start(p); await until(p, id, over);
  app.context.db.prepare("UPDATE studio_test_steps SET evidence = 'simulated' WHERE run = ?").run(id); assert.equal((await look(p, id)).verdict, 'simulated'); config.pretendAi = was;
});
test('a round speaks the language of whoever runs it, as a job does; the cases at the edge of a limit are judged by code, without a question', async () => {
  const edge = (n: number, want: string) => ({ id: `C-${n}`, name: `${n} characters`, given: `x × ${n}`, input: {}, expect: '', reply: `x × ${n}`, edge: { step: 'short', n }, want, off: null }), was = asked();
  const p = await fresh([AI1, CHECK], [CASES[0], edge(20, 'pass'), edge(21, 'reject')]), plan = ok(await me.get(at(p))).plan; app.context.db.prepare("UPDATE users SET lang = 'en' WHERE username = 'builder'").run();
  const r = await until(p, await start(p), (x) => x.state === 'done'); assert.deepEqual(r.cases.slice(1).map((c: any) => [c.got, c.ok]), [['pass', true], ['reject', true]]); assert.deepEqual([plan.cases, plan.most, asked() - was], [3, 1, 1]);
  const last = fs.readFileSync(path.join(home(), 'asked.jsonl'), 'utf8').trim().split('\n').at(-1)!; assert.match(last, /receives this: English/); assert.doesNotMatch(last, /receives this: Thai/);
});
