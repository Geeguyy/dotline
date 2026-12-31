// ONCE, the app side: one card with every question, what stands at the run apart from what is unfinished, and proof told apart from what the AI says. No DOM, no AI.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import fs from 'node:fs';
import { cardOf, missingOf, SORTS } from '../../../server/studio/missing.ts';
import { ASKS } from '../../../tests/fakes/onceAnswers.ts';
import { answersOf, cardRows, chosenOf, keepWords } from '../../workflow/card.js';
import { toFill } from '../../workflow/lacks.js';
import { inputWords, standOf, standWords } from '../../workflow/stand.js';
import { proofLine, proofSum, stepMark } from '../proofRows.js';
import { checkedBy, ranBy, ruleBy } from '../checkedBy.js';
import { rulesFor } from '../../../server/studio/proof.ts';
import { ROWS } from '../../words.once.js';

const row = (kind, more = {}, outside = true) => missingOf({ id: `${kind}:${more.step ?? ''}`, kind, step: null, node: more.step ?? null, field: null, text: `${kind} words`, group: 'agent', blocks: true, open: { page: 'canvas' }, ...more }, outside);
const DECIDE = ASKS.decide.map((q, i) => row('decide', { id: `decide:${i}`, group: 'person', text: q.what, why: q.why, choices: q.choices, advice: q.advice || null }));
const INPUT = row('file', { step: 's1', slot: 'f1', group: 'connect', blocks: false }), CLIENT = row('client', { group: 'connect', blocks: false }), CANNOT = row('cannot', { group: 'connect', blocks: false, by: 'architect' }), TOOL = row('live', { step: 's2', code: 'tool-wanted', group: 'connect', blocks: false }, false);
const G = { nodes: [{ id: 's1', name: 'Plan', type: 'agent' }, { id: 's2', name: 'Cut', type: 'capability', raw: {} }], groups: [] };

test('the card holds every question at once, and none when nothing is to be asked', () => {
  const rows = [INPUT, ...DECIDE, row('noPurpose')]; assert.deepEqual(cardRows(rows).map((r) => r.id), cardOf(rows).map((r) => r.id)); assert.deepEqual(cardRows([INPUT, CLIENT, row('noPurpose')]), []);
  const held = row('context', { group: 'person', words: { kind: 'skill', id: 'k' } }); assert.deepEqual(cardRows([held]), [], 'words to approve that the card cannot show stay where they are read'); assert.equal(cardRows([{ ...held, content: 'All of it', choices: [{ value: 'approve:1', label: 'Approve', effect: '' }] }]).length, 1);
});
test('the advice is chosen beforehand and marked; without one nothing is chosen for the person, and the card is not sent before each is answered', () => {
  const rows = cardRows(DECIDE); assert.deepEqual(rows.map((r) => chosenOf(r, {})), ['flag', '', '']);
  const none = answersOf(rows, {}); assert.deepEqual([none.answers, none.open], [null, ['decide:1', 'decide:2']]); assert.deepEqual(answersOf(rows, { 'decide:1': '  ', 'decide:2': 'full' }).open, ['decide:1']);
  assert.deepEqual(answersOf(rows, { 'decide:0': 'drop', 'decide:1': ' The owner ', 'decide:2': 'full' }).answers, [{ id: 'decide:0', value: 'drop' }, { id: 'decide:1', value: 'The owner' }, { id: 'decide:2', value: 'full' }]);
  const soft = row('toWrite', { group: 'person', blocks: false }); assert.deepEqual(answersOf([soft], {}).answers, [], 'what stops nothing may be left open');
});
test('a project that changed keeps what was typed: by the question, and an answer that is no choice any more is let go', () => {
  const said = { 'decide:1': 'The owner', 'decide:2': 'full', gone: 'x' }; assert.deepEqual(keepWords(DECIDE, said), { 'decide:1': 'The owner', 'decide:2': 'full' });
  assert.deepEqual(keepWords([{ ...DECIDE[2], choices: [{ value: 'a', label: 'A', effect: '' }, { value: 'b', label: 'B', effect: '' }] }], said), {});
});
test('only what stops the design is unfinished; input, ability and connect stand at the run, and none of them asks the agent', () => {
  const rows = [row('noPurpose', { step: 's1' }), ...DECIDE, row('goal', { blocks: false }), INPUT, CLIENT, CANNOT, TOOL], x = standOf(rows, G); assert.equal(toFill(rows).length, 4);
  assert.deepEqual([x.design.length, x.later.map((i) => i.row.kind), x.run.map((i) => i.row.sort)], [4, ['goal'], ['input', 'connect', 'ability', 'connect']]); assert.deepEqual(x.cannot, []);
  assert.ok([...x.design, ...x.run, ...x.later].every((i) => i.fix !== 'agent')); assert.deepEqual(x.run.map((i) => i.way), ['give', 'connect', 'aside', 'open']); assert.deepEqual(x.run.map((i) => i.halts), [false, false, false, true]);
  assert.match(standWords(standOf([INPUT, CLIENT], G), false), /can be tested/); assert.equal(SORTS.length, 5);
});
test('an input is said by its kind and limits, with no word of a fault', () => {
  const said = inputWords({ name: 'Recording', accept: 'sound' }); assert.match(said, /Recording.*wav.*mp3.*2 GB/); assert.doesNotMatch(said, /missing|not attached|cannot/i);
});
test('proof: what the AI says never counts as what was checked, and missing or unproved never looks like a pass', () => {
  const p = (verdict, checked, said = null) => ({ step: 'Cut', rule: 'r', said, checked, verdict, why: 'w' });
  assert.deepEqual([p('pass', 'dotline'), p('pass', 'person'), p('fail', 'dotline'), p('missing', 'nobody'), p('unproved', 'nobody', 'PASS, all good'), p('pass', 'nobody', 'fine')].map((x) => proofLine(x).tone), ['ok', 'ok', 'block', 'wait', 'wait', 'wait']);
  assert.equal(proofLine(p('unproved', 'nobody', 'PASS, all good')).said, 'PASS, all good'); assert.equal(proofSum([p('pass', 'dotline'), p('unproved', 'nobody', 'yes')]).ok, false); assert.equal(proofSum([p('pass', 'dotline')]).ok, true); assert.equal(proofSum([]).ok, false);
});
test('who checked is said as it is: dotline, the connected AI, or both; a rule of form says no more than that', () => {
  const has = { rule: 'contains', words: ['Status: READY'] }, not = { rule: 'banned', words: ['Status: BLOCKED'] }, ai = { rule: 'ai-reads', text: 'The day count is right.' }, same = { rule: 'contains', words: ['field:f1'] }, nums = { rule: 'same-numbers' };
  assert.deepEqual([[has, not, ai], [has], [ai], []].map(checkedBy), ['Checked by dotline and your AI', 'Checked by dotline', 'Checked by your AI', null]);
  assert.deepEqual([has, not, { rule: 'length', max: 9 }, ai, same, nums].map(ruleBy), ['Format checked', 'Format checked', 'Format checked', 'Checked by your AI', 'Checked by dotline', 'Checked by dotline']);
  const three = 'ผ่าน: a\nผ่าน: b\nผ่าน: c\nand more', one = 'ไม่ผ่าน: a';
  assert.deepEqual([ranBy(three, 'live'), ranBy(one, 'live'), ranBy(one, null), ranBy(three, 'simulated'), ranBy(one, 'simulated'), ranBy('ข้าม', null)], ['Checked by dotline and your AI', 'Checked by your AI', 'Checked by dotline', 'Checked by dotline and a simulated AI', 'Checked by a simulated AI', null]);
});
test('a line of a proof: form is called form, in the very words the server gives its rules, and none says proved or holds', () => {
  const steps = [{ id: 's1', kind: 'ai', outputs: [{ id: 'r', name: 'Review', kind: 'text' }] }, { id: 's2', kind: 'check', from: 'fact:r', check: [{ rule: 'contains', words: ['A', 'B'] }, { rule: 'banned', words: ['C'] }, { rule: 'length', max: 9 }, { rule: 'length', min: 2, max: 8 }, { rule: 'fields-present', fields: ['x'] }, { rule: 'contains', words: ['field:f1'] }, { rule: 'same-numbers' }] }];
  const words = rulesFor(steps, 's1', []).map((r) => proofLine({ step: 's1', rule: r.rule, said: null, checked: 'dotline', verdict: 'pass', why: '' }).word);
  assert.deepEqual(words, [...Array(6).fill('Format checked'), 'Checked by dotline', 'Checked by dotline']);
  const every = [...['pass', 'fail', 'missing', 'unproved'].flatMap((verdict) => ['dotline', 'person', 'nobody'].map((checked) => proofLine({ step: 's', rule: 'r', said: null, checked, verdict, why: '' }).word)), proofSum([]).words, proofSum([{ step: 's', rule: 'r', checked: 'dotline', verdict: 'pass' }]).words];
  for (const x of every) assert.doesNotMatch(x, /proved|\bholds?\b/i);
});
test('a step whose rules are not all proved has no green mark, though it ran', () => {
  const p = (step, verdict, checked = 'dotline') => ({ step, rule: 'r', said: null, checked, verdict, why: '' }), ran = { name: 'Cut', by: 'client', ok: null, failed: false }, tone = (x, all) => stepMark(x, all)[1];
  assert.deepEqual([tone(ran, [p('Cut', 'pass')]), tone(ran, [p('Cut', 'pass'), p('Cut', 'fail')]), tone(ran, [p('Cut', 'missing', 'nobody')]), tone(ran, [p('Other', 'fail')]), tone({ ...ran, failed: true }, [p('Cut', 'pass')])], ['ok', 'block', 'wait', 'ok', 'block']);
});
test('every new word stands in English and in Thai', () => { for (const [k, x] of Object.entries(ROWS)) { assert.equal(x.length, 2, k); assert.ok(x[0] && /[ก-๛]/.test(x[1]), k); assert.deepEqual((x[0].match(/\{\w+\}/g) ?? []).sort(), (x[1].match(/\{\w+\}/g) ?? []).sort(), k); } });
test('Fix with Agent is on no page for what stands at the run: the Overview has none of its own any more', () => { assert.doesNotMatch(fs.readFileSync(new URL('../../overview/overview.js', import.meta.url), 'utf8'), /fixOf|fx\.do/); });
