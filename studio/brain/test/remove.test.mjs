import { test } from 'node:test';
import assert from 'node:assert/strict';
import { seed } from '../../fixtures/index.js';
import { completeBrain } from '../upgrade.js';
import { removalOf, refsTo, names } from '../remove.js';
import { brainActions as A } from '../actions.js';
import { testActions as T } from '../../testing/actions.js';
import { evaluatorsFor } from '../../testing/pins.js';
import { setCases, setOf } from '../../testing/sets.js';

const world = () => completeBrain(seed(Date.now()));
const does = (d, kind, id, p = 'video') => removalOf(d, d.projects[p], { kind, id }).does;
const V = { project: 'video' };

test('a reference is found as object, text, link or id in a field of its kind, and never by a name that only begins alike', () => {
  assert.ok(names({ brain: [{ id: 'a' }] }, 'brain', 'a') && names('see brain:a@2#x', 'brain', 'a') && names('[[@a]]', 'brain', 'a') && names({ skills: ['a'] }, 'skill', 'a'));
  assert.ok(!names('brain:ab@2', 'brain', 'a') && !names({ id: 'a' }, 'brain', 'a') && !names({ skills: ['a'] }, 'brain', 'a'));
});
test('notes: a draft nothing refers to is deleted; a link, a thread or an approval turns that into Archive', () => {
  const d = world(), { id } = A.brNew(d, { ...V, name: 'Scratch', content: 'x' });
  assert.equal(does(d, 'brain', id), 'delete');
  const { id: other } = A.brNew(d, { ...V, name: 'Other', content: 'see [[Scratch]]' });
  assert.equal(does(d, 'brain', id), 'archive');
  assert.deepEqual(refsTo(d, d.projects.video, { kind: 'brain', id }), { notes: [{ id: other, name: 'Other' }] });
  A.brUnlink(d, { ...V, id: other, to: id });
  assert.equal(d.brain[other].draft.content, 'see Scratch');
  assert.equal(does(d, 'brain', id), 'delete');
  d.threads['th-video-start'].items.push({ id: 'x', type: 'msg', refs: [{ kind: 'brain', id }] });
  assert.equal(does(d, 'brain', id), 'archive');
  d.threads['th-video-start'].items.pop();
  assert.ok(!A.rmDo(d, { ...V, kind: 'brain', id, does: 'delete' }).error && !d.brain[id]);
  A.brApprove(d, { ...V, id: other });
  assert.equal(does(d, 'brain', other), 'archive');
});
test('a note in use says where: steps, tests and runs; archive keeps them all', () => {
  const d = world(), r = removalOf(d, d.projects.video, { kind: 'brain', id: 'protected-pauses' }), runs = JSON.stringify(d.testRuns);
  assert.equal(r.does, 'archive');
  assert.ok(r.refs.graphs.length === 2 && r.refs.runs.length && r.refs.tests.some((x) => x.id === 'Q-01'));
  assert.equal(A.rmDo(d, { ...V, kind: 'brain', id: 'protected-pauses', does: 'delete' }).error, 'Something changed meanwhile. Look again.');
  A.rmDo(d, { ...V, kind: 'brain', id: 'protected-pauses', does: 'archive' });
  assert.deepEqual([d.brain['protected-pauses'].status, JSON.stringify(d.testRuns) === runs], ['archived', true]);
});
test('Skills and files: a draft or an upload that is not used is deleted, the others are put aside', () => {
  const d = world(), { id } = A.skNew(d, { ...V, name: 'Try' }), f = A.flAdd(d, { ...V, name: 'loose.txt', size: 3, text: 'abc' }).id;
  assert.deepEqual([does(d, 'skill', id), does(d, 'file', f), does(d, 'skill', 'video-wording-cleanup'), does(d, 'file', 'sofa-lamai-ep12-srt')], ['delete', 'delete', 'retire', 'archive']);
  A.rmDo(d, { ...V, kind: 'file', id: f }); A.rmDo(d, { ...V, kind: 'skill', id });
  assert.ok(!d.files[f] && !d.skills[id]);
});
test('cases: retired when a run knows it, removed when none does; old sets never change', () => {
  const d = world(), p = d.projects.video, old = JSON.stringify(setOf(d, p).versions), runs = JSON.stringify(d.testRuns);
  const { id } = T.caseSave(d, { ...V, value: { name: 'n', input: 'i', expected: 'e' } });
  assert.deepEqual([does(d, 'case', id), does(d, 'case', 'VC-02')], ['delete', 'retire']);
  A.rmDo(d, { ...V, kind: 'case', id }); A.rmDo(d, { ...V, kind: 'case', id: 'VC-02' });
  assert.deepEqual([setCases(d, p).some((c) => [id, 'VC-02'].includes(c.id)), setOf(d, p).versions.at(-1).retired.map((c) => c.id)], [false, ['VC-02']]);
  T.caseSave(d, { ...V, value: { name: 'm', input: 'i', expected: 'e' } });
  A.rmBack(d, { ...V, kind: 'case', id: 'VC-02' });
  assert.ok(setCases(d, p).some((c) => c.id === 'VC-02'));
  assert.ok(JSON.stringify(setOf(d, p).versions).startsWith(old.slice(0, -1)) && JSON.stringify(d.testRuns) === runs);
});
test('evaluators: disabled as a new version, left out of new tests, on again as the next', () => {
  const d = world(), p = d.projects.video, e = d.evaluators.video[0], was = JSON.stringify(e.versions[0]);
  assert.equal(does(d, 'evaluator', e.id), 'disable');
  A.rmDo(d, { ...V, kind: 'evaluator', id: e.id });
  assert.ok(e.versions.at(-1).off && JSON.stringify(e.versions[0]) === was && !evaluatorsFor(d, p, 'VC-01').some((x) => x.id === e.id));
  A.rmBack(d, { ...V, kind: 'evaluator', id: e.id });
  assert.ok(!e.versions.at(-1).off && e.versions.length === 3 && evaluatorsFor(d, p, 'VC-01').some((x) => x.id === e.id));
});
test('test files: detached when used, deleted when not; a run stays, a session is cancelled', () => {
  const d = world(), p = d.projects.video;
  assert.equal(does(d, 'testfile', 'ep12-first'), 'detach');
  A.rmDo(d, { ...V, kind: 'testfile', id: 'ep12-first' });
  assert.ok(!p.testFiles.some((s) => s.id === 'ep12-first'));
  A.rmBack(d, { ...V, kind: 'testfile', id: 'ep12-first' });
  p.testFiles.push({ id: 'free', name: 'Free', files: [] });
  assert.equal(does(d, 'testfile', 'free'), 'delete');
  assert.deepEqual([does(d, 'run', 'TEST-001'), does(d, 'session', 'TEST-001')], ['keep', 'cancel']);
});
test('rights: a reviewer and a stranger see why not, and the action refuses too', () => {
  const d = world(); d.me = 'kanya';
  for (const [kind, id] of [['brain', 'protected-pauses'], ['skill', 'video-wording-cleanup'], ['case', 'VC-01'], ['evaluator', 'spans'], ['testfile', 'ep12-first'], ['question', 'Q-01']]) {
    assert.deepEqual(removalOf(d, d.projects.video, { kind, id }).may, { ok: false, why: 'rm.no.role' }, kind);
    assert.ok(A.rmDo(d, { ...V, kind, id }).error);
  }
});
