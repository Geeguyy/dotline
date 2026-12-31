import test from 'node:test';
import assert from 'node:assert/strict';
import { knowledge } from '../knowledge.js';
import { usedBy } from '../../resources.js';
import { latestApproved } from '../../brain/versions.js';
const id = (n) => (n === 'A' ? 1 : null);
test('a note and a Skill of the server keep their versions, and no approval is made up', () => {
  const k = knowledge('p', { notes: [{ id: 'note-1', name: 'Rule', text: 'two', by: 'A', at: 't2', history: [{ version: 1, by: 'A', at: 't1', why: '', text: 'one' }, { version: 2, by: 'A', at: 't2', why: 'clearer', text: 'two' }] }, { id: 'note-2', name: 'By hand', text: 'x', by: null, at: null, history: [] }] }, { skills: [{ id: 's', name: 'S', versions: [{ version: 1, by: 'A', at: 't', why: '', text: '# S' }] }] }, id);
  assert.deepEqual(k.brain['note-1'].versions.map((v) => [v.v, v.content, v.by]), [['1', 'one', 1], ['2', 'two', 1]]);
  assert.equal(k.brain['note-2'].versions[0].content, 'x'); assert.equal(k.skills.s.versions[0].content, '# S');
  for (const it of [...Object.values(k.brain), ...Object.values(k.skills)]) { assert.equal(it.status, 'draft'); assert.equal(latestApproved(it), null); }
});
test('nothing on the server is nothing here', () => assert.deepEqual(knowledge('p', { notes: [] }, { skills: [] }, id), { brain: {}, skills: {} }));

test('two projects may each have a Skill of the same id: what one is used by is said of its own project only', () => {
  const step = (id) => ({ nodes: [{ id: 's1', name: `Step of ${id}`, type: 'agent', skill: { kind: 'skill', id: 'shot-list', version: '1' } }], edges: [], groups: [] });
  const d = { live: true, projects: { a: { id: 'a', name: 'A', graph: 'ga' }, b: { id: 'b', name: 'B', graph: 'gb' } }, graphs: { ga: step('a'), gb: step('b') }, skills: { 'shot-list': { id: 'shot-list', kind: 'skill', scope: { level: 'project', id: 'a' }, versions: [] } }, brain: {} };
  assert.deepEqual(usedBy(d, 'skill', 'shot-list').map((u) => u.project), ['a']);
});
