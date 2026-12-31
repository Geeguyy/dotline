// P0 of 30 Dec 2026: a page that throws never leaves an empty window; design and running are told apart; a case is said in plain words, and passed or failed only from what a run showed.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { missingOf } from '../../../server/studio/missing.ts';
import fs from 'node:fs';
import { has } from '../../words.js';
import { drawParts } from '../../safe.js';
import { standOf, fixWords } from '../../workflow/stand.js';
import { actualOf, countsOf, expectedOf, headOf } from '../caseWords.js';
import { answersRead, purposeOf, toDraft, toGraph } from '../map.js';
import { mergeChecks } from '../../workflow/contract.js';
import { backOf } from '../back.js';

test('one part that throws is replaced by what says so, and every other part is still drawn', () => {
  const drawn = [], said = [];
  drawParts([['top', () => drawn.push('top')], ['main', () => { throw new Error('boom'); }, (e) => said.push(e.message)], ['drawer', () => drawn.push('drawer')]], () => {});
  assert.deepEqual([drawn, said], [['top', 'drawer'], ['boom']]);
  assert.doesNotThrow(() => drawParts([['main', () => { throw new Error('a'); }, () => { throw new Error('b'); }], ['drawer', () => drawn.push('again')]], () => {})); assert.equal(drawn.at(-1), 'again');
});

const row = (kind, step, more = {}) => missingOf({ id: `${kind}:${step ?? ''}`, kind, step, node: step, text: `${kind} words`, group: 'agent', blocks: true, open: { page: 'canvas', step }, ...more }, false);
const G0 = { nodes: [{ id: 's2', name: 'Verify exact fee', type: 'capability', raw: { tool: 'wanted:exact', wanted: { name: 'Exact text' } } }, { id: 's1', name: 'Write', type: 'agent' }], groups: [] };
test('the design may hold while the draft cannot run: the step, the reason and the way out are said once', () => {
  const x = standOf([row('live', 's2', { code: 'tool-wanted', group: 'connect', blocks: false }), row('client', null, { group: 'connect', blocks: false })], G0);
  assert.deepEqual([x.design.length, x.cannot.length, x.run.filter((i) => i.halts).length], [0, 0, 1], 'no client is no reason: the server runs the steps itself');
  const t = x.run[0]; assert.deepEqual([t.step, t.way], ['s2', 'open']); assert.notEqual(t.fix, 'agent', 'the owner, 30 Dec: a tool that is not connected never leads to the agent'); assert.match(t.why, /“Exact text”.*not registered here/);
  assert.match(fixWords(t), /^“Verify exact fee” cannot run: .*Use the checks this app has\. Keep every rule as strict as it is\.$/);
});
test('words that wait for a person are for the person to approve, and stop the design; a step without a purpose is the design; a missing test case is neither', () => {
  const x = standOf([row('ref', 's1', { group: 'person', words: { kind: 'skill', id: 'k' } }), row('noPurpose', 's1'), row('cases', null, { blocks: false })], G0);
  assert.deepEqual([x.design.map((i) => i.row.kind), x.design[0].fix, x.cannot.length, x.later.map((i) => i.row.kind)], [['ref', 'noPurpose'], 'approve', 0, ['cases']]);
});
test('a condition or a loop is a reason too, for the server does not run them', () => {
  assert.equal(standOf([], { nodes: [{ id: 'q', name: 'Long?', type: 'branch' }], groups: [{ id: 'l', kind: 'loop', label: 'Each', nodes: [] }] }).cannot.length, 2);
});

const round = (more, cases) => ({ id: 'T-1', state: 'done', old: false, simulated: 0, at: 'x', ...more, cases: cases.map((c, i) => ({ n: i + 1, state: 'done', ok: null, ms: 0, ...c })) });
test('a case is not run yet until a run shows something; the newest run speaks, and an older draft is said', () => {
  assert.equal(actualOf([], 'C-1').state, 'none');
  assert.equal(actualOf([round({}, [{ id: 'C-1', ok: true, got: 'pass' }])], 'C-1').state, 'pass');
  assert.equal(actualOf([round({ simulated: 1 }, [{ id: 'C-1', ok: true, got: 'pass' }])], 'C-1').state, 'sham', 'a pretend program is no pass');
  assert.equal(actualOf([round({}, [{ id: 'C-1', ok: false, got: 'reject' }])], 'C-1').state, 'fail');
  assert.equal(actualOf([round({}, [{ id: 'C-1', ok: false, got: 'error' }])], 'C-1').state, 'blocked');
  assert.equal(actualOf([round({ state: 'waiting' }, [{ id: 'C-1', state: 'waiting' }])], 'C-1').state, 'waiting');
  assert.equal(actualOf([round({ state: 'running' }, [{ id: 'C-1', state: 'running' }])], 'C-1').state, 'running');
  assert.equal(actualOf([round({ state: 'held' }, [{ id: 'C-1', state: 'running' }])], 'C-1').state, 'blocked');
  assert.deepEqual([actualOf([round({ old: true }, [{ id: 'C-1', ok: true, got: 'pass' }])], 'C-1')].map((x) => [x.state, x.old]), [['pass', true]]);
  assert.equal(actualOf([round({ id: 'T-2', state: 'stopped' }, [{ id: 'C-1', state: 'queued' }]), round({}, [{ id: 'C-1', ok: true, got: 'pass' }])], 'C-1').run, 'T-1', 'a round that never came to it says nothing of it');
});
test('a round is counted as passed, failed and blocked, and never more than it has', () => {
  assert.deepEqual(countsOf(round({}, [{ ok: true, got: 'pass' }, { ok: false, got: 'reject' }, { ok: false, got: 'error' }])), { passed: 1, failed: 1, blocked: 1, left: 0 });
  assert.deepEqual(countsOf(round({ state: 'running' }, [{ ok: true, got: 'pass' }, { state: 'running' }])), { passed: 1, failed: 0, blocked: 0, left: 1 });
});
test('a case that should be refused or ask back says so in plain words; the name is short', () => {
  assert.match(expectedOf({ want: 'ask', must: [], not: [] }), /asks for what is missing/i); assert.match(expectedOf({ want: 'reject', must: [], not: [] }), /refuse/i);
  assert.match(expectedOf({ expect: '3,500', must: ['Monday'], not: ['free'] }), /“3,500”.*“Monday”.*not.*“free”/);
  assert.match(expectedOf({ want: 'reject', edge: { step: 's2', n: 501 }, must: [], not: [] }), /refuses.*501/);
  assert.deepEqual(headOf({ name: 'Missing approved fee; ask for the fee rather than copying the draft', want: 'ask' }), { title: 'Missing approved fee', why: 'Ask for the fee rather than copying the draft' });
  assert.match(headOf({ name: 'Complete brief', want: 'pass', must: ['3,500'], not: ['x'] }).why, /right result/, 'a normal case is not said to be about forbidden words only');
  assert.match(expectedOf({ name: 'x', want: 'pass', not: ['output:Revised announcement:1,500'] }), /does not have “1,500” in Revised announcement/);
  assert.ok(headOf({ name: 'Fee missing', want: 'ask' }).why.length > 10, 'a case without a scenario still says why it matters');
});

const back = (draft, change) => { const was = toGraph(draft), now = structuredClone(was); change(now); const r = backOf({ draft, canvas: null }, was, now); return r.draft.steps; };
const DRAFT = { fields: [{ id: 'f4', name: 'Approved fee', kind: 'text' }], outputs: [], cases: [], steps: [{ id: 's1', name: 'Check', who: 'code', kind: 'check', does: '', from: 'answer', check: [{ rule: 'contains', words: ['field:f4'] }, { rule: 'length', max: 500 }] }] };
test('a rule that looks for what a field says names the field, never its id', () => {
  const n = toGraph(DRAFT).nodes.find((x) => x.id === 's1');
  assert.match(n.checks[0].text, /the exact text of “Approved fee”/); assert.match(n.purpose, /the exact text of “Approved fee”/); assert.doesNotMatch(JSON.stringify([n.checks, n.purpose, n.detail]), /field:/); assert.equal(n.checks[0].exact, true);
  assert.match(purposeOf(DRAFT.steps[0]), /exact text/, 'without the form it still shows no id'); assert.doesNotMatch(purposeOf(DRAFT.steps[0]), /field:/);
  assert.deepEqual(toDraft(toGraph(DRAFT)).steps, DRAFT.steps);
});
test('editing the step by hand keeps the rule, also when its words were typed over', () => {
  const n = toGraph(DRAFT).nodes.find((x) => x.id === 's1'), rows = structuredClone(n.checks); rows[0].text = 'Something else'; rows[0].critical = true; rows.push({ text: 'Reads well', critical: false });
  const [s] = back(DRAFT, (g) => Object.assign(g.nodes.find((x) => x.id === 's1'), { checks: mergeChecks(n, rows), name: 'Check it' }));
  assert.deepEqual(s.check, DRAFT.steps[0].check); assert.equal(s.name, 'Check it');
  const two = back(DRAFT, (g) => { const x = structuredClone(g.nodes.find((y) => y.id === 's1')); g.nodes.push({ ...x, id: 'n9', name: 'Check again' }); });
  assert.deepEqual(two.map((x) => x.check), [DRAFT.steps[0].check, DRAFT.steps[0].check], 'a copy of the step holds the same rule'); assert.equal(two[1].does, '');
});
test('in an app, where the checks are lines of a box, the rule on a field stays when another line is typed', () => {
  const [s] = back(DRAFT, (g) => { const n = g.nodes.find((x) => x.id === 's1'); n.checks = [...n.checks.filter((c) => c.exact), n.checks[1].text, 'Reads well']; });
  assert.deepEqual(s.check, DRAFT.steps[0].check);
});
test('every word these pages ask for is there', () => {
  const src = ['app.js', 'live/tests.js', 'live/caseWords.js', 'runs/page.js', 'testing/page.js', 'workflow/stand.js', 'workflow/fixBtn.js', 'workflow/panels.js', 'workflow/canvas.js', 'workflow/contractView.js', 'workflow/inspector.js', 'workflow/bindings.js'].map((f) => fs.readFileSync(new URL(`../../${f}`, import.meta.url), 'utf8')).join('\n');
  const keys = [...src.matchAll(/'((?:er|st|tc|runs\.live)\.[\w.]*\w)'/g)].map((m) => m[1]).concat(['none', 'queued', 'running', 'waiting', 'pass', 'sham', 'fail', 'blocked', 'stopped'].map((k) => `tc.s.${k}`), ['passed', 'failed', 'blocked', 'left'].map((k) => `tc.r.${k}`), ['agent', 'test', 'session'].map((k) => `runs.live.${k}`));
  assert.ok(keys.length > 60); assert.deepEqual(keys.filter((k) => !has(k)), []);
});
test('a source that is the answer of one step is drawn from that step and stays when the workflow is edited by hand', () => {
  const D = { fields: [{ id: 'f1', name: 'Brief', kind: 'long' }], cases: [], outputs: [{ id: 'o1', name: 'Text', from: 'answer:s1' }, { id: 'o2', name: 'Report', from: 'answer:s2' }],
    steps: [{ id: 's1', name: 'Write', who: 'ai', does: 'Write it' }, { id: 's2', name: 'Report', who: 'ai', does: 'Report it' }, { id: 's3', name: 'Hold', who: 'code', kind: 'tool', tool: 'text-rule', put: 'facts', with: { text: 'answer:s1' } }, { id: 's4', name: 'Check', who: 'code', kind: 'check', from: 'answer:s1', check: [{ rule: 'length', max: 5 }] }] };
  const all = (change) => { const was = toGraph(D), now = structuredClone(was); change(now); return backOf({ draft: D, canvas: null }, was, now, { inputs: () => [{ id: 'text', name: 'Text' }] }).draft; }, at = (g, id) => g.nodes.find((x) => x.id === id);
  const g = toGraph(D); assert.ok(g.edges.some((e) => e.from === 's1' && e.to === 'o1')); assert.deepEqual([answersRead(at(g, 's3').raw), answersRead(at(g, 'o2').raw)], [['s1'], ['s2']]);
  assert.deepEqual([toDraft(g).steps, toDraft(g).outputs], [D.steps, D.outputs]);
  const sources = (d) => [d.outputs[0].from, d.outputs[1].from, d.steps.find((s) => s.id === 's3').with.text, d.steps.find((s) => s.id === 's4').from], same = ['answer:s1', 'answer:s2', 'answer:s1', 'answer:s1'];
  assert.deepEqual(sources(all((x) => { at(x, 's1').name = 'Write anew'; at(x, 's3').purpose = 'Holds it'; at(x, 's4').name = 'Check it'; at(x, 'o1').name = 'Words'; })), same, 'names and purposes');
  assert.deepEqual(sources(all((x) => { x.nodes.push({ id: 'n9', type: 'human', name: 'Read', purpose: '', in: [{ name: 'input', type: 'any', required: true }], out: null }); x.edges.push({ id: 's2>n9', from: 's2', to: 'n9' }); })), same, 'a step put in elsewhere');
  const gone = all((x) => { x.nodes = x.nodes.filter((n) => n.id !== 's1'); x.edges = x.edges.filter((e) => e.from !== 's1' && e.to !== 's1'); }); assert.doesNotMatch(JSON.stringify(gone), /answer:s1/, 'the source goes with its step');
});
test('the step stands above its reason, so the reason does not begin with it again', () => {
  const x = standOf([row('ref', 's1', { text: '“Write” waits for your approval.', group: 'person', words: { kind: 'skill', id: 'k' } })], G0);
  assert.deepEqual([x.design[0].name, x.design[0].why], ['Write', 'Waits for your approval.']);
});
test('what a person fills or chooses is a field of the app; only a tool that is missing goes to the agent', () => {
  const x = standOf([row('noPurpose', 's1'), row('noApprover', 's1', { group: 'person' }), row('live', 's2', { code: 'unknown-tool' })], G0);
  assert.deepEqual([...x.design, ...x.cannot].map((i) => [i.row.kind, i.fix]), [['noPurpose', 'field'], ['noApprover', 'field'], ['live', 'agent']]);
});
