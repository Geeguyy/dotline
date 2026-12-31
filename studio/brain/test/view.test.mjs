// The two drawings on a stand-in for the page: only what they build is read, not how it looks.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';

class Node { constructor(tag) { this.tag = tag; this.kids = []; this.attrs = {}; this.on = {}; } append(...k) { this.kids.push(...k); } setAttribute(k, v) { this.attrs[k] = String(v); } addEventListener(k, f) { this.on[k] = f; } focus() { Node.at = this; } get text() { return this.data ?? this.kids.map((k) => k.text).join(''); } all(f) { return [...(f(this) ? [this] : []), ...this.kids.flatMap((k) => k.all(f))]; } }
globalThis.Node = Node;
globalThis.document = { createElement: (t) => new Node(t), createElementNS: (_, t) => new Node(t), createTextNode: (s) => Object.assign(new Node('#text'), { data: s }) };
const { markdownView, graphView } = await import('../view.js');
const { parse } = await import('../markdown.js');
const G = await import('../graph.js');
const { has } = await import('../../words.js');

test('a note is drawn as words, links and lists, and marks the line a search led to', () => {
  const made = [], el = markdownView(parse('# T\n\nSee [[@a]] and [[New]] and [[@gone]]\n\n1. one\n2. two\n\n![x](http://e.vil/p.png)<img src=x>'), { notes: [{ id: 'a', name: 'Note A' }], href: (id) => `#/${id}`, onMake: (t) => made.push(t), line: 5, say: { missing: 'none', restricted: 'Restricted note', picture: 'Picture not shown:' } });
  assert.equal(el.all((n) => n.tag === 'img').length, 0);
  assert.equal(el.all((n) => n.className === 'md-note')[0].attrs.href, '#/a');
  el.all((n) => n.tag === 'button')[0].on.click();
  assert.deepEqual([made, el.all((n) => n.className === 'md-here').map((n) => n.text)], [['New'], ['one']]);
  assert.match(el.text, /Restricted note.*Picture not shown: x<img src=x>/);
  assert.deepEqual([el.kids[0].tag, el.all((n) => n.tag === 'li').length], ['h2', 2]);
});
test('the graph has one Tab stop, and the arrows reach every node', () => {
  const rows = { nodes: ['a', 'b', 'c'].map((id) => ({ id: `note:${id}`, kind: 'note', name: id, state: 'approved' })), edges: [{ from: 'note:a', to: 'note:b', rel: 'relates' }] }, opened = [];
  const el = graphView(rows, G.place(rows), { at: 'note:a', words: { kind: () => 'note', rel: (r) => r, label: 'Graph' }, onOpen: (n) => opened.push(n.id) });
  const nodes = el.all((n) => n.attrs.role === 'button');
  assert.equal(nodes.filter((n) => n.attrs.tabindex === '0').length, 1);
  const seen = new Set(); let at = nodes.find((n) => n.attrs.tabindex === '0');
  for (let i = 0; i < 3; i++) { seen.add(at); at.on.keydown({ key: 'ArrowRight', preventDefault() {} }); at = Node.at; }
  assert.equal(seen.size, 3);
  at.on.keydown({ key: 'Enter', preventDefault() {} });
  assert.equal(opened.length, 1);
});
test('every reason these parts give has its words', () => {
  const src = ['brain', 'skills', 'runs', 'appws'].flatMap((dir) => fs.readdirSync(new URL(`../../${dir}/`, import.meta.url)).filter((f) => f.endsWith('.js')).map((f) => fs.readFileSync(new URL(`../../${dir}/${f}`, import.meta.url), 'utf8'))).join('\n');
  const keys = [...src.matchAll(/'((?:br|sk|bd|cx|rl|aw)\.[\w.-]+)'/g)].map((m) => m[1]);
  assert.ok(keys.length > 20);
  assert.deepEqual(keys.filter((k) => !has(k)), []);
});
