// Skills, files and what a step holds, without a browser.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { seed } from '../../fixtures/index.js';
import { completeBrain } from '../../brain/upgrade.js';
import * as V from '../../brain/versions.js';
import * as K from '../skill.js';
import * as F from '../files.js';
import * as B from '../bind.js';

const T0 = Date.parse('2026-12-29T03:00:00.000Z');
const at = (s) => new Date(T0 + s * 1000).toISOString(), who = { by: 'arisa', at: at(1) };
const world = () => completeBrain(seed(T0));
const P = (d) => d.projects.video, g = (d) => d.graphs['g-video'], step = (d, id) => g(d).nodes.find((n) => n.id === id);
const brain = (version, id = 'protected-pauses') => ({ kind: 'brain', id, version });

test('a Skill: its own text, sections, rules, and what became of each file it mentions', () => {
  const d = world(), s = K.readSkill(d, P(d), d.skills['video-wording-cleanup'], '1');
  assert.deepEqual(s.sections.map((x) => x.id), ['inputs', 'rules', 'steps', 'scripts', 'output']);
  assert.ok(s.rules.length >= 4 && s.purpose.startsWith('Clean the spoken'));
  assert.deepEqual(Object.fromEntries(s.files.map((f) => [f.name, f.state])), { 'examples/sofa-ep12.srt': 'attached', 'protected-terms.csv': 'missing', 'scripts/render_cuts.py': 'code', 'cut-list.json': 'output' });
  assert.equal(s.files[0].ref.id, 'sofa-lamai-ep12-srt');
  assert.equal(s.files.find((f) => f.name === 'protected-terms.csv').later, true);
});
test('the table: Agent Lab Skills are read-only here, uses stay inside the company', () => {
  const d = world(), rows = K.skillRows(d, P(d));
  assert.equal(rows[0].item.id, 'video-wording-cleanup');
  assert.ok(rows.filter((r) => r.level === 'platform').length && rows.filter((r) => r.level === 'platform').every((r) => r.edit.why === 'br.ro.platform'));
  assert.deepEqual(rows[0].uses.map((u) => u.step).sort(), ['detect', 'protect', 'takes']);
  assert.deepEqual(K.skillRows(d, P(d), { q: 'spoken wording' }).map((r) => r.item.id), ['video-wording-cleanup']);
  assert.ok(!K.skillRows(d, d.projects.course).some((r) => r.item.id === 'video-wording-cleanup'));
});
test('import: version 1, not approved; approved once it may be used; bad files are refused', () => {
  const d = world(), text = '---\nname: tidy\ndescription: Tidy it.\n---\n# Tidy\n## Rules\n- Never guess.\n';
  const { item } = K.importSkill({ text, fileName: 'SKILL.md', project: 'video', by: 'arisa', taken: Object.keys(d.skills) }, at(0));
  d.skills[item.id] = item;
  assert.deepEqual([item.status, V.currentOf(item), B.offer(d, P(d), 'skill').waiting], ['draft', null, 1]);
  assert.equal(B.bind(d, P(d), step(d, 'qa'), { kind: 'skill', id: item.id, version: '1' }).error, 'bd.draft');
  const n = { ...step(d, 'qa'), skill: { kind: 'skill', id: item.id, version: '1' } };
  assert.deepEqual(B.problemsOf(d, P(d), n).map((x) => [x.state, x.mend]), [['draft', 'approve']]);
  d.skills[item.id] = V.approve(item, who);
  assert.deepEqual([d.skills[item.id].versions.length, B.problemsOf(d, P(d), n)], [1, []]);
  assert.equal(K.importSkill({ text: ' ', fileName: 'a.md', taken: [] }, at(0)).error, 'sk.no.empty');
  assert.equal(K.importSkill({ text: 'words', fileName: 'a.md', taken: [] }, at(0)).error, 'sk.no.sections');
  const blank = K.blankSkill({ name: 'New one', project: 'video', by: 'arisa', taken: [] }, at(0));
  assert.deepEqual([blank.id, blank.status, blank.versions.length], ['new-one', 'draft', 0]);
});
test('files: from the slots, one item each, the text not copied; preview by type', () => {
  const d = world(), it = d.files['sofa-lamai-ep12-srt'];
  assert.equal(P(d).files.transcript.ref, 'file:sofa-lamai-ep12-srt@1');
  assert.equal(JSON.stringify(it).includes('สวัสดี'), false);
  assert.equal(F.previewOf(d, it, '1').lines[2], 'สวัสดีค่ะ วันนี้เรามาดู เอ่อ โซฟารุ่นลำไยกันนะคะ');
  const row = K.fileRows(d, P(d)).find((r) => r.item.id === it.id);
  assert.ok(row.uses.some((u) => u.step) && row.uses.some((u) => u.skill === 'video-wording-cleanup'));
  const csv = F.newFile({ name: 'protected-terms.csv', size: 40, project: 'video', by: 'arisa', taken: [], content: 'term,why\n"Lamai, sofa","says ""Lamai"""\n24900,price\n' }, at(0));
  d.files[csv.id] = csv;
  assert.deepEqual(F.previewOf(d, csv, '1'), { kind: 'table', head: ['term', 'why'], rows: [['Lamai, sofa', 'says "Lamai"'], ['24900', 'price']], more: 0 });
  assert.equal(K.filesOf(d, P(d), V.textOf(d.skills['video-wording-cleanup'])).find((f) => f.name === 'protected-terms.csv').state, 'attached');
  assert.equal(F.previewOf(d, F.newFile({ name: 'raw.mp4', size: 9, project: 'video', by: 'arisa', taken: [] }, at(0)), '1').kind, 'none');
  const two = F.addVersion(csv, { name: 'protected-terms.csv', size: 41, ...who, content: 'a,b\n' });
  assert.deepEqual([two.versions.map((v) => v.v), csv.versions.length], [['1', '2'], 1]);
});
test('a step: only approved and in scope, exact version, section, optional; the old node is untouched', () => {
  const d = world(), p = P(d), n = step(d, 'detect'), was = JSON.stringify(n);
  assert.ok(!B.offer(d, p, 'brain').rows.some((r) => r.item.id === 'clinic-privacy'));
  assert.deepEqual(B.offer(d, p, 'brain', { q: 'protected' }).rows.map((r) => [r.item.id, r.versions]), [['protected-pauses', ['2', '1']]]);
  const a = B.bind(d, p, n, brain('1'), { optional: true }), b = B.bind(d, p, a, brain('2'));
  assert.deepEqual([a.brain, b.brain, JSON.stringify(n) === was], [[{ ...brain('1'), optional: true }], [brain('2')], true]);
  assert.equal(B.unbind(b, brain('2')).brain.length, 0);
  assert.equal(B.bind(d, p, n, brain('1', 'clinic-privacy')).error, 'bd.restricted');
  assert.equal(B.bind(d, p, n, { kind: 'skill', id: 'video-wording-cleanup', version: '1', section: 'nope' }).error, 'bd.noSection');
});
test('a new version moves nothing; replacing moves only the ticked steps; revoke is named with its mend', () => {
  const d = world(), p = P(d), was = JSON.stringify(g(d));
  d.brain['protected-pauses'] = V.approve(V.edit(d.brain['protected-pauses'], 'Pauses stay.', who), who);
  assert.equal(JSON.stringify(g(d)), was);
  const row = B.pinned(d, p, g(d)).find((x) => x.key === 'brain:protected-pauses@2');
  assert.deepEqual([row.newer, row.steps.map((s) => s.step).sort()], ['3', ['protect', 'takes']]);
  const next = B.replaceIn(d, p, g(d), brain('2'), '3', ['protect']);
  const of = (x, id) => x.nodes.find((n) => n.id === id).brain.find((r) => r.id === 'protected-pauses').version;
  assert.deepEqual([of(next, 'protect'), of(next, 'takes'), JSON.stringify(g(d)) === was], ['3', '2', true]);
  assert.equal(B.replaceIn(d, p, g(d), brain('2'), '3', ['qa']).error, 'bd.nothing');
  d.skills['video-wording-cleanup'] = V.approve(V.edit(d.skills['video-wording-cleanup'], '# X\n## Steps\n1. a', who), who);
  assert.deepEqual(B.replaceIn(d, p, g(d), { kind: 'skill', id: 'video-wording-cleanup', version: '1' }, '3', ['protect', 'detect']).lost, [{ step: 'protect', section: 'rules' }]);
  d.brain['protected-pauses'] = V.revoke(d.brain['protected-pauses'], who);
  assert.deepEqual(B.problemsOf(d, p, step(d, 'protect')).map((x) => [x.state, x.mend, x.name]), [['revoked', 'choose', 'Protected training pauses']]);
  assert.equal(B.pinned(d, p, g(d))[0].state, 'revoked');
});
test('the Architect may propose notes for a step, never one it holds or one out of reach', () => {
  const d = world(), n = { id: 'x', name: 'Keep protected pauses', purpose: 'Mark the pauses before a price', brain: [] };
  assert.equal(B.proposeFor(d, P(d), n)[0].ref.id, 'protected-pauses');
  assert.ok(!B.proposeFor(d, P(d), { ...n, brain: [brain('2')] }).some((x) => x.ref.id === 'protected-pauses'));
});
