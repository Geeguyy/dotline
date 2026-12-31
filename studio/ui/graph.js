// The small graph of the Overview. It draws the project's real graph fixture (nodes, edges, groups) top to bottom, by the lane (x) and row (y)
// the fixture gives; the workflow canvas edits the same numbers. Steps are buttons: Tab moves through them, Enter opens one.
import { h } from './dom.js';
import { icon } from './icons.js';
import { w } from '../words.js';

const ROW = 52;      // row pitch
const NODE_H = 38;
const GROUP_TOP = 26; // room for the loop's label
const GROUP_PAD = 10;

export function miniGraph(graph, nodeTypes, { flags = {}, selected, onPick }) {
  const wrap = h('div', { class: 'mini', role: 'group', 'aria-label': w('ov.graph') });
  if (!graph.nodes.length) return wrap;

  // rows → top in px; a loop group takes extra room above its first row and below its last
  const maxRow = Math.max(...graph.nodes.map((n) => n.y));
  const firstOf = {}, lastOf = {};
  for (const g of graph.groups) {
    const ys = graph.nodes.filter((n) => g.nodes.includes(n.id)).map((n) => n.y);
    firstOf[Math.min(...ys)] = g; lastOf[Math.max(...ys)] = g;
  }
  const top = [];
  let y = 0;
  for (let r = 0; r <= maxRow; r++) {
    if (firstOf[r]) y += GROUP_TOP;
    top[r] = y;
    y += ROW;
    if (lastOf[r]) y += GROUP_PAD;
  }
  const height = y - (ROW - NODE_H);
  wrap.style.height = `${height}px`;
  const lanes = Math.max(...graph.nodes.map((n) => n.x)) + 1;
  const laneLeft = (x) => (lanes === 1 ? 0 : x === 0 ? 0 : 65);
  const laneWidth = (x) => (lanes === 1 ? 100 : x === 0 ? 57 : 35);

  const svg = h('svg:svg', { class: 'edges', 'aria-hidden': 'true' });
  const frames = graph.groups.map((g) => {
    const ns = graph.nodes.filter((n) => g.nodes.includes(n.id));
    const r0 = Math.min(...ns.map((n) => n.y)), r1 = Math.max(...ns.map((n) => n.y));
    const el = h('div', { class: 'grp', title: `${g.label} · ${w('ev.step.limitVal', { max: g.limit?.maxItems, retries: g.limit?.retries })}` },
      h('span', { class: 'gl' }, icon('loop'), g.label));
    el.style.top = `${top[r0] - GROUP_TOP + 2}px`;
    el.style.height = `${top[r1] - top[r0] + NODE_H + GROUP_TOP + GROUP_PAD - 6}px`;
    el.style.left = '-8px';
    el.style.right = '-8px';
    el.dataset.group = g.id;
    return el;
  });

  const nodes = graph.nodes.map((n) => {
    const t = nodeTypes[n.type] ?? { word: n.type, icon: 'todo' };
    const flag = flags[n.id];
    const b = h('button', {
      type: 'button', class: `node t-${n.type} ${flag ? 'block' : ''} ${selected === n.id ? 'sel' : ''}`, 'data-node': n.id,
      'aria-label': `${n.name}, ${t.word}${flag ? `. ${flag}` : ''}`, title: flag ? `${n.name}: ${flag}` : `${n.name} · ${t.word}`,
      'aria-pressed': selected === n.id ? 'true' : 'false',
      onClick: (e) => onPick(n, e.currentTarget),
    }, h('span', { class: 'ti' }, icon(t.icon)), h('span', { class: 'nm' }, n.name), flag ? h('span', { class: 'flag' }, icon('warn')) : null);
    b.style.top = `${top[n.y]}px`;
    b.style.left = `${laneLeft(n.x)}%`;
    b.style.width = `${laneWidth(n.x)}%`;
    return b;
  });

  wrap.append(...frames, svg, ...nodes);

  // edges are drawn once the steps have a size, and again when the column changes width
  const draw = () => {
    const W = wrap.clientWidth;
    if (!W) return;
    svg.setAttribute('width', W);
    svg.setAttribute('height', height);
    svg.setAttribute('viewBox', `0 0 ${W} ${height}`);
    while (svg.firstChild) svg.firstChild.remove();
    const box = (id) => {
      const el = wrap.querySelector(`[data-node="${id}"]`) ?? wrap.querySelector(`[data-group="${id}"]`);
      if (!el) return null;
      return { x: el.offsetLeft, y: el.offsetTop, w: el.offsetWidth, h: el.offsetHeight };
    };
    for (const e of graph.edges) {
      if (e.kind === 'data') continue;
      const a = box(e.from), b = box(e.to);
      if (!a || !b) continue;
      let d, lx, ly;
      if (Math.abs(a.y - b.y) < 4) { // same row: side by side
        const x1 = a.x + a.w, x2 = b.x, yy = a.y + a.h / 2;
        d = `M${x1} ${yy} H${x2 - 6}`;
        lx = x2 + 2; ly = b.y - 4;
        svg.append(h('svg:path', { d, class: e.kind === 'branch' ? 'branch' : '' }), h('svg:path', { class: 'arrow', d: `M${x2} ${yy} l-6 -3.5 v7z` }));
      } else {
        const x1 = a.x + a.w / 2, y1 = a.y + a.h, x2 = b.x + b.w / 2, y2 = b.y;
        const mid = y2 - 8;
        d = Math.abs(x1 - x2) < 2 ? `M${x1} ${y1} V${y2 - 6}` : `M${x1} ${y1} V${mid - 4} Q${x1} ${mid} ${x1 + Math.sign(x2 - x1) * 4} ${mid} H${x2 - Math.sign(x2 - x1) * 4} Q${x2} ${mid} ${x2} ${mid + 4} V${y2 - 6}`;
        lx = x1 - 6; ly = (y1 + y2) / 2 + 4;
        svg.append(h('svg:path', { d, class: e.kind === 'branch' ? 'branch' : '' }), h('svg:path', { class: 'arrow', d: `M${x2} ${y2} l-3.5 -6 h7z` }));
      }
      if (e.label) svg.append(h('svg:text', { x: lx, y: ly, class: 'lbl', 'text-anchor': Math.abs(a.y - b.y) < 4 ? 'start' : 'end' }, e.label));
    }
  };
  const ro = new ResizeObserver(draw);
  ro.observe(wrap);
  return wrap;
}
