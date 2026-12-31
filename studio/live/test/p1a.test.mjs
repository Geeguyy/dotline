import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { ROWS } from '../../words.engineering.js';
import { commandOf } from '../../settings/connect.js';
import { resultOf } from '../caseWords.js';
import { w } from '../../words.js';

test('every word of P1-A is in both languages and takes the place of no other word', () => {
  const root = new URL('../../', import.meta.url), others = ['words.js', 'words.talk.js', 'words.testing.js', 'live/words.js'].map((f) => fs.readFileSync(new URL(f, root), 'utf8')).join('\n');
  for (const [k, x] of Object.entries(ROWS)) { assert.equal(x.length, 2, k); assert.ok(x[0] && x[1], k); assert.deepEqual(x[0].match(/\{\w+\}/g)?.sort(), x[1].match(/\{\w+\}/g)?.sort(), k); assert.ok(!others.includes(`'${k}':`), `${k} is a word already`); }
});
test('the command is that of the program chosen', () => {
  const r = { key: 'wsb_x', connect: { url: 'http://127.0.0.1:1', script: '$HOME/a b/mcp.ts' } };
  assert.match(commandOf('codex', r), /^codex mcp add dotline .* -- node "\$HOME\/a b\/mcp\.ts"$/); assert.match(commandOf('claude', r), /^claude mcp add dotline --scope user /);
});

test('the result shown for a case is the one that was judged; an older run says that it shows the last step, and a pass never says that nothing was given', () => {
  const done = [{ kind: 'ai', output: 'An early text' }, { kind: 'tool', output: 'The date' }, { kind: 'check', output: 'OK' }];
  assert.deepEqual(resultOf({ gave: 'The whole' }, done), { output: 'The whole', last: false }); assert.equal(resultOf({ gave: '' }, done), null);
  assert.deepEqual(resultOf({ gave: null }, done), { output: 'The date', last: true }); assert.deepEqual(resultOf({}, [...done, { kind: 'gate', evidence: 'person', input: 'As read', output: '' }]), { output: 'As read', last: true }); assert.equal(resultOf(undefined, []), null);
  assert.doesNotMatch(w('tc.gaveNone') + w('tc.notKept'), /No result was given/);
});
test('the bar of a proposal names the connection it came over', () => { assert.equal(w('wf.pr.via', { via: 'Codex' }), 'Codex proposes:'); });
