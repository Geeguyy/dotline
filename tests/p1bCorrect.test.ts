// P1-B, part A: a test of V1 stays a test of V1; a declared output that comes out empty passes nothing; what is counted of AI is what was recorded. Code alone; no AI is asked.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { spentIn } from '../server/studio/spent.ts';
import { startTestApp, Client } from './helpers.ts';
import { ownerClient } from './p1aHelp.ts';
import { bridge, graph } from './p1bHelp.ts';

let app: Awaited<ReturnType<typeof startTestApp>>, me: Client, ai: ReturnType<typeof bridge>, n = 0;
const ok = (r: { status: number; data: any }) => { assert.equal(r.status, 200, JSON.stringify(r.data).slice(0, 500)); return r.data; }, rid = () => `request-${String(++n).padStart(4, '0')}`;
const world = async (p: string) => ok(await me.get('/api/studio/world')).projects.find((x: any) => x.id === p), at = (p: string) => `/api/studio/projects/${p}/tests`;
const made = async (name: string, workflow: object): Promise<{ project: string; revision: string }> => { const r = await ai.call('workflow_create', { name, workflow, request_id: rid() }); assert.equal(r.status, 'created', JSON.stringify(r)); return r; };
const ends = async (p: string, id: string) => { for (let i = 0; i < 300; i += 1) { const t = ok(await me.get(`${at(p)}/${id}`)); if (t.state === 'done') return t; await new Promise((y) => { setTimeout(y, 20); }); } return assert.fail('it did not end'); };
const start = async (p: string, body: object) => ends(p, ok(await me.post(at(p), body)).id);
const TITLES = [60, 61, 80, 81], titles = (max: number) => ({ ...graph(max), cases: TITLES.map((k) => ({ name: `${k} characters`, given: ['x'.repeat(k)], must: k < 81 ? ['xxx'] : [], never: [], want: k < 81 ? 'pass' : 'reject' })) });
before(async () => { app = await startTestApp({ latest: true } as any); me = await ownerClient(app); const { key } = ok(await me.post('/api/my/connections', { client: 'claude', engineering: true, projects: 'all' })); ai = bridge(app.url, key); await ai.hello(); });
after(async () => { ai?.stop(); await app.stop(); });

test('60, 61 and 80 pass and 81 is stopped: V1 (60) is 2 of 4, V2 (80) is 4 of 4, and V1 stays V1 when it is opened again', async () => {
  const { project: p, revision } = await made('Titles', titles(60)); await ai.call('version_save', { project: p, base_revision: revision, note: '60', request_id: rid() });
  const g = await ai.call('project_read', { project: p, part: 'graph' }), ids = TITLES.map((k) => g.cases.find((c: any) => c.name === `${k} characters`).id), step = g.steps[0].id;
  const prop = await ai.call('workflow_propose', { project: p, base_revision: revision, request_id: rid(), summary: '80', changes: [{ op: 'change-step', target: step, step: { rules: [{ rule: 'length', max: 80 }] } }] }); me.project = p; ok(await me.post('/api/architect/decide', { what: 'apply', run: prop.proposal, print: revision }));
  const rev2 = (await world(p)).print; await ai.call('version_save', { project: p, base_revision: rev2, note: '80', request_id: rid() });
  const one = await start(p, { version: 1, revision, only: ids }), two = await start(p, { version: 2, revision: rev2, only: ids });
  assert.deepEqual([one.saved, one.right, one.of, one.revision, one.calls], [1, 2, 4, revision, 0]); assert.deepEqual([two.saved, two.right, two.of, two.calls], [2, 4, 4, 0]);
  assert.deepEqual(one.cases.map((c: any) => [c.ok, c.wants.want]), [[true, 'pass'], [false, 'pass'], [false, 'pass'], [true, 'reject']]); assert.equal(one.workflow, 'Titles');
  // V1 opened again with a case chosen: that case alone, one step alone, and the plan, all of V1 while the draft stands at V2
  const case61 = await start(p, { version: 1, revision, only: [ids[1]] }); assert.deepEqual([case61.version, case61.right, case61.of, case61.revision, case61.calls], [1, 0, 1, revision, 0]);
  const alone = await start(p, { version: 1, revision, step, input: { [g.fields[0].id]: 'x'.repeat(61) }, expect: 'pass' }); assert.deepEqual([alone.version, alone.right, alone.only, alone.calls], [1, 0, step, 0]);
  assert.equal(ok(await me.get(`${at(p)}?version=1&revision=${revision}`)).plan.cases >= 4, true); assert.equal((await me.get(`${at(p)}?version=1&revision=other`)).status, 409);
  const mixed = await me.post(at(p), { version: 1, revision: rev2, only: ids }); assert.deepEqual([mixed.status, mixed.data.code], [409, 'version_other'], 'the revision of V2 is not V1');
});
test('a test of the Draft names the revision the page saw; an old one starts nothing and says what to do', async () => {
  const { project: p, revision } = await made('Drafts', titles(60)), before = (await world(p)).tests.length;
  const old = await me.post(at(p), { revision: 'an-older-one' }); assert.deepEqual([old.status, old.data.code, old.data.stale], [409, 'draft_stale', true]); assert.match(old.data.error, /Look at the draft as it is now/); assert.equal((await world(p)).tests.length, before);
  const t = await start(p, { revision }); assert.deepEqual([t.saved, t.revision], [null, revision]);
});
test('a declared output that comes out empty fails the case with that reason; one marked not required is free; a name that nothing gives starts nothing', async () => {
  const g = titles(60), two = { ...g, fields: [...g.fields, { name: 'Remark', kind: 'long', must: false }], outputs: [...g.outputs, { id: 'remark', name: 'Remark', kind: 'text', from: 'field:Remark' }], cases: g.cases.map((c) => ({ ...c, given: [...c.given, ''] })) }, { project: p, revision } = await made('Empty output', two);
  const t = await start(p, { revision }), c = t.cases.find((x: any) => x.name === '60 characters'); assert.equal(c.ok, false, 'the caption is right, but the Remark that was promised is not there'); assert.match(c.why, /“Remark”/); assert.equal(t.verdict, 'fail');
  const e = ok(await me.get(`${at(p)}/${t.id}/evaluation`)), crit = e.cases.find((x: any) => x.id === c.id).criteria.find((x: any) => x.name === 'Declared outputs'); assert.deepEqual([crit.result, crit.actual], ['fail', 'Empty: “Remark”']);
  const w = await world(p), outs = w.draft.outputs.map((o: any) => (o.id === 'remark' ? { ...o, must: false } : o)); me.project = p; ok(await me.post('/api/studio/draft', { base: w.print, canvas: w.canvas, label: 'x', draft: { steps: w.draft.steps, fields: w.draft.fields, outputs: outs } }));
  const free = await start(p, {}); assert.equal(free.cases.find((x: any) => x.name === '60 characters').ok, true, JSON.stringify(free.cases));
  const now = await world(p); ok(await me.post('/api/studio/draft', { base: now.print, canvas: now.canvas, label: 'x', draft: { steps: now.draft.steps, fields: now.draft.fields, outputs: now.draft.outputs.map((o: any) => (o.id === 'date' ? { ...o, from: 'fact:no such' } : o)) } }));
  const shut = await me.post(at(p), {}); assert.deepEqual([shut.status, shut.data.code], [409, 'draft_lacks']); assert.match(JSON.stringify(shut.data.lacks), /no such/); assert.ok((await world(p)).lacks.some((b: any) => b.field === 'date'), 'the page of the hand editor says it too');
});
test('what was used is counted once from the rows of the calls; pretend is apart; what no call told is not nothing', async () => {
  const { project: p } = await made('Usage', titles(60)), { db } = app.context, by = (db.prepare('SELECT id FROM users LIMIT 1').get() as any).id;
  const zero = (await world(p)).spent; assert.deepEqual([zero.total.calls, zero.total.in], [0, null]);
  const run = (id: string) => db.prepare("INSERT INTO agent_runs (id, agent, version, company_id, place, project_id, state, at, by_user, evidence) VALUES (?, 'architect', 1, 'x', 'studio', ?, 'done', '2026-12-30', ?, 'live')").run(id, p, by), call = (id: string, seq: number, i: number, o: number, evidence = 'live') => db.prepare("INSERT INTO agent_run_steps (run_id, seq, kind, name, state, at, tokens_in, tokens_out, evidence, ms) VALUES (?, ?, 'agent', 'draft', 'done', '2026-12-30', ?, ?, ?, 5)").run(id, seq, i, o, evidence);
  run('R-1'); call('R-1', 1, 7206, 3348); call('R-1', 2, 5822, 244); run('R-2'); call('R-2', 1, 0, 0); run('R-3'); call('R-3', 1, 90, 9, 'simulated');
  const s = (await world(p)).spent; assert.deepEqual([s.agent.in + s.agent.out, s.agent.calls, s.agent.reported, s.agent.runs], [16620, 3, 2, 2]); assert.deepEqual([s.total.calls, s.simulated.calls, s.simulated.in], [3, 1, 90]); assert.deepEqual([s.tests.calls, s.outside.calls], [0, 0]);
  const r = spentIn(db, 'R-1'); assert.deepEqual([r.in! + r.out!, r.calls, r.reported, r.ms], [16620, 2, 2, 10]);
});
