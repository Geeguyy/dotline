// The talk as the pages say it: short titles, plain progress, few change lines, one summary of a new workflow.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { answersText, asRows, canTry, cardLines, fixOf, isMarkdown, madeOf, progressOf, questionsOf, shortTitle } from '../talk.js';

test('a thread is named by its first sentence, never by the whole requirement', () => {
  assert.equal(shortTitle('Course announcement check\nBuild a reusable workflow that turns…'), 'Course announcement check');
  assert.equal(shortTitle('Why did it stop? I need it today.'), 'Why did it stop?');
  const long = shortTitle(`Build a reusable workflow ${'that turns an approved brief into an announcement '.repeat(4)}`); assert.ok([...long].length <= 60 && long.endsWith('…'), long);
  assert.equal(shortTitle('  \n', 'New thread'), 'New thread');
});
test('progress says only what the server said, the last line running, the same work once', () => {
  assert.deepEqual(progressOf([]).map((x) => x.key), ['start']);
  const p = progressOf([{ key: 'read', state: 'done' }, { key: 'change', state: 'done' }, { key: 'check', state: 'done' }, { key: 'fill', state: 'done' }, { key: 'fill', state: 'running' }]);
  assert.deepEqual(p.map((x) => [x.key, x.state]), [['read', 'done'], ['change', 'done'], ['check', 'done'], ['fill', 'running']]); assert.equal(p[3].text, 'Filling in what is missing');
});
test('questions stand apart from what is said before them, with the options they name, and are answered in one message', () => {
  const x = questionsOf('I read the brief.\nWho approves the text? \nWhich language (Thai / English)?'); assert.equal(x.lead, 'I read the brief.');
  assert.deepEqual(x.qs, [{ q: 'Who approves the text?', options: [] }, { q: 'Which language (Thai / English)?', options: ['Thai', 'English'] }]);
  assert.equal(answersText(x.qs, ['', ' ']), null); assert.equal(answersText(x.qs.slice(0, 1), ['Me']), 'Me'); assert.match(answersText(x.qs, ['Me', '']), /^Who approves the text\?\n→ Me\n\nWhich language .*\n→ No answer/);
  assert.equal(questionsOf('บอกชื่อผู้อนุมัติ').qs.length, 1);
});
const step = (op, id, name, fields = []) => ({ op, id, name, fields });
test('a card has two to four lines, and never what does not change', () => {
  const one = cardLines({ view: { steps: [step('add', 's9', 'Owner approval')], lines: [{ op: 'add', from: 'Owner approval', to: 'Result' }, { op: 'remove', from: 'Check', to: 'Result' }, { op: 'add', from: 'Check', to: 'Owner approval' }] }, live: { fill: { goal: null, words: [] }, cases: { add: [], change: [], remove: [] } } });
  assert.deepEqual(one, ['Add “Owner approval”', 'Connect “Owner approval” to “Result”']);
  const many = cardLines({ view: { steps: [step('add', 'a', 'A'), step('add', 'b', 'B'), step('add', 'c', 'C'), step('change', 'd', 'D', [{ k: 'rules', was: [], now: ['x'] }]), step('remove', 'e', 'E'), step('add', 'in-x', 'Brief')], lines: [] }, live: { fill: { goal: { was: '', now: 'g' }, words: [{ name: 'N' }] }, cases: { add: ['1', '2'], change: [], remove: [] } } });
  assert.equal(many.length, 4); assert.equal(many[0], 'Add 3 steps: A, B and 1 more'); assert.equal(many[3], 'And 4 more changes'); assert.doesNotMatch(many.join(), /no change/i);
});
const world = (live = {}, item = {}) => ({ live: true, me: 1, graphs: { g: { nodes: [{ id: 'in-1', type: 'input' }, { id: 's1', name: 'Write', type: 'agent', checks: [{}, {}] }, { id: 's2', name: 'Read it', type: 'person' }] } }, threads: { t: { project: 'p', items: [{ type: 'proposal', state: 'applied', id: 'm2', live: { auto: true, named: ['s2'], ...item } }] } }, p: { id: 'p', graph: 'g', owner: 1, live: { cases: 6, tests: [], lacks: [], found: [], ...live } } });
test('the summary of a creation is of what stands now, and is gone once it was tested', () => {
  const d = world(); assert.equal(madeOf(d, d.p).line, '2 steps, 2 checks, 6 test cases. You are named as approver. Not tested yet.');
  assert.equal(madeOf({ ...world({ tests: [{}] }) }, world({ tests: [{}] }).p), null); assert.equal(madeOf(world({}, { auto: false }), d.p), null);
});
test('Try workflow only where it can be tried', () => {
  const d = world(); assert.equal(canTry(d, d.p), true); for (const no of [{ cases: 0 }, { lacks: [{ blocks: true }] }, { lacks: [{ code: 'tool-wanted' }] }, { found: [{}] }]) { const x = world(no); assert.equal(canTry(x, x.p), false, JSON.stringify(no)); }
});
test('Fix with Agent names the step and why, and asks for no weaker rule', () => {
  const d = world(), f = fixOf(d, d.p, { code: 'tool-wanted', step: 's1', text: 'Step “Write”: its tool “X” does not exist yet.' });
  assert.deepEqual([f.project, f.about], ['p', 's1']); assert.equal(f.words, 'Fix “Write”: Its tool “X” does not exist yet. Use the checks this app has. Keep every rule as strict as it is.'); assert.equal(fixOf(d, d.p, { kind: 'client', step: null }), null);
});
test('Markdown is known by its marks, and plain lines keep their breaks', () => {
  assert.equal(isMarkdown('One line.\nAnother.'), false); for (const x of ['- a\n- b', '**Bold** it', '1. a', 'Use `x`', '# T']) assert.equal(isMarkdown(x), true, x);
  assert.equal(asRows('a\nb\n- c\n- d\n```\nx\ny\n```'), 'a\n\nb\n- c\n- d\n```\nx\ny\n```');
});
test('inputs and results are known by what they are, also when their ids look like those of steps', () => {
  const node = (id, name, type) => ({ op: 'add', node: { id, name, type } }), lines = cardLines({ changes: [node('f1', 'Brief', 'input'), node('s1', 'Write', 'agent'), node('post', 'Post', 'output')], view: { steps: ['f1 Brief', 's1 Write', 'post Post'].map((x) => ({ op: 'add', id: x.split(' ')[0], name: x.split(' ')[1], fields: [] })), lines: [] }, live: {} });
  assert.deepEqual(lines, ['Add “Write”', lines[1]]); assert.match(lines[1], /Brief, Post/);
});
