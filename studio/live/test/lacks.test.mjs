// What the pages say of the server's list: one number everywhere, grey until a person asks, and then only what blocks.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { missingOf } from '../../../server/studio/missing.ts';
import { assess, validate } from '../../model.js';
import { checkWorkflow } from '../../workflow/validate.js';
import { editLoop, editStep } from '../../workflow/graph.js';
import { shape } from '../shape.js';
import '../words.js';

// the list page asks for a browser when it is read
globalThis.window ??= { addEventListener() {}, matchMedia: () => ({ matches: false, addEventListener() {} }), innerWidth: 1440 }; globalThis.document ??= { addEventListener() {}, documentElement: { dataset: {} } }; globalThis.location ??= { hash: '' }; globalThis.localStorage ??= { getItem: () => null, setItem() {} };
const { urgency } = await import('../../projects/list.js');

const row = (kind, step, more = {}) => missingOf({ id: [kind, step].filter(Boolean).join(':'), kind, step, check: kind === 'noPurpose' ? 'purpose' : null, text: `${kind} words`, group: 'agent', blocks: true, open: { page: 'canvas', step }, ...more }, false);
const LACKS = [row('goal', null, { blocks: false, open: { page: 'overview', field: 'goal' } }), row('noPurpose', 'a'), row('cases', null, { blocks: false, open: { page: 'cases' } }), row('client', null, { group: 'connect', blocks: false })];
const see = (lacks, more = {}) => { const d = shape({ me: { id: 1, name: 'Test Person' }, company: { id: 'co', name: 'Co' }, pretend: false, projects: [{ id: 'p1', name: 'P', about: '', goal: '', kind: 'workflow', role: 'owner', owner: 1, ownerName: 'Test Person', createdAt: '2026-01-01T00:00:00.000Z', version: null, hasDraft: true, draft: { steps: [{ id: 'a', name: 'A', who: 'ai', kind: 'ai', where: 'client' }], fields: [], cases: [] }, canvas: null, tools: [], thread: [], lacks, ...more }] }, null); return { d, p: d.projects.p1 }; };

test('every page reads the list and adds nothing of its own', () => {
  const { d, p } = see(LACKS), r = checkWorkflow(d, p); assert.deepEqual(validate(d, p).map((x) => x.id), LACKS.map((x) => x.id)); assert.equal(assess(d, p).fill, 1, 'only what stops the design is unfinished (docs/missing/CONTRACT.md)');
  assert.deepEqual([...r.design, ...r.ready].flatMap((c) => c.items).map((i) => i.id), ['noPurpose:a'], 'a check holds the rows the server gave it');
});
test('a plain draft is a draft: nothing blocks, nothing needs attention, no station is red', () => {
  const { d, p } = see(LACKS), a = assess(d, p); assert.deepEqual([a.state, a.blockers.length], ['draft', 0]); assert.ok(urgency(d, p, a) > 3); assert.ok(a.checks.every((c) => ['todo', 'ok'].includes(c.status)));
  assert.deepEqual([a.next.action.kind, a.next.action.row.id], ['fill', 'noPurpose:a'], 'what stops the design comes first'); assert.equal(a.total, 5, 'what is Coming Soon is not counted');
});
test('after Validate only what blocks is hot; a row that came later is not, and a filled one takes its colour with it', () => {
  const { d, p } = see(LACKS); d.validations = { p1: { ids: LACKS.map((x) => x.id) } }; const a = assess(d, p); assert.equal(a.state, 'blocked'); assert.ok(urgency(d, p, a) <= 3); assert.deepEqual(a.hot.map((x) => x.id), ['noPurpose:a']);
  d.validations = { p1: { ids: ['goal'] } }; assert.equal(assess(d, p).state, 'draft');
  const full = see([LACKS[3]]); full.d.validations = { p1: { ids: ['client'] } }; const b = assess(full.d, full.p); assert.deepEqual([b.state, b.fill, b.next.action.kind], ['draft', 0, 'none']);
});
test('what worked and is broken is hot without a press, and so is a proposal that waits for a decision', () => {
  const { d, p } = see([row('context', 'a', { group: 'person', broken: true })]); assert.equal(assess(d, p).state, 'blocked');
  const q = see(LACKS); q.p.live.state = 'proposal'; const a = assess(q.d, q.p); assert.equal(a.state, 'decide'); assert.ok(urgency(q.d, q.p, a) <= 3);
});
test('one field can be saved while another still lacks: a path without a rule, a rule in words, a For each without a limit; the preview stays as strict as it was', () => {
  const g = () => ({ nodes: [{ id: 'q', type: 'branch', name: 'Q', conditions: [{ label: 'a' }, { label: 'b', when: 'it is long' }, { label: 'c', when: 'default' }] }], edges: [], groups: [{ id: 'l', kind: 'loop', label: 'L', nodes: [], limit: { retries: 0 } }] });
  const now = [{ label: 'a', when: '' }, { label: 'b', when: 'it is long' }, { label: 'c', when: 'default' }], x = g(); assert.ok(!editStep(x, 'q', { purpose: 'Chooses.', conditions: now, unfinished: true }).error); assert.deepEqual([x.nodes[0].purpose, x.nodes[0].conditions[1].when], ['Chooses.', 'it is long']);
  assert.ok(editStep(g(), 'q', { conditions: now }).error); assert.ok(editStep(g(), 'q', { conditions: [{ label: 'a', field: 'n', op: 'gt', value: '' }, now[2]], unfinished: true }).error, 'half a rule is refused');
  const patch = { label: 'Each', limit: { maxItems: null, retries: 0 } }; assert.ok(editLoop(g(), 'l', patch).error); const y = g(); assert.ok(!editLoop(y, 'l', { ...patch, unfinished: true }).error); assert.deepEqual(y.groups[0].limit, { retries: 0 }); y.groups[0].limit = { maxItems: 3, retries: 0 }; assert.ok(editLoop(y, 'l', { ...patch, unfinished: true }).error, 'a limit that is there is not taken away');
});
