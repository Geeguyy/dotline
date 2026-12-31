// The external test without a browser: pins that hold content, every state, one Run ID through retry, expiry and renewal, evidence.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { seed } from '../../fixtures/index.js';
import * as P from '../pins.js';
import * as S from '../session.js';
import { SCENARIOS, clients } from '../fixtures.js';
import { configOf, addressOf, tokenText, envLine } from '../setup.js';
import { testActions as A, sessionOf, sessionsOf } from '../actions.js';
import { rowsOf } from '../results.js';
import { assess } from '../../model.js';
import { readContext } from '../../runs/manifest.js';

const T0 = Date.parse('2026-12-29T03:00:00.000Z');
const at = (s) => new Date(T0 + s * 1000).toISOString();
const pick = { caseId: 'VC-01', filesId: 'ep12-first' };
const start = (d = seed(T0), seq = 1) => S.newSession({ seq, pin: P.makePin(d, d.projects.video, pick, at(0)), client: 'claude-code', by: d.me, at: at(0) });
// the preview's client opens the pinned sources, as the page has it do
const play = (run, scenario, t, out) => S.play(run, scenario, t, out, readContext(seed(T0), run.pin));
const later = (run, s) => S.viewOf(run, T0 + s * 1000);
// JSON is what localStorage keeps: every row goes through it, as a reload does
const reload = (x) => JSON.parse(JSON.stringify(x));

test('a pin holds content: an edit afterwards changes neither pin nor evidence, a move is no change', () => {
  const d = seed(T0);
  const run = start(d);
  const before = JSON.stringify(run.pin);
  assert.deepEqual(P.drift(d, run.pin), { moved: false, count: 0, revision: run.pin.revision });
  const n = d.graphs['g-video'].nodes.find((x) => x.id === 'takes');
  n.x = 9; n.pos = { x: 1, y: 2 };
  assert.equal(P.drift(d, run.pin).moved, false);
  n.purpose = 'Something else'; n.checks.push('One more'); d.graphs['g-video'].nodes.find((x) => x.id === 'qa').name = 'Final check';
  assert.deepEqual([P.drift(d, run.pin).moved, P.drift(d, run.pin).count], [true, 2]);
  assert.equal(JSON.stringify(run.pin), before);
});

test('an invalid design cannot be pinned and says why; every other project can, from its own cases and files', () => {
  const d = seed(T0);
  const bad = seed(T0);
  const g = bad.graphs['g-video'];
  g.nodes = g.nodes.filter((n) => n.type !== 'output'); // a draft without an output is not valid, whatever the demo graphs hold
  g.edges = g.edges.filter((e) => e.to !== 'export');
  const no = P.canPin(bad, bad.projects.video, pick);
  assert.equal(no.ok, false);
  assert.ok(no.why.some((x) => x.key.startsWith('xt.no.design') && x.items.length));
  for (const q of Object.values(d.projects)) {
    if (!d.graphs[q.graph].nodes.length) continue;
    q.roles[d.me] = 'editor'; q.archived = false;
    const c = P.casesOf(d, q)[0], f = P.fileSetsOf(d, q)[0];
    const pin = P.makePin(d, q, { caseId: c?.id, filesId: f?.id }, at(0));
    assert.equal(pin.error, undefined, `${q.id}: ${JSON.stringify(pin.error)}`);
    assert.ok(pin.asks.length, q.id);
    assert.deepEqual(new Set(pin.asks.map((a) => a.id)).size, pin.asks.length);
  }
});

test('what the video draft asks for: clip, cut list, technical checks and a person, each by the right hand', () => {
  const asks = start().pin.asks;
  const of = (step) => asks.filter((a) => a.step === step).map((a) => `${a.kind}/${a.by}`);
  assert.deepEqual(of('render'), ['clip/client', 'cutlist/client', 'technical/client']);
  assert.deepEqual(of('qa'), ['check/touchstone', 'check/touchstone']);
  assert.deepEqual(of('approve'), ['review/person']);
  assert.deepEqual(of('export'), ['clip/client', 'cutlist/client']);
  assert.deepEqual(of('detect'), ['source/client', 'ranges/client'], 'its Skill must be opened, then the ranges');
  assert.deepEqual(asks.filter((a) => a.by === 'touchstone').map((a) => a.reads.join()), ['cutlist,technical', 'cutlist,technical'], 'a Touchstone check says what it reads, and that is not the clip');
});

test('all sent: waiting, connected, receiving, then a person’s review still lacks; only with it complete', () => {
  let run = play(start(), 'all', at(1));
  assert.equal(later(run, 1).state, 'waiting');
  assert.equal(later(run, 1.8).state, 'connected');
  assert.equal(later(run, 1.8).connection.client, 'Claude Code');
  assert.equal(later(run, 4.5).state, 'receiving');
  const v = later(run, 60);
  assert.equal(v.state, 'review');
  assert.deepEqual(v.lacks.map((x) => x.kind), ['review']);
  assert.equal(v.verdict.result, 'blocked');
  assert.equal(S.can(run, T0 + 60_000).cancel, true);
  const yes = S.review(run, { by: 'napat', decision: 'accepted' }, at(70));
  assert.deepEqual([later(yes, 71).state, later(yes, 71).verdict.result], ['complete', 'pass']);
  // a finished session does not run out by the clock
  assert.equal(later(yes, 9999).state, 'complete');
  assert.equal(later(run, 9999).state, 'review');
  run = S.review(run, { by: 'napat', decision: 'changes' }, at(70));
  assert.equal(later(run, 71).verdict.result, 'fail');
});

test('without the clip nothing is done: the clip lacks, checks of it are refused, no review, no pass', () => {
  const run = play(start(), 'noClip', at(1));
  const v = later(run, 60);
  assert.equal(v.state, 'incomplete');
  assert.ok(v.evidence.filter((e) => e.kind === 'clip').every((e) => e.status === 'missing'));
  assert.deepEqual(v.evidence.filter((e) => e.status === 'refused').map((e) => [e.step, e.why]), [['render', 'noClip'], ['qa', 'noGround'], ['qa', 'noGround']]);
  assert.equal(v.verdict.result, 'blocked');
  assert.ok(S.review(run, { by: 'napat', decision: 'accepted' }, at(60)).error);
  assert.equal(S.retry(run, at(60)).attempts.length, 2, 'the client may try again with the same token');
  assert.equal(S.can(run, T0 + 4000_000).retry, false);
});

test('failures say which, and one Run ID and pin go through retry, expiry, renewal and revoke, also through a reload', () => {
  let run = start();
  const pin = JSON.stringify(run.pin);
  const go = (sc, code, t) => { run = reload(play(run, sc, at(t))); assert.equal(later(run, t + 40).fail?.code, code, sc); assert.equal(later(run, t + 40).state, 'failed'); run = reload(S.retry(run, at(t + 41))); assert.equal(run.error, undefined); };
  go('wrongToken', 'token', 1); go('noTools', 'tools', 60); go('oldRevision', 'revision', 120); go('stops', 'silent', 180);
  run = reload(play(run, 'expires', at(240)));
  assert.equal(later(run, 280).state, 'expired');
  assert.ok(S.retry(run, at(281)).error, 'an expired token cannot be used again');
  run = reload(S.renew(run, at(282)));
  assert.deepEqual([later(run, 283).state, run.attempts.length, S.lastAttempt(run).token.n], ['waiting', 6, 2]);
  run = reload(play(run, 'all', at(300)));
  run = reload(S.end(run, 'revoked', at(303)));
  const cut = later(run, 303), long = later(run, 900);
  assert.deepEqual([cut.state, long.state], ['revoked', 'revoked']);
  assert.equal(long.received, cut.received, 'nothing comes in after revoke');
  assert.ok(play(run, 'all', at(310)).error);
  run = reload(S.renew(run, at(320)));
  assert.equal(later(run, 321).state, 'waiting');
  run = reload(S.end(run, 'cancelled', at(330)));
  assert.ok(S.renew(run, at(331)).error, 'a cancelled session is closed');
  assert.equal(run.id, 'TEST-001');
  assert.equal(JSON.stringify(run.pin), pin);
});

test('an unused token runs out by the clock; renewing one that nobody used is not a new attempt', () => {
  const run = start();
  assert.equal(later(run, S.TOKEN_MIN * 60 - 1).state, 'waiting');
  assert.equal(later(run, S.TOKEN_MIN * 60).state, 'expired');
  assert.equal(S.renew(run, at(5)).attempts.length, 1);
  assert.equal(S.renew(run, at(4000)).attempts.length, 2);
});

test('sessions do not mix: two revisions side by side, and another project never finds them', () => {
  const d = seed(T0);
  const ready = JSON.stringify(assess(d, d.projects.video));
  const a = A.xtCreate(d, { project: 'video', client: 'codex', ...pick }).id;
  d.graphs['g-video'].nodes.find((n) => n.id === 'takes').purpose = 'Changed';
  const b = A.xtCreate(d, { project: 'video', client: 'claude-code', ...pick }).id;
  assert.notEqual(a, b);
  A.xtPlay(d, { project: 'video', id: a, scenario: 'wrongToken' });
  const ra = sessionOf(d, 'video', a), rb = sessionOf(d, 'video', b);
  assert.notEqual(ra.pin.revision, rb.pin.revision);
  assert.equal(S.viewOf(rb, Date.now() + 5000).state, 'waiting');
  assert.equal(S.viewOf(ra, Date.now() + 5000).state, 'failed');
  assert.equal(sessionOf(d, 'invoice', a), null);
  assert.equal(sessionsOf(d, 'invoice').length + rowsOf(d, 'invoice').length, 0);
  assert.ok(A.xtRevoke(d, { project: 'invoice', id: a }).error);
  assert.ok(d.activity.at(-1).kind === 'test');
  // readiness, blockers and what comes next are as before
  assert.equal(JSON.stringify(assess(d, d.projects.video)), ready);
  assert.deepEqual(rowsOf(d, 'video').filter((r) => [a, b].includes(r.id)).map((r) => r.mode), ['manual-mcp', 'manual-mcp']);
});

test('nothing in the setup can work or looks like a secret, for both clients and every message', () => {
  const run = start();
  assert.match(addressOf(run), /^https:\/\/dotline\.invalid\//);
  assert.match(tokenText(S.lastAttempt(run).token), /^SAMPLE-NOT-A-TOKEN/);
  const cc = JSON.parse(configOf(run, 'claude-code')).mcpServers['dotline-test-sample'];
  assert.deepEqual([cc.type, cc.headers.Authorization], ['http', 'Bearer ${DOTLINE_TEST_TOKEN}']);
  assert.match(configOf(run, 'codex'), /\[mcp_servers\.dotline-test-sample\]\nurl = "https:.*"\nbearer_token_env_var = "DOTLINE_TEST_TOKEN"/);
  assert.match(envLine({ n: 1 }), /SAMPLE-NOT-A-TOKEN/);
  for (const c of Object.keys(clients)) for (const s of SCENARIOS) {
    const text = JSON.stringify(play({ ...run, client: c }, s, at(1)));
    assert.doesNotMatch(text, /\b(sk-|ghp_|xox|eyJ)|https?:\/\//, `${c} ${s}`);
  }
});
