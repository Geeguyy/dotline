// The workflow of a project, left to right in the order it runs, wrapped into rows when the width ends.
// It reads the same fixture as the canvas: a node's y is its place along the flow (column here), its x its lane (0 main, 1 below).
// A loop is a frame around its columns and is never split over two rows; a branch goes down to the lane below;
// a label stands beside its line, never on it. Narrower than NARROW, the vertical graph of ui/graph.js is drawn instead.
// Steps are buttons: Tab moves through them, Enter opens one.
import { h } from './dom.js';
import { icon } from './icons.js';
import { miniGraph } from './graph.js';
import { w } from '../words.js';

const NW_MIN = 132, NW_MAX = 176, NH = 46, GAP = 34, LANE_GAP = 26, ROW_GAP = 44, GROUP_TOP = 30, PAD = 12, NARROW = 600;

let ctx2d;
function textWidth(s) {
  ctx2d ??= document.createElement('canvas').getContext('2d');
  ctx2d.font = `12px ${getComputedStyle(document.body).fontFamily}`;
  return ctx2d.measureText(s).width;
}

export function flowGraph(graph, nodeTypes, opts) {
  const wrap = h('div', { class: 'flow', role: 'group', 'aria-label': w('ov.graph') });
  if (!graph.nodes.length) return wrap;
  let lastW = 0;
  const ro = new ResizeObserver(() => {
    const W = Math.floor(wrap.clientWidth);
    if (!W || Math.abs(W - lastW) < 2) return;
    lastW = W;
    const had = wrap.contains(document.activeElement) ? document.activeElement.dataset?.node : null;
    draw(wrap, graph, nodeTypes, opts, W);
    if (had) wrap.querySelector(`[data-node="${had}"]`)?.focus({ preventScroll: true });
  });
  ro.observe(wrap);
  return wrap;
}

function draw(wrap, graph, nodeTypes, opts, W) {
  while (wrap.firstChild) wrap.firstChild.remove();
  wrap.style.height = '';
  if (W < NARROW) { wrap.classList.add('vertical'); wrap.append(miniGraph(graph, nodeTypes, opts)); return; }
  wrap.classList.remove('vertical');
  const L = layout(graph, W);
  wrap.style.height = `${L.height}px`;

  const frames = graph.groups.map((g) => {
    const f = L.groups[g.id];
    const exit = graph.edges.find((e) => e.from === g.id && e.label);
    const el = h('div', { class: 'fgrp', 'data-group': g.id, title: `${g.label} · ${w('ev.step.limitVal', { max: g.limit?.maxItems, retries: g.limit?.retries })}` },
      h('span', { class: 'gl' }, icon('loop'), g.label), exit ? h('span', { class: 'gx' }, exit.label, icon('next')) : null);
    Object.assign(el.style, { left: `${f.x}px`, top: `${f.y}px`, width: `${f.w}px`, height: `${f.h}px` });
    return el;
  });

  const { flags = {}, selected, onPick } = opts;
  const nodes = graph.nodes.map((n) => {
    const t = nodeTypes[n.type] ?? { word: n.type, icon: 'todo' };
    const flag = flags[n.id];
    const p = L.nodes[n.id];
    const b = h('button', {
      type: 'button', class: `fnode t-${n.type} ${flag ? 'block' : ''} ${selected === n.id ? 'sel' : ''}`, 'data-node': n.id,
      'aria-label': `${n.name}, ${t.word}${flag ? `. ${flag}` : ''}`, title: flag ? `${n.name}: ${flag}` : `${n.name} · ${t.word}`,
      'aria-pressed': selected === n.id ? 'true' : 'false',
      onClick: (e) => onPick(n, e.currentTarget),
    }, h('span', { class: 'ti' }, icon(t.icon)), h('span', { class: 'nm' }, n.name), flag ? h('span', { class: 'flag' }, icon('warn')) : null);
    Object.assign(b.style, { left: `${p.x}px`, top: `${p.y}px`, width: `${L.nw}px`, height: `${NH}px` });
    return b;
  });

  const svg = h('svg:svg', { class: 'fedges', 'aria-hidden': 'true', width: W, height: L.height, viewBox: `0 0 ${W} ${L.height}` });
  const lines = h('svg:g'), labels = h('svg:g');
  svg.append(lines, labels);
  const R = 6;
  for (const e of graph.edges) {
    if (e.kind === 'data') continue;
    const a = L.box(e.from), b = L.box(e.to);
    if (!a || !b) continue;
    const cls = e.kind === 'branch' ? 'branch' : '';
    let d, arrow, lbl;
    if (a.col === b.col && !a.group) { // straight down to the lane below
      const x = a.x + a.w / 2, y1 = a.y + a.h, y2 = b.y;
      d = `M${x} ${y1} V${y2 - 6}`;
      arrow = `M${x} ${y2} l-3.5 -6 h7z`;
      if (e.label) lbl = { x: x + 8, y: (y1 + y2) / 2 + 4, anchor: 'start', text: e.label };
    } else if (a.row === b.row) {
      const x1 = a.x + a.w, y1 = a.mid, x2 = b.x, y2 = b.mid;
      if (Math.abs(y1 - y2) < 1) d = `M${x1} ${y1} H${x2 - 6}`;
      else {
        const xm = Math.round(x1 + Math.min(18, (x2 - x1) / 2));
        const s = Math.sign(y2 - y1);
        d = `M${x1} ${y1} H${xm - R} Q${xm} ${y1} ${xm} ${y1 + s * R} V${y2 - s * R} Q${xm} ${y2} ${xm + R} ${y2} H${x2 - 6}`;
      }
      arrow = `M${x2} ${y2} l-6 -3.5 v7z`;
      if (e.label && !a.group) lbl = { x: (x1 + x2) / 2, y: Math.min(y1, y2) - 7, anchor: 'middle', text: e.label };
    } else { // end of a row to the start of the next: out to the right, back along the gap between the rows, in from the left
      const x1 = a.x + a.w, y1 = a.mid, x2 = b.x, y2 = b.mid;
      const out = Math.min(x1 + 16, W - 2), back = b.groupLeft - 14, yg = a.rowBottom + ROW_GAP / 2;
      d = `M${x1} ${y1} H${out - R} Q${out} ${y1} ${out} ${y1 + R} V${yg - R} Q${out} ${yg} ${out - R} ${yg} H${back + R} Q${back} ${yg} ${back} ${yg + R} V${y2 - R} Q${back} ${y2} ${back + R} ${y2} H${x2 - 6}`;
      arrow = `M${x2} ${y2} l-6 -3.5 v7z`;
      if (e.label && !a.group) lbl = { x: (out + back) / 2, y: yg - 6, anchor: 'middle', text: e.label };
    }
    lines.append(h('svg:path', { d, class: cls }), h('svg:path', { d: arrow, class: 'arrow' }));
    if (lbl) labels.append(h('svg:text', { x: lbl.x, y: lbl.y, class: 'lbl', 'text-anchor': lbl.anchor }, lbl.text));
  }
  wrap.append(...frames, svg, ...nodes);
}

// Where every step and frame stands for a width W. Rows are balanced: as few as fit, then as even as they can be.
export function layout(graph, W) {
  const cols = Math.max(...graph.nodes.map((n) => n.y)) + 1;
  const colNodes = Array.from({ length: cols }, (_, c) => graph.nodes.filter((n) => n.y === c));
  const groupAt = {};
  for (const g of graph.groups) {
    const ys = graph.nodes.filter((n) => g.nodes.includes(n.id)).map((n) => n.y);
    g._c0 = Math.min(...ys); g._c1 = Math.max(...ys);
    for (let c = g._c0; c <= g._c1; c++) groupAt[c] = g;
  }
  const colOfId = (id) => graph.nodes.find((n) => n.id === id)?.y ?? graph.groups.find((g) => g.id === id)?._c1;
  const laneOfId = (id) => graph.nodes.find((n) => n.id === id)?.x ?? 0;
  // the gap after column c is wider where a labelled line runs along it
  const gapAfter = Array.from({ length: cols }, () => GAP);
  for (const e of graph.edges) {
    if (e.kind === 'data' || !e.label || graph.groups.some((g) => g.id === e.from)) continue;
    const c = colOfId(e.from), c2 = colOfId(e.to);
    if (c2 === c + 1 && laneOfId(e.to) === 0) gapAfter[c] = Math.max(gapAfter[c], Math.ceil(textWidth(e.label)) + 26);
  }
  // units that may not be split over two rows: one column, or the columns of one loop
  const units = [];
  for (let c = 0; c < cols;) {
    const g = groupAt[c];
    const c1 = g ? g._c1 : c;
    units.push({ c0: c, c1, group: g ?? null });
    c = c1 + 1;
  }
  const unitW = (u, nw) => { let s = 0; for (let c = u.c0; c <= u.c1; c++) s += nw + (c < u.c1 ? gapAfter[c] : 0); return s + (u.group ? 2 * PAD : 0); };
  const pack = (nw, limit) => {
    const rows = [[]]; let x = 0;
    for (const u of units) {
      const row = rows.at(-1);
      const add = (row.length ? gapAfter[row.at(-1).c1] : 0) + unitW(u, nw);
      if (row.length && x + add > limit) { rows.push([u]); x = unitW(u, nw); } else { row.push(u); x += add; }
    }
    return rows;
  };
  const rowFixed = (row) => row.reduce((s, u, i) => { let g = u.group ? 2 * PAD : 0; for (let c = u.c0; c < u.c1; c++) g += gapAfter[c]; return s + g + (i ? gapAfter[row[i - 1].c1] : 0); }, 0);
  const rowCols = (row) => row.reduce((s, u) => s + u.c1 - u.c0 + 1, 0);
  let rows = pack(NW_MIN, W);
  const fewest = rows.length;
  if (fewest > 1) {
    const total = pack(NW_MIN, Infinity)[0].reduce((s, u, i, r) => s + unitW(u, NW_MIN) + (i ? gapAfter[r[i - 1].c1] : 0), 0);
    for (let limit = Math.ceil(total / fewest); limit <= W; limit += 16) {
      const r = pack(NW_MIN, limit);
      if (r.length <= fewest) { rows = r; break; }
    }
  }
  const nw = Math.max(NW_MIN, Math.min(NW_MAX, ...rows.map((r) => Math.floor((W - rowFixed(r)) / rowCols(r)))));

  const nodes = {}, groups = {}, colX = [], colRow = [];
  const rowInfo = [];
  let top = 0;
  rows.forEach((row, ri) => {
    const hasGroup = row.some((u) => u.group);
    const lanes = Math.max(...row.flatMap((u) => { const out = []; for (let c = u.c0; c <= u.c1; c++) out.push(...colNodes[c].map((n) => n.x)); return out; })) + 1;
    const gTop = hasGroup ? GROUP_TOP : 0;
    const laneY = (lane) => top + gTop + lane * (NH + LANE_GAP);
    const height = gTop + lanes * NH + (lanes - 1) * LANE_GAP + (hasGroup ? PAD : 0);
    let x = 0;
    row.forEach((u, i) => {
      if (i) x += gapAfter[row[i - 1].c1];
      const x0 = x;
      if (u.group) x += PAD;
      for (let c = u.c0; c <= u.c1; c++) {
        colX[c] = x; colRow[c] = ri;
        for (const n of colNodes[c]) nodes[n.id] = { x, y: laneY(n.x), lane: n.x, col: c, row: ri };
        x += nw + (c < u.c1 ? gapAfter[c] : 0);
      }
      if (u.group) { x += PAD; groups[u.group.id] = { x: x0, y: top, w: x - x0, h: height, col: u.c1, c0: u.c0, row: ri }; }
    });
    rowInfo.push({ top, height, mainMid: laneY(0) + NH / 2 });
    top += height + ROW_GAP;
  });
  const height = top - ROW_GAP;
  const box = (id) => {
    if (nodes[id]) {
      const n = nodes[id], g = groupAt[n.col];
      return { x: n.x, y: n.y, w: nw, h: NH, mid: n.y + NH / 2, col: n.col, row: n.row, rowBottom: rowInfo[n.row].top + rowInfo[n.row].height, groupLeft: g && g._c0 === n.col ? groups[g.id].x : n.x };
    }
    if (groups[id]) {
      const f = groups[id];
      return { x: f.x, y: f.y, w: f.w, h: f.h, mid: rowInfo[f.row].mainMid, col: f.col, row: f.row, rowBottom: f.y + f.h, group: true, groupLeft: f.x };
    }
    return null;
  };
  return { nodes, groups, nw, height, rows: rows.length, box };
}
