// What is drawn beside the steps of a draft (server/studio/canvas.ts): Conditions, For each, phases and what a step owes are kept on the server under the draft's one revision, come back after a restart, and no proposal drops them.
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { written } from '../server/architect/studio.ts';
import { makeOperator } from '../server/operator.ts';
import { CHANGE, FIRST } from './fakes/workflowAnswers.ts';
import { startTestApp, type Client } from './helpers.ts';

const FAKES = path.join(import.meta.dirname, 'fakes'), PASS = crypto.randomBytes(12).toString('hex');
let app: Awaited<ReturnType<typeof startTestApp>>, me: Client, id: string;
const ok = (r: { status: number; data: any }) => { assert.equal(r.status, 200, JSON.stringify(r.data).slice(0, 400)); return r.data; };
const no = async (p: Promise<{ status: number; data: any }>, code: string, status = 409) => { const r = await p; assert.deepEqual([r.status, r.data.code], [status, code], JSON.stringify(r.data).slice(0, 300)); return r.data; };
const see = async (x = id) => ok(await me.get('/api/studio/world')).projects.find((p: any) => p.id === x);
const dir = (x = id) => app.context.projects().find((p) => p.id === x)!.dir, bytes = (x = id) => (fs.readdirSync(path.join(dir(x), 'draft')) as string[]).sort().map((f) => f + fs.readFileSync(path.join(dir(x), 'draft', f), 'utf8')).join('\n');
const home = (name: string) => path.join(app.context.config.localDir, 'ai', 'claude', 'home', name), says = (change: object) => { fs.writeFileSync(home('answer.json'), JSON.stringify(FIRST)); fs.writeFileSync(home('answer-change.json'), JSON.stringify(change)); };
const step = (n: number) => ({ id: `s${n}`, name: `Step ${n}`, does: 'Does its part.', who: 'ai', kind: 'ai', where: 'client', agent: null, skills: [], tools: [], notes: [], onFail: { do: 'stop' } });
const put = async (x: string, file: string, value: object) => { const now = ok(await me.in(x).get(`/api/project-files/${x}`)).files[file]; return me.in(x).put(`/api/project-files/${x}`, { path: file, base: now?.rev ?? null, value }); };
const DRAWN = {
  branches: [{ id: 'fits', name: 'Does it fit?', does: 'Long ones are cut first.', after: 's1', paths: [{ label: 'long', when: 'length > 280', to: 's2' }, { label: 'fits', when: 'default' }] }],
  groups: [{ id: 'each', kind: 'loop', label: 'For each post', nodes: ['fits', 's2'], over: 's1', limit: { maxItems: 40, retries: 2 }, exit: 'Every post is short.', stop: 'length <= 280' }, { id: 'start', kind: 'phase', label: 'Prepare', nodes: ['s1'] }],
  lines: [{ from: 'each', to: 's3', label: 'all short' }], loose: ['s2', 's3'], steps: { s1: { purpose: 'Finds the posts.', evidence: [{ id: '1', name: 'The posts', type: 'output', required: true }] } },
};
const save = async (canvas: unknown, base?: string, x = id) => me.in(x).post('/api/studio/canvas', { base: base ?? (await see(x)).print, canvas });
async function fresh(kind?: string) { return ok(await me.post('/api/projects', { name: 'Short posts', about: 'Posts of one length.', from: 'draft', ...(kind ? { kind } : {}) })).id as string; }

before(async () => {
  app = await startTestApp({ latest: true, claudeBin: path.join(FAKES, 'claude.mjs'), codexBin: path.join(FAKES, 'codex.mjs'), claudeTokenFile: null, codexHome: null, aiOperator: 'test', realCallShare: 40, pretendAi: true });
  makeOperator(app.context.db, { username: 'test.operator', password: PASS, owner: 'owner', engineer: 'builder' });
  me = app.anonymous(); ok(await me.post('/api/login', { username: 'test.operator', password: PASS }));
  ok(await me.post('/api/owner/ai-connection/connect', { provider: 'claude' })); fs.writeFileSync(path.join(app.context.config.localDir, 'ai', 'claude', 'config', 'finish'), 'ok');
  for (let i = 0; i < 100; i += 1) { if (ok(await me.get('/api/owner/ai-connection')).providers.find((p: any) => p.id === 'claude').state === 'connected') break; await new Promise((r) => { setTimeout(r, 40); }); }
  ok(await me.post('/api/session/role', { role: 'engineer' })); id = await fresh();
  ok(await put(id, 'draft/flow.json', { steps: [1, 2, 3].map(step), outputs: [] }));
});
after(() => app.stop());

test('a Condition, a For each and a phase are kept whole on the server, change the revision, and are read again from the files', async () => {
  const was = await see(); assert.deepEqual(was.canvas, { branches: [], groups: [], lines: [], loose: [], steps: {} });
  const print = ok(await save(DRAWN)).print, now = await see(); assert.notEqual(print, was.print); assert.equal(now.print, print); assert.deepEqual(now.canvas, DRAWN); assert.deepEqual(now.draft, was.draft, 'the draft itself did not move');
  // nothing is held in memory: the file alone gives it, as it does after a restart
  const project = app.context.projects().find((p) => p.id === id)!; assert.deepEqual(written({ ...app.context, project } as any).canvas, DRAWN); assert.ok(fs.existsSync(path.join(dir(), 'draft', 'canvas.json')));
  assert.equal(ok(await save(DRAWN)).print, print, 'the same drawing has the same revision');
  ok(await save({})); assert.equal((await see()).print, was.print, 'a canvas taken away gives the revision from before'); ok(await save(DRAWN));
});
test('an old revision is refused, and so is a drawing that points at nothing; no byte moves', async () => {
  const old = (await see()).print; ok(await save({ ...DRAWN, lines: [] })); const at = bytes();
  const d = await no(save(DRAWN, old), 'canvas_stale'); assert.equal(d.stale, true); await no(me.in(id).post('/api/studio/canvas', { canvas: DRAWN }), 'canvas_stale');
  const bad: [string, unknown][] = [
    ['a step that is not there', { ...DRAWN, loose: ['s9'] }], ['a path to nowhere', { branches: [{ ...DRAWN.branches[0], paths: [{ label: 'x', to: 'gone' }] }] }], ['an id twice', { branches: [{ ...DRAWN.branches[0], id: 's1' }] }],
    ['two loops with one step', { groups: [{ id: 'a', kind: 'loop', label: 'A', nodes: ['s1'] }, { id: 'b', kind: 'loop', label: 'B', nodes: ['s1'] }] }], ['a field nobody knows', { groups: [{ id: 'a', kind: 'phase', label: 'A', nodes: [], done: true }] }],
    ['a limit that is no limit', { groups: [{ id: 'a', kind: 'loop', label: 'A', nodes: [], limit: { maxItems: 0 } }] }], ['a line to itself', { lines: [{ from: 's1', to: 's1' }] }], ['an approver who is not here', { steps: { s1: { who: 99999 } } }], ['a list', []],
  ];
  for (const [why, canvas] of bad) { const r = await save(canvas); assert.deepEqual([r.status, r.data.code], [400, 'canvas_invalid'], why); }
  assert.equal(bytes(), at);
  // not finished is not wrong: it is kept, and the check of the design names it
  ok(await save({ branches: [{ id: 'fits', name: 'Fits?', paths: [{ label: 'long' }] }], groups: [{ id: 'each', kind: 'loop', label: 'Each', nodes: [] }] })); ok(await save(DRAWN));
});
test('the canvas has one way in: not as a file, and not from a person who may only look or is of another company', async () => {
  const at = bytes(); assert.equal((await put(id, 'draft/canvas.json', DRAWN)).status, 400); assert.equal((await me.in(id).post(`/api/project-files/${id}/remove`, { path: 'draft/canvas.json', base: null })).status, 400);
  const other = await app.login('clinic-builder'); assert.ok([403, 404].includes((await other.in(id).post('/api/studio/canvas', { base: (await see()).print, canvas: {} })).status)); assert.ok([401, 403, 404].includes((await app.anonymous().in(id).post('/api/studio/canvas', { base: '', canvas: {} })).status));
  // a step the canvas stands on cannot go by saving the file of the steps either
  await no(put(id, 'draft/flow.json', { steps: [1, 3].map(step), outputs: [] }), 'canvas_holds'); assert.equal(bytes(), at);
});
test('a proposal leaves the canvas as it is; one that takes a step from under it says so before Apply and cannot be applied', async () => {
  const p = me.in(id), add = { ...CHANGE, ops: CHANGE.ops.map((o: any) => ({ ...o, after: 's3' })) }; says(add);
  ok(await p.post('/api/architect/propose', { words: 'Refuse banned words.' })); let x = (await see()).thread.at(-1); assert.deepEqual(x.wrong, []);
  ok(await p.post('/api/architect/decide', { run: x.run, what: 'apply', print: x.base })); assert.equal((await see()).draft.steps.length, 4); assert.deepEqual((await see()).canvas, DRAWN);
  ok(await p.post('/api/architect/decide', { run: x.run, what: 'undo' })); assert.equal((await see()).draft.steps.length, 3); assert.deepEqual((await see()).canvas, DRAWN);
  // drawn after the question: the proposal is of an older revision
  ok(await p.post('/api/architect/propose', { words: 'Refuse banned words.' })); x = (await see()).thread.at(-1); ok(await save({ ...DRAWN, lines: [] })); await no(p.post('/api/architect/decide', { run: x.run, what: 'apply', print: x.base }), 'proposal_stale'); ok(await save(DRAWN));
  says({ ...CHANGE, say: 'The second step goes.', ops: [{ ...CHANGE.ops[0], op: 'remove-step', target: 's2', after: '' }] }); ok(await p.post('/api/architect/propose', { words: 'Take the second step away.' })); x = (await see()).thread.at(-1);
  assert.ok(x.wrong.some((b: any) => b.code === 'canvas-holds' && b.step === 's2' && /For each/.test(b.words)), JSON.stringify(x.wrong)); const at = bytes(); await no(p.post('/api/architect/decide', { run: x.run, what: 'apply', print: x.base }), 'proposal_invalid'); assert.equal(bytes(), at);
});
test('nothing runs without its Condition: a test and a version are refused as not connected', async () => {
  const { testDraft, tryDraft } = await import('../server/draftRun.ts'), { publish } = await import('../server/publish.ts'), context = { ...app.context, project: app.context.projects().find((p) => p.id === id)! } as any, user = { id: (await see()).owner } as any;
  await assert.rejects(testDraft(context, user), /not connected/); await assert.rejects(tryDraft(context, user, { input: {} }), /not connected/); assert.throws(() => publish(context, user, { why: 'x' }), /not connected/);
});
test('the kind of a project is chosen once, kept, and never guessed', async () => {
  const a = await fresh('app'), w = await fresh('workflow'); assert.deepEqual([(await see(a)).kind, (await see(w)).kind, (await see(id)).kind], ['app', 'workflow', 'workflow']);
  assert.equal((await me.post('/api/projects', { name: 'X', about: 'Y', from: 'draft', kind: 'robot' })).status, 400);
  // a goal longer than one line is kept whole beside the description, also when the project gets a new name
  const goal = 'Write short posts. '.repeat(40).trim(), long = ok(await me.post('/api/projects', { name: 'Long', about: 'Short posts.', goal, from: 'draft' })).id; assert.deepEqual([(await see(long)).goal, (await see(long)).about], [goal, 'Short posts.']); ok(await put(long, 'project.json', { name: 'Longer', about: 'Short posts.' })); assert.equal((await see(long)).goal, goal);
  // a new name keeps the kind
  ok(await put(a, 'project.json', { name: 'Another name', about: 'Posts.' })); const now = await see(a); assert.deepEqual([now.name, now.kind], ['Another name', 'app']);
});
