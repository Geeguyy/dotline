import test from 'node:test';
import assert from 'node:assert/strict';
import { parse, restOf, testAt, withoutPanel, withPanel } from '../../router.js';
import { sub } from '../../testing/parts.js';
import { ROWS } from '../../words.engineering.js';

test('the version and its exact revision stand in the address: a case, a run, a step, a panel and the way back all keep them', () => {
  const p = { id: 'app' }, v = { n: 1, revision: 'c0ffee1234567890' }, at = parse(testAt('co', 'app', v, 'cases/C-2'));
  assert.deepEqual(at.ver, { n: 1, rev: 'c0ffee12' }); assert.equal(restOf(at), 'cases/C-2');
  for (const path of ['', 'cases/C-1', 'run/T-1/step/2.s1', 'step/s1', 'evaluation/T-1', 'compare/T-1/T-2']) { const r = parse(sub(at, p, path)); assert.deepEqual([r.ver, restOf(r)], [at.ver, path], path); }
  const panel = parse(withPanel(at, { kind: 'agent' })); assert.deepEqual([panel.ver, panel.panel.kind], [at.ver, 'agent']); assert.deepEqual(parse(withoutPanel(panel)).ver, at.ver);
  const draft = parse(testAt('co', 'app', null, 'cases/C-2')); assert.equal(draft.ver, undefined); assert.equal(restOf(draft), 'cases/C-2'); assert.equal(parse(sub(draft, p, 'run/T-1')).ver, undefined);
});
test('every word of P1-B is in both languages', () => { const THAI = /[฀-๿]/; for (const [k, [en, th]] of Object.entries(ROWS)) { assert.ok(en && th, k); assert.doesNotMatch(en, THAI, k); } });
test('usage: what no call told is N/A and never 0; the recorded run says 16,620; a real run is said to be one', async () => {
  const { runUsage, tokensOf, coverOf } = await import('../usage.js'), { standOfMcp, mcpWords } = await import('../mcpMark.js'), { runRows } = await import('../../runs/adapter.js');
  assert.match(runUsage({ usage: { calls: 2, reported: 2, in: 13028, out: 3592, ms: 900 } }).tokens, /^16,620 \(13,028 in, 3,592 out\) · 2 of 2 calls reported$/); assert.equal(tokensOf({ calls: 2, reported: 0, in: null, out: null }), 'N/A'); assert.equal(coverOf({ calls: 3, reported: 2 }), '2 of 3 calls reported'); assert.equal(tokensOf({ calls: 0, reported: 0, in: null, out: null }), '0');
  const run = (id, evidence, model) => ({ id, project: 'p', live: true, thread: 't', state: 'done', startedAt: '2026-01-01', endedAt: null, events: [], simulated: evidence === 'simulated', source: { evidence, model } }), d = { live: true, threads: {}, tests: {}, projects: {}, agentRuns: [run('a', 'live', 'm'), run('b', 'recorded', null), run('c', 'simulated', 'm')] };
  assert.deepEqual(runRows(d, { id: 'p', live: { tests: [], sessions: [] } }).map((r) => [r.id, r.mode]).sort(), [['a', 'live'], ['b', 'outside'], ['c', 'simulated']]);
  const c = (...states) => ({ connections: states.map((state) => ({ state })) }); // the word in the head: only a call that was answered with a key that is good makes "connected"
  assert.deepEqual([c('connected', 'connected', 'waiting'), c('waiting', 'revoked'), c(), c('expired', 'revoked'), c('revoked'), { ...c('connected'), running: 1 }].map((x) => mcpWords(standOfMcp(x))), ['2 connected', 'not used yet', 'none', 'expired', 'revoked', '1 running']); assert.equal(mcpWords(standOfMcp(null, true)), 'unknown');
});
