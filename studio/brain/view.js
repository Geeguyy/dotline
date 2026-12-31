// Draws the rows of markdown.js and graph.js. The page says what a press does and what a word is; nothing is read from the store here.
import { h } from '../ui/dom.js';
import { target } from './links.js';
import { labelOf, boundsOf, walk, beat } from './graph.js';

// notes: what this person may see · onNote(id) · onMake(title) for a title nobody has · line: the line a search led to
// · say: { missing, restricted, picture } words · level: the heading level the note's own first level gets on the page
export function markdownView(blocks, { notes = [], href, onNote, onMake, line = null, say, level = 2 }) {
  const kids = (list) => list.map((k) => {
    if (k.t === 'text') return k.text.includes('\n') ? k.text.replace(/\n/g, ' ') : k.text;
    if (k.t === 'code') return h('code', null, k.text);
    if (k.t === 'strong' || k.t === 'em') return h(k.t, null, kids(k.kids));
    if (k.t === 'link') return h('a', { href: k.href, target: '_blank', rel: 'noopener noreferrer' }, kids(k.kids));
    if (k.t === 'pic') return h('span', { class: 'md-pic' }, `${say.picture} ${k.alt}`.trim());
    const x = target(notes, k.target);
    if (x.note) return h('a', { class: 'md-note', href: href(x.note.id), onClick: onNote ? (e) => onNote(x.note.id, e) : null }, x.note.name);
    if (x.restricted) return h('span', { class: 'md-lost' }, say.restricted);
    return onMake ? h('button', { type: 'button', class: 'md-lost link', title: say.missing, onClick: () => onMake(x.missing) }, x.missing) : h('span', { class: 'md-lost', title: say.missing }, x.missing);
  });
  const mark = (b, last = b.line) => ({ 'data-line': String(b.line), ...(line != null && line >= b.line && line <= last ? { class: 'md-here' } : {}) });
  const out = [];
  for (let i = 0; i < blocks.length; i++) {
    const b = blocks[i];
    const ends = b.line + (b.kids ?? []).filter((k) => k.t === 'text' && k.text === '\n').length;
    if (b.t === 'h') out.push(h(`h${Math.min(6, b.level + level - 1)}`, { ...mark(b), id: `md-${b.id}` }, kids(b.kids)));
    else if (b.t === 'p' || b.t === 'quote') out.push(h(b.t === 'p' ? 'p' : 'blockquote', mark(b, ends), kids(b.kids)));
    else if (b.t === 'code') out.push(h('pre', mark(b), h('code', null, b.text)));
    else if (b.t === 'hr') out.push(h('hr'));
    else if (b.t === 'front') out.push(h('dl', { class: 'md-front' }, b.rows.map((r) => [h('dt', null, r.key), h('dd', null, r.value)])));
    else if (b.t === 'table') out.push(h('table', mark(b, b.line + 1 + b.rows.length), h('thead', null, h('tr', null, b.head.map((c) => h('th', null, kids(c))))), h('tbody', null, b.rows.map((r) => h('tr', null, r.map((c) => h('td', null, kids(c))))))));
    else {
      const list = h(b.mark ? 'ol' : 'ul', b.mark ? { start: String(parseInt(b.mark, 10)) } : null);
      for (; blocks[i]?.t === 'li' && !!blocks[i].mark === !!b.mark; i++) { const x = blocks[i]; list.append(h('li', { ...mark(x), 'data-depth': String(x.depth) }, x.done == null ? null : h('input', { type: 'checkbox', checked: x.done, disabled: true }), kids(x.kids))); }
      i--;
      out.push(list);
    }
  }
  return h('div', { class: 'md' }, out);
}

// rows: what is shown (graph.js shown) · places: of the whole project; a dot that is dragged keeps its new place there · view: { k, x, y }
// zoom and shift, kept by the page · at: the chosen node's id · words: { kind(n), rel(r), label } · onOpen(node).
// Point at a dot and only what it is tied to stays bright. Drag a dot, drag the ground to move, wheel to zoom. One stop of the Tab key;
// the arrows go from node to node, Enter opens.
export function graphView(rows, places, { at = null, words, onOpen, view = { k: 1, x: 0, y: 0 } }) {
  const box = boundsOf(places, rows.nodes.map((n) => n.id)), first = rows.nodes.some((n) => n.id === at) ? at : walk(rows, places, null, 'Home');
  const near = new Map(rows.nodes.map((n) => [n.id, new Set([n.id])]));
  for (const e of rows.edges) { near.get(e.from)?.add(e.to); near.get(e.to)?.add(e.from); }
  const lines = rows.edges.map((e) => ({ e, el: h('svg:line', { class: `bg-line ${e.rel}` }, h('svg:title', null, words.rel(e.rel))) }));
  const els = new Map();
  let lit = null, held = null, moved = false;
  const draw = () => {
    for (const { e, el } of lines) { const a = places[e.from], b = places[e.to]; el.setAttribute('x1', a.x); el.setAttribute('y1', a.y); el.setAttribute('x2', b.x); el.setAttribute('y2', b.y); }
    for (const n of rows.nodes) els.get(n.id).setAttribute('transform', `translate(${places[n.id].x} ${places[n.id].y})`);
  };
  const light = (id) => {
    lit = id;
    const on = id ?? at, set = near.get(on);
    svg.setAttribute('class', `brain-graph${id ? ' dim' : ''}`);
    for (const { e, el } of lines) el.setAttribute('class', `bg-line ${e.rel}${set && (e.from === on || e.to === on) ? ' on' : ''}`);
    for (const n of rows.nodes) els.get(n.id).setAttribute('class', `bg-node ${n.kind} ${n.state ?? ''}${n.id === at ? ' at' : ''}${set?.has(n.id) ? ' near' : ''}`);
  };
  const dots = rows.nodes.map((n) => {
    const q = places[n.id];
    const el = h('svg:g', { class: 'bg-node', role: 'button', tabindex: n.id === first ? '0' : '-1', 'data-node': n.id, 'aria-label': `${n.name}, ${words.kind(n)}`,
      onClick: () => { if (!moved) onOpen(n); },
      onPointerenter: () => { if (!held) light(n.id); }, onPointerleave: () => { if (!held) light(null); },
      onPointerdown: (e) => { e.stopPropagation(); drag(e, n.id); },
      onFocus: () => light(n.id), onBlur: () => { if (!held) light(null); },
      onKeydown: (e) => {
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); return onOpen(n); }
        if (!/^(Arrow|Home$|End$)/.test(e.key)) return;
        e.preventDefault();
        const to = els.get(walk(rows, places, n.id, e.key));
        el.setAttribute('tabindex', '-1'); to.setAttribute('tabindex', '0'); to.focus();
      } },
      h('svg:title', null, `${n.name} · ${words.kind(n)}`), h('svg:circle', { class: 'bg-hit', r: q.r + 7 }), h('svg:circle', { class: 'bg-dot', r: q.r }), h('svg:text', { y: q.r + 13, 'text-anchor': 'middle' }, labelOf(n)));
    els.set(n.id, el);
    return el;
  });
  const world = h('svg:g', null, h('svg:g', { 'aria-hidden': 'true' }, lines.map((l) => l.el)), dots);
  const svg = h('svg:svg', { class: 'brain-graph', viewBox: `${box.x} ${box.y} ${box.w} ${box.h}`, role: 'group', 'aria-label': words.label, onPointerdown: (e) => pan(e) }, world);
  const put = () => world.setAttribute('transform', `translate(${view.x} ${view.y}) scale(${view.k})`);
  const spot = (e) => { const m = svg.getScreenCTM(); return { x: (e.clientX - m.e) / m.a, y: (e.clientY - m.f) / m.d }; };
  // zoom round a point, so what is under the hand stays under it
  const zoom = (f, p = { x: box.x + box.w / 2, y: box.y + box.h / 2 }) => { const k = Math.min(4, Math.max(0.4, view.k * f)), s = k / view.k; Object.assign(view, { x: p.x - (p.x - view.x) * s, y: p.y - (p.y - view.y) * s, k }); put(); };
  const follow = (e, move, end) => {
    const up = () => { removeEventListener('pointermove', move); removeEventListener('pointerup', up); removeEventListener('pointercancel', up); end?.(); };
    addEventListener('pointermove', move); addEventListener('pointerup', up); addEventListener('pointercancel', up);
  };
  function pan(e) {
    if (e.button) return;
    let was = spot(e);
    follow(e, (m) => { const p = spot(m); view.x += p.x - was.x; view.y += p.y - was.y; was = p; put(); });
  }
  // the dot goes with the hand and its neighbours are drawn along, as long as it is held
  function drag(e, id) {
    if (e.button) return;
    const from = { x: e.clientX, y: e.clientY }, calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const N = rows.nodes.map((n) => ({ id: n.id, x: places[n.id].x, y: places[n.id].y, fixed: n.id === id || calm })), by = new Map(N.map((n) => [n.id, n])), E = rows.edges.map((x) => [by.get(x.from), by.get(x.to)]);
    moved = false;
    const step = () => { if (!held || !svg.isConnected) return; beat(N, E, 5); for (const n of N) Object.assign(places[n.id], { x: n.x, y: n.y }); draw(); requestAnimationFrame(step); };
    follow(e, (m) => {
      if (!moved && Math.hypot(m.clientX - from.x, m.clientY - from.y) < 4) return;
      const p = spot(m);
      Object.assign(by.get(id), { x: (p.x - view.x) / view.k, y: (p.y - view.y) / view.k });
      if (!moved) { moved = true; held = id; light(id); step(); }
    }, () => { held = null; if (moved) light(null); setTimeout(() => { moved = false; }, 0); });
  }
  svg.addEventListener('wheel', (e) => { e.preventDefault(); zoom(Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0016)), spot(e)); }, { passive: false });
  draw(); put(); light(null);
  svg.zoom = zoom; svg.fit = () => { Object.assign(view, { k: 1, x: 0, y: 0 }); const b = boundsOf(places, rows.nodes.map((n) => n.id)); Object.assign(box, b); svg.setAttribute('viewBox', `${b.x} ${b.y} ${b.w} ${b.h}`); put(); };
  return svg;
}
