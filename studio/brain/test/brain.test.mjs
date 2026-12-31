// The Brain without a browser: Markdown, links that outlive a rename, versions and approval, search, Ask, proposals, the graph.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { seed } from '../../fixtures/index.js';
import * as M from '../markdown.js';
import * as V from '../versions.js';
import * as L from '../links.js';
import * as S from '../search.js';
import * as R from '../proposals.js';
import * as G from '../graph.js';
import { inScope, look, access, mayEdit, mayApprove } from '../scope.js';
import { completeBrain } from '../upgrade.js';

const T0 = Date.parse('2026-12-29T03:00:00.000Z');
const at = (s) => new Date(T0 + s * 1000).toISOString();
const world = () => completeBrain(seed(T0));
const P = (d) => d.projects.video;
const note = (d, name, content, more = {}) => { const id = L.freeId(Object.keys(d.brain), name); d.brain[id] = V.newItem({ id, type: 'note', name, scope: { level: 'project', id: 'video' }, owner: 'arisa', source: { kind: 'person', by: 'arisa', at: at(0) }, content: L.toKept(content, inScope(d, P(d))), ...more }, at(0)); return d.brain[id]; };
const ok = (d, it, s = 1) => (d.brain[it.id] = V.approve(d.brain[it.id], { by: 'arisa', at: at(s) }));
const keep = (d, r) => { for (const it of r.items) d.brain[it.id] = it; };
const PAUSE = 'Which pauses must stay?';

test('Markdown: no HTML, no script, no remote picture, no unsafe link; code holds no links', () => {
  const b = M.parse('# Head\n\n<script>alert(1)</script> **bold** `[[no]]`\n\n![a cat](https://x.y/z.png) [go](javascript:alert) [ok](https://a.b)\n\n- one\n  - [x] two\n1. three\n\n| a | b |\n|---|---|\n| 1 | 2 |\n\n```js\n[[neither]]\n```\n\n## Head');
  assert.deepEqual(b.map((x) => x.t), ['h', 'p', 'p', 'li', 'li', 'li', 'table', 'code', 'h']);
  assert.equal(b[1].kids[0].text, '<script>alert(1)</script> ');
  assert.deepEqual(b[2].kids.filter((k) => k.t !== 'text' || k.text.trim()).map((k) => k.t), ['pic', 'text', 'link']);
  assert.deepEqual([b[4].depth, b[4].done, b[5].mark, b.at(-1).id, b[0].line, b.at(-1).line], [1, true, '1.', 'head-2', 1, 19]);
  assert.deepEqual(L.linksIn('`[[no]]` [[yes]]\n```\n[[neither]]\n```', []).map((l) => l.words), ['yes']);
  assert.equal(M.sectionText('# T\n## A\none\n### B\ntwo\n## C\nthree', 'a'), '## A\none\n### B\ntwo');
  assert.equal(M.parse('## กฎ การตัด')[0].id, 'กฎ-การตัด');
  assert.equal(M.parse('a snake_case_name and 2 * 3 * 4')[0].kids.length, 1);
  for (const s of ['', '|', '```', '[[', '---', '---\na: 1', '**', '- ', '> ', '| a |\n|---|']) assert.ok(Array.isArray(M.parse(s)), s);
});
test('a link holds the id: a rename breaks nothing and changes no approved text', () => {
  const d = world(), n = note(d, 'Episode 13', 'See [[protected  Training pauses]] and [[Nobody has this]].');
  assert.match(n.draft.content, /\[\[@protected-pauses\]\] and \[\[Nobody has this\]\]/);
  const before = JSON.stringify(d.brain['protected-pauses'].versions);
  d.brain['protected-pauses'] = L.rename(d.brain['protected-pauses'], 'Pauses that stay');
  const notes = inScope(d, P(d));
  assert.equal(L.toShown(n.draft.content, notes), 'See [[Pauses that stay]] and [[Nobody has this]].');
  assert.equal(L.toKept(L.toShown(n.draft.content, notes), notes), n.draft.content);
  assert.equal(JSON.stringify(d.brain['protected-pauses'].versions), before);
  assert.equal(L.byTitle(notes, 'Protected training pauses').id, 'protected-pauses');
  assert.deepEqual(L.linksOf(n, notes).map((l) => l.id ?? l.missing), ['protected-pauses', 'Nobody has this']);
  assert.deepEqual(L.backlinks(d.brain['protected-pauses'], notes).map((x) => x.id), ['episode-13']);
  assert.deepEqual(L.linksIn('[[@clinic-privacy]] [[Patient privacy rules]]', notes).map((l) => [!!l.restricted, l.missing ?? null]), [[true, null], [false, 'Patient privacy rules']]);
});
test('suggestions while typing', () => {
  const d = world(), notes = inScope(d, P(d)), text = 'Keep [[prot]] whole', s = L.suggest(text, 11, notes);
  assert.equal(s.hits[0].id, 'protected-pauses');
  assert.equal(s.make, 'prot');
  assert.deepEqual(L.take(text, 11, s, s.hits[0].name), { text: 'Keep [[Protected training pauses]] whole', caret: 34 });
  assert.equal(L.suggest('no link', 4, notes), null);
});
test('a version is frozen with its own approval; the draft is apart; revoke keeps the text', () => {
  const d = world(), a = d.brain['protected-pauses'], frozen = JSON.stringify(a.versions);
  assert.deepEqual(a.versions.map((v) => v.approval.by), ['napat', 'napat']);
  const b = V.edit(a, 'New words', { by: 'arisa', at: at(5) });
  assert.deepEqual([JSON.stringify(b.versions) === frozen, b.status, V.textOf(b), V.currentOf(b).v, a.draft], [true, 'approved', 'New words', '2', undefined]);
  assert.equal(V.edit(b, a.versions[1].content, { by: 'arisa', at: at(6) }).draft, undefined);
  const c = V.approve(b, { by: 'arisa', at: at(7), change: 'Shorter' });
  assert.deepEqual([c.versions.length, c.versions[2].v, c.versions[2].approval, c.draft], [3, '3', { by: 'arisa', at: at(7) }, undefined]);
  assert.equal(V.approve(c, { by: 'arisa', at: at(8) }).error, 'br.no.nothing');
  const r = V.revoke(c, { by: 'arisa', at: at(9), why: 'Wrong' });
  assert.deepEqual([r.status, V.currentOf(r), r.versions[2].content, V.versionState(r, '3')], ['revoked', null, 'New words', 'revoked']);
  const again = V.approve(V.edit(r, 'Right now', { by: 'arisa', at: at(10) }), { by: 'arisa', at: at(11) });
  assert.deepEqual([again.status, V.versionState(again, '3'), V.versionState(again, '4')], ['approved', 'revoked', 'approved']);
  const put = V.aside(b, { by: 'arisa', at: at(12) });
  assert.deepEqual([put.status, V.currentOf(put), V.edit(put, 'x', {}).error, V.bringBack(put).status, V.bringBack(put).draft.content], ['archived', null, 'br.no.aside', 'approved', 'New words']);
  assert.deepEqual(completeBrain(structuredClone(d)), d); // twice changes nothing
});
test('scope: another project and company are not there; company knowledge says why it is read-only', () => {
  const d = world(), p = P(d);
  assert.ok(!inScope(d, p).some((n) => ['clinic-privacy', 'f-cc04'].includes(n.id)));
  assert.equal(look(d, p, { kind: 'brain', id: 'clinic-privacy', version: '1' }).item, undefined);
  assert.deepEqual(mayEdit(d, d.brain['brand-voice'], p), { ok: false, why: 'br.ro.company', who: 'theerawat' });
  assert.equal(access({ ...d, me: 'arisa' }, { ...d.brain['brand-voice'], readers: ['theerawat'] }, p), 'restricted');
  const k = { ...d, me: 'kanya' };
  assert.deepEqual([mayEdit(k, d.brain['protected-pauses'], p).ok, mayApprove(k, d.brain['protected-pauses'], p).ok], [false, true]);
});
test('Ask: approved text only, quoted from its exact line, with the words that met', () => {
  const d = world(), p = P(d), r = S.ask(d, p, { q: PAUSE });
  assert.deepEqual([r.state, r.hits[0].id, r.hits[0].version, r.hits[0].words], ['found', 'protected-pauses', '2', ['pauses']]);
  assert.match(S.quote(d, p, r.hits[0]).text, /^Pauses longer than 1\.2 s/);
  const n = note(d, 'Pauses in episode 13', 'All pauses go.');
  assert.ok(!S.ask(d, p, { q: PAUSE }).hits.some((h) => h.id === n.id));
  ok(d, n);
  assert.ok(S.ask(d, p, { q: PAUSE }).hits.some((h) => h.id === n.id));
  assert.equal(S.ask(d, p, { q: 'What is the delivery fee to Phuket?' }).state, 'none');
  assert.equal(S.ask(d, p, { q: 'the of and' }).state, 'none');
  const x = S.ask(d, p, { q: 'message to a patient', sources: [{ id: 'clinic-privacy' }] });
  assert.deepEqual([x.state, x.hits, JSON.stringify(x).includes('Patient privacy')], ['restricted', [], false]);
  assert.equal(JSON.stringify(S.ask(d, p, { q: 'message to a patient condition medicine' })).includes('clinic'), false);
});
test('Ask in Thai, and a conflict shows both notes', () => {
  const d = world(), p = P(d), a = note(d, 'คำลงท้าย', 'ห้ามตัดคำลงท้ายของผู้พูด'), b = note(d, 'Endings', 'ครับ may go when it is said twice.');
  ok(d, a); ok(d, b);
  assert.equal(S.ask(d, p, { q: 'ตัดคำลงท้ายได้ไหม' }).hits[0]?.id, a.id);
  [d.brain[a.id], d.brain[b.id]] = V.setConflict(d.brain[a.id], d.brain[b.id]);
  const r = S.ask(d, p, { q: 'คำลงท้าย' });
  assert.deepEqual([r.state, r.hits.map((h) => h.id).sort(), r.hits.find((h) => h.id === b.id).because], ['conflict', [a.id, b.id].sort(), a.id]);
});
test('an old answer keeps its citation after a new version and after a revoke', () => {
  const d = world(), p = P(d), old = S.newAsk({ seq: 1, project: 'video', result: S.ask(d, p, { q: PAUSE }), by: 'arisa', at: at(1) }), was = S.quote(d, p, old.result.hits[0]);
  d.brain['protected-pauses'] = V.approve(V.edit(d.brain['protected-pauses'], 'Pauses stay from 1.0 s.', { by: 'napat', at: at(2) }), { by: 'napat', at: at(3) });
  assert.deepEqual([S.quote(d, p, old.result.hits[0]).text === was.text, S.quote(d, p, old.result.hits[0]).newer, S.ask(d, p, { q: PAUSE }).hits[0].version], [true, '3', '3']);
  const [q1, q2, q3] = d.brainQuestions.video.map((q) => S.checkQuestion(d, p, q));
  assert.deepEqual([q1.state, q1.found.version, q2.state, q3.state, d.brainQuestions.video[0].expect.ref.version], ['other-version', '3', 'as-expected', 'as-expected', '2']);
  d.brain['protected-pauses'] = V.revoke(d.brain['protected-pauses'], { by: 'napat', at: at(4) });
  assert.deepEqual([S.quote(d, p, old.result.hits[0]).text === was.text, S.quote(d, p, old.result.hits[0]).now, S.ask(d, p, { q: PAUSE }).hits.some((h) => h.id === 'protected-pauses')], [true, 'revoked', false]);
});
test('a proposal becomes knowledge only by a yes; a failed run gives no fact; a rejected one is not found', () => {
  const d = world(), p = P(d), who = { by: 'arisa', at: at(1) }, th = d.threads['th-video-terms'], m = th.items[0];
  const make = (x) => R.makeProposal({ project: 'video', notes: inScope(d, p), source: R.sourceOfMessage({ thread: th.id, msg: m.id, by: m.who, at: m.at }), ...x }, who);
  const a = make({ id: 'n1', content: 'Hold the breath before a discount for 400 ms.', why: 'The host asked' }).item;
  d.brain.n1 = a;
  assert.deepEqual([a.status, a.name, S.ask(d, p, { q: 'breath before a discount' }).state], ['proposed', 'Hold the breath before a discount for 400 ms', 'none']);
  keep(d, R.accept(a, who));
  const hit = S.ask(d, p, { q: 'breath before a discount' }).hits[0];
  assert.deepEqual([hit.ref, S.quote(d, p, hit).source.msg], ['brain:n1@1', m.id]);
  d.brain.n2 = make({ id: 'n2', content: 'Zebra crossings go.' }).item;
  keep(d, R.refuse(d.brain.n2, { ...who, why: 'No' }));
  assert.deepEqual([d.brain.n2.status, S.ask(d, p, { q: 'zebra crossings' }).state, d.brain.n2.rejected[0].why], ['rejected', 'none', 'No']);
  const run = R.sourceOfRun({ run: 'TEST-001', step: 'protect', verdict: 'fail', ...who });
  assert.equal(make({ id: 'n3', type: 'fact', content: 'x y', source: run }).error, 'br.no.unproven');
  assert.equal(make({ id: 'n3', content: 'x y', source: run }).item.source.standing, 'failed');
  assert.equal(R.sourceOfRun({ run: 'TEST-002', verdict: 'blocked', ...who }).standing, 'unreviewed');
});
test('a proposal that changes a rule: as its next version, or beside it with both marked', () => {
  const d = world(), p = P(d), who = { by: 'arisa', at: at(1) }, src = R.sourceOfRun({ run: 'TEST-001', verdict: 'fail', ...who });
  assert.equal(R.mayTouch(d, p, 'The pause before a price is kept, 300 ms at least')[0].id, 'protected-pauses');
  const v = R.makeProposal({ content: 'Pauses stay.', source: src, project: 'video', notes: inScope(d, p), changes: { id: 'protected-pauses', how: 'version' } }, who).item;
  assert.deepEqual([v.status, v.draft.proposed, V.currentOf(v).v, R.change(v).to], ['approved', true, '2', 'Pauses stay.']);
  assert.deepEqual([V.reject(v, who).status, V.reject(v, who).versions.length], ['approved', 2]);
  const done = R.accept(v, who).items[0];
  assert.deepEqual([done.versions[2].source.standing, done.versions[2].approval.by, done.source.kind], ['failed', 'arisa', 'person']);
  const b = R.makeProposal({ id: 'other', name: 'Other', content: 'Pauses go.', source: src, project: 'video', notes: inScope(d, p), changes: { id: 'protected-pauses', how: 'beside' } }, who).item;
  const r = R.accept(b, { ...who, notes: inScope(d, p) });
  assert.deepEqual([r.conflict, r.items.map((x) => x.conflicts), r.items[1].versions.length], ['protected-pauses', [['protected-pauses'], ['other']], 2]);
});
test('the list: search in every state, by type, tag and state; folders by tag', () => {
  const d = world(); note(d, 'Loose idea', 'about sofas');
  const notes = inScope(d, P(d));
  assert.deepEqual(S.filterNotes(notes, { q: 'loose' }).map((r) => r.item.id), ['loose-idea']);
  assert.deepEqual(S.filterNotes(notes, { q: 'viewer looks' }).map((r) => [r.item.id, r.at.line]), [['protected-pauses', 1]]);
  assert.deepEqual(S.filterNotes(notes, { state: 'draft' }).map((r) => r.item.id), ['loose-idea']);
  assert.deepEqual(S.filterNotes(notes, { tag: 'pauses', type: 'note' }).map((r) => r.item.id), ['protected-pauses']);
  const f = S.folders(notes);
  assert.equal(f.at(-1).tag, null);
  assert.ok(f.at(-1).notes.some((n) => n.id === 'loose-idea'));
});
test('the graph: real links only, nothing of another project, a filter moves no node, no name on another', () => {
  const d = world(), p = P(d); note(d, 'Episode 13', 'See [[Protected training pauses]], [[Nobody]] and [[@clinic-privacy]].');
  const rows = G.graphRows(d, p, { questions: d.brainQuestions.video, runs: [{ project: 'video', pin: { case: { id: 'VC-01', name: 'Protect' }, refs: [{ step: 'protect', ref: 'brain:protected-pauses@2' }] } }] });
  const e = rows.edges.map((x) => `${x.from} ${x.rel} ${x.to}`);
  for (const x of ['note:episode-13 relates note:protected-pauses', 'note:protected-pauses used step:protect', 'note:protected-pauses used step:takes', 'note:protected-pauses used test:VC-01', 'note:protected-pauses used question:Q-01', 'note:f-approve derived thread:th-video-terms']) assert.ok(e.includes(x), x);
  assert.equal(JSON.stringify(rows).includes('linic'), false);
  assert.ok(rows.edges.every((x) => [x.from, x.to].every((id) => rows.nodes.some((n) => n.id === id))));
  const pl = G.place(rows);
  assert.deepEqual(pl, G.place(rows));
  const boxes = Object.values(pl);
  for (const [i, a] of boxes.entries()) for (const b of boxes.slice(i + 1)) assert.ok(Math.abs(a.x - b.x) >= (a.w + b.w) / 2 || Math.max(a.y - a.r, b.y - b.r) >= Math.min(a.y + a.r + 15, b.y + b.r + 15));
  assert.ok(pl['note:protected-pauses'].r > pl['question:Q-01'].r, 'more links, larger dot');
  const seen = new Set(); let id = G.walk(rows, pl, null, 'Home');
  while (!seen.has(id)) { seen.add(id); id = G.walk(rows, pl, id, 'ArrowRight'); }
  assert.equal(seen.size, rows.nodes.length);
  const near = G.shown(rows, { around: 'note:episode-13' });
  assert.deepEqual(near.nodes.map((n) => n.id), ['note:episode-13', 'note:protected-pauses']);
  assert.ok(G.shown(rows, { tag: 'cuts' }).nodes.some((n) => n.id === 'step:takes'));
  note(d, 'One more', '[[Episode 13]]');
  const more = G.graphRows(d, p, { questions: d.brainQuestions.video }), pl2 = G.place(more, pl);
  for (const n of more.nodes) if (pl[n.id]) assert.deepEqual([pl2[n.id].x, pl2[n.id].y], [pl[n.id].x, pl[n.id].y]);
  const many = { nodes: Array.from({ length: 150 }, (_, i) => ({ id: `note:${i}`, name: `Note number ${i}`, kind: 'note' })), edges: Array.from({ length: 149 }, (_, i) => ({ from: `note:${i}`, to: `note:${Math.floor(i / 4)}`, rel: 'relates' })) };
  const t = performance.now(); G.place(many); assert.ok(performance.now() - t < 1500);
});
