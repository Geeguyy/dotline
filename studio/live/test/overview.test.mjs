// What the Overview says in its four numbers, its map and its chart: from the rows, and “—” with why where there is none.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { missingOf } from '../../../server/studio/missing.ts';
import { assess, graphOf } from '../../model.js';
import { contextRows, dotsOf, mapRows, numbersOf } from '../../overview/numbers.js';
import { shape } from '../shape.js';
import '../words.js';

const row = (kind, step, more = {}) => missingOf({ id: [kind, step].filter(Boolean).join(':'), kind, step, check: null, text: `${kind} words`, group: 'agent', blocks: true, open: { page: 'canvas', step }, ...more }, false);
const NONE = { real: { calls: 0, tokens: 0 }, simulated: { calls: 0, tokens: 0 } }, ai = (id) => ({ id, name: id.toUpperCase(), does: 'Does.', who: 'ai', kind: 'ai', where: 'client' });
const see = (steps, lacks, more = {}) => { const d = shape({ me: { id: 1, name: 'Test Person' }, company: { id: 'co', name: 'Co' }, pretend: false, projects: [{ id: 'p1', name: 'P', about: '', goal: '', kind: 'workflow', role: 'owner', owner: 1, ownerName: 'Test Person', createdAt: '2026-01-01T00:00:00.000Z', version: null, hasDraft: true, draft: { steps, fields: [], cases: [] }, canvas: null, tools: [], thread: [], lacks, ran: { rows: [], of: 0 }, use: NONE, ...more }] }, null); return { d, p: d.projects.p1 }; };
const num = (x, id) => numbersOf(x.d, x.p).find((n) => n.id === id);

test('blank: four numbers all the same, each unknown one is a dash with why', () => {
  const x = see([], [row('empty', null)]); assert.deepEqual(numbersOf(x.d, x.p).map((n) => [n.id, n.value]), [['filled', '—'], ['cases', '0'], ['passed', '—'], ['use', '0']]);
  for (const n of numbersOf(x.d, x.p)) assert.ok(n.sub, n.id); assert.deepEqual([mapRows(x.d, x.p), dotsOf(x.d, x.p).dots], [[], []]);
});
test('steps filled are the steps with no row to fill; what is not connected does not count against one', () => {
  const x = see([ai('a'), ai('b'), ai('c')], [row('noPurpose', 'a'), row('noEvidence', 'a'), row('client', 'b', { group: 'connect', blocks: false }), row('noOutput', null)]);
  assert.equal(num(x, 'filled').value, '2 of 3'); const m = mapRows(x.d, x.p); assert.deepEqual(m.map((r) => [r.id, r.filled]), [['a', false], ['b', true], ['c', true]]); assert.match(m[0].lacks, /Not described.* · /i); assert.equal(m[1].lacks, null); assert.equal(m[0].hot, false);
  x.d.validations = { p1: { ids: ['noPurpose:a'] } }; assert.equal(mapRows(x.d, x.p)[0].hot, true);
});
test('the last round is the newest test, not the newest run; AI use names tokens, and Simulated apart', () => {
  const x = see([ai('a')], [], { ran: { of: 3, rows: [{ id: 'E-1', kind: 'test', at: '2026-12-29T10:00:00.000Z', ms: 10, ok: true, passed: 3, of: 3, version: 'draft', by: 'code' }, { id: 'E-2', kind: 'test', at: '2026-12-29T11:00:00.000Z', ms: 20, ok: false, passed: 2, of: 3, version: 'draft', by: 'code' }, { id: 'R-1', kind: 'run', at: '2026-12-29T12:00:00.000Z', ms: 30, ok: true, passed: null, of: null, version: 'v1', by: 'ai' }] }, use: { real: { calls: 2, tokens: 1234 }, simulated: { calls: 1, tokens: null } } });
  assert.equal(num(x, 'passed').value, '2 of 3'); assert.equal(num(x, 'use').value, '2'); assert.match(num(x, 'use').sub, /1,234 tokens/); assert.match(num(x, 'use').apart, /Simulated.*1.*not known/i); assert.deepEqual(dotsOf(x.d, x.p).dots.map((r) => [r.id, r.ms, r.ok]), [['E-1', 10, true], ['E-2', 20, false], ['R-1', 30, true]]);
});
test('readiness counts five stages; the two that are Coming Soon are named apart; a blank project has two ways on', () => {
  const x = see([], [row('goal', null, { blocks: false }), row('empty', null)]), a = assess(x.d, x.p); assert.deepEqual([a.checks.filter((c) => !c.soon).length, a.total, a.checks.filter((c) => c.soon).map((c) => c.id)], [5, 5, ['approval', 'release']]);
  assert.equal(a.next.action.kind, 'begin'); assert.equal('missingEvidence' in a, false);
});
test('pinned context has its place in every workflow: nothing held, not read yet, and what the steps hold; an app has none', () => {
  const x = see([], [row('empty', null)]), at = (d, p, g = graphOf(d, p)) => contextRows(d, p, g); x.p.live.knows = true; assert.deepEqual(at(x.d, x.p), { rows: [], why: 'none' });
  const held = { nodes: [{ id: 'a', name: 'A', skill: { kind: 'skill', id: 'style', version: '1' } }, { id: 'b', name: 'B', skill: { kind: 'skill', id: 'style', version: '1' } }], edges: [] };
  const [one, ...more] = at(x.d, x.p, held).rows; assert.deepEqual([one.ref.id, one.steps.map((s) => s.stepName), more.length], ['style', ['A', 'B'], 0]);
  x.p.live.knows = false; assert.deepEqual(at(x.d, x.p, held), { rows: [], why: 'unread' }, 'what is not read is never called missing'); x.p.mode = 'app'; assert.equal(at(x.d, x.p, held), null);
});
