// Charts drawn here, no library. Every chart has a label for the screen reader, a value on hover and on focus,
// and each mark is a button that opens the row it stands for. The caller adds the headline and the table of values.
import { h } from './dom.js';

const PAD_L = 48, PAD_B = 22, PAD_T = 10;

function niceTop(max, ticks = 3) {
  if (max <= 0) return { top: 1, step: 1 };
  const raw = max / ticks;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw);
  return { top: Math.ceil(max / step) * step, step };
}

function frame({ label, height }) {
  const box = h('div', { class: 'chart' });
  const tip = h('div', { class: 'chart-tip', hidden: true, role: 'tooltip' });
  const svg = h('svg:svg', { role: 'img', 'aria-label': label });
  box.append(svg, tip);
  const clearSvg = () => { while (svg.firstChild) svg.firstChild.remove(); };
  const setSize = (W) => { svg.setAttribute('viewBox', `0 0 ${W} ${height}`); svg.setAttribute('height', height); };
  return { box, tip, svg, clearSvg, setSize };
}

function axes(svg, { W, height, top, step, yFmt, plotH }) {
  const yOf = (v) => PAD_T + plotH - (v / top) * plotH;
  for (let v = 0; v <= top + 1e-9; v += step) {
    svg.append(h('svg:line', { class: 'grid', x1: PAD_L, x2: W, y1: yOf(v), y2: yOf(v) }),
      h('svg:text', { class: 'axis', x: PAD_L - 6, y: yOf(v) + 4, 'text-anchor': 'end' }, yFmt(v)));
  }
  return yOf;
}

function hitFor(svg, tip, { x, wdt, y0, hgt, text, key, onPick, item, anchorY }) {
  const hit = h('svg:rect', { class: 'hit', 'data-key': key, x, y: y0, width: wdt, height: hgt, tabindex: '0', role: 'button', 'aria-label': text });
  const show = () => { tip.textContent = text; tip.hidden = false; tip.style.left = `${x + wdt / 2}px`; tip.style.top = `${anchorY - 6}px`; };
  hit.addEventListener('mouseenter', show);
  hit.addEventListener('focus', show);
  hit.addEventListener('mouseleave', () => { tip.hidden = true; });
  hit.addEventListener('blur', () => { tip.hidden = true; });
  if (onPick) {
    hit.addEventListener('click', (e) => onPick(item, e.currentTarget));
    hit.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onPick(item, e.currentTarget); } });
  }
  svg.append(hit);
}

// items: [{ key, label, ms, ok, tip }], oldest first · height is the time it took; what did not pass is a ring, so colour is not all that says it
export function dotChart(items, { label, onPick, height = 168 }) {
  const f = frame({ label, height }), R = 4.5;
  const drawIt = () => {
    const W = f.box.clientWidth;
    if (W <= 0) return;
    f.clearSvg(); f.setSize(W);
    const plotW = W - PAD_L, plotH = height - PAD_B - PAD_T, { top, step } = niceTop(Math.max(3, ...items.map((d) => d.ms)));
    const yOf = axes(f.svg, { W, height, top, step, yFmt: (v) => (top >= 1000 ? `${+(v / 1000).toFixed(2)} s` : `${v} ms`), plotH });
    const slot = Math.min(plotW / items.length, 72), room = Math.ceil(64 / slot); // a day label needs about 60 px, or the labels touch
    let named = -room;
    items.forEach((d, i) => {
      const cx = PAD_L + slot * i + slot / 2, cy = yOf(d.ms);
      if (d.label !== items[i - 1]?.label && i - named >= room) { named = i; f.svg.append(h('svg:text', { class: 'axis', x: cx, y: height - 6, 'text-anchor': i ? 'middle' : 'start', ...(i ? {} : { x: PAD_L }) }, d.label)); }
      f.svg.append(h('svg:circle', { class: `ran ${d.ok ? 'ok' : 'bad'}`, cx, cy, r: R }));
      hitFor(f.svg, f.tip, { x: cx - slot / 2, wdt: slot, y0: PAD_T, hgt: plotH, text: d.tip, key: d.key, onPick, item: d, anchorY: cy - R });
    });
  };
  new ResizeObserver(drawIt).observe(f.box);
  return f.box;
}

// a table of the values for the screen reader (and for the tests that compare the screen with the rows)
export function srTable(caption, head, rows, cls = '') {
  return h('table', { class: `sr chart-data ${cls}` }, h('caption', null, caption),
    h('thead', null, h('tr', null, head.map((x) => h('th', { scope: 'col' }, x)))),
    h('tbody', null, rows.map((r) => h('tr', null, r.map((x) => h('td', null, x))))));
}
