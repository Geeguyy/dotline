// A SKILL.md on New project: what is read of it, what goes to the server with it, and how long it may be.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { MOST, filesOf, tooLong, wrongName } from '../../start/skillFiles.js';
import { parseSkill } from '../../start/skillParse.js';
import { w } from '../../words.js';
import * as server from '../../../server/architect/skill.ts';

const skillOf = (text, files = []) => { const parsed = parseSkill(text); for (const f of parsed.files) Object.assign(f, files.find((x) => x.name === f.name)); return { fileName: 'my-skill.md', size: text.length, text, parsed }; };
test('a description over several lines is read as its words, not as the sign that begins it', () => {
  const of = (x) => parseSkill(`---\nname: a-skill\n${x}\nversion: 1\n---\n# A\n`).description;
  for (const sign of ['>', '>-', '>+', '|', '|-', '>2-']) assert.equal(of(`description: ${sign}\n  Reads a request\n  and answers it.`).replace('\n', ' '), 'Reads a request and answers it.', sign);
  assert.equal(of('description: >-\n  One.\n\n  Two.'), 'One.\nTwo.'); assert.equal(of('description: "Plain: words"'), 'Plain: words'); assert.equal(parseSkill('---\ndescription: >-\n  Words\nname: after\n---\n').name, 'after');
});
test('a file that was added goes along with its words, under the name the Skill calls it; one that was not stays away', () => {
  const s = skillOf('# A\nRead `references/tone.md` and `../shared/rules.md` and `notes.md`.', [{ name: 'references/tone.md', state: 'attached', as: 'x.md', text: 'Be kind.' }, { name: '../shared/rules.md', state: 'attached', as: 'rules.md', text: 'Be short.' }, { name: 'notes.md', state: 'attached', as: 'notes.md' }]); // the last one was kept before its words were
  assert.deepEqual(filesOf(s), [{ name: 'SKILL.md', text: s.text }, { name: 'references/tone.md', text: 'Be kind.' }, { name: 'shared/rules.md', text: 'Be short.' }]);
  assert.match(server.briefOf('', filesOf(s)).brief, /=== references\/tone\.md \(8 characters, whole\) ===\nBe kind\./);
});
test('the page and the server hold the same limits, and the page says plainly what is too long', () => {
  assert.deepEqual(MOST, { files: server.MOST.files, file: server.MOST.file, skill: server.MOST.skill });
  for (const text of ['a'.repeat(60_000), 'ก'.repeat(60_000), '😀'.repeat(60_000)]) { assert.equal(tooLong(filesOf(skillOf(text))), null); server.briefOf('', filesOf(skillOf(text))); }
  assert.match(tooLong([{ name: 'SKILL.md', text: 'a'.repeat(60_001) }]), /SKILL\.md.*60,001 characters.*60,000/); assert.match(tooLong([{ name: 'SKILL.md', text: 'a'.repeat(50_000) }, { name: 'b.md', text: 'b'.repeat(50_001) }]), /100,001 characters.*100,000/);
  assert.match(tooLong(Array.from({ length: 21 }, (_, i) => ({ name: `${i}.md`, text: 'a' }))), /21 files.*20/);
});
test('the page does not say that the Skill stays in the browser: the server and the AI read it', () => {
  assert.match(w('start.skill.drop'), /sent to the AI/); assert.doesNotMatch(w('start.skill.drop'), /browser only|no file leaves/);
  assert.match(fs.readFileSync(new URL('../at/store.js', import.meta.url), 'utf8'), /files: filesOf\(skill\)/);
});
test('a file whose name the server would not take is named before anything is made', () => {
  const of = (...names) => ({ text: '# A', parsed: { files: names.map((name) => ({ name, state: 'attached', text: 'x' })) } }), takes = (s) => { try { server.briefOf('', filesOf(s)); return true; } catch { return false; } };
  for (const [names, said] of [[['R&D.md'], /R&D\.md cannot go/], [['a+b.md'], /a\+b\.md cannot go/], [['policy.md', '../policy.md'], /\.\.\/policy\.md would have the same name as policy\.md/], [['../SKILL.md'], /same name as SKILL\.md/], [['a..b.md'], /cannot go/]]) { const s = of(...names); assert.match(wrongName(s) ?? '', said); assert.equal(takes(s), false, names.join()); }
  for (const names of [['tone.md', 'docs/tone.md'], ['../shared/กฎ 1.md']]) { assert.equal(wrongName(of(...names)), null); assert.equal(takes(of(...names)), true); }
});
test('front matter that nobody closed is read as far as it goes, and a line of dashes is no description', () => {
  const of = (text) => { const { name, description, constraints } = parseSkill(text); return [name, description, constraints.length]; };
  assert.deepEqual(of('---\nname: must-reply\ndescription: Reads a request.\n\n# Reply\nBe kind.\n'), ['must-reply', 'Reads a request.', 0]); assert.deepEqual(of('---\nname: a\ndescription: >-\n  One.\n  Two.\n# Reply\nBe kind.'), ['a', 'One. Two.', 0]);
  assert.deepEqual(of('---\n# Reply\nBe kind.\n'), ['Reply', 'Be kind.', 0]);
});
