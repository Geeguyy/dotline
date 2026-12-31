// Projects and Overview after P1-B: the next action is one a person can do, a client that is not connected stops nothing, and every new word stands in both languages.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { missingOf } from '../../../server/studio/missing.ts';
import { assess } from '../../model.js';
import { nextUrl } from '../../router.js';
import { ROWS } from '../../words.pages.js';
import { shape } from '../shape.js';
import '../words.js';
globalThis.window ??= { addEventListener() {}, matchMedia: () => ({ matches: false, addEventListener() {} }), innerWidth: 1440 }; globalThis.document ??= { addEventListener() {}, documentElement: { dataset: {} } }; globalThis.location ??= { hash: '' }; globalThis.localStorage ??= { getItem: () => null, setItem() {} };
const { urgency } = await import('../../projects/list.js');

const row = (kind, step, more = {}) => missingOf({ id: [kind, step].filter(Boolean).join(':'), kind, step, check: null, text: `${kind} words`, group: 'agent', blocks: true, open: { page: 'canvas', step }, ...more }, false);
const CLIENT = row('client', null, { group: 'connect', blocks: false }), CASE = { id: 'C-1', name: 'One', input: {}, expect: 'ok' };
const see = (lacks, more = {}) => { const d = shape({ me: { id: 1, name: 'Test Person' }, company: { id: 'co', name: 'Co' }, pretend: false, projects: [{ id: 'p1', name: 'P', about: '', goal: 'A goal', kind: 'workflow', role: 'owner', owner: 1, ownerName: 'Test Person', createdAt: '2026-01-01T00:00:00.000Z', version: null, hasDraft: true, draft: { steps: [{ id: 'a', name: 'A', does: 'Does.', who: 'ai', kind: 'ai', where: 'client' }], fields: [], cases: [CASE] }, canvas: null, tools: [], thread: [], lacks, ...more }] }, null), p = d.projects.p1, a = assess(d, p); return { d, p, a, n: a.next, u: urgency(d, p, a) }; };
const round = (more) => ({ id: 'T-1', at: new Date().toISOString(), state: 'done', verdict: 'pass', right: 1, of: 1, old: false, saved: null, version: 'draft', cases: [], ...more });

test('a draft whose test can run here says Test workflow, though no client is connected', () => {
  const x = see([CLIENT]); assert.equal(x.n.title, 'Test workflow'); assert.match(nextUrl('co', x.p, x.n.action), /\/testing\/cases$/); assert.ok(x.u > 3, 'a healthy draft needs no attention');
});
test('tested as it stands: review that result; changed since: test it', () => {
  const x = see([CLIENT], { tests: [round()] }); assert.equal(x.n.title, 'Review latest result'); assert.match(x.n.why, /^1 of 1 cases passed/); assert.match(nextUrl('co', x.p, x.n.action), /\/testing\/run\/T-1$/);
  assert.equal(see([CLIENT], { tests: [round({ old: true })] }).n.title, 'Test workflow');
});
test('a run that waits for a person needs attention; one that runs does not', () => {
  const x = see([CLIENT], { tests: [round({ state: 'waiting' })] }); assert.ok(x.u <= 3); assert.equal(x.n.action.id, 'T-1'); assert.ok(see([CLIENT], { tests: [round({ state: 'running' })] }).u > 3);
});
test('a tool nobody has does stop the run, and is named; with nothing to do there is a dash and no sentence', () => {
  const x = see([row('live', 'a', { id: 'w', code: 'tool-wanted', group: 'connect', blocks: false }), CLIENT]); assert.equal(x.n.stops, true); assert.match(x.n.why, /“A”.*not registered/); assert.ok(x.u > 3);
  const y = see([CLIENT], { draft: { steps: [{ id: 'a', name: 'A', does: 'Does.', who: 'ai', kind: 'ai' }], fields: [], cases: [] } }); assert.equal(y.n.idle, true);
});
test('each new word in English and in Thai, and no Thai in the English', () => { for (const [k, [en, th]] of Object.entries(ROWS)) { assert.ok(en && th, k); assert.doesNotMatch(en, /[\u0E00-\u0E7F]/, k); } });
