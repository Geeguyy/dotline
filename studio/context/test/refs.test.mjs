// References, the picker's rows and the one way in, on the demo data. node --test studio/context/test/
import { test } from 'node:test';
import assert from 'node:assert/strict';
const mem = new Map();
globalThis.localStorage = { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, String(v)), removeItem: (k) => mem.delete(k) };
let n = 0;
const fresh = async () => { mem.clear(); const S = await import(`../../store.js?ctx=${n++}`); return S; };
const { pinRef, pinRefs, readRef, notSendable, refresh, aboutOf, whyNot } = await import('../refs.js');
const { triggerAt, without, rowsFor, canPick } = await import('../picker.js');

test('a reference is pinned to what it is today: the draft revision, the approved version', async () => {
  const S = await fresh(), d = S.data(), p = d.projects.video;
  const step = pinRef(d, p, { kind: 'node', id: 'validate' });
  assert.match(step.version, /^[a-z0-9]{6}$/);
  assert.deepEqual(pinRef(d, p, { kind: 'brain', id: 'protected-pauses' }), { kind: 'brain', id: 'protected-pauses', version: '2' });
  assert.equal(pinRef(d, p, { kind: 'brain', id: 'protected-pauses', version: 1 }).version, '1', 'a given version stays');
  assert.equal(pinRefs(d, p, [{ kind: 'node', id: 'validate' }, step, { kind: 'x', id: 'y' }]).length, 1, 'each once, nothing unknown');
  const x = readRef(d, p, pinRef(d, p, { kind: 'brain', id: 'protected-pauses' }));
  assert.ok(x.ok && x.name && x.v === 'v2' && x.scope && x.source && x.content.length > 20);
});

test('what may not be read is said and cannot be sent: restricted, revoked, missing, moved', async () => {
  const S = await fresh(); let d = S.data(), p = d.projects.video;
  const step = pinRef(d, p, { kind: 'node', id: 'validate' }), note = pinRef(d, p, { kind: 'brain', id: 'protected-pauses' });
  const far = readRef(d, p, { kind: 'brain', id: 'clinic-privacy', version: '1' });
  assert.equal(far.state, 'restricted');
  assert.ok(!JSON.stringify([far.name, far.scope, far.source, whyNot(far)]).toLowerCase().includes('clinic'), 'nothing of it is said');
  assert.equal(readRef(d, p, { kind: 'brain', id: 'nope', version: '1' }).state, 'missing');
  assert.equal(readRef(d, p, { kind: 'brain', id: 'protected-pauses', version: '9' }).state, 'missing');
  S.dispatch('brRevoke', { project: 'video', id: 'protected-pauses', why: 'test' });
  S.dispatch('wfEdit', { project: 'video', id: 'takes', patch: { purpose: 'Something else.' } });
  d = S.data(); p = d.projects.video;
  assert.deepEqual(notSendable(d, p, [step, note]).map((x) => x.state), ['moved', 'revoked']);
  const r = refresh(d, p, [step, note]);
  assert.equal(r.refs.length, 1); assert.ok(readRef(d, p, r.refs[0]).ok); assert.equal(r.left[0].state, 'revoked');
});

test('the composer of a thread keeps its references, intent and words, also after a reload', async () => {
  const S = await fresh();
  S.dispatch('ctxCompose', { thread: 'th-video-terms', intent: 'propose', refs: [{ kind: 'node', id: 'validate' }], text: 'half a thought' });
  const S2 = await import(`../../store.js?ctx=${n++}`), t = S2.data().threads['th-video-terms'];
  assert.equal(t.intent, 'propose'); assert.equal(t.draft, 'half a thought'); assert.equal(t.refs[0].id, 'validate');
  assert.equal(S2.canUndo(), false, 'nobody’s undo');
  assert.deepEqual(aboutOf({ items: [{ refs: [{ kind: 'node', id: 'a' }] }, { refs: [{ kind: 'node', id: 'b' }, { kind: 'node', id: 'a' }] }] }).map((r) => r.id), ['b', 'a']);
});

test('@ and / are read at the caret', () => {
  assert.deepEqual(triggerAt('Explain @valid'), { kind: 'any', q: 'valid', from: 8, to: 14 });
  assert.equal(triggerAt('mail a@b'), null);
  assert.equal(triggerAt('and/or'), null);
  assert.equal(triggerAt('/').kind, 'command');
  assert.equal(triggerAt('/sk').q, 'sk');
  assert.equal(triggerAt('/skill').kind, 'skill');
  assert.deepEqual(triggerAt('/brain pauses'), { kind: 'brain', q: 'pauses', from: 0, to: 13 });
  assert.deepEqual(without('Explain @valid now', triggerAt('Explain @valid now', 14)), { text: 'Explain now', caret: 8 });
});

test('the rows: every kind under @, one kind under /brain and /skill, what may not be read cannot be chosen', async () => {
  const S = await fresh(); let d = S.data(), p = d.projects.video;
  const kinds = (rows) => [...new Set(rows.filter((r) => r.type === 'ref').map((r) => r.ref.kind))];
  assert.deepEqual(kinds(rowsFor(d, p, triggerAt('@'))), ['node', 'brain', 'skill', 'file']);
  assert.deepEqual(kinds(rowsFor(d, p, triggerAt('/brain'))), ['brain']);
  assert.ok(!rowsFor(d, p, triggerAt('/brain')).some((r) => r.ref?.id === 'clinic-privacy'), 'a note of another company is not offered');
  const sk = rowsFor(d, p, triggerAt('/skill'));
  assert.deepEqual(kinds(sk), ['skill']); assert.deepEqual(sk.filter((r) => r.type === 'task').map((r) => r.task.kind), ['skill-new', 'skill-change']);
  assert.equal(rowsFor(d, p, triggerAt('@validate cut')).filter(canPick)[0].ref.id, 'validate');
  assert.deepEqual(rowsFor(d, p, triggerAt('/')).map((r) => [r.id, !!r.off]), [['ask', false], ['propose', false], ['test', false], ['brain', false], ['skill', false], ['save-to-brain', true]]);
  S.dispatch('brRevoke', { project: 'video', id: 'protected-pauses', why: 'test' }); d = S.data(); p = d.projects.video;
  const row = rowsFor(d, p, triggerAt('/brain')).find((r) => r.ref?.id === 'protected-pauses');
  assert.ok(row.off && !canPick(row) && /revoked/i.test(row.sub));
});
