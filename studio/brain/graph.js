// The notes as a graph, from links that exist and nothing else: "relates to" is a [[link]] in the text, "derived from" is the message,
// run or file a note came from, "used by" is a step, a test or a thread that holds the note. Places are worked out once for the whole
// project and kept: a filter hides nodes and moves none. No DOM.
import { usedBy, parseRef } from '../resources.js';
import { linksOf } from './links.js';
import { inScope } from './scope.js';

export const RELS = ['relates', 'derived', 'used'];
// runs: rows of tests ({ id, project, pin }); asks: records of Ask ({ project, thread, result }); questions: the project's test questions
export function graphRows(d, p, { runs = [], asks = [], questions = [] } = {}) {
  const notes = inScope(d, p), nodes = new Map(), edges = new Map();
  const node = (id, more) => { if (!nodes.has(id)) nodes.set(id, { id, ...more }); return id; };
  const edge = (from, to, rel) => { if (from !== to) edges.set(`${from}|${rel}|${to}`, { from, to, rel }); };
  for (const n of notes) node(`note:${n.id}`, { kind: 'note', ref: n.id, name: n.name, type: n.type, state: n.status, tags: n.tags ?? [], level: n.scope?.level });
  for (const n of notes) {
    const me = `note:${n.id}`;
    for (const l of linksOf(n, notes)) if (l.id) edge(me, `note:${l.id}`, 'relates');
    for (const s of [n.source, ...(n.versions ?? []).map((v) => v.source), n.draft?.source]) {
      if (s?.kind === 'message' && d.threads?.[s.thread]?.project === p.id) edge(me, node(`thread:${s.thread}`, { kind: 'thread', ref: s.thread, msg: s.msg, name: d.threads[s.thread].title }), 'derived');
      if (s?.kind === 'run') edge(me, node(`run:${s.run}`, { kind: 'run', ref: s.run, name: s.run }), 'derived');
      if (s?.kind === 'file' && (s.name ?? s.file)) edge(me, node(`file:${s.name ?? s.file}`, { kind: 'file', ref: s.ref ?? null, name: s.name ?? s.file }), 'derived');
    }
    for (const u of usedBy(d, 'brain', n.id)) if (u.step && u.project === p.id) edge(me, node(`step:${u.step}`, { kind: 'step', ref: u.step, name: u.stepName }), 'used');
  }
  const has = (id) => nodes.has(`note:${id}`);
  for (const r of runs) {
    if (r.project !== p.id) continue;
    for (const x of r.pin?.refs ?? []) { const q = parseRef(x.ref); if (q?.kind === 'brain' && has(q.id)) edge(`note:${q.id}`, node(`test:${r.pin.case.id}`, { kind: 'test', ref: r.pin.case.id, name: `${r.pin.case.id} ${r.pin.case.name}` }), 'used'); }
  }
  for (const q of questions) if (q.expect?.kind === 'note' && has(q.expect.ref.id)) edge(`note:${q.expect.ref.id}`, node(`question:${q.id}`, { kind: 'question', ref: q.id, name: q.q }), 'used');
  for (const a of asks) if (a.project === p.id && a.thread && d.threads?.[a.thread]) for (const h of a.result.hits) if (h.kind === 'brain' && has(h.id)) edge(`note:${h.id}`, node(`thread:${a.thread}`, { kind: 'thread', ref: a.thread, name: d.threads[a.thread].title }), 'used');
  const byId = (a, b) => (a.id < b.id ? -1 : 1);
  return { nodes: [...nodes.values()].sort(byId), edges: [...edges.values()].sort((a, b) => (`${a.from}${a.rel}${a.to}` < `${b.from}${b.rel}${b.to}` ? -1 : 1)) };
}

// What is shown of it. type, tag and state choose notes; what hangs on a shown note stays with it. around: a node's id, one step out.
export function shown(rows, { type, tag, state, rel, around = null } = {}) {
  const keepNote = (n) => (!type || n.type === type) && (!tag || n.tags.includes(tag)) && (!state || n.state === state);
  const notes = new Set(rows.nodes.filter((n) => n.kind === 'note' && keepNote(n)).map((n) => n.id));
  let edges = rows.edges.filter((e) => (!rel || e.rel === rel) && notes.has(e.from) && (notes.has(e.to) || !e.to.startsWith('note:')));
  let ids;
  if (around) {
    edges = edges.filter((e) => e.from === around || e.to === around);
    ids = new Set([around, ...edges.flatMap((e) => [e.from, e.to])]);
  } else ids = new Set([...notes, ...edges.map((e) => e.to)]);
  return { nodes: rows.nodes.filter((n) => ids.has(n.id)), edges };
}

// ---------- places ----------
// Every node is a round dot, larger the more it is tied to, with its name under it. Dots push each other away, lines pull, so what
// belongs together stands together. x, y is the middle of the dot; r its size; w the width of its name.
const H = 26, MOST = 26;
export const labelOf = (n) => (n.name.length > MOST ? `${n.name.slice(0, MOST - 1).trimEnd()}…` : n.name);
const wide = (n) => [...labelOf(n)].length * 5.2 + 4;
const hash = (s) => { let h = 2166136261; for (const c of s) h = Math.imul(h ^ c.codePointAt(0), 16777619) >>> 0; return h; };
export const degrees = (rows) => { const m = new Map(rows.nodes.map((n) => [n.id, 0])); for (const e of rows.edges) for (const x of [e.from, e.to]) m.set(x, (m.get(x) ?? 0) + 1); return m; };
// one beat of the forces; heat is the furthest a dot may go in it. A fixed dot (held by the hand, or placed before) pulls and stays
export function beat(N, E, heat) {
  for (const n of N) { n.dx = -n.x * 0.02; n.dy = -n.y * 0.03; }
  for (let i = 0; i < N.length; i++) for (let j = i + 1; j < N.length; j++) {
    const a = N[i], b = N[j], dx = a.x - b.x || 0.1, dy = a.y - b.y || 0.1, q = 260 / (dx * dx + dy * dy + 40);
    a.dx += dx * q; b.dx -= dx * q; a.dy += dy * q; b.dy -= dy * q;
  }
  for (const [a, b] of E) { const dx = b.x - a.x, dy = b.y - a.y, len = Math.hypot(dx, dy) || 1, f = (len - 78) * 0.06 / len; a.dx += dx * f; a.dy += dy * f; b.dx -= dx * f; b.dy -= dy * f; }
  for (const n of N) if (!n.fixed) { const len = Math.hypot(n.dx, n.dy) || 1, s = Math.min(heat, len) / len; n.x += n.dx * s; n.y += n.dy * s; }
}
// prev: the places of before; a node that has one keeps it, a new one finds room.
export function place(rows, prev = {}) {
  const deg = degrees(rows);
  const N = rows.nodes.map((n) => {
    const h = hash(n.id), old = prev[n.id], a = (h % 3600) / 3600 * 2 * Math.PI, r = 60 + (h >>> 12) % 160;
    return { id: n.id, w: wide(n), r: Math.min(13, 3.5 + 2 * Math.sqrt(deg.get(n.id))), fixed: !!old, x: old?.x ?? Math.cos(a) * r, y: old?.y ?? Math.sin(a) * r };
  });
  const at = new Map(N.map((n) => [n.id, n]));
  const E = rows.edges.map((e) => [at.get(e.from), at.get(e.to)]).filter(([a, b]) => a && b);
  for (const [a, b] of E) for (const [x, y] of [[a, b], [b, a]]) if (!x.fixed && y.fixed && !x.near) Object.assign(x, { near: true, x: y.x + (x.x > 0 ? 50 : -50), y: y.y + (x.y > 0 ? 40 : -40) });
  if (N.some((n) => !n.fixed)) for (let k = 0; k < 400; k++) beat(N, E, 16 * (1 - k / 400) + 0.3);
  // no name on another: from top to bottom, whoever comes later goes down until there is room; what was there before stays
  const done = [];
  const box = (n) => { const half = Math.max(n.w / 2, n.r); return { l: n.x - half, r: n.x + half, t: n.y - n.r, b: n.y + n.r + 15 }; };
  const hits = (a, b) => { const p = box(a), q = box(b); return p.l < q.r + 6 && q.l < p.r + 6 && p.t < q.b + 4 && q.t < p.b + 4; };
  for (const n of [...N].sort((a, b) => b.fixed - a.fixed || a.y - b.y || (a.id < b.id ? -1 : 1))) {
    n.x = Math.round(n.x); n.y = Math.round(n.y);
    for (let hit; (hit = done.find((m) => hits(n, m)));) n.y = Math.ceil(hit.y + hit.r + 15 + n.r + 5);
    done.push(n);
  }
  return Object.fromEntries(N.map((n) => [n.id, { x: n.x, y: n.y, w: Math.round(n.w), r: Math.round(n.r * 10) / 10 }]));
}
// what the window must hold; never so small that a few dots grow large
export function boundsOf(places, ids) {
  const P = ids.map((id) => places[id]).filter(Boolean);
  if (!P.length) return { x: 0, y: 0, w: 1, h: 1 };
  const l = Math.min(...P.map((q) => q.x - q.w / 2)) - 30, r = Math.max(...P.map((q) => q.x + q.w / 2)) + 30, t = Math.min(...P.map((q) => q.y - q.r)) - 30, b = Math.max(...P.map((q) => q.y + q.r + 15)) + 30;
  const w = Math.max(r - l, 760), h = Math.max(b - t, 440);
  return { x: (l + r - w) / 2, y: (t + b - h) / 2, w, h };
}
// The way of the arrow keys: right and down go on in reading order, left and up go back, so every node is reached from every other.
export function walk(rows, places, id, key) {
  const list = rows.nodes.map((n) => n.id).sort((a, b) => Math.round(places[a].y / H) - Math.round(places[b].y / H) || places[a].x - places[b].x || (a < b ? -1 : 1));
  if (!list.length) return null;
  const i = list.indexOf(id);
  if (key === 'Home' || (i < 0 && key !== 'End')) return list[0];
  if (key === 'End') return list.at(-1);
  const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[key];
  return step ? list[(i + step + list.length) % list.length] : id;
}
