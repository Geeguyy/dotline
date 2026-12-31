// Build Workflow and Build App: the mode, the contract of a step, readiness, the pin, capability states, and the loop of the order from a
// Skill to a compared repair, with every outcome worked out from the pinned texts.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sampleSkill } from '../../fixtures/sampleSkill.js';
import { seed } from '../../fixtures/index.js';
import { appState } from '../../test-state/app.js';
import { modeId, MODES } from '../../mode.js';
import { checkWorkflow } from '../validate.js';
import { upgradeData } from '../actions.js';
import * as C from '../contract.js';
import { makePin } from '../../testing/pins.js';
import { rowsOf, sidesOf, compareSides } from '../../testing/results.js';
import { capabilitiesOf } from '../../testing/capabilities.js';
import { stepsOf } from '../../start/draft.js';

const mem = new Map();
globalThis.localStorage = { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, String(v)), removeItem: (k) => mem.delete(k) };
let n = 0;
const fresh = async () => import(`../../store.js?mode=${n++}`);
const LATER = Date.now() + 3_600_000;
const OTHER = '---\nname: Weekly sales note\n---\n# Weekly sales note\n\n## Rules\n- Never name a customer.\n- Only use numbers from the table `sales.csv`.\n\n## Steps\n1. Read the table sales.csv.\n2. Find the three largest changes and name no customer.\n3. Write the note.\n';
const make = (S, id, over = {}) => S.dispatch('createProject', { id, company: 'baan', name: id, goal: 'A goal that is long enough', via: 'skill', prompt: '', skill: { name: 'SKILL.md', text: sampleSkill }, owner: 'arisa', reviewer: 'napat', missing: [], answer: 'ok', ...over });

test('every demo project says what it builds, and only one whose steps call registered tools is an app', () => {
  const d = seed();
  for (const p of Object.values(d.projects)) { assert.ok(MODES[p.mode], p.id); assert.equal(p.mode === 'app', d.graphs[p.graph].nodes.some((x) => x.tool), p.id); }
  assert.equal(modeId({}), 'workflow');
  assert.ok(!JSON.stringify(d.graphs['g-video']).includes('psc'));
});

test('demo drafts of Build Workflow: valid design, every client step has evidence, nothing asks for a registered tool', () => {
  const d = seed();
  for (const p of Object.values(d.projects).filter((x) => x.mode === 'workflow')) {
    const r = checkWorkflow(d, p);
    assert.ok(r.designOk, `${p.id}: ${r.design.flatMap((c) => c.items).map((i) => i.text).join(' ')}`);
    assert.ok(![...r.design, ...r.ready].some((c) => ['tools', 'toolspec'].includes(c.id)), p.id);
  }
  const v = checkWorkflow(d, d.projects.video);
  assert.ok(v.readyOk, 'the source video lacks, but test files stand for it');
  assert.ok(v.notes.some((i) => i.kind === 'file'), 'and that is said');
  d.testRuns = [];
  assert.ok(checkWorkflow(d, d.projects.video).notes.filter((i) => i.kind === 'capability').length >= 4, 'with no test yet, no capability is known');
  const app = appState(); upgradeData(app);
  assert.ok(!app.graphs['g-video'].nodes.some((x) => x.evidence), 'an app draft gets no contract');
  assert.ok(checkWorkflow(app, app.projects.video).ready.some((c) => c.id === 'tools' && !c.ok));
});

test('the contract: no evidence and an uncovered critical rule are design problems; a changed check gets its next version', () => {
  const d = seed(), p = d.projects.video, g = d.graphs['g-video'];
  const at = (id) => g.nodes.find((x) => x.id === id);
  const before = C.stepRevision(at('protect'));
  const rows = C.checksOf(at('protect')).map((c) => ({ ...c }));
  rows[0].text = 'No cut touches a span, at all'; rows.push({ text: 'Spans are in order', critical: false });
  const next = C.mergeChecks(at('protect'), rows);
  assert.deepEqual(next.map((c) => `${c.id}@${c.v}`), ['protect.c1@2', 'protect.c2@1', 'protect.c3@1']);
  at('protect').checks = [next[1]];
  assert.notEqual(C.stepRevision(at('protect')), before);
  at('detect').evidence = [];
  const bad = checkWorkflow(d, p).design.flatMap((c) => c.items).map((i) => i.kind);
  assert.deepEqual(bad.sort(), ['noEvidence', 'noRuleCheck']);
});

test('the pin holds the contract: mode, step revisions, capabilities, the evidence asked for, checks with their version', () => {
  const d = seed(), p = d.projects.video;
  const pin = makePin(d, p, { caseId: 'VC-01', filesId: 'ep12-first' }, new Date().toISOString());
  assert.equal(pin.mode, 'workflow');
  assert.equal(Object.keys(pin.steps).length, pin.graph.nodes.length);
  assert.ok(pin.capabilities.some((c) => c.step === 'render' && c.onMissing === 'stop'));
  const want = d.graphs['g-video'].nodes.flatMap((x) => (x.type === 'check' ? C.checksOf(x).map((c) => c.id) : C.evidenceOf(x).map((e) => `${x.id}.${e.id}`)));
  assert.deepEqual(new Set(pin.asks.filter((a) => a.kind !== 'source').map((a) => a.id)), new Set(want), 'one list, not two');
});

test('a plain Skill gives its own steps, rules, files and cases, and nothing of another project', async () => {
  mem.clear(); const S = await fresh();
  assert.deepEqual(stepsOf(OTHER).length, 3);
  make(S, 'sales', { skill: { name: 'SKILL.md', text: OTHER } });
  const d = S.data(), p = d.projects.sales, g = d.graphs[p.graph];
  assert.ok(checkWorkflow(d, p).designOk, checkWorkflow(d, p).design.flatMap((c) => c.items).map((i) => i.text).join(' '));
  assert.deepEqual(C.coverageOf(d, p).map((r) => !!r.check), [true, true]);
  assert.ok(d.caseProposals.filter((x) => x.project === 'sales').every((x) => x.expected === ''));
  assert.ok(!/kettle|video|sofa|Lamai/i.test(JSON.stringify([g, p.testFiles, d.caseProposals.filter((x) => x.project === 'sales')])));
  // Build App gets no draft from the Skill
  make(S, 'shop', { mode: 'app', skill: { name: 'SKILL.md', text: OTHER } });
  assert.deepEqual([S.data().projects.shop.mode, S.data().graphs[S.data().projects.shop.graph].nodes.length], ['app', 0]);
  const S2 = await fresh();
  assert.deepEqual([S2.data().projects.sales.mode, S2.data().projects.shop.mode], ['workflow', 'app']);
});

test('the loop: blocked without the clip, failed on the price, mended with a regression that Compare shows first, then mended for good', async () => {
  mem.clear(); const S = await fresh();
  const P = 'kettle'; make(S, P);
  const p = () => S.data().projects[P], g = () => S.data().graphs[p().graph], row = (id) => rowsOf(S.data(), P, LATER).find((r) => r.id === id);
  const ck = checkWorkflow(S.data(), p());
  // the sample Skill enters as a draft: the design is valid, and one approval stands between it and a test
  assert.ok(ck.designOk && !ck.readyOk);
  assert.deepEqual([...new Set(ck.ready.flatMap((c) => c.items).filter((i) => !i.soft).map((i) => `${i.kind}/${i.pin?.mend}`))], ['context/approve']);
  const sk = ck.ready.flatMap((c) => c.items).find((i) => i.pin).pin.ref;
  assert.equal(S.dispatch('brApprove', { project: P, kind: sk.kind, id: sk.id }).error, undefined);
  assert.ok(checkWorkflow(S.data(), p()).readyOk);
  const open = C.coverageOf(S.data(), p()).filter((r) => !r.check);
  assert.ok(open.every((r) => !r.critical));
  for (const x of S.data().caseProposals.filter((q) => q.project === P)) assert.ok(S.dispatch('caseSave', { project: P, value: x, proposal: x.id }).id);
  const ids = S.data().tests[`t-${P}`].versions.at(-1).cases.map((c) => c.id);
  assert.equal(ids.length, 3);
  const files = { [ids[0]]: 'kettle-takes', [ids[1]]: 'kettle-price', [ids[2]]: 'kettle-quiet' };
  const go = (c, scenario = 'all') => { const out = S.dispatch('xtCreate', { project: P, caseId: c, filesId: files[c], client: 'claude-code' }); assert.equal(out.error, undefined); S.dispatch('xtPlay', { project: P, id: out.id, scenario }); return out.id; };
  // play works from the clock: age every attempt, so that the review may be written
  const age = (id) => S.writeSilent((d) => { const r = d.testRuns.find((x) => x.id === id); const back = (o) => { for (const [k, v] of Object.entries(o)) { if (typeof v === 'string' && /^\d{4}-.*Z$/.test(v) && k !== 'expiresAt') o[k] = new Date(Date.parse(v) - 120_000).toISOString(); else if (v && typeof v === 'object') back(v); } }; back(r.attempts); });
  const yes = (id) => { age(id); const out = S.dispatch('xtReview', { project: P, id, by: 'napat', decision: 'accepted' }); assert.equal(out.error, undefined, out.error); };
  const verdict = (id) => { const v = row(id).verdict; return [v.result, v.why, v.step].filter(Boolean).join('/'); };

  const one = go(ids[0], 'noClip'); age(one);
  assert.equal(verdict(one), 'blocked/noClip/render');
  S.dispatch('xtRetry', { project: P, id: one }); S.dispatch('xtPlay', { project: P, id: one, scenario: 'all' }); yes(one);
  assert.deepEqual([verdict(one), row(one).view.attempt], ['pass/accepted', 2], 'the same Run ID goes on');
  const two = go(ids[1]); age(two);
  assert.equal(verdict(two), 'fail/check/protect');
  assert.equal(row(two).view.checks.find((c) => c.kind === 'judge').result, 'pass', 'the client and the judge are content');
  const three = go(ids[2]); yes(three);
  assert.equal(verdict(three), 'pass/accepted');
  assert.ok(capabilitiesOf(S.data(), p()).some((c) => c.state !== 'unchecked'));

  const set = (constraints) => assert.equal(S.dispatch('wfEdit', { project: P, id: 'protect', patch: { constraints } }).error, undefined);
  const round = () => ids.map((c) => { const id = go(c); age(id); if (row(id).verdict.result !== 'fail') yes(id); return verdict(id); });
  set('Protect every pause.');
  assert.deepEqual(round(), ['pass/accepted', 'pass/accepted', 'fail/check/protect']);
  let sides = sidesOf(S.data(), p());
  assert.deepEqual(compareSides(sides.at(-2), sides.at(-1)).rows.map((r) => r.change), ['worse', 'better', 'same']);
  set('Protect the pause before a price.');
  assert.deepEqual(round(), ['pass/accepted', 'pass/accepted', 'pass/accepted']);
  sides = sidesOf(S.data(), p());
  assert.equal(compareSides(sides.at(-2), sides.at(-1)).count.worse, 0);
  assert.equal(compareSides(sides.at(0), sides.at(-1)).count.better, 1);
  assert.equal(verdict(two), 'fail/check/protect', 'the first run never changes');
  assert.ok(g().nodes.some((x) => x.id === 'protect'));
});

test('a client that says it cannot: the step is blocked by its own rule, and a sample says nothing about capabilities', async () => {
  mem.clear(); const S = await fresh();
  const cap = () => capabilitiesOf(S.data(), S.data().projects.video).find((c) => c.step === 'render');
  const was = cap().state;
  S.dispatch('stRun', { project: 'video', caseIds: ['VC-01'], standIn: true });
  assert.equal(cap().state, was);
  const id = S.dispatch('xtCreate', { project: 'video', caseId: 'VC-01', filesId: 'ep12-first', client: 'codex' }).id;
  S.dispatch('xtPlay', { project: 'video', id, scenario: 'noCapability' });
  const r = rowsOf(S.data(), 'video', LATER).find((x) => x.id === id);
  assert.deepEqual([r.verdict.result, r.verdict.why, r.verdict.step, r.verdict.rule], ['blocked', 'capability', 'render', 'stop']);
});
