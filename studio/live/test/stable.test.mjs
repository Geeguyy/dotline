// The recorded course workflow (30 Dec 2026): a step holds a Skill whose first words wait for an approval. The canvas went blank on it.
import test from 'node:test';
import assert from 'node:assert/strict';
import '../words.js';
import { resolve } from '../../resources.js';
import { skillsOf } from '../../workflow/contract.js';
import { parseSkill } from '../../start/skillParse.js';

const waiting = () => ({ id: 'compare', kind: 'skill', name: 'Compare', scope: { level: 'project', id: 'p' }, status: 'draft', owner: 1, versions: [], draft: { content: '# Compare\n\n- Never invent a fee.', by: 1, base: null } });
const world = () => ({ me: 1, people: { 1: { id: 1, companies: ['co'] } }, company: 'co', projects: { p: { id: 'p', company: 'co', mode: 'workflow', graph: 'g', roles: { 1: 'owner' } } }, skills: { compare: waiting() }, brain: {}, tools: {}, files: {}, graphs: { g: { nodes: [{ id: 's1', name: 'Write', type: 'agent', skill: { kind: 'skill', id: 'compare', version: '1' } }], edges: [], groups: [] } } });

test('a Skill that waits for its approval is read with the words it has, so the canvas can be drawn', () => {
  const d = world(), res = resolve(d, { kind: 'skill', id: 'compare', version: '1' }, { project: 'p' });
  assert.deepEqual([res.ok, res.proposed, res.version, typeof res.content], [true, true, null, 'string']);
  const [x] = skillsOf(d, d.projects.p, d.graphs.g);
  assert.deepEqual(parseSkill(x.res.content).constraints.map((c) => c.text), ['Never invent a fee.']);
});
test('one that has no words at all is still read as empty words', () => {
  const d = world(); d.skills.compare.draft = { by: 1 };
  assert.equal(resolve(d, { kind: 'skill', id: 'compare', version: '1' }, { project: 'p' }).content, '');
});
