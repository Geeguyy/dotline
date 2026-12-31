// Tidy layout of a workflow graph, without a browser. Left to right (or top to bottom, one press in Tidy): steps in columns by
// the order they run, a Condition's paths in lanes under each other, a For each as a frame with its steps inside. When the whole
// flow would be too wide to read at once, it wraps into rows at the edge of a phase (never by shrinking the type).
// Steps a person placed keep their place (pos); everything else is laid out anew on every change.
// Works in abstract coordinates (main = the way the flow runs, cross = the way lanes stack) and turns them at the end.
import { flowEdges, groupOf, isLoopId, loopOf, nodeOf, pathsOf, unitOf, rankOver, phaseOf, defaultPath, inputsOf } from './graph.js';

export const M = {
  pad: 12, typeRow: 20, gap: 6, nameLine: 20, detail: 18, result: 22, resultRow: 18, path: 26,
  colGap: 56, laneGap: 24, rowGap: 40,
  frameHead: 52, framePad: 16, frameMinW: 320, foldW: 270, foldH: 96, emptyLoop: { w: 360, h: 150 },
  phaseTop: 32, phasePad: 14, phaseGap: 32, margin: 24, portY: 46,
  wrap: 1720, wrapTb: 900,
};
const WIDTH = { input: 180, file: 180, output: 180, code: 208, human: 208, agent: 220, tool: 220, branch: 228, check: 240 }; // check: “Checked by dotline and your AI” has to be read whole
const CH = 8.3; // average width of a letter of a name at 15 px, a little generous so a name never needs a third line

export const nameLines = (n, w = WIDTH[n.type] ?? 212) => Math.min(2, Math.max(1, Math.ceil((n.name?.length ?? 0) * CH / (w - 2 * M.pad))));

// the size of a step as drawn: as large as what it carries
export function nodeSize(n, { result = null } = {}) {
  const w = WIDTH[n.type] ?? 212;
  let h = M.pad + M.typeRow + M.gap + nameLines(n, w) * M.nameLine + 4 + M.detail;
  const paths = pathsOf(n);
  if (paths.length) h += M.gap + paths.length * M.path;
  if (result) h += M.gap + M.result + Math.min(3, result.rows ?? 0) * M.resultRow;
  h += M.pad;
  return { w, h };
}

// a free place for something of the size w × h: at (x, y), else further to the right in the same row, else at the left of the next row.
// taken: what already stands there · area: { x, right }, the part of the canvas that is seen, in the canvas's own coordinates
export function freePlace(taken, { w, h }, { x, y }, area) {
  const gap = M.laneGap - 4, hits = (r) => r.x < x + w + gap && x < r.x + r.w + gap && r.y < y + h + gap && y < r.y + r.h + gap;
  for (let turn = 0; turn < 2000; turn++) {
    const over = taken.filter(hits);
    if (!over.length && (x + w <= area.right || x <= area.x)) return { x: Math.round(x), y: Math.round(y) };
    const next = over.length ? Math.max(...over.map((r) => r.x + r.w)) + M.colGap : x + M.colGap;
    if (next + w <= area.right) { x = next; continue; }
    const row = taken.filter((r) => r.y < y + h + gap && y < r.y + r.h + gap && r.x < area.right && r.x + r.w > area.x);
    y = Math.max(y + (row.length ? 0 : h), ...row.map((r) => r.y + r.h)) + M.rowGap; x = area.x;
  }
  return { x: Math.round(x), y: Math.round(Math.max(y, ...taken.map((r) => r.y + r.h + M.rowGap))) };
}

// the free place nearest to (x, y), on any side of it, that ok agrees to (a copy inside a frame: the frame grows with it and covers nothing);
// where nothing agrees, the nearest that stands over no other
export function nearPlace(taken, { w, h }, { x, y }, ok, reach = 1200) {
  const gap = M.laneGap - 4, free = (p) => !taken.some((r) => r.x < p.x + w + gap && p.x < r.x + r.w + gap && r.y < p.y + h + gap && p.y < r.y + r.h + gap), all = [];
  for (let dx = -reach; dx <= reach; dx += 20) for (let dy = -reach; dy <= reach; dy += 20) all.push({ x: Math.round(x + dx), y: Math.round(y + dy), far: Math.hypot(dx, dy) });
  all.sort((a, b) => a.far - b.far); const p = all.find((q) => ok(q.x, q.y) && free(q)) ?? all.find(free) ?? { x: Math.round(x), y: Math.round(Math.max(y, ...taken.map((r) => r.y + r.h + M.rowGap))) };
  return { x: p.x, y: p.y };
}

// where the lines of a step meet it, in the step's own coordinates
// a Condition's paths as drawn in the step, in one order for its rows, its ports and its lanes: the default first (it goes on
// along the main line), then each named path with its condition, each towards its own lane below. Every path leaves from its row.
export const drawnPaths = (n) => { const ps = pathsOf(n); return [...ps.filter((c) => c.when === 'default'), ...ps.filter((c) => c.when !== 'default')]; };
export function portsOf(n, size, dir) {
  const paths = drawnPaths(n);
  const def = paths.find((c) => c.when === 'default');
  const pathTop = size.h - M.pad - paths.length * M.path - (size.resultH ?? 0);
  if (dir === 'tb') {
    const out = Object.fromEntries(paths.map((c, i) => [c.label, { x: size.w * (i + 1) / (paths.length + 1), y: size.h }]));
    return { in: { x: size.w / 2, y: 0 }, out: def ? out[def.label] : paths.length ? out[paths[0].label] : { x: size.w / 2, y: size.h }, paths: out };
  }
  const out = Object.fromEntries(paths.map((c, i) => [c.label, { x: size.w, y: pathTop + i * M.path + M.path / 2 }]));
  return { in: { x: 0, y: M.portY }, out: def ? out[def.label] : { x: size.w, y: M.portY }, paths: out };
}

// ---------- one level: units in columns and lanes ----------
// units: [{ id, main, cross, hint, phase }] · edges: [{ from, to, path }] (path: index of a Condition's path, 0 = default)
function lanesOf(units, edges, rank) {
  const lane = {};
  const byRank = {};
  for (const u of units) (byRank[rank[u.id]] ??= []).push(u);
  const ranksSorted = Object.keys(byRank).map(Number).sort((a, b) => a - b);
  for (const r of ranksSorted) {
    const here = byRank[r];
    const want = (u) => {
      const ins = edges.filter((e) => e.to === u.id && lane[e.from] != null);
      if (!ins.length) return null;
      return Math.min(...ins.map((e) => lane[e.from] + (e.path ?? 0)));
    };
    const withWant = here.map((u) => ({ u, want: want(u) }));
    // real steps first, the bends of long lines after; then by the lane they want, then by the fixture's order
    withWant.sort((a, b) => (a.u.dummy ? 1 : 0) - (b.u.dummy ? 1 : 0) || (a.want ?? 99) - (b.want ?? 99) || cmpHint(a.u.hint, b.u.hint));
    const taken = new Set();
    let free = 0;
    for (const { u, want: wnt } of withWant) {
      let l = wnt ?? free;
      while (taken.has(l)) l++;
      taken.add(l);
      lane[u.id] = l;
      if (wnt == null) free = l + 1;
    }
  }
  return lane;
}
function cmpHint(a = [], b = []) { for (let i = 0; i < Math.max(a.length, b.length); i++) if ((a[i] ?? 0) !== (b[i] ?? 0)) return (a[i] ?? 0) - (b[i] ?? 0); return 0; }

// lays out one level (the top, or the inside of a loop) into rows of columns; returns abstract positions of units
function level(units, edges, { wrap = Infinity, phases = false }) {
  const ids = units.map((u) => u.id);
  const rank = rankOver(ids, edges);
  const byId = Object.fromEntries(units.map((u) => [u.id, u]));
  const maxRank = Math.max(0, ...ids.map((id) => rank[id]));
  const colMain = [];
  for (let r = 0; r <= maxRank; r++) colMain[r] = Math.max(0, ...units.filter((u) => rank[u.id] === r).map((u) => u.main));
  // a phase starts or ends between two columns: the place to wrap, and a wider gap there
  const phaseAt = (r) => [...new Set(units.filter((u) => rank[u.id] === r).map((u) => u.phase ?? null))];
  const boundary = (r) => { // between column r and r + 1: no phase runs on across it
    const a = phaseAt(r), b = phaseAt(r + 1);
    return !a.some((p) => p !== null && b.includes(p));
  };
  const extra = (r) => (phases && r < maxRank && boundary(r) ? M.phaseGap : 0);
  // rows of columns
  const rows = [];
  let cur = [], width = 0, lastBreak = -1;
  for (let r = 0; r <= maxRank; r++) {
    const add = (cur.length ? M.colGap + extra(r - 1) : 0) + colMain[r];
    if (cur.length && width + add > wrap) {
      if (lastBreak >= cur[0] && lastBreak < r - 1) { // wrap at the last edge of a phase in this row
        const keep = cur.filter((x) => x <= lastBreak), move = cur.filter((x) => x > lastBreak);
        rows.push(keep);
        cur = move;
      } else { rows.push(cur); cur = []; }
      width = cur.reduce((s, x, i) => s + colMain[x] + (i ? M.colGap + extra(x - 1) : 0), 0);
      lastBreak = -1;
    }
    width += (cur.length ? M.colGap + extra(r - 1) : 0) + colMain[r];
    cur.push(r);
    if (phases && boundary(r)) lastBreak = r;
  }
  if (cur.length) rows.push(cur);
  const rowOf = {};
  rows.forEach((cols, i) => cols.forEach((r) => { rowOf[r] = i; }));

  // long lines inside a row bend through empty slots, so they never cross a step
  const all = [...units];
  const segs = [];
  for (const e of edges) {
    const ra = rank[e.from], rb = rank[e.to];
    if (rowOf[ra] !== rowOf[rb] || rb - ra <= 1) { segs.push(e); continue; }
    let prev = e.from;
    for (let r = ra + 1; r < rb; r++) {
      const id = `~${e.from}>${e.to}@${r}`;
      all.push({ id, main: 0, cross: 14, dummy: true, hint: byId[e.from]?.hint });
      rank[id] = r;
      segs.push({ from: prev, to: id, path: prev === e.from ? e.path : 0 });
      prev = id;
    }
    segs.push({ from: prev, to: e.to, path: 0 });
  }
  const lane = lanesOf(all, segs, rank);
  // positions: columns along the row, lanes across it
  const pos = {};
  const rowBoxes = [];
  let rowCross = 0;
  rows.forEach((cols, ri) => {
    const inRow = all.filter((u) => cols.includes(rank[u.id]));
    const laneMax = {};
    for (const u of inRow) laneMax[lane[u.id]] = Math.max(laneMax[lane[u.id]] ?? 0, u.cross);
    const laneTop = {};
    let acc = 0;
    for (const l of Object.keys(laneMax).map(Number).sort((a, b) => a - b)) { laneTop[l] = acc; acc += laneMax[l] + M.laneGap; }
    const top = rowCross + (phases ? M.phaseTop : 0);
    let main = phases ? M.phasePad : 0;
    const colStart = {};
    cols.forEach((r, i) => { if (i) main += M.colGap + extra(r - 1); colStart[r] = main; main += colMain[r]; });
    for (const u of inRow) pos[u.id] = { main: colStart[rank[u.id]] + (u.dummy ? colMain[rank[u.id]] / 2 : 0), cross: top + laneTop[lane[u.id]], row: ri, lane: lane[u.id], rank: rank[u.id], colStart: colStart[rank[u.id]], colW: colMain[rank[u.id]] };
    const h = acc - M.laneGap;
    rowBoxes.push({ top: rowCross, bottom: top + h + (phases ? M.phasePad : 0), mainEnd: main + (phases ? M.phasePad : 0) });
    rowCross = top + h + (phases ? M.phasePad : 0) + M.rowGap;
  });
  return { pos, rank, rows, rowBoxes, lane, segs, all };
}

// ---------- the whole graph ----------
// opts: { dir: 'lr' | 'tb', folded: Set of group ids, results: { nodeId: { rows } }, wrap }
export function layout(g, opts = {}) {
  const dir = opts.dir === 'tb' ? 'tb' : 'lr';
  const folded = opts.folded ?? new Set();
  const results = opts.results ?? {};
  // top to bottom a column is read without scrolling: it turns at a phase edge much sooner
  const wrap = opts.wrap ?? (opts.dir === 'tb' ? M.wrapTb : M.wrap);
  const T = dir === 'tb';
  const sizeOf = (n) => { const s = nodeSize(n, { result: results[n.id] }); return { ...s, resultH: results[n.id] ? M.gap + M.result + Math.min(3, results[n.id].rows ?? 0) * M.resultRow : 0 }; };
  const abs = (s) => (T ? { main: s.h, cross: s.w } : { main: s.w, cross: s.h });
  const made = Object.fromEntries(g.nodes.map((n, i) => [n.id, i]));
  const hintOf = (n) => [n.y ?? 1000 + made[n.id], n.x ?? 0, made[n.id]];
  const pathIndex = (from, label) => {
    const n = nodeOf(g, from);
    if (!n || n.type !== 'branch' || !label) return 0;
    const def = defaultPath(n);
    if (label === def?.label) return 0;
    const named = pathsOf(n).filter((c) => c.when !== 'default');
    return Math.max(1, named.findIndex((c) => c.label === label) + 1);
  };

  const boxes = {}; // id → { x, y, w, h } final
  const frames = [];
  const inner = {}; // loop id → its inner level result

  // the inside of each open loop first: its size is the frame's size
  const loopIds = g.groups.filter((x) => x.kind === 'loop').map((x) => x.id);
  const loopSize = {};
  for (const lid of loopIds) {
    const gr = groupOf(g, lid);
    const members = gr.nodes.map((id) => nodeOf(g, id)).filter(Boolean);
    if (folded.has(lid)) { loopSize[lid] = T ? { w: M.foldW, h: M.foldH } : { w: M.foldW, h: M.foldH }; continue; }
    if (!members.length) { loopSize[lid] = { ...M.emptyLoop }; continue; }
    const set = new Set(members.map((n) => n.id));
    const units = members.map((n) => ({ id: n.id, ...abs(sizeOf(n)), hint: hintOf(n) }));
    const es = flowEdges(g).filter((e) => set.has(e.from) && set.has(e.to)).map((e) => ({ from: e.from, to: e.to, path: pathIndex(e.from, e.label) }));
    const L = level(units, es, { wrap: Infinity, phases: false });
    const mainEnd = Math.max(...units.map((u) => L.pos[u.id].main + u.main));
    const crossEnd = Math.max(...units.map((u) => L.pos[u.id].cross + u.cross));
    inner[lid] = { L, units };
    const head = T ? { main: M.frameHead + M.framePad / 2, cross: M.framePad } : { main: M.framePad, cross: M.frameHead };
    const s = T
      ? { w: Math.max(M.frameMinW, crossEnd + 2 * M.framePad), h: head.main + mainEnd + M.framePad + 26 }
      : { w: Math.max(M.frameMinW, mainEnd + 2 * M.framePad + 26), h: M.frameHead + crossEnd + M.framePad };
    loopSize[lid] = s;
  }

  // top level: steps outside loops, and loops; a folded phase stands for all of its steps as one box
  const foldedPhase = (u) => { const ph = phaseOf(g, u); return ph && folded.has(ph.id) ? ph.id : null; };
  const top = (id) => { const u = unitOf(g, id); return foldedPhase(u) ?? u; };
  const topIds = [...new Set([...g.nodes.map((n) => top(n.id)), ...loopIds.map(top)])];
  const units = topIds.map((id) => {
    if (groupOf(g, id)?.kind === 'phase') {
      const ph = groupOf(g, id);
      return { id, ...abs({ w: M.foldW, h: M.foldH }), hint: hintOf(nodeOf(g, ph.nodes.find((m) => nodeOf(g, m))) ?? { id, y: 0, x: 0 }), phase: null, fold: true };
    }
    if (isLoopId(g, id)) {
      const gr = groupOf(g, id);
      const first = gr.nodes.map((m) => nodeOf(g, m)).filter(Boolean)[0];
      return { id, ...abs(loopSize[id]), hint: first ? hintOf(first) : [1e4, 0, 1e4], phase: phaseOf(g, id)?.id ?? null, loop: true };
    }
    const n = nodeOf(g, id);
    return { id, ...abs(sizeOf(n)), hint: hintOf(n), phase: phaseOf(g, id)?.id ?? null };
  });
  // a step is out of sight when its loop or its phase is folded
  const hidden = (id) => { const lp = loopOf(g, id); return !!((lp && folded.has(lp.id)) || foldedPhase(unitOf(g, id))); };
  const topEdges = [];
  for (const e of flowEdges(g)) {
    const a = top(e.from), b = top(e.to);
    if (a === b || !topIds.includes(a) || !topIds.includes(b)) continue;
    if (!topEdges.some((x) => x.from === a && x.to === b)) topEdges.push({ from: a, to: b, path: a === e.from ? pathIndex(e.from, e.label) : 0 });
  }
  const hasPhases = g.groups.some((x) => x.kind === 'phase');
  const L = level(units, topEdges, { wrap, phases: hasPhases });

  const put = (id, main, cross, s) => { boxes[id] = T ? { x: cross, y: main, w: s.w, h: s.h } : { x: main, y: cross, w: s.w, h: s.h }; };
  for (const u of units) {
    const p = L.pos[u.id];
    const s = u.fold ? { w: M.foldW, h: M.foldH } : u.loop ? loopSize[u.id] : sizeOf(nodeOf(g, u.id));
    put(u.id, p.main + M.margin, p.cross + M.margin, s);
  }
  // a loop's own place, if a person moved its frame
  for (const lid of loopIds) {
    const gr = groupOf(g, lid);
    if (gr.pos && boxes[lid] && !foldedPhase(lid)) Object.assign(boxes[lid], { x: gr.pos.x, y: gr.pos.y });
  }
  // the steps inside each loop, from the frame's corner
  for (const lid of loopIds) {
    if (!inner[lid] || folded.has(lid) || foldedPhase(lid)) continue;
    const f = boxes[lid];
    const { L: IL, units: iu } = inner[lid];
    for (const u of iu) {
      const p = IL.pos[u.id];
      const n = nodeOf(g, u.id);
      const s = sizeOf(n);
      if (T) boxes[u.id] = { x: f.x + M.framePad + p.cross, y: f.y + M.frameHead + M.framePad / 2 + p.main, w: s.w, h: s.h };
      else boxes[u.id] = { x: f.x + M.framePad + p.main, y: f.y + M.frameHead + p.cross, w: s.w, h: s.h };
    }
  }
  // steps placed by hand keep their place
  const pinned = new Set();
  for (const n of g.nodes) if (n.pos && boxes[n.id] && !hidden(n.id)) { Object.assign(boxes[n.id], { x: n.pos.x, y: n.pos.y }); pinned.add(n.id); }
  // open loops wrap what is inside them, wherever it stands
  for (const lid of loopIds) {
    const gr = groupOf(g, lid);
    const f = boxes[lid];
    if (!f) continue;
    const members = gr.nodes.filter((m) => boxes[m]);
    if (!folded.has(lid) && members.length && members.some((m) => pinned.has(m))) {
      const xs = members.map((m) => boxes[m]);
      const minX = Math.min(...xs.map((b) => b.x)), minY = Math.min(...xs.map((b) => b.y));
      const maxX = Math.max(...xs.map((b) => b.x + b.w)), maxY = Math.max(...xs.map((b) => b.y + b.h));
      Object.assign(f, T
        ? { x: minX - M.framePad, y: minY - M.frameHead - M.framePad / 2, w: Math.max(M.frameMinW, maxX - minX + 2 * M.framePad), h: maxY - minY + M.frameHead + M.framePad * 1.5 + 26 }
        : { x: minX - M.framePad, y: minY - M.frameHead, w: Math.max(M.frameMinW, maxX - minX + 2 * M.framePad + 26), h: maxY - minY + M.frameHead + M.framePad });
    }
    frames.push({ id: lid, kind: 'loop', label: gr.label, ...f, folded: folded.has(lid), members: gr.nodes.slice(), empty: !members.length && !folded.has(lid) });
  }
  // phases: a quiet frame around their steps, one per row they stand in
  for (const ph of g.groups.filter((x) => x.kind === 'phase')) {
    if (folded.has(ph.id)) { if (boxes[ph.id]) frames.push({ id: ph.id, group: ph.id, kind: 'phase', label: ph.label, ...boxes[ph.id], folded: true, members: ph.nodes.slice() }); continue; }
    const ms = ph.nodes.filter((id) => boxes[id] && (!loopOf(g, id) || isLoopId(g, id)));
    const byRow = {};
    for (const id of ms) { const r = L.pos[id]?.row ?? 0; (byRow[r] ??= []).push(id); }
    Object.entries(byRow).forEach(([row, ids], k) => {
      const bs = ids.map((id) => boxes[id]);
      const minX = Math.min(...bs.map((b) => b.x)), minY = Math.min(...bs.map((b) => b.y));
      const maxX = Math.max(...bs.map((b) => b.x + b.w)), maxY = Math.max(...bs.map((b) => b.y + b.h));
      frames.unshift({ id: k ? `${ph.id}~${row}` : ph.id, group: ph.id, kind: 'phase', label: ph.label, continued: k > 0, x: minX - M.phasePad, y: minY - (T ? M.phaseTop : M.phaseTop), w: maxX - minX + 2 * M.phasePad, h: maxY - minY + M.phaseTop + M.phasePad, members: ids, folded: folded.has(ph.id) });
    });
  }

  // ---------- lines ----------
  const portAt = (id, end, label) => {
    const fp = foldedPhase(unitOf(g, id));
    if (fp) {
      const b = boxes[fp];
      if (!b) return null;
      if (T) return end === 'in' ? { x: b.x + b.w / 2, y: b.y } : { x: b.x + b.w / 2, y: b.y + b.h };
      return end === 'in' ? { x: b.x, y: b.y + M.portY } : { x: b.x + b.w, y: b.y + M.portY };
    }
    const lid = isLoopId(g, id) ? id : null;
    if (lid) {
      const b = boxes[lid];
      if (!b) return null;
      // an open loop takes its items in and gives its collection out at the level of its first steps, on the main line
      const py = folded.has(lid) ? M.portY : M.frameHead + M.portY;
      // top to bottom an open loop takes its items in above its first step
      const first = !folded.has(lid) && groupOf(g, lid).nodes.map((m) => boxes[m]).filter(Boolean).sort((a1, a2) => a1.y - a2.y || a1.x - a2.x)[0];
      if (T) return end === 'in' ? { x: first ? first.x + first.w / 2 : b.x + b.w / 2, y: b.y } : { x: b.x + b.w / 2, y: b.y + b.h };
      return end === 'in' ? { x: b.x, y: b.y + py } : { x: b.x + b.w, y: b.y + py };
    }
    const n = nodeOf(g, id);
    const lp = loopOf(g, id);
    if (lp && folded.has(lp.id)) return portAt(lp.id, end);
    const b = boxes[id];
    if (!n || !b) return null;
    const s = { w: b.w, h: b.h, resultH: sizeOf(n).resultH };
    const ps = portsOf(n, s, dir);
    const p = end === 'in' ? ps.in : (label && ps.paths[label]) || ps.out;
    return { x: b.x + p.x, y: b.y + p.y };
  };
  const rowOfBox = (id) => L.pos[top(id)]?.row ?? 0;
  const rowBox = (r) => L.rowBoxes[r];
  const minMain = M.margin - 24;

  const lines = [];
  const addLine = (e, from, to, kind, extra = {}) => {
    if (!from || !to) return;
    const ra = rowOfBox(extra.fromUnit ?? e.from), rb = rowOfBox(extra.toUnit ?? e.to);
    const pinnedEnd = pinned.has(e.from) || pinned.has(e.to);
    const route = !pinnedEnd && rb > ra && !extra.inside ? gapRoute(from, to, ra, rb) : curve(from, to, T, extra.inside ? null : dummiesFor(e));
    lines.push({ id: extra.id ?? e.id, edge: extra.synthetic ? null : e.id, from: e.from, to: e.to, label: isLoopId(g, e.from) ? null : e.label ?? (nodeOf(g, e.from)?.type === 'branch' ? defaultPath(nodeOf(g, e.from))?.label ?? null : null), kind, ...route, synthetic: !!extra.synthetic, branch: e.kind === 'branch' });
  };
  const dummiesFor = (e) => {
    const a = unitOf(g, e.from), b = unitOf(g, e.to);
    // a long line crosses each column it skips straight, at its own lane, and bends only in the gaps between columns
    return Object.keys(L.pos).filter((k) => k.startsWith(`~${a}>${b}@`)).sort((x, y) => L.pos[x].rank - L.pos[y].rank).flatMap((k) => {
      const p = L.pos[k];
      const c = p.cross + M.margin + (T ? 106 : M.portY);
      const a0 = p.colStart + M.margin, a1 = p.colStart + p.colW + M.margin;
      return T ? [{ x: c, y: a0 }, { x: c, y: a1 }] : [{ x: a0, y: c }, { x: a1, y: c }];
    });
  };
  // from one row down to a later one: out to the side, through the gap between rows, in from the side
  const gapRoute = (a, b, ra, rb) => {
    const gapA = rowBox(ra).bottom + M.rowGap / 2 + M.margin;
    const gapB = rowBox(rb).top - M.rowGap / 2 + M.margin;
    const out = T ? 44 : 22; // top to bottom the line comes in above a phase's name, not through it
    const P = (main, cross) => (T ? { x: cross, y: main } : { x: main, y: cross });
    const am = T ? a.y : a.x, ac = T ? a.x : a.y, bm = T ? b.y : b.x, bc = T ? b.x : b.y;
    const pts = [P(am, ac), P(am + out, ac), P(am + out, gapA)];
    if (rb - ra > 1) pts.push(P(minMain, gapA), P(minMain, gapB));
    pts.push(P(bm - out, rb - ra > 1 ? gapB : gapA), P(bm - out, bc), P(bm, bc));
    const mid = rb - ra > 1 ? P((minMain + bm) / 2, gapB) : P((am + out + bm - out) / 2, gapA);
    return { d: rounded(pts, 12), mid, pts };
  };

  for (const e of g.edges) {
    const fu = top(e.from), tu = top(e.to);
    if (fu === tu && foldedPhase(fu)) continue;
    const fromLoop = isLoopId(g, e.from), toLoop = isLoopId(g, e.to);
    if (e.kind === 'data') {
      // a file read beside the flow is drawn only when its two ends stand in the same row and nothing stands between them
      if (rowOfBox(e.from) !== rowOfBox(e.to)) continue;
      addLine(e, portAt(e.from, 'out'), portAt(e.to, 'in'), 'data');
      continue;
    }
    const innerTo = !toLoop && loopOf(g, e.to);
    const innerFrom = !fromLoop && loopOf(g, e.from);
    if (innerTo && innerFrom && innerTo.id === innerFrom.id) {
      if (folded.has(innerTo.id)) continue;
      addLine(e, portAt(e.from, 'out', e.label), portAt(e.to, 'in'), 'flow', { inside: true });
      continue;
    }
    // into a loop from outside: to the frame (what it goes through); the frame then feeds its first steps
    const to = innerTo ? portAt(innerTo.id, 'in') : portAt(e.to, 'in');
    const from = innerFrom && !folded.has(innerFrom.id) ? portAt(e.from, 'out', e.label) : innerFrom ? portAt(innerFrom.id, 'out') : portAt(e.from, 'out', e.label);
    addLine(e, from, to, fromLoop ? 'collect' : 'flow', { fromUnit: fu, toUnit: tu });
  }
  // inside each open loop: from the frame to its first steps, and from its last steps (and open paths) to what it collects
  for (const lid of loopIds) {
    if (folded.has(lid) || foldedPhase(lid)) continue;
    const gr = groupOf(g, lid);
    const ms = gr.nodes.filter((m) => nodeOf(g, m) && boxes[m]);
    if (!ms.length) continue;
    const set = new Set(ms);
    const f = boxes[lid];
    const firstB = ms.map((x) => boxes[x]).sort((a1, a2) => a1.y - a2.y || a1.x - a2.x)[0];
    const fin = T ? { x: firstB.x + firstB.w / 2, y: f.y + 2 } : { x: f.x + 2, y: f.y + M.frameHead + M.portY };
    const fout = T ? { x: f.x + f.w / 2, y: f.y + f.h - 2 } : { x: f.x + f.w - 2, y: f.y + M.frameHead + M.portY };
    const firsts = ms.filter((m) => !g.edges.some((e) => e.to === m && set.has(e.from)));
    for (const m of firsts) {
      const n = nodeOf(g, m);
      if (!inputsOf(n).length) continue;
      addLine({ id: `in:${lid}:${m}`, from: lid, to: m }, fin, portAt(m, 'in'), 'item', { inside: true, synthetic: true });
    }
    for (const m of ms) {
      const n = nodeOf(g, m);
      const outsInside = g.edges.filter((e) => e.from === m && (set.has(e.to)));
      const outsAway = g.edges.filter((e) => e.from === m && !set.has(e.to));
      if (n.type === 'branch') {
        for (const c of pathsOf(n)) {
          if (g.edges.some((e) => e.from === m && e.label === c.label)) continue;
          addLine({ id: `out:${lid}:${m}:${c.label}`, from: m, to: lid, label: c.label }, portAt(m, 'out', c.label), fout, 'end', { inside: true, synthetic: true });
        }
      } else if (!outsInside.length && !outsAway.length && n.type !== 'output') {
        addLine({ id: `out:${lid}:${m}`, from: m, to: lid }, portAt(m, 'out'), fout, 'end', { inside: true, synthetic: true });
      }
    }
  }

  // bounds of everything drawn
  const all = [...Object.values(boxes), ...frames];
  const bx = all.length ? {
    x: Math.min(...all.map((b) => b.x)) - M.margin, y: Math.min(...all.map((b) => b.y)) - M.margin,
    x2: Math.max(...all.map((b) => b.x + b.w)) + M.margin, y2: Math.max(...all.map((b) => b.y + b.h)) + M.margin,
  } : { x: 0, y: 0, x2: 600, y2: 400 };
  const visibleBoxes = Object.fromEntries(Object.entries(boxes).filter(([id]) => !hidden(id) && groupOf(g, id)?.kind !== 'phase' && !(isLoopId(g, id) && foldedPhase(id))));
  return { dir, boxes: visibleBoxes, frames, lines, bounds: { x: bx.x, y: bx.y, w: bx.x2 - bx.x, h: bx.y2 - bx.y }, rows: L.rows.length, pinned: [...pinned], rowOf: Object.fromEntries(Object.entries(L.pos).filter(([k]) => !k.startsWith('~')).map(([k, v]) => [k, v.row])), lane: Object.fromEntries(Object.entries(L.pos).filter(([k]) => !k.startsWith('~')).map(([k, v]) => [k, v.lane])) };
}

// a smooth line between two ports through the bends of a long line; it leaves and enters along the flow
function curve(a, b, T, via = []) {
  const pts = [a, ...(via ?? []), b];
  let d = `M${r(a.x)},${r(a.y)}`;
  for (let i = 1; i < pts.length; i++) {
    const p = pts[i - 1], q = pts[i];
    const k = Math.max(36, Math.abs((T ? q.y - p.y : q.x - p.x)) * 0.5);
    const back = T ? q.y < p.y + 10 : q.x < p.x + 10;
    const kk = back ? Math.max(80, Math.abs(T ? q.x - p.x : q.y - p.y) * 0.6) : k;
    d += T ? ` C${r(p.x)},${r(p.y + kk)} ${r(q.x)},${r(q.y - kk)} ${r(q.x)},${r(q.y)}` : ` C${r(p.x + kk)},${r(p.y)} ${r(q.x - kk)},${r(q.y)} ${r(q.x)},${r(q.y)}`;
  }
  // the plus stands in the middle of the line's longest stretch
  let best = 0, mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  for (let i = 1; i < pts.length; i++) {
    const p = pts[i - 1], q = pts[i];
    const len = Math.hypot(q.x - p.x, q.y - p.y);
    if (len > best) { best = len; mid = { x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 }; }
  }
  return { d, mid, pts };
}
// straight stretches with round corners
function rounded(pts, rad) {
  let d = `M${r(pts[0].x)},${r(pts[0].y)}`;
  for (let i = 1; i < pts.length - 1; i++) {
    const p = pts[i - 1], q = pts[i], s = pts[i + 1];
    const l1 = Math.hypot(q.x - p.x, q.y - p.y), l2 = Math.hypot(s.x - q.x, s.y - q.y);
    const k = Math.min(rad, l1 / 2, l2 / 2);
    const a = { x: q.x - ((q.x - p.x) / (l1 || 1)) * k, y: q.y - ((q.y - p.y) / (l1 || 1)) * k };
    const b = { x: q.x + ((s.x - q.x) / (l2 || 1)) * k, y: q.y + ((s.y - q.y) / (l2 || 1)) * k };
    d += ` L${r(a.x)},${r(a.y)} Q${r(q.x)},${r(q.y)} ${r(b.x)},${r(b.y)}`;
  }
  const z = pts.at(-1);
  return d + ` L${r(z.x)},${r(z.y)}`;
}
const r = (v) => Math.round(v * 10) / 10;

// a line drawn between two points while a person drags it
export function dragCurve(a, b, dir) { return curve(a, b, dir === 'tb').d; }
