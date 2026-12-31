import test from 'node:test';
import assert from 'node:assert/strict';
import { drafts, keyOf } from '../drafts.js';

const KEY = keyOf('p', 'brain', 'n'), tick = (ms = 25) => new Promise((r) => { setTimeout(r, ms); });
/** a server as server/studio/words.ts is one, and a browser */
function world(rows = {}, kn = {}) {
  const s = { row: null, asked: [], lose: 0, no: 0, ...rows }, told = [];
  const send = async (project, b) => { s.asked.push(b); const stale = () => { throw Object.assign(new Error('stale'), { code: 'words_stale', rev: s.row?.rev ?? null }); }; if (b.what === 'discard') { if (s.row && s.row.rev !== b.base) stale(); s.row = null; return {}; }
    if (s.row?.rev !== b.mark) { if ((s.row?.rev ?? null) !== b.base) stale(); s.row = { kind: 'note', id: b.id, name: b.name, content: b.content, seen: b.seen, begun: b.begun, rev: b.mark, by: 1, at: 'now' }; } if (s.lose-- > 0) throw Object.assign(new Error('away'), { away: true }); return {}; };
  const local = { get: (k) => kn[k] ?? null, set: (k, x) => { if (x) kn[k] = JSON.parse(JSON.stringify(x)); else delete kn[k]; }, all: () => kn, fresh: () => {} };
  const w = drafts({ send, local, me: () => 1, mark: () => `m${s.no += 1}`, refused: (k, x, e) => told.push(e.code), wait: 5, again: 5 }); w.read('p', s.row ? [s.row] : [], w.marks()); return { s, w, kn, told };
}
const row = (content) => ({ project: 'p', kind: 'brain', id: 'n', name: 'N', content, base: null, seen: null, at: '2020-01-01T00:00:00Z', fresh: true });

test('typed words go to the server soon after the last key, and leave this browser once it has them', async () => {
  const { s, w, kn } = world(); w.write(KEY, row('a')); w.write(KEY, row('ab')); assert.equal(w.state(KEY).state, 'saving'); assert.equal(kn[KEY].content, 'ab'); await tick();
  assert.deepEqual([s.row.content, s.asked.length, Object.keys(kn), w.state(KEY), w.of('p')[KEY].content], ['ab', 1, [], null, 'ab']);
  w.write(KEY, row('abc')); await tick(); assert.equal(s.row.content, 'abc');
});
test('an answer that never came is no clash, not even when more was typed since', async () => {
  const { s, w, told } = world({ lose: 1 }); w.write(KEY, row('a')); await tick(8); w.write(KEY, row('ab')); await tick(40); assert.deepEqual([s.row.content, told, w.state(KEY)], ['ab', [], null]);
  // the page was closed before the answer; the next one goes on from what did arrive
  const b = world({ row: { ...s.row, rev: 'mx' } }, { [KEY]: { ...row('later'), rev: 'm0', mark: 'my', tried: ['mx'], who: 1 } }); b.w.resume(() => true); await tick(); assert.deepEqual([b.s.row.content, b.kn, b.told], ['later', {}, []]);
});
test('an older look is refused: the words stay here, what the server has stays there, and the person chooses', async () => {
  const { s, w, kn, told } = world({ row: { kind: 'note', id: 'n', name: 'N', content: 'theirs', seen: null, begun: null, rev: 'm-new', by: 2, at: 'now' } }, { [KEY]: { ...row('mine') } }); // words from before the server kept any
  w.resume(() => true); await tick(); assert.deepEqual([s.row.content, kn[KEY].content, told, w.state(KEY).clash, w.state(KEY).theirs.content, w.of('p')[KEY].content], ['theirs', 'mine', ['words_stale'], true, 'theirs', 'mine']);
  w.write(KEY, row('mine, more')); await tick(); assert.equal(s.row.content, 'theirs'); const was = w.of('p')[KEY]; w.drop(KEY); await tick(); assert.deepEqual([w.of('p')[KEY].content, s.row.content], ['theirs', 'theirs']);
  w.back(KEY, was); await tick(); assert.equal(s.row.content, 'theirs'); w.mine(KEY); await tick(); assert.deepEqual([s.row.content, kn], ['mine, more', {}]);
});
test('words from before go to the server at the first load; those of somebody else in this browser do not', async () => {
  const a = world({}, { [KEY]: row('from before') }); a.w.resume(() => true); await tick(); assert.deepEqual([a.s.row.content, a.kn], ['from before', {}]);
  const b = world({}, { [KEY]: { ...row('x'), who: 2, mark: 'q' } }); b.w.resume(() => true); await tick(); assert.deepEqual([b.s.asked.length, b.w.of('p'), b.kn[KEY].content], [0, {}, 'x']);
});
test('thrown away, and back again before and after the server answered; never over what somebody wrote meanwhile', async () => {
  const { s, w } = world(); w.write(KEY, row('a')); await tick(); let was = w.of('p')[KEY]; w.drop(KEY); assert.deepEqual(w.of('p'), {}); w.back(KEY, was); await tick(); assert.equal(s.row.content, 'a');
  was = w.of('p')[KEY]; w.drop(KEY); await tick(); assert.equal(s.row, null); w.back(KEY, was); await tick(); assert.equal(s.row.content, 'a');
  was = w.of('p')[KEY]; w.drop(KEY); await tick(); s.row = { kind: 'note', id: 'n', name: 'N', content: 'new', seen: null, begun: null, rev: 'other', by: 2, at: 'now' }; w.back(KEY, was); await tick(); assert.deepEqual([s.row.content, w.state(KEY).clash], ['new', true]);
});
