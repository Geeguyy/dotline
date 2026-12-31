// ONCE, point 5: what the outside AI hands in, held against the rules of its step. Its own word is never a pass. No AI.
import assert from 'node:assert/strict';
import test from 'node:test';
import { passed } from '../server/studio/missing.ts';
import { flat, proofOf, rulesFor, seenByPerson } from '../server/studio/proof.ts';

const STEPS = [
  { id: 's1', name: 'Write', kind: 'ai', where: 'client', outputs: [{ id: 'text', name: 'Text', kind: 'text' }, { id: 'n', name: 'Pages', kind: 'number' }] },
  { id: 's1-check', name: 'Check', kind: 'check', from: 'fact:text', check: [{ rule: 'banned', words: ['cheap'] }, { rule: 'ai-reads', text: 'It is polite.' }] },
  { id: 's2', name: 'Print', kind: 'ai', where: 'client', outputs: [{ id: 'pic', name: 'Picture', kind: 'image' }] },
  { id: 's2-check', name: 'Check 2', kind: 'check', from: 'fact:text', check: [{ rule: 'length', max: 3 }] },
];
const rules = rulesFor(STEPS, 's1', [{ text: 'Every page was read aloud.' }]), of = (answer: any, said: any[] = []) => proofOf({ step: 's1', rules, answer, said }), at = (ps: any[], rule: RegExp) => ps.find((p) => rule.test(p.rule));
test('each rule of the step gets a proof: what is handed back, the rules of the checks that read it, and what the step owes beside them', () => { assert.equal(rules.length, 5); assert.equal(rulesFor(STEPS, 's2', []).length, 1, 'a check of another step is not its own'); });
test('code saw it: pass or fail by dotline; nothing came: missing; only its word came: unproved, by nobody, with the word apart', () => {
  const all = of({ text: 'Hello', n: 3 }, [{ rule: 'It is polite.', holds: true, words: 'I checked it, PASS' }]);
  assert.deepEqual([at(all, /cheap/).verdict, at(all, /cheap/).checked, at(all, /Pages/).verdict], ['pass', 'dotline', 'pass']);
  assert.deepEqual([at(all, /polite/).verdict, at(all, /polite/).checked, at(all, /polite/).said], ['unproved', 'nobody', 'I checked it, PASS']); assert.deepEqual([at(all, /aloud/).verdict, at(all, /aloud/).said], ['missing', null]); assert.equal(passed(all), false);
  const bad = of({ text: 'cheap', n: 'three' }); assert.deepEqual([at(bad, /cheap/).verdict, at(bad, /Pages/).verdict], ['fail', 'fail']); assert.equal(at(of({ n: 1 }), /cheap/).verdict, 'missing'); assert.equal(at(of({ text: ' ', n: 1 }), /“Text”/).verdict, 'missing');
  assert.equal(at(of({ text: 'cheap', n: 1 }, [{ rule: at(all, /cheap/).rule, holds: true, words: 'fine' }]), /cheap/).verdict, 'fail', 'its word never turns what code saw'); assert.equal(at(of({ text: 'x', n: 1 }, [{ rule: 'It is polite.', holds: false, words: 'It is rude' }]), /polite/).verdict, 'fail');
});
test('a file stays on that machine: what it is came, the file did not, so nobody proved it; one that says nothing of itself is missing', () => {
  const file = (pic: unknown) => proofOf({ step: 's2', rules: rulesFor(STEPS, 's2', []), answer: { pic }, said: [] })[0];
  assert.deepEqual([file({ name: 'a.png', kind: 'image', bytes: 9, sha256: 'a'.repeat(64) }).verdict, file('done, see /tmp/a.png').verdict, file({ name: 'a.png', kind: 'video', bytes: 9, sha256: 'a'.repeat(64) }).verdict, file(undefined).verdict], ['unproved', 'unproved', 'fail', 'missing']);
});
test('a person who saw it proves what nobody could, and neither what is missing nor what failed', () => {
  const all = seenByPerson(of({ text: 'Hello', n: 3 }, [{ rule: 'It is polite.', holds: true, words: 'yes' }]), ['It is polite.', 'Every page was read aloud.']);
  assert.deepEqual([at(all, /polite/).verdict, at(all, /polite/).checked, at(all, /aloud/).verdict], ['pass', 'person', 'missing']);
  assert.equal(passed(seenByPerson(proofOf({ step: 's1', rules: rules.slice(0, 4), answer: { text: 'Hello', n: 3 }, said: [{ rule: 'It is polite.', holds: true, words: 'yes' }] }), ['It is polite.'])), true); assert.equal(passed([]), false);
});
test('the answer as the door takes it: the words, and the outputs beside them; a check of the answer reads the words', () => {
  const steps = [{ id: 'w', name: 'Write', kind: 'ai' }, { id: 'w-check', name: 'Short', kind: 'check', check: [{ rule: 'length', max: 5 }] }], mine = rulesFor(steps, 'w', []), go = (a: any) => proofOf({ step: 'w', rules: mine, answer: flat(a), said: [] }).map((p) => p.verdict);
  assert.deepEqual([go({ answer: 'Hello' }), go({ answer: 'Hello you' }), go({}), go({ answer: 'Hello', outputs: { e1: 'x' } })], [['pass', 'pass'], ['pass', 'fail'], ['missing', 'missing'], ['pass', 'pass']]);
});
