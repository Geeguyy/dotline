// The file of a test case: the form asks for it where the workflow does, and the case keeps it.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { formOf, saveCase, wrongIn } from '../cases.js';

const FILES = [{ id: 'photo', name: 'Photo', kind: 'file', accept: 'image', must: true }], ONE = { id: '0123456789abcdef.png', name: 'cup.png', bytes: 9 }, NOTE = [{ id: 'note', name: 'Note', kind: 'long' }];
test('a case of a workflow that needs a file is not saved without it, and keeps the one it was given', () => {
  const f = { ...formOf(null, [], FILES), name: 'A cup', expect: 'cup' }; assert.deepEqual([f.given, f.files], [{}, {}]);
  assert.deepEqual(Object.keys(wrongIn(f, null, FILES)), ['file-photo']); f.files.photo = ONE; assert.deepEqual(wrongIn(f, null, FILES), {});
  const { rows } = saveCase([], [], null, f, 'now', FILES); assert.deepEqual([rows[0].files, rows[0].input, rows[0].given], [{ photo: ONE }, { photo: 'cup.png' }, 'cup.png']);
  const again = formOf(rows[0], [], FILES); assert.deepEqual(again.files, { photo: ONE }); assert.equal(saveCase(rows, [], 'C-1', again, 'later', FILES).same, true);
});
test('a file beside words, one that may be left out, and one taken away', () => {
  const may = [{ ...FILES[0], must: false }], f = { ...formOf(null, NOTE, may), name: 'A', given: { note: 'blue' }, expect: 'x', files: { photo: ONE } }; assert.deepEqual(wrongIn(f, null, may), {});
  const { rows } = saveCase([], NOTE, null, f, 'now', may); assert.deepEqual([rows[0].given, rows[0].input], ['blue', { note: 'blue', photo: 'cup.png' }]);
  const gone = { ...formOf(rows[0], NOTE, may), files: {} }, [row] = saveCase(rows, NOTE, 'C-1', gone, 'later', may).rows; assert.deepEqual([row.files, row.input], [undefined, { note: 'blue' }]);
  const bare = { ...formOf(null, [], FILES), name: 'A', expect: 'x', empty: true }; assert.deepEqual(wrongIn(bare, null, FILES), {}, 'left empty on purpose');
});
test('a case about the length alone is saved without the file the workflow needs, and a new case is not', () => {
  const edge = { id: 'C-9', name: '281 characters', edge: { step: 's1', n: 281 }, want: 'reject', expect: '' }, long = { ...edge, want: 'pass', expect: 'x' };
  for (const c of [edge, long]) assert.deepEqual(wrongIn(formOf(c, [], FILES), c, FILES), {}); assert.deepEqual(Object.keys(wrongIn({ ...formOf(null, [], FILES), name: 'A', expect: 'x' }, null, FILES)), ['file-photo']);
});
