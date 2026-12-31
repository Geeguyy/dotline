// What the Architect says it cannot do and what has to be written down, on the pages: counted in the one list, never Ready while one stands, and each with the place that settles it.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { missingOf } from '../../../server/studio/missing.ts';
import { assess } from '../../model.js';
import { nextUrl } from '../../router.js';
import { numbersOf } from '../../overview/numbers.js';
import { shape } from '../shape.js';
import '../words.js';

const NOTE = missingOf({ id: 'toWrite:Prices', kind: 'toWrite', check: 'context', step: null, field: null, group: 'person', blocks: false, by: 'architect', name: 'Prices', wants: 'What a lesson costs.', text: 'The Architect says a note has to be written: “Prices”', open: { page: 'brain', note: 'Prices' } }, false);
const CANNOT = missingOf({ id: 'cannot:Posting it', kind: 'cannot', check: 'capabilities', step: null, field: null, group: 'connect', blocks: false, by: 'architect', what: 'Posting it', why: 'Nothing sends.', instead: 'Copy it.', text: 'The Architect says this part is not done: “Posting it”', open: { page: 'list' } }, false);
const CLIENT = missingOf({ id: 'client', kind: 'client', check: 'capabilities', step: null, field: null, group: 'connect', blocks: false, text: 'No AI client is connected.', open: { page: 'canvas' } }, false);
const see = (lacks, kind = 'workflow') => { const d = shape({ me: { id: 1, name: 'Test Person' }, company: { id: 'co', name: 'Co' }, pretend: false, projects: [{ id: 'p1', name: 'P', about: '', goal: 'A goal', kind, role: 'owner', owner: 1, ownerName: 'Test Person', createdAt: '2026-01-01T00:00:00.000Z', version: null, hasDraft: true, draft: { steps: [{ id: 'a', name: 'A', does: 'Does.', who: 'ai', kind: 'ai', where: 'client' }], fields: [], cases: [] }, canvas: null, tools: [], approvers: {}, print: '', seen: '', thread: [], gone: [], talk: '', asking: false, busy: false, lacks }] }); return { d, p: d.projects.p1 }; };
const word = (x, id) => assess(x.d, x.p).checks.find((c) => c.id === id);

test('a note to be written stops nothing, is still the next thing to do, and leads to Brain; the steps are not called Ready while it stands, and no step is blamed', () => {
  const x = see([NOTE, CLIENT]), a = assess(x.d, x.p); assert.deepEqual([a.fill, a.state, a.next.action.kind, a.next.action.row.id, a.next.action.label], [0, 'draft', 'fill', NOTE.id, 'Write the note']);
  assert.match(nextUrl('co', x.p, a.next.action), /\/p\/p1\/brain\/new\/Prices$/); assert.deepEqual([word(x, 'steps').status, word(x, 'steps').what], ['todo', NOTE.text]); assert.equal(numbersOf(x.d, x.p).find((n) => n.id === 'filled').value, '1 of 1');
  assert.equal(word(see([CLIENT]), 'steps').status, 'ok');
});
test('a part that is not done is not connected, with its own words, in a workflow and in an app', () => {
  for (const kind of ['workflow', 'app']) { const x = see([CANNOT, CLIENT], kind), a = assess(x.d, x.p); assert.deepEqual([a.fill, word(x, 'tools').status, word(x, 'tools').what, word(x, 'tools').word], [0, 'todo', CANNOT.text, 'Not connected'], kind); assert.equal(a.next.action.kind, 'none'); assert.equal(a.next.why, CANNOT.text); }
});
