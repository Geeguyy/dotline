// Ask never changes anything, a proposal is what the words say, Apply has a gate, and the Brain answers with its passages.
import { test } from 'node:test';
import assert from 'node:assert/strict';
const mem = new Map();
globalThis.localStorage = { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, String(v)), removeItem: (k) => mem.delete(k) };
let n = 0;
const fresh = async () => { mem.clear(); return import(`../../store.js?pp=${n++}`); };
const { wantsChange, proposalFor, skillFor, afterOf, viewOf } = await import('../propose.js');
const { applyGate } = await import('../gate.js');
const { pinRef } = await import('../refs.js');
const { planRun } = await import('../../playground/script.js');
const { effectiveSetup } = await import('../../playground/rows.js');
const { revisionOf } = await import('../../testing/pins.js');
const { checksOf } = await import('../../workflow/contract.js');
const plan = (d, p, text, x = {}) => { const th = d.threads['th-video-terms']; return planRun(d, { p, thread: th, text, setup: effectiveSetup(d, p, th), history: [], mode: 'ask', ...x }); };
const words = (pl) => pl.steps.filter((s) => s.type === 'text').map((s) => s.text).join('\n');
const kinds = (pl) => pl.steps.map((s) => s.type).join();
const step = (d, p, id = 'protect') => pinRef(d, p, { kind: 'node', id });
const note = (d, p) => pinRef(d, p, { kind: 'brain', id: 'protected-pauses' });
// a proposal as it stands in a thread
function put(S, d, p, pr, x = {}) { const it = { type: 'proposal', at: new Date().toISOString(), run: 'none', state: 'open', mode: 'propose', base: revisionOf(d.graphs[p.graph]), uses: [], changes: [], ...pr, id: 'it-t', ...x }; const r = S.dispatch('pgItem', { thread: 'th-video-terms', item: it }); return r?.error ? r : S.data().threads['th-video-terms'].items.at(-1); }

test('asked for a change, or only asking', () => {
  for (const x of ['Add a rule: keep every price', 'Can you please rename this step to X', 'Propose a change', 'Build the tool the draft needs', 'ช่วยแก้ขั้นนี้', 'This is wrong. Remove it']) assert.ok(wantsChange(x), x);
  for (const x of ['What does this step do?', 'What would change if the video is longer?', 'Which pauses must stay?', 'Why is the build step here?', 'Explain the draft']) assert.ok(!wantsChange(x), x);
});
test('Ask answers a change without a proposal, with the offer to propose it', async () => {
  const S = await fresh(), d = S.data(), p = d.projects.video;
  for (const t of ['Propose a change', 'Add a rule: keep every price', 'Remove this step']) for (const refs of [[], [step(d, p)], [step(d, p), note(d, p)]]) {
    const pl = plan(d, p, t, { refs });
    assert.ok(!/proposal|need/.test(kinds(pl)), t); assert.match(kinds(pl), /offer/); assert.match(words(pl), /Ask only reads/);
  }
  // and the action refuses one that is put there by force
  assert.ok(put(S, d, p, { title: 'x' }, { mode: 'ask' }).error);
});
test('/skill typed by hand and sent in Ask: nothing changed, the change is offered on that Skill', async () => {
  const S = await fresh(), d = S.data(), p = d.projects.video, t = '/skill add a rule: keep every price whole';
  const pl = plan(d, p, t), offer = pl.steps.find((s) => s.type === 'offer').offer;
  assert.match(words(pl), /Ask only reads, so nothing was changed/); assert.equal(pl.asked, undefined);
  assert.deepEqual([offer.text, offer.task.kind, offer.task.id], ['add a rule: keep every price whole', 'skill-change', 'video-wording-cleanup']);
  const pr = plan(d, p, offer.text, { mode: 'propose', task: offer.task }).steps.find((s) => s.type === 'proposal').proposal;
  assert.equal(pr.target, 'skill'); assert.match(pr.skill.content, /- Keep every price whole\./);
  assert.equal(plan(d, p, t, { mode: 'propose' }).steps.find((s) => s.type === 'proposal').proposal.target, 'skill');
  assert.ok(!wantsChange('/brain which pauses must stay?') && !wantsChange('/skill what does it do?'));
});
test('questions to the Brain: found with note, version and passage; nothing found; asked of one note', async () => {
  const S = await fresh(), d = S.data(), p = d.projects.video;
  const a = plan(d, p, 'Which pauses must stay?');
  assert.equal(a.asked.hits[0].id, 'protected-pauses'); assert.equal(a.asked.hits[0].version, '2'); assert.match(words(a), /⟦a:ASK-\d+:0⟧/);
  assert.equal(plan(d, p, 'What is the delivery fee to Phuket?').asked.state, 'none');
  const one = plan(d, p, 'Which pauses must stay?', { refs: [{ kind: 'brain', id: 'protected-pauses', version: '1' }] });
  assert.equal(one.asked.hits[0].version, '1', 'answered from the version of the chip');
  const both = plan(d, p, 'Does it keep to this note?', { refs: [step(d, p), note(d, p)] });
  assert.match(words(both), /Mark protected spans is given .* v2/); assert.match(words(both), /Only a test shows/); assert.ok(both.asked.hits.length);
  assert.match(words(plan(d, p, 'What does it do?', { refs: [step(d, p)] })), /Rules it is checked by/);
});
test('a proposal says what the words say, before and after; the draft is untouched', async () => {
  const S = await fresh(), d = S.data(), p = d.projects.video, was = JSON.stringify(d.graphs[p.graph]);
  const go = (text, refs) => proposalFor(d, p, { text, refs });
  const rule = go('Add a rule: never cut the first second', [step(d, p)]).pr;
  assert.deepEqual(viewOf(d, p, rule).steps.map((s) => [s.op, s.id, s.fields.map((f) => f.k).join()]), [['change', 'protect', 'rules']]);
  assert.equal(checksOf(afterOf(d, p, rule).nodes.find((x) => x.id === 'protect')).at(-1).critical, true);
  assert.equal(viewOf(d, p, go('Make this step obey this note', [step(d, p, 'cutlist'), note(d, p)]).pr).steps[0].fields[0].k, 'brain');
  assert.ok(go('Make this step obey this note', [step(d, p), note(d, p)]).say, 'already so');
  assert.deepEqual(viewOf(d, p, go('Remove the note from this step', [step(d, p), note(d, p)]).pr).steps[0].fields[0].now, []);
  const add = viewOf(d, p, go('Add a step called Check names after this', [step(d, p)]).pr);
  assert.equal(add.steps[0].name, 'Check names'); assert.deepEqual(add.lines.map((l) => l.op).sort(), ['add', 'add', 'remove']);
  const rem = go('Remove this step', [step(d, p, 'cutlist')]).pr, v = viewOf(d, p, rem);
  assert.equal(v.steps[0].op, 'remove'); assert.ok(v.lines.length >= 2);
  assert.equal(viewOf(d, p, go('Rename Build cut list to Join the cuts', []).pr).steps[0].fields[0].now[0], 'Join the cuts');
  assert.equal(go('Tell me a joke', []), null);
  assert.equal(JSON.stringify(d.graphs[p.graph]), was);
});
test('Apply: this proposal, on the draft it was made on, with what may still be used; one Undo', async () => {
  const S = await fresh(); let d = S.data(), p = d.projects.video; const T = 'th-video-terms';
  const pr = proposalFor(d, p, { text: 'Make this step obey this note', refs: [step(d, p, 'cutlist'), note(d, p)] }).pr;
  const it = put(S, d, p, pr, { uses: [step(d, p, 'cutlist'), note(d, p)] }), was = JSON.stringify(S.data().graphs[p.graph]);
  S.dispatch('pgApply', { thread: T, item: it.id });
  assert.equal(S.data().graphs[p.graph].nodes.find((x) => x.id === 'cutlist').brain[0].version, '2');
  S.dispatch('wfEdit', { project: 'video', id: 'render', patch: { name: 'Render it' } });
  if (S.data().graphs[p.graph].nodes.some((x) => x.name === 'Render it')) { assert.ok(S.dispatch('pgUnapply', { thread: T, item: it.id }).error, 'later work is not thrown away'); S.undo(); }
  S.undo();
  assert.equal(JSON.stringify(S.data().graphs[p.graph]), was);
  // revoked, then a moved draft
  S.dispatch('brRevoke', { project: 'video', id: 'protected-pauses', why: 'test' });
  assert.match(S.dispatch('pgApply', { thread: T, item: it.id }).error, /revoked/);
  S.undo(); d = S.data();
  assert.ok(applyGate(d, d.projects.video, d.threads[T].items.at(-1)).ok);
  const moved = structuredClone(d); moved.graphs[p.graph].nodes[0].name = 'Other';
  assert.equal(applyGate(moved, moved.projects.video, d.threads[T].items.at(-1)).key, 'moved');
  const reader = structuredClone(d); reader.me = 'kanya';
  assert.equal(applyGate(reader, reader.projects.video, d.threads[T].items.at(-1)).key, 'role');
});
test('a Skill is proposed as a draft of the library and used by nothing until it is approved', async () => {
  const S = await fresh(), d = S.data(), p = d.projects.video, T = 'th-video-terms';
  const made = skillFor(d, p, { task: { kind: 'skill-new' }, text: 'Reply to reviews. Never name a customer.' }).pr;
  assert.match(made.skill.content, /## Rules\n\n- Never name a customer\./);
  put(S, d, p, made); S.dispatch('ctxSkillDraft', { thread: T, item: 'it-t' });
  const it = S.data().threads[T].items.at(-1), sk = S.data().skills[it.madeId];
  assert.equal(sk.status, 'draft'); assert.equal(sk.versions.length, 0);
  S.undo(); assert.equal(S.data().skills[it.madeId], undefined);
  const ch = skillFor(d, p, { task: { kind: 'skill-change', id: 'video-wording-cleanup' }, text: 'Add a rule: keep every price whole' }).pr;
  assert.ok(ch.skill.content.includes('- Keep every price whole.') && ch.skill.was.length < ch.skill.content.length);
});
