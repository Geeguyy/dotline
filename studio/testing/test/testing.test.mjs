// Testing & evaluation without a browser: samples, checks, versions that stay with a run, cases, comparing, what the Overview counts.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { seed } from '../../fixtures/index.js';
import { appState } from '../../test-state/app.js';
import * as S from '../session.js';
import { testActions as A } from '../actions.js';
import { rowsOf, runById, compareSides, sideOf, sidesOf, resultsToday, roundsOf } from '../results.js';
import { traceOf } from '../trace.js';
import { evaluateOne } from '../evaluate.js';
import { setOf, setLatest, setCases, parseSpans, spanText } from '../sets.js';
import { evaluatorsOf } from '../seed.js';
import { refsOf } from '../../resources.js';
import { revisionOf } from '../pins.js';
import { assess, testSummary } from '../../model.js';

const T0 = Date.parse('2026-12-29T03:00:00.000Z');
const LATER = Date.now() + 3_600_000;
const V = { project: 'video' };
const row = (d, id, p = 'video') => rowsOf(d, p, LATER).find((r) => r.id === id);
const run = (d, caseId, more = {}) => { const out = A.stRun(d, { ...V, caseIds: [caseId], standIn: true, ...more }); assert.equal(out.error, undefined); return out.id; };
const done = (d, id) => { const r = runById(d, 'video', id); for (const a of r.attempts) { const back = 3_600_000; a.play.at = new Date(Date.parse(a.play.at) - back).toISOString(); } return row(d, id); };
const says = (r) => [r.state, r.verdict.result, r.verdict.why];

test('the eight examples: complete, violated, wrong take, old revision, interrupted, tool failed, passed again, no clip', () => {
  const d = seed(T0);
  const all = Object.fromEntries(rowsOf(d, 'video', LATER).map((r) => [r.id.slice(-3), says(r)]));
  assert.deepEqual(all, { '001': ['complete', 'pass', 'accepted'], '002': ['review', 'fail', 'check'], '003': ['review', 'fail', 'check'], '004': ['failed', 'blocked', 'failed'], '005': ['stopped', 'blocked', 'stopped'], '006': ['failed', 'blocked', 'failed'], '007': ['complete', 'pass', 'accepted'], '008': ['incomplete', 'blocked', 'noClip'] });
  const two = row(d, 'TEST-002');
  assert.equal(two.view.checks.find((c) => c.kind === 'judge').result, 'pass', 'the judge likes it');
  assert.equal(two.verdict.check.id, 'spans');
  assert.ok(rowsOf(d, 'video').every((r) => r.revision !== revisionOf(d.graphs['g-video'])), 'none of them is about today’s draft');
});

test('Build App: a sample needs its registered tools, or the preview says that it stands in; no client is asked', () => {
  const d = appState();
  assert.match(A.stRun(d, { ...V, caseIds: ['VC-01'] }).error, /Protected span checker/);
  assert.ok(A.xtCreate(d, { ...V, caseId: 'VC-01', filesId: 'ep12-first', client: 'codex' }).error);
  assert.equal(d.testRuns.length, 0);
  const b = run(d, 'VC-01');
  assert.equal(b, 'TEST-001');
  assert.deepEqual(runById(d, 'video', b).pin.standIn, ['psc']);
});

test('a sample lacks no tool in Build Workflow; its Run ID comes from the same sequence', () => {
  const d = seed(T0);
  const a = A.xtCreate(d, { ...V, caseId: 'VC-01', filesId: 'ep12-first', client: 'codex' }).id, b = run(d, 'VC-01');
  assert.deepEqual([a, b], ['TEST-009', 'TEST-010']);
  assert.equal(runById(d, 'video', b).pin.standIn, undefined);
  assert.deepEqual(says(done(d, b)), ['review', 'blocked', 'review'], 'without the person it is no pass');
});

test('the mend: VC-04 fails on Skill v1, passes on v2; the first run says what it said', () => {
  const d = seed(T0);
  const a = run(d, 'VC-04'); const before = done(d, a);
  assert.deepEqual([before.verdict.result, before.verdict.check.id, before.verdict.step], ['fail', 'gone', 'takes']);
  const n = d.graphs['g-video'].nodes.find((x) => x.id === 'takes');
  assert.equal(String(refsOf(d, n).find((r) => r.kind === 'skill').version), '1');
  n.skill = { ...n.skill, version: '2' };
  const b = run(d, 'VC-04', { again: a }); const after = done(d, b);
  assert.equal(after.view.checks.find((c) => c.id === 'gone').result, 'pass');
  const old = row(d, a);
  assert.equal(JSON.stringify([old.verdict, old.view.checks]), JSON.stringify([before.verdict, before.view.checks]));
  const at = (id) => runById(d, 'video', id).pin.refs.filter((r) => r.step === 'takes').map((r) => r.ref).join();
  assert.match(at(a), /@1/); assert.match(at(b), /@2/);
  // the old draft can be tested again as it was pinned
  const c = run(d, 'VC-04', { from: a });
  assert.equal(done(d, c).verdict.result, 'fail');
  assert.equal(row(d, c).revision, old.revision);
  assert.deepEqual(A.xtReview(d, { ...V, id: b, by: 'napat', decision: 'accepted' }).error, undefined);
  const x = compareSides(sideOf(d, d.projects.video, a), sideOf(d, d.projects.video, b));
  assert.deepEqual(x.rows.map((r) => r.change), ['better']);
});

test('trace: from this run only; the unsafe path, rounds and failed tries are in it', () => {
  const d = seed(T0);
  const t2 = traceOf(runById(d, 'video', 'TEST-007'), row(d, 'TEST-007').view);
  assert.ok(t2.some((x) => x.rounds?.some((q) => q.path === 'unsafe' || /review|no|unsafe/i.test(q.path ?? ''))), 'the path that is not safe');
  const t6 = traceOf(runById(d, 'video', 'TEST-006'), row(d, 'TEST-006').view);
  const bad = t6.find((x) => x.state === 'failed');
  assert.ok(bad.tries > 1 && bad.why);
  assert.equal(t6.find((x) => x.step === 'render').state, 'notrun');
  const t4 = traceOf(runById(d, 'video', 'TEST-004'), row(d, 'TEST-004').view);
  assert.ok(t4.some((x) => x.state === null), 'a client run says nothing about steps nobody reported');
});

test('stop keeps what came in; a review needs a clip and is refused before one', () => {
  const d = seed(T0);
  const id = run(d, 'VC-01');
  assert.ok(A.xtReview(d, { ...V, id, by: 'napat', decision: 'accepted' }).error);
  A.stStop(d, { ...V, id });
  assert.deepEqual(says(row(d, id)), ['stopped', 'blocked', 'stopped']);
  assert.ok(A.xtReview(d, { ...V, id, by: 'napat', decision: 'accepted' }).error);
  assert.ok(A.xtReview(d, { ...V, id: 'TEST-008', by: 'napat', decision: 'accepted' }).error);
});

test('cases: a changed expectation makes a new set version, older runs keep theirs; the two cannot be compared', () => {
  const d = seed(T0), p = d.projects.video;
  const a = run(d, 'VC-02');
  const c = setCases(d, p).find((x) => x.id === 'VC-02');
  const out = A.caseSave(d, { ...V, id: 'VC-02', value: { ...c, expected: 'The price stays whole.' } });
  assert.equal(out.v, 2);
  assert.equal(setCases(d, p, 1).find((x) => x.id === 'VC-02').expected, c.expected);
  assert.equal(runById(d, 'video', a).pin.case.expected, c.expected);
  const b = run(d, 'VC-02'); done(d, a); done(d, b);
  assert.equal(compareSides(sideOf(d, p, a), sideOf(d, p, b)).error, 'changed');
  const [x, y] = [sidesOf(d, p).find((s) => s.setV === 1), sidesOf(d, p).find((s) => s.setV === 2)];
  assert.equal(compareSides(x, y).error, 'set');
  assert.ok(A.caseSave(d, { ...V, value: { name: 'x', input: 'y', expected: ' ' } }).error, 'a person writes what to expect');
  assert.ok(d.caseProposals.every((q) => !('expected' in q)));
  assert.equal(setLatest(setOf(d, d.projects.course)).v, 1, 'no other project');
});

test('evaluators: a new version leaves earlier results; a critical fail stands above every score; N/A is not counted', () => {
  const d = seed(T0), p = d.projects.video;
  const e = evaluatorsOf(d, p).find((x) => x.id === 'spans');
  assert.equal(A.evalSave(d, { ...V, id: 'spans', params: { maxOverlap: 600 }, map: e.versions[0].map, cases: null }).v, 2);
  assert.equal(row(d, 'TEST-002').verdict.result, 'fail');
  assert.equal(row(d, 'TEST-002').view.checks.find((c) => c.id === 'spans').v, 1);
  const r = row(d, 'TEST-002');
  assert.equal(evaluateOne({ ...e, v: 2, params: { maxOverlap: 600 }, map: e.versions[1].map }, { c: r.case, out: r.view.out }).result, 'pass');
  const id = run(d, 'VC-02');
  assert.equal(done(d, id).view.checks.find((c) => c.id === 'spans').v, 2);
  assert.ok(A.evalSave(d, { ...V, id: 'spans', params: { maxOverlap: 600 }, map: e.versions[0].map, cases: null }).same);
});

test('Overview: the Course Card stays 6 of 6 with its history; a sample on today’s draft counts, release does not move', () => {
  const d = seed(T0);
  const t = testSummary(d, d.projects.course);
  assert.deepEqual([t.passed, t.total, t.history.map((r) => r.passed)], [6, 6, [6, 5, 6]]);
  assert.equal(testSummary(d, d.projects.video), null);
  const release = JSON.stringify([d.projects.video.versions, d.projects.video.deployment, d.projects.video.approval]);
  const id = run(d, 'VC-04'); done(d, id);
  const v = testSummary(d, d.projects.video);
  assert.deepEqual([v.failed.map((c) => c.id), v.notRun.length, v.passed], [['VC-04'], 4, 0]);
  assert.equal(resultsToday(d, d.projects.video).length, 1);
  assert.notEqual(assess(d, d.projects.video).checks.find((c) => c.id === 'tests').status, 'ok');
  assert.equal(JSON.stringify([d.projects.video.versions, d.projects.video.deployment, d.projects.video.approval]), release);
  assert.equal(roundsOf(d, d.projects.video).length, 0);
});

test('spans are read as they are written', () => {
  const s = [{ from: 21_000, to: 24_200, what: 'pause, sofa shown' }];
  assert.deepEqual(parseSpans(s.map(spanText).join('\n')), { spans: s, bad: [] });
  assert.equal(parseSpans('0:24-0:21 back to front').bad.length, 1);
});

test('no activity line of a sample says MCP, whatever is done to it; a client test still does', () => {
  const d = seed(T0);
  for (const decision of ['accepted', 'changes']) { const id = run(d, 'VC-01'); done(d, id); assert.equal(A.xtReview(d, { ...V, id, by: 'napat', decision, reason: 'More air.' }).error, undefined); }
  A.stStop(d, { ...V, id: run(d, 'VC-02') });
  const lines = d.activity.filter((a) => a.ref?.kind === 'xtest'), mode = (a) => runById(d, 'video', a.ref.id).mode;
  const samples = lines.filter((a) => mode(a) === 'simulated');
  assert.equal(samples.length, 6);
  for (const a of samples) { assert.ok(a.text.startsWith(`Simulated sample ${a.ref.id}`), a.text); assert.doesNotMatch(a.text, /MCP/); }
  const id = A.xtCreate(d, { ...V, caseId: 'VC-01', filesId: 'ep12-first', client: 'codex' }).id;
  assert.equal(A.xtRevoke(d, { ...V, id }).error, undefined);
  for (const a of d.activity.slice(-2)) assert.ok(a.text.startsWith(`Manual MCP test ${id}`), a.text);
});

test('the AI judge reads the final result: no clip, nothing to read', () => {
  const d = seed(T0), judge = row(d, 'TEST-008').view.checks.find((c) => c.kind === 'judge');
  assert.deepEqual([judge.result, judge.why], ['na', 'noOutput']);
  for (const r of rowsOf(d, 'video', LATER)) { const j = r.view.checks.find((c) => c.kind === 'judge'); if (r.view.out?.clip == null && j) assert.equal(j.result, 'na', r.id); }
});
