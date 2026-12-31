// The pinned context of a test and what was read of it; the one list of runs; the two workspaces. Without a browser.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { seed } from '../../fixtures/index.js';
import { completeBrain } from '../../brain/upgrade.js';
import * as V from '../../brain/versions.js';
import { ask, newAsk } from '../../brain/search.js';
import * as M from '../manifest.js';
import * as A from '../adapter.js';
import * as W from '../../appws/workspaces.js';
import * as P from '../../testing/pins.js';
import * as S from '../../testing/session.js';
import { clients } from '../../testing/fixtures.js';
import { traceOf } from '../../testing/trace.js';

const T0 = Date.parse('2026-12-29T03:00:00.000Z');
const at = (s) => new Date(T0 + s * 1000).toISOString(), who = { by: 'arisa', at: at(50) };
const world = () => completeBrain(seed(T0));
const man = (d, more = {}) => M.makeManifest(d, d.projects.video, { run: 'TEST-001', revision: 'abc123', graph: d.graphs['g-video'], ...more }, at(0));
const play = (d, m, reading, from = 1) => M.clientCalls(d, m, reading).map((c, i) => M.serve(d, m, c, { at: at(from + i), by: 'Claude Code' }));
const PAUSES = 'brain:protected-pauses@2';

test('the manifest pins exact versions and sections; each step reads only its own', () => {
  const d = world(), m = man(d);
  assert.ok(m.items.some((x) => x.step === 'protect' && x.ref === 'skill:video-wording-cleanup@1#rules' && x.approval.by === 'arisa'));
  const r = play(d, m, 'reads');
  assert.ok(r.every((x) => x.ok));
  const ev = r.map((x) => x.event);
  assert.ok(M.readEvidence(m, ev).every((x) => x.status === 'received'));
  const text = r.find((x) => x.event.kind === 'read' && x.event.ref.includes('#rules')).result.text;
  assert.ok(text.startsWith('## Rules') && !text.includes('## Steps'));
  for (const c of [{ ref: 'brain:clinic-privacy@1' }, { ref: 'brain:protected-pauses@1' }, { ref: 'brain:nobody@1' }]) assert.deepEqual(M.serve(d, m, { tool: 'read_context', step: 'protect', ...c }, { at: at(9), by: 'x' }).result, { error: 'notPinned' });
  assert.equal(M.serve(d, m, { tool: 'read_context', step: 'detect', ref: PAUSES }, { at: at(9), by: 'x' }).ok, false);
});
test('five words stay apart: a claim fills no read, a search is not a read', () => {
  const d = world(), m = man(d), said = play(d, m, 'onlySays').map((x) => x.event), u = M.usageOf(m, said);
  assert.ok(u.every((x) => x.claimed && !x.read && !x.retrieved));
  assert.ok(M.readEvidence(m, said).every((x) => x.status === 'missing' && x.claimed));
  const s = M.serve(d, m, { tool: 'search_context', step: 'protect', q: 'pause before a price' }, { at: at(3), by: 'x' });
  assert.equal(s.result.hits.find((h) => h.ref === PAUSES).line, 2);
  const one = M.usageOf(m, [s.event]).find((x) => x.step === 'protect' && x.ref === PAUSES);
  assert.deepEqual([one.retrieved.line, one.read, one.claimed], [2, null, null]);
  const skipped = M.readEvidence(m, play(d, m, 'skips').map((x) => x.event)).filter((x) => x.status === 'missing');
  assert.ok(skipped.length && new Set(skipped.map((x) => x.ref)).size === 1);
});
test('a newer version is never handed over in place of the pinned one', () => {
  const d = world(), m = man(d);
  d.brain['protected-pauses'] = V.approve(V.edit(d.brain['protected-pauses'], 'Pauses stay.', who), who);
  const r = play(d, m, 'asksLatest');
  assert.ok(r.some((x) => !x.ok && x.event.ref === 'brain:protected-pauses@3' && x.result.error === 'notPinned'));
  assert.ok(M.readEvidence(m, r.map((x) => x.event)).some((x) => x.ref === PAUSES && x.status === 'missing'));
});
test('revoke: a new test is stopped by name, a running client is refused, an old run keeps its text and says since', () => {
  const d = world(), p = d.projects.video, m = JSON.parse(JSON.stringify(man(d))), ev = play(d, m, 'reads').map((x) => x.event), x = M.usageOf(m, ev).find((y) => y.ref === PAUSES), was = M.handedOver(d, p, x);
  d.brain['protected-pauses'] = V.revoke(d.brain['protected-pauses'], { ...who, why: 'Wrong length' });
  assert.deepEqual(man(d).error.map((e) => [e.step, e.state, e.mend]).sort(), [['protect', 'revoked', 'choose'], ['takes', 'revoked', 'choose']]);
  assert.equal(M.serve(d, m, { tool: 'read_context', step: 'protect', ref: PAUSES }, { at: at(60), by: 'x' }).result.error, 'revoked');
  assert.deepEqual([M.handedOver(d, p, x), M.sinceOf(d, p, x, m).revoked.why, x.read.by], [was, 'Wrong length', 'Claude Code']);
  assert.deepEqual(M.again(m, { run: 'TEST-002', at: at(70) }).items, m.items);
  const g = structuredClone(d.graphs['g-video']);
  for (const n of g.nodes) for (const r of n.brain ?? []) if (r.id === 'protected-pauses') r.optional = true;
  const loose = man(d, { graph: g });
  assert.deepEqual([loose.error, loose.left.length, loose.items.some((y) => y.id === 'protected-pauses')], [undefined, 2, false]);
});
test('Runs: one row per record under its own ID, unknown is null, released runs are only counted', () => {
  const d = world(), p = d.projects.video, before = JSON.stringify(d);
  const run = S.newSession({ seq: 1, pin: P.makePin(d, p, { caseId: 'VC-01', filesId: 'ep12-first' }, at(0)), client: 'claude-code', by: 'arisa', at: at(0) });
  const own = [...d.agentRuns, ...d.testRuns ?? [], ...d.wfRuns ?? []].filter((r) => r.project === 'video').map((r) => r.id);
  assert.ok(A.runRows(d, p, { clients }).length && A.runRows(d, p, { clients }).every((r) => own.includes(r.id)));
  assert.equal(JSON.stringify(d), before);
  d.testRuns = [S.play(run, 'noClip', at(1))];
  d.asks = [newAsk({ seq: 1, project: 'video', result: ask(d, p, { q: 'Which pauses must stay?' }), by: 'arisa', at: at(2) })];
  d.wfRuns = [{ id: 'wr-1', project: 'video', by: 'arisa', startedAt: at(3), state: 'done', durationMs: 900, frames: [] }];
  const rows = A.runRows(d, p, { clients, now: T0 + 600_000 });
  assert.equal(new Set(rows.map((r) => r.id)).size, rows.length);
  assert.deepEqual(A.countsOf(rows), { all: rows.length, agent: d.agentRuns.filter((r) => r.project === 'video').length, brain: 1, knowledge: 0, mcp: 1, sample: 1 });
  const t = rows.find((r) => r.id === 'TEST-001');
  assert.deepEqual([t.executor, t.draft, t.case, t.execution, t.verdict, t.open, t.agentVersion, t.harness], ['Claude Code', run.pin.revision, 'VC-01', 'incomplete', 'blocked', { page: 'testing', sub: 'run/TEST-001' }, null, null]);
  const g = rows.find((r) => r.kind === 'agent');
  assert.ok(g.agentVersion && g.by === 'arisa' && g.message.thread === g.open.thread && g.draft === null);
  assert.deepEqual(rows.filter((r) => r.open == null), []);
  assert.deepEqual(A.filterRuns(rows, { q: 'test-001' }).map((r) => r.id), ['TEST-001']);
  assert.deepEqual(A.filterRuns(rows, { kind: 'brain', execution: 'complete', verdict: 'open' }).map((r) => r.id), ['ASK-001']);
  assert.equal(A.elsewhere(d, d.projects.support).released, 60);
  assert.ok(!A.runRows(d, d.projects.support, { clients }).some((r) => r.id.startsWith('run-')));
  assert.ok(traceOf(d.testRuns[0], S.viewOf(d.testRuns[0], T0 + 600_000)).length);
});
test('one menu for every project, Overview first, and an honest landing of Build App', () => {
  const d = world();
  assert.deepEqual(W.MENU.flatMap((g) => g.items.map((i) => i.id)), ['overview', 'workflow', 'playground', 'brain', 'skills', 'testing', 'runs', 'releases', 'settings']);
  assert.deepEqual(W.MENU.flatMap((g) => g.items.filter((i) => i.soon).map((i) => i.id)), ['releases']);
  assert.equal(W.landing(d, d.projects.video).lacks[0].state, 'none');
  const p = W.chooseVersion(d.projects.support, 'v3'), l = W.landing(d, p);
  assert.deepEqual([l.chosen.id, l.lacks[0].id, l.versions.find((v) => v.live).id, d.projects.support.app], ['v3', 'screens', 'v4', undefined]);
  assert.equal(W.chooseVersion(d.projects.support, 'v9').error, 'aw.no.version');
});
