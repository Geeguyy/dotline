// The one catalogue (RESOURCES.md): every reference resolves, nothing exists twice, a new version changes no step, usedBy agrees.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { appState as seed } from '../../test-state/app.js'; // the canvas of Build App, with its registered tools
import * as R from '../../resources.js';
import { upgradeData } from '../actions.js';

test('every reference of every graph resolves at its version; agent skills and the Playground facts are in the catalogue', () => {
  const d = seed();
  let n = 0;
  for (const p of Object.values(d.projects)) for (const node of d.graphs[p.graph]?.nodes ?? []) for (const r of R.refsOf(d, node)) {
    n++;
    const res = R.resolve(d, r, { project: p.id });
    assert.ok(res.ok, `${p.id}/${node.id} ${R.refText(r)}: ${res.why}`);
  }
  assert.ok(n >= 15, `${n} references`);
  for (const a of Object.values(d.agentLib)) for (const v of a.versions) for (const s of v.skills ?? []) assert.ok(d.skills[s], s);
  assert.deepEqual(R.factsOf(d, 'video').map((f) => f.id), ['f-approve']);
  assert.ok(!('facts' in d) && !('agentSkills' in d), 'no second store');
  assert.equal(R.projectSkill(d, d.projects.video).text.includes('## Rules'), true);
  assert.ok(!('skillText' in d.projects.video.thread), 'the skill text lives once, in the catalogue');
});

test('no resource name or text exists twice; one resource has an older and a newer version', () => {
  const d = seed();
  const all = R.catalogue(d);
  const names = all.map((x) => `${x.kind}:${x.name}`);
  assert.equal(new Set(names).size, names.length, 'names');
  const texts = all.flatMap((x) => x.versions.map((v) => v.content)).filter(Boolean);
  const dup = texts.filter((t, i) => texts.indexOf(t) !== i);
  assert.deepEqual(dup, []);
  const takes = d.graphs['g-video'].nodes.find((x) => x.id === 'takes');
  assert.equal(R.newerThan(d, takes.skill)?.v, '2', 'pinned to v1, v2 exists');
  const df = R.diffOf(d, takes.skill, '2');
  assert.ok(df.added >= 2 && df.lines.some((l) => l.op === '+' && /300 ms/.test(l.text)));
});

test('a new version of a resource changes no step; usedBy agrees with the graphs', () => {
  const d = seed();
  const before = JSON.stringify(d.graphs);
  d.brain['protected-pauses'].versions.push({ v: '3', at: new Date().toISOString(), by: 'napat', change: 'more', content: 'x' });
  assert.equal(JSON.stringify(d.graphs), before);
  const used = R.usedBy(d, 'brain', 'protected-pauses');
  assert.deepEqual(used.map((u) => `${u.step}@${u.version}`).sort(), ['protect@2', 'takes@2']);
  const toolUse = R.usedBy(d, 'tool', 'psc').map((u) => u.step);
  assert.deepEqual(toolUse, ['validate']);
});

test('a company item of another company is restricted: named, not read', () => {
  const d = seed();
  const res = R.resolve(d, R.ref('brain', 'clinic-privacy', '1'));
  assert.ok(res.ok);
  assert.equal(!!res.restricted, !(d.people[d.me].companies.includes('rimnam')));
});

test('demo data saved before the catalogue (agentSkills, facts, skillText on the thread) is moved under it on load', () => {
  const d = seed();
  d.agentSkills = Object.fromEntries(Object.values(d.skills).filter((s) => s.scope.level === 'platform').map((s) => [s.id, { name: s.name, version: s.versions[0].v, text: s.versions[0].content }]));
  d.facts = { video: R.factsOf(d, 'video') };
  d.projects.video.thread.skillText = R.projectSkill(d, d.projects.video).text;
  delete d.projects.video.thread.skillRef;
  delete d.skills; delete d.brain;
  upgradeData(d);
  assert.ok(d.skills['workflow-patterns'] && d.skills['video-wording-cleanup']);
  assert.deepEqual(R.factsOf(d, 'video').map((f) => f.id), ['f-approve']);
  assert.equal(d.projects.video.thread.skillRef, 'skill:video-wording-cleanup@1');
  assert.ok(!('facts' in d) && !('agentSkills' in d));
});
