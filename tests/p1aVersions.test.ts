// Saved versions, rounds that name their version, one step alone, evaluation and compare (server/studio/versions.ts, tests.ts, evaluate.ts). Code steps only: no AI is asked.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { layFiles, startTestApp, Client } from './helpers.ts';
import { ownerClient } from './p1aHelp.ts';

let app: Awaited<ReturnType<typeof startTestApp>>, me: Client;
const ok = (r: { status: number; data: any }) => { assert.equal(r.status, 200, JSON.stringify(r.data).slice(0, 500)); return r.data; };
export const flow = (max: number) => ({ steps: [{ id: 'short', name: 'Short enough', who: 'code', kind: 'check', from: 'field:note', check: [{ rule: 'length', max }], onFail: { do: 'stop' } }], outputs: [{ id: 'out', name: 'Caption', from: 'field:note' }] });
const FORM = { fields: [{ id: 'note', name: 'Note', kind: 'long', must: true }] }, CASES = { cases: [{ id: 'C-1', name: '100 is allowed', input: { note: 'x'.repeat(100) }, want: 'pass' }, { id: 'C-2', name: '101 is stopped', input: { note: 'x'.repeat(101) }, want: 'reject' }] };
const fresh = async (max = 120) => { const id = ok(await me.post('/api/projects', { name: 'Captions', about: '', from: 'draft' })).id as string; await layFiles(me, id, { 'draft/flow.json': flow(max), 'draft/form.json': FORM, 'draft/cases.json': CASES }); return id; };
const at = (p: string, more: string) => `/api/studio/projects/${p}/${more}`, world = async (p: string) => ok(await me.get('/api/studio/world')).projects.find((x: any) => x.id === p);
async function run(p: string, body: object) { const { id } = ok(await me.post(at(p, 'tests'), body)); for (let i = 0; i < 200; i += 1) { const r = ok(await me.get(at(p, `tests/${id}`))); if (r.state !== 'running') return r; await new Promise((x) => { setTimeout(x, 20); }); } return assert.fail('it did not end'); }
before(async () => { app = await startTestApp({ latest: true } as any); me = await ownerClient(app); });
after(async () => { await app.stop(); });

test('V1 fails the case of 101, V2 passes, each round keeps its version, V1 comes back as a draft and nothing older moves', async () => {
  const p = await fresh(), w1 = await world(p); assert.deepEqual(w1.versions, { list: [], now: null, from: null });
  const old = await run(p, {}); assert.equal(old.version, null, 'a round before the first version has none');
  assert.equal((await me.post(at(p, 'versions'), { base: 'x', note: 'a' })).data.code, 'draft_stale');
  const v1 = ok(await me.post(at(p, 'versions'), { base: w1.print, note: 'Limit 120' })); assert.deepEqual([v1.n, v1.same], [1, false]); assert.equal(ok(await me.post(at(p, 'versions'), { base: w1.print, note: 'again' })).same, true);
  assert.equal(ok(await me.get(at(p, `tests/${old.id}`))).version, 1, 'the exact snapshot is known as V1'); assert.equal((await world(p)).version, null, 'saving is no release');
  assert.throws(() => app.context.db.prepare('UPDATE studio_versions SET note = ? WHERE project = ?').run('x', p), /does not change/);
  await layFiles(me, p, { 'draft/flow.json': flow(100) }); const w2 = await world(p); assert.deepEqual([w2.versions.now, w2.versions.from], [null, 1]);
  const v2 = ok(await me.post(at(p, 'versions'), { base: w2.print, note: 'Limit 100' })); assert.equal(v2.n, 2);
  const a = await run(p, { version: 1 }), b = await run(p, { version: 2 }); assert.deepEqual([a.version, a.right, b.version, b.right], [1, 1, 2, 2], JSON.stringify([a.cases, b.cases]));
  const d = ok(await me.get(at(p, 'versions-diff?from=1&to=2'))); assert.deepEqual([d.total, d.steps.changed[0].fields[0].field], [1, 'check']);
  const c = ok(await me.get(at(p, `tests-compare?from=${a.id}&to=${b.id}`))); assert.deepEqual([c.comparable, c.passed, c.rows.map((r: any) => r.outcome)], [true, { from: 1, to: 2 }, ['same', 'now_passes']], JSON.stringify(c.differences));
  const e = ok(await me.get(at(p, `tests/${a.id}/evaluation`))); assert.deepEqual(e.cases.map((x: any) => [x.state, x.criteria[0].result]), [['pass', 'pass'], ['fail', 'fail']]);
  const back = ok(await me.post(at(p, 'versions-restore'), { version: 1, base: w2.print })); assert.equal((await world(p)).print, w2.print, 'a proposal writes nothing');
  me.project = p; ok(await me.post('/api/architect/decide', { what: 'apply', run: back.run, print: back.print })); const w3 = await world(p); assert.deepEqual([w3.print, w3.versions.now, w3.versions.list.length], [w1.print, 1, 2]);
  assert.deepEqual([ok(await me.get(at(p, `tests/${a.id}`))).version, ok(await me.get(at(p, `tests/${b.id}`))).version], [1, 2]);
  assert.deepEqual(fs.existsSync(path.join(app.context.projects().find((x) => x.id === p)!.dir, 'workflows', '1.json')), false);
});
test('one step alone runs on what is given to it; a step of a person says that it cannot; a changed expectation is no comparison', async () => {
  const p = await fresh(100), good = await run(p, { step: 'short', input: { note: 'x'.repeat(100) } }), bad = await run(p, { step: 'short', input: { note: 'x'.repeat(101) }, expect: 'reject' });
  assert.deepEqual([good.only, good.of, good.verdict, good.done.length, bad.verdict, bad.done[0].ok], ['short', 1, 'pass', 1, 'pass', false], JSON.stringify([good.cases, bad.cases]));
  assert.equal((await me.post(at(p, 'tests'), { step: 'short' })).data.code, 'no_fixture'); assert.equal((await me.post(at(p, 'tests'), { step: 'nope', input: { note: 'x' } })).data.code, 'no_such_step');
  const a = await run(p, {}); await layFiles(me, p, { 'draft/flow.json': { steps: [...flow(100).steps, { id: 'sign', name: 'Sign', who: 'person', kind: 'gate', does: 'Read it.' }] }, 'draft/cases.json': { cases: [{ ...CASES.cases[0], want: 'reject' }, { ...CASES.cases[1], input: { note: 'x'.repeat(300) } }] } });
  assert.equal((await me.post(at(p, 'tests'), { step: 'sign', input: { note: 'x' } })).data.code, 'step_not_supported');
  await layFiles(me, p, { 'draft/flow.json': flow(100) }); const b = await run(p, {}), c = ok(await me.get(at(p, `tests-compare?from=${a.id}&to=${b.id}`)));
  assert.deepEqual([c.comparable, c.differences.map((x: any) => x.code), c.rows.map((r: any) => r.outcome)], [false, ['input', 'criteria'], ['not_compared', 'not_compared']]);
});

test('outputs that come only from inputs are given out and judged; the result shown is the one that was judged, an older run says it is the last step', async () => {
  const p = await fresh(100), given = (outputs: object[], steps: object[] = []) => ({ steps: [...flow(100).steps, ...steps], outputs }), today = { id: 'day', name: 'Day', who: 'code', kind: 'tool', tool: 'today', with: {}, set: {}, put: 'facts', onFail: { do: 'stop' } };
  const cases = { cases: [{ ...CASES.cases[0], input: { note: 'Green tea' }, given: 'Green tea', expect: 'Green tea', must: [], want: undefined }] };
  await layFiles(me, p, { 'draft/flow.json': given([{ id: 'caption', name: 'Caption', kind: 'text', from: 'field:note' }]), 'draft/cases.json': cases });
  const a = await run(p, {}); assert.deepEqual([a.verdict, a.cases[0].ok, a.cases[0].gave], ['pass', true, 'Green tea'], JSON.stringify(a.cases));
  await layFiles(me, p, { 'draft/flow.json': given([{ id: 'caption', name: 'Caption', kind: 'text', from: 'field:note' }, { id: 'date', name: 'Date', kind: 'text', from: 'fact:วันที่' }], [today]) });
  const b = await run(p, {}), e = ok(await me.get(at(p, `tests/${b.id}/evaluation`))).cases[0]; assert.equal(b.cases[0].ok, true, JSON.stringify(b.cases)); assert.match(e.output, /Caption:\nGreen tea\n\nDate:\n\d+ /); assert.equal(e.output_is, 'result');
  const must = e.criteria.find((x: any) => x.name === 'Must contain'); assert.match(must.evidence, /Green tea/); assert.ok(b.done.some((s: any) => s.step === 'day' && /เวลา/.test(s.output)), 'the output of the step stays in the trace');
  app.context.db.prepare('UPDATE studio_test_cases SET gave = NULL WHERE run = ?').run(b.id); const old = ok(await me.get(at(p, `tests/${b.id}/evaluation`))).cases[0]; assert.equal(old.output_is, 'last_step'); assert.match(old.output, /เวลา/);
  // an answer that is there is not replaced by what was sent in
  await layFiles(me, p, { 'draft/flow.json': given([{ id: 'caption', name: 'Caption', kind: 'text', from: 'field:note' }], [{ ...today, put: 'answer' }]), 'draft/cases.json': { cases: [{ ...cases.cases[0], expect: 'เวลา' }] } });
  const c = await run(p, {}); assert.equal(c.cases[0].ok, true, JSON.stringify(c.cases)); assert.match(c.cases[0].gave, /เวลา/);
});
