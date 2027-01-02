// "Try the sample skill" of the live app gives a Skill that can be used as it is.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseSkill } from '../../start/skillParse.js';
import { sampleSkill, sampleSkillName } from '../at/fixtures/sampleSkill.js';
test('the sample Skill has a name, what it is for, rules, steps and an output, and asks for no file', () => {
  const s = parseSkill(sampleSkill); assert.equal(s.name, 'customer-request-reply'); assert.match(sampleSkillName, /SKILL\.md$/); assert.ok(s.description.length > 20);
  assert.deepEqual(['Inputs', 'Rules', 'Steps', 'Output'].filter((t) => !(s.sections.find((x) => x.title === t)?.lines > 0)), []); assert.ok(s.constraints.length >= 4); assert.deepEqual(s.files, []); assert.ok(sampleSkill.length < 8000);
});
