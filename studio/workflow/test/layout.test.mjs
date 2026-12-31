// The tidy layout, without a browser: no two steps overlap, no line crosses a step, both directions, folded frames, placed steps.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { appState as seed } from '../../test-state/app.js'; // the canvas of Build App, with its registered tools
import * as G from '../graph.js';
import { freePlace, layout, nearPlace } from '../layout.js';

// points along an SVG path of M, L, C and Q commands
function sample(d) {
  const t = d.match(/[MLCQ]|-?\d+(\.\d+)?/g);
  const pts = [];
  let i = 0, cur = null, cmd = null;
  const num = () => Number(t[i++]);
  while (i < t.length) {
    if (/[MLCQ]/.test(t[i])) cmd = t[i++];
    if (cmd === 'M') { cur = { x: num(), y: num() }; pts.push(cur); }
    else if (cmd === 'L') { const p = { x: num(), y: num() }; for (let k = 1; k <= 10; k++) pts.push({ x: cur.x + (p.x - cur.x) * k / 10, y: cur.y + (p.y - cur.y) * k / 10 }); cur = p; }
    else if (cmd === 'Q') { const c = { x: num(), y: num() }, p = { x: num(), y: num() }; for (let k = 1; k <= 10; k++) { const s = k / 10, u = 1 - s; pts.push({ x: u * u * cur.x + 2 * u * s * c.x + s * s * p.x, y: u * u * cur.y + 2 * u * s * c.y + s * s * p.y }); } cur = p; }
    else if (cmd === 'C') { const c1 = { x: num(), y: num() }, c2 = { x: num(), y: num() }, p = { x: num(), y: num() }; for (let k = 1; k <= 20; k++) { const s = k / 20, u = 1 - s; pts.push({ x: u ** 3 * cur.x + 3 * u * u * s * c1.x + 3 * u * s * s * c2.x + s ** 3 * p.x, y: u ** 3 * cur.y + 3 * u * u * s * c1.y + 3 * u * s * s * c2.y + s ** 3 * p.y }); } cur = p; }
    else i++;
  }
  return pts;
}
const inside = (p, b, m = 3) => p.x > b.x + m && p.x < b.x + b.w - m && p.y > b.y + m && p.y < b.y + b.h - m;
const overlap = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

function check(g, L, name) {
  const steps = Object.entries(L.boxes).filter(([id]) => G.nodeOf(g, id));
  for (let i = 0; i < steps.length; i++) for (let j = i + 1; j < steps.length; j++) assert.ok(!overlap(steps[i][1], steps[j][1]), `${name}: ${steps[i][0]} overlaps ${steps[j][0]}`);
  for (const l of L.lines) {
    const pts = sample(l.d);
    for (const [id, b] of steps) {
      if (id === l.from || id === l.to) continue;
      assert.ok(!pts.some((p) => inside(p, b)), `${name}: line ${l.id} (${l.from} → ${l.to}) crosses ${id}`);
    }
  }
}

test('every fixture graph: no overlap, no line through a step, left to right and top to bottom', () => {
  const d = seed();
  for (const [id, g] of Object.entries(d.graphs)) {
    for (const dir of ['lr', 'tb']) check(g, layout(g, { dir }), `${id} ${dir}`);
  }
});

test('the video workflow wraps at the edges of its phases, three rows, the loop in its own frame', () => {
  const g = seed().graphs['g-video'];
  const L = layout(g, {});
  assert.equal(L.rows, 3);
  assert.equal(L.rowOf.transcript, 0); assert.equal(L.rowOf.cutlist, 0);
  assert.equal(L.rowOf['each-cut'], 1);
  assert.equal(L.rowOf.render, 2); assert.equal(L.rowOf.export, 2);
  const f = L.frames.find((x) => x.id === 'each-cut');
  for (const id of ['validate', 'safe', 'review']) { const b = L.boxes[id]; assert.ok(b.x >= f.x && b.x + b.w <= f.x + f.w && b.y >= f.y && b.y + b.h <= f.y + f.h, `${id} inside its frame`); }
  // a Condition's other path takes its own lane below
  assert.ok(L.boxes.review.y > L.boxes.safe.y);
  // a layout wide enough to read: no row wider than the wrap
  assert.ok(L.bounds.w < 1500, `width ${L.bounds.w}`);
});

test('after an insert and with frames folded, still no overlap and no line through a step', () => {
  const d = seed();
  const g = structuredClone(d.graphs['g-video']);
  G.insertOnEdge(g, g.edges.find((x) => x.from === 'detect' && x.to === 'cutlist').id, { type: 'code', name: 'Validate protected spans' });
  const lp = G.insertOnEdge(g, g.edges.find((x) => x.from === 'transcript' && x.to === 'takes').id, { type: 'loop', name: 'For each segment' });
  G.editLoop(g, lp.group, { limit: { maxItems: 600, retries: 1 } });
  const c = G.addNode(g, { type: 'branch', name: 'Speech clear?' }, { loop: lp.group });
  G.editStep(g, c.node, { conditions: [G.conditionOf({ label: 'reject', field: 'confidence', op: 'lt', value: '0.6' }), { label: 'keep', when: 'default' }] });
  const r = G.addNode(g, { type: 'human', name: 'Review unclear segment', who: 'napat' }, { loop: lp.group });
  G.connect(g, c.node, r.node, { label: 'reject' });
  for (const dir of ['lr', 'tb']) check(g, layout(g, { dir }), `edited ${dir}`);
  for (const folded of [['each-cut'], ['prepare'], ['prepare', 'each-cut', 'finish']]) {
    const L = layout(g, { folded: new Set(folded) });
    check(g, L, `folded ${folded}`);
    for (const f of folded) assert.ok(L.frames.find((x) => x.id === f)?.folded, `${f} folded`);
  }
});

test('a step placed by hand keeps its place; Tidy puts it back', () => {
  const g = structuredClone(seed().graphs['g-video']);
  G.move(g, [{ id: 'qa', x: 900, y: 1300 }]);
  let L = layout(g, {});
  assert.deepEqual([L.boxes.qa.x, L.boxes.qa.y], [900, 1300]);
  assert.ok(L.pinned.includes('qa'));
  G.tidy(g);
  L = layout(g, {});
  assert.notEqual(L.boxes.qa.y, 1300);
});

test('a new step takes a free place: beside the last one, in the next row at the edge of what is seen, and never over another', () => {
  const area = { x: 100, y: 60, right: 760 }, taken = []; let at = area;
  for (let i = 0; i < 9; i += 1) { const size = { w: [180, 220, 228, 360][i % 4], h: [92, 112, 164, 150][i % 4] }, p = freePlace(taken, size, at, area), b = { ...p, ...size }; assert.ok(!taken.some((t) => overlap(t, b)), `${i}`); assert.ok(b.x >= area.x && b.x + b.w <= area.right, `${i} is seen`); taken.push(b); at = { x: b.x + b.w + 56, y: b.y }; }
  assert.ok(taken[1].y === taken[0].y && taken[1].x > taken[0].x + taken[0].w, 'to the right'); assert.ok(taken.at(-1).y > taken[0].y, 'and then below');
  // from the first one again, all is taken there: it goes on until there is room
  const p = freePlace(taken, { w: 180, h: 92 }, { x: 336, y: 60 }, area); assert.ok(!taken.some((t) => overlap(t, { ...p, w: 180, h: 92 })));
  // no room at all in a narrow view: one under the other
  const thin = { x: 0, y: 0, right: 100 }, a = { ...freePlace([], { w: 180, h: 92 }, thin, thin), w: 180, h: 92 }, b = freePlace([a], { w: 180, h: 92 }, { x: 236, y: 0 }, thin); assert.deepEqual([a.x, b.x], [0, 0]); assert.ok(b.y > 92);
});

test('a copy in a frame takes the nearest place that the frame can grow to, on any side', () => {
  const own = { x: 0, y: 0, w: 220, h: 112 }, size = { w: 220, h: 112 }, below = { x: 0, y: 160, w: 220, h: 112 }, ok = (x, y) => y + size.h <= below.y; // something stands right below the frame
  const p = nearPlace([own, below], size, { x: 32, y: 150 }, ok); assert.ok(ok(p.x, p.y)); for (const t of [own, below]) assert.ok(!overlap(t, { ...p, ...size })); assert.ok(Math.hypot(p.x, p.y) < 500, 'and near');
  const q = nearPlace([own, below], size, { x: 32, y: 150 }, () => false); for (const t of [own, below]) assert.ok(!overlap(t, { ...q, ...size }), 'nothing agrees: still over no other');
});
