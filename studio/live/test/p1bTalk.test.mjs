// P1-B, part B on the pages, on a stand-in for the page: the talk is quiet, an answer comes in once, a note is a card until a person presses, and Brain says what it is for.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

class Node { constructor(tag) { this.tag = tag; this.kids = []; this.attrs = {}; this.on = {}; this.style = {}; this.dataset = {}; this.classList = { add: (c) => { this.attrs.class = `${this.attrs.class ?? this.className ?? ''} ${c}`; } }; } append(...k) { this.kids.push(...k); } setAttribute(k, v) { this.attrs[k] = String(v); } addEventListener(k, f) { this.on[k] = f; } focus() { Node.at = this; } get text() { return this.data ?? this.kids.map((k) => k?.text ?? '').join(' '); } all(f, out = []) { if (f(this)) out.push(this); for (const k of this.kids) k?.all?.(f, out); return out; } get textContent() { return this.text; } }
globalThis.Node = Node; globalThis.window = globalThis; globalThis.addEventListener ??= () => {}; globalThis.requestAnimationFrame = (f) => f(); globalThis.location ??= { hash: '' }; globalThis.localStorage ??= { getItem: () => null, setItem() {}, removeItem() {} }; globalThis.matchMedia ??= () => ({ matches: false, addEventListener() {} });
globalThis.document = { body: new Node('body'), documentElement: new Node('html'), activeElement: null, addEventListener() {}, getElementById: () => null, querySelector: () => null, querySelectorAll: () => [], createElement: (t) => new Node(t), createElementNS: (_, t) => new Node(t), createTextNode: (s) => Object.assign(new Node('#text'), { data: s }) };
const { ROWS } = await import('../../words.remember.js'), { messageList, cameNow } = await import('../../playground/chat.js'), { noteNow, pressOf } = await import('../noteCard.js'), { rowsFor, triggerAt } = await import('../../context/picker.js'), { pinRef, readRef } = await import('../../context/refs.js'), { w } = await import('../../words.js');
const src = (f) => fs.readFileSync(new URL(`../../${f}`, import.meta.url), 'utf8');

const NOTE = { name: 'Product claims', kind: 'constraint', text: 'No invented discounts.', state: 'open', approver: null, renews: null, near: [], skills: [] };
const world = (items, more = {}) => { const p = { id: 'p', company: 'co', graph: 'g', roles: { 1: 'owner' }, owner: 1, live: {}, name: 'P' }, t = { id: 't', project: 'p', items }; const d = { live: true, me: 1, company: 'co', companies: [], people: { 1: { id: 1, name: 'the owner', companies: ['co'] }, agent: { id: 'agent', name: 'Architect' } }, projects: { p }, threads: { t }, agentRuns: [{ id: 'R-1' }], nodeTypes: {}, graphs: { g: { nodes: [], groups: [], edges: [] } }, brain: {}, skills: {}, files: {}, tools: {}, ...more }; return { d, p, t, ctx: { d, p, route: { company: 'co', page: 'playground' }, redraw() {}, remember(m) { this.kept = m.id; } } }; };
const mine = (id, text) => ({ id, type: 'msg', who: 1, at: '2026-12-30T10:00:00Z', text, state: 'done', attachments: [] }), its = (id, text, live = {}) => ({ id, type: 'msg', who: 'agent', at: '2026-12-30T10:00:01Z', text, state: 'done', run: 'R-1', live: { run: 'R-1', ...live } });
const draw = (x) => { const root = new Node('root'); root.append(...messageList(x.ctx, x.t)); return root; }, id = (root, s) => root.all((n) => (n.attrs.id ?? n.id) === s)[0];

test('every new word is in both languages, with the same places, and takes the place of no other word', () => {
  const others = ['words.js', 'words.talk.js', 'words.testing.js', 'live/words.js', 'words.engineering.js', 'brain/words.js', 'context/words.js'].filter((f) => fs.existsSync(new URL(`../../${f}`, import.meta.url))).map(src).join('\n');
  for (const [k, x] of Object.entries(ROWS)) { assert.equal(x.length, 2, k); assert.ok(x[0] && x[1], k); assert.deepEqual(x[0].match(/\{\w+\}/g)?.sort(), x[1].match(/\{\w+\}/g)?.sort(), k); assert.doesNotMatch(x[0], /[\u0E00-\u0E7F]/); assert.ok(!others.includes(`'${k}':`), `${k} is a word already`); }
});
test('no message says Save to Brain: a named button waits on the message for the pointer or the keyboard, and it asks the agent about that very message', () => {
  const x = world([mine('m1', 'Never promise a discount.'), its('a1', 'Understood.')]), root = draw(x); assert.doesNotMatch(root.text, /Save to Brain|Save this to Brain/);
  const b = id(root, 'keep-m1'); assert.equal(b.attrs['aria-label'], w('nt.ask')); assert.ok(id(root, 'keep-a1')); b.on.click(); assert.equal(x.ctx.kept, 'm1');
  assert.match(src('p0-talk.css'), /\.msg:focus-within \.tk-tools \{ opacity: 1/); assert.equal(root.all((n) => n.attrs.id === 'sv-form').length, 0); for (const f of ['playground/chat.js', 'context/composer.js']) assert.doesNotMatch(src(f), /openForm|proposeForm|untested/, f);
});
test('“Not tested with this agent” stands in the chooser and nowhere under the words', () => { assert.match(src('live/chooser.js'), /'Not tested with this agent\.'/); assert.doesNotMatch(src('live/chooser.js') + src('start/new.js'), /-untested/); });
test('an answer that was waited for comes in once, with a fade that a second drawing goes on with; without a wait nothing moves', () => {
  const now = { id: 'now', passing: true, type: 'msg', who: 'agent', state: 'pending', text: '', at: '', live: {} }, t = { id: 'z', items: [mine('m1', 'x'), its('a1', 'old')] }; assert.equal(cameNow(t, 0).size, 0);
  assert.equal(cameNow({ ...t, items: [...t.items, now] }, 10).size, 0); const after = { ...t, items: [...t.items, mine('m2', 'y'), its('a2', 'new')] };
  assert.deepEqual([...cameNow(after, 1000)], [['a2', 0]]); assert.deepEqual([...cameNow(after, 1100)], [['a2', 100]]); assert.equal(cameNow(after, 1300).size, 0);
  assert.equal(cameNow({ ...t, items: [now] }, 2000).size, 0); assert.deepEqual([...cameNow({ ...t, items: [{ ...now, state: 'failed' }] }, 2001).keys()], ['now']); // a refusal comes the same way
  const css = src('p0-talk.css'); assert.match(css, /tk-in 180ms/); assert.match(css, /prefers-reduced-motion: reduce\) \{ \.tk-in \{ animation: none/);
});
test('while it works: the message, the dots and only what the server says; a failure has no dots and offers Retry', () => {
  const x = world([mine('now-me', 'Hello'), { id: 'now', passing: true, type: 'msg', who: 'agent', at: '2026-12-30T10:00:00Z', text: '', state: 'pending', live: {} }], { doing: { p: [{ key: 'read', state: 'done' }, { key: 'answer', state: 'running' }] } }), root = draw(x), pulse = (r) => r.all((n) => (n.attrs.class ?? n.className) === 'tk-pulse').length;
  assert.equal(pulse(root), 1); assert.match(root.text, /Hello/); assert.deepEqual(root.all((n) => n.attrs['data-doing'] || n.dataset.doing).length, 2);
  x.t.items[1] = { ...x.t.items[1], state: 'failed', replyTo: 'now-me', error: { kind: 'tool', what: 'No answer came', why: 'x', todo: 'y' } }; const failed = draw(x); assert.equal(pulse(failed), 0); assert.ok(id(failed, 'tk-retry'));
});
test('the card of a note: title, kind, words, source, and that nothing is saved yet; an approver is named where the press is no approval', () => {
  const x = world([mine('m1', 'remember this'), its('a1', 'Here.', { note: NOTE })]), root = draw(x), card = root.all((n) => n.attrs['data-kind'] === 'note')[0];
  for (const s of ['Product claims', 'Rule', 'No invented discounts.', 'Source', 'Nothing is saved yet.', 'Save & approve', 'Edit', 'Cancel', 'Pending']) assert.ok(card.text.includes(s), s); assert.ok(!id(root, 'keep-a1'));
  const other = draw(world([its('a1', '', { note: { ...NOTE, approver: 'Ann' } })])).text; assert.match(other, /Ann approves it/); assert.match(other, /Save for approval/); assert.doesNotMatch(other, /Save & approve/);
  assert.match(draw(world([its('a1', '', { note: { ...NOTE, state: 'cancelled', by: 'the owner', at: '2026-12-30T10:00:02Z' } })])).text, /Not saved/);
});
test('a note that is there already is renewed, shown before and after, unless a person wants a new one; the press sends what the card shows', () => {
  const n = { ...NOTE, renews: 'Claims', near: [{ name: 'Claims', seen: 'h1', text: 'Old.', to: 'Old. New.' }] }; let x = noteNow(n); assert.deepEqual(pressOf('R', x), { run: 'R', what: 'save', name: 'Product claims', kind: 'constraint', text: 'Old. New.', renews: 'Claims', seen: 'h1' });
  x = noteNow(n, { renews: null, name: ' Mine ' }); assert.deepEqual(pressOf('R', x), { run: 'R', what: 'save', name: 'Mine', kind: 'constraint', text: 'No invented discounts.' }); assert.equal(noteNow({ ...n, near: [] }).renews, null);
});
test('@ finds the messages of this talk; one goes with the words as what they point at', () => {
  const { d, p } = world([mine('m1', 'Never promise a discount.'), its('a1', 'Understood.')]), rows = rowsFor(d, p, triggerAt('@discount')); assert.deepEqual(rows.filter((r) => r.type === 'ref').map((r) => [r.ref.kind, r.ref.id]), [['msg', 'm1']]);
  assert.equal(readRef(d, p, pinRef(d, p, { kind: 'msg', id: 'm1' })).ok, true); assert.equal(readRef(d, p, { kind: 'msg', id: 'gone' }).ok, false); assert.match(src('live/at/playground/engine.js'), /'msg', 'brain', 'skill'/); assert.doesNotMatch(src('live/at/playground/engine.js'), /Only a step can go/);
});
test('a decision says how it stands: Pending with its Apply, then Applied or Declined', () => { assert.deepEqual(['pending', 'applied', 'declined'].map((k) => w(`pr.${k}`)), ['Pending', 'Applied', 'Declined']); assert.match(src('context/proposal.js'), /'data-pending'/); });
test('Brain with no note: what it keeps and two ways to a note, no word of Import on the live app; its filters have one height and their own chevron', () => {
  const page = src('brain/page.js'); assert.match(page, /'bn-new'/); assert.match(page, /'bn-tell'/); assert.match(page, /d\.live \? null : \[btn\(w\('br\.import'\)/); for (const k of ['bn.h', 'bn.what', 'bn.say', 'bn.none']) assert.doesNotMatch(ROWS[k][0], /import/i);
  const css = src('brain/brain.css'); assert.match(css, /\.br \.tst-filter \.select, \.br \.tst-filter \.input\.sm \{ height: 32px/); assert.match(css, /appearance: none; padding-right: 28px/);
});
