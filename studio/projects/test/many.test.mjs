// Several projects at once: only what is shown is chosen, each is pressed by itself and in order, and the end names what stayed and why.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { endWords, leadWords, onlyShown, oneByOne, typedFor } from '../many.js';

test('a project that is not shown any more is not chosen any more', () => { assert.deepEqual([...onlyShown(new Set(['a', 'b', 'c']), ['c', 'a', 'x'])].sort(), ['a', 'c']); });
test('the words to type name the real count', () => { assert.deepEqual([1, 2, 5].map(typedFor), ['delete 1 project', 'delete 2 projects', 'delete 5 projects']); });
test('one after another; one that is refused stays with its reason and stops none of the others', async () => {
  let now = 0; const seen = [], r = await oneByOne([{ name: 'A' }, { name: 'B' }, { name: 'C' }], async (x) => { assert.equal(++now, 1); await null; now -= 1; seen.push(x.name); return x.name === 'B' ? 'A run is going on.' : null; });
  assert.deepEqual(seen, ['A', 'B', 'C']); assert.deepEqual(r, { went: [{ name: 'A' }, { name: 'C' }], stayed: [{ name: 'B', why: 'A run is going on.' }] });
  assert.equal(endWords('many.archived', r), '2 projects archived: A, C. Not changed: B. A run is going on.');
  assert.equal(endWords('many.archived', { went: [], stayed: r.stayed }), 'Not changed: B. A run is going on.');
});
test('the line over the list counts one project as one', () => { assert.deepEqual([0, 1, 2].map((n) => leadWords(n, 'Workshop')), ['0 active projects in Workshop', '1 active project in Workshop', '2 active projects in Workshop']); });
test('the empty list of connections names the button that is there', async () => { const { ROWS } = await import('../../words.engineering.js'); for (const [i, press] of ['Press ', 'กด'].entries()) assert.ok(ROWS['mc.none'][i].includes(press + ROWS['mk.add'][i])); });
