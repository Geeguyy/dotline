// The order of the saves of a page, and what a form keeps while the thing it is about changes: node --test studio/live/test/saver.test.mjs
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { asSent, typed } from '../../ui/typed.js';
import { AWAY, saver } from '../saver.js';

const until = async (f) => { for (let i = 0; i < 200 && !f(); i += 1) await new Promise((r) => { setTimeout(r, 2); }); assert.ok(f()); };
test('quick presses go one after the other, and only the last answer makes them kept', async () => {
  const said = [], states = []; let out = 0, most = 0;
  const s = saver({ async post(p, it) { out += 1; most = Math.max(most, out); await new Promise((r) => { setTimeout(r, 3); }); out -= 1; said.push(it.n); return {}; }, tell: (p) => states.push(s.state(p)?.state ?? 'kept'), done: () => said.push('done') });
  for (let n = 1; n <= 5; n += 1) s.add('p', { n, sort: 'draft' }); assert.equal(s.state('p').state, 'saving'); assert.equal(s.state('other'), null); assert.ok(s.any());
  await until(() => said.includes('done')); assert.deepEqual(said, [1, 2, 3, 4, 5, 'done']); assert.equal(most, 1); assert.equal(states.indexOf('kept'), states.length - 1);
});
test('a refusal ends what came after it, and says which; the next save clears the red', async () => {
  let bad = true, lost = null; const s = saver({ post: async (p, it) => { if (bad && it.n === 2) throw Object.assign(new Error('changed elsewhere'), { status: 409 }); }, lost: (p, items, e) => { lost = [items.map((x) => x.n), e.message]; } });
  for (let n = 1; n <= 3; n += 1) s.add('p', { n, sort: 'draft' }); await until(() => lost); assert.deepEqual(lost, [[2, 3], 'changed elsewhere']); assert.deepEqual(s.state('p'), { state: 'bad', why: 'changed elsewhere', trying: false }); assert.equal(s.busy('p'), false);
  bad = false; s.add('p', { n: 4, sort: 'draft' }); await until(() => s.state('p') === null);
  bad = true; lost = null; s.add('p', { n: 2, sort: 'turn' }); await until(() => lost); assert.equal(s.state('p'), null, 'an Undo that was refused leaves nothing unsaved');
});
test('no answer is no refusal: the same press is sent again under its mark, and the page says so meanwhile', async () => {
  let tries = 0, told = 0; const marks = [], s = saver({ wait: 3, post: async (p, it) => { marks.push(it.mark); if ((tries += 1) < 3) throw Object.assign(new Error('x'), { away: true }); }, away: () => { told += 1; } });
  s.add('p', { mark: 'm1', sort: 'draft' }); await until(() => s.state('p')?.state === 'bad'); assert.equal(s.state('p').why, AWAY); assert.equal(s.busy('p'), true); await until(() => s.state('p') === null); assert.deepEqual([marks, told], [['m1', 'm1', 'm1'], 1]);
});
test('a form keeps what was typed and takes the rest from the newest', () => {
  const store = {}, f = typed(store, 'k', { name: 'A', purpose: 'P', contract: { rows: [1], capability: 'x' } }); f.name = 'Mine'; f.contract.capability = 'mine';
  const g = typed(store, 'k', { name: 'Theirs', purpose: 'New', contract: { rows: [1, 2], capability: 'theirs' } }); assert.equal(g, f); assert.deepEqual({ ...f }, { name: 'Mine', purpose: 'New', contract: { rows: [1, 2], capability: 'mine' } });
  delete store.k; assert.equal(typed(store, 'k', { name: 'Theirs' }).name, 'Theirs'); store.k = f; assert.equal(typed(store, 'k', { name: 'Third', purpose: 'Third', contract: { rows: [], capability: '' } }).name, 'Mine'); assert.equal(f.purpose, 'Third');
});
test('a refused form has what was typed, though the page was drawn with it as if it were kept', () => {
  const store = {}, f = typed(store, 'k', { name: 'Old', purpose: 'P' }); f.name = 'Typed'; const sent = asSent(f); typed(store, 'k', { name: 'Typed', purpose: 'P' });
  store.k = sent; assert.deepEqual({ ...typed(store, 'k', { name: 'Old', purpose: 'Theirs' }) }, { name: 'Typed', purpose: 'Theirs' });
});
