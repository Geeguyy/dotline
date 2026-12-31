// Reads runs: one list for manual tests, simulated samples and the recorded rounds of the older test sets; the newest result of every
// case; two versions side by side. Everything is worked out from the records each time. No DOM.
import { viewOf } from './session.js';
import { revisionOf } from './pins.js';
import { setOf, setCases, setLatest } from './sets.js';

// every run of a project, newest first; what a record never kept is null, never filled from today's draft
export function rowsOf(d, project, now = Date.now()) {
  return (d.testRuns ?? []).filter((r) => r.project === project).map((r) => { const v = viewOf(r, now); return { id: r.id, mode: r.mode, at: r.createdAt, by: r.by, run: r, view: v, case: r.pin.case, revision: r.pin.revision, client: r.client, state: v.state, verdict: v.verdict }; })
    .sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : b.id.localeCompare(a.id)));
}
export const runsOfSet = (d, project, set) => rowsOf(d, project).filter((r) => r.run.set === set).reverse();
export const runById = (d, project, id) => (d.testRuns ?? []).find((r) => r.project === project && r.id === id) ?? null;

// the rounds kept with a test set before runs existed: one line for the whole set, with its cases
export function roundsOf(d, p) {
  const set = setOf(d, p);
  return [...(set?.runs ?? [])].sort((a, b) => a.at.localeCompare(b.at)).map((r, i) => {
    const cases = set.versions.find((v) => v.v === (r.setV ?? 1))?.cases ?? [];
    return { ...r, n: i + 1, setV: r.setV ?? 1, cases: cases.map((c) => ({ case: c, result: r.failed.includes(c.id) ? 'fail' : 'pass', got: r.gotForFailed?.[c.id] ?? c.got })) };
  });
}

const decided = (row) => ['pass', 'fail'].includes(row.verdict.result);
const rowResult = (x) => ({ case: x.case, state: x.state, result: x.verdict.result, why: x.verdict.why, run: x.id, at: x.at, out: x.view.out, checks: x.view.checks });

// the newest decided result of each case on today's draft with today's set: what the Overview may count
export function resultsToday(d, p) {
  const g = d.graphs[p.graph], v = setLatest(setOf(d, p))?.v ?? null;
  if (!g?.nodes?.length || v == null || !(d.testRuns ?? []).some((r) => r.project === p.id)) return [];
  const rev = revisionOf(g), out = new Map();
  for (const x of rowsOf(d, p.id)) if (x.revision === rev && x.run.pin.setV === v && decided(x) && !out.has(x.case.id)) out.set(x.case.id, rowResult(x));
  return [...out.values()];
}
// the newest result of a case, of whatever version
export function lastResult(d, p, caseId) {
  const x = rowsOf(d, p.id).find((r) => r.case.id === caseId && r.verdict.result !== 'open');
  if (x) return { ...rowResult(x), version: x.revision };
  for (const r of roundsOf(d, p).reverse()) { const c = r.cases.find((q) => q.case.id === caseId); if (c) return { ...c, round: r.id, at: r.at, version: r.version }; }
  return null;
}

// ---------- compare ----------
// a side: a recorded round, a draft with one version of the case set (the newest ended run of every case), or one single run
export function sidesOf(d, p) {
  const sides = new Map();
  for (const r of roundsOf(d, p)) sides.set(r.id, { id: r.id, kind: 'round', version: r.version, n: r.n, at: r.at, setV: r.setV, rows: Object.fromEntries(r.cases.map((c) => [c.case.id, { ...c, out: { text: c.got }, checks: null, at: r.at }])) });
  for (const x of rowsOf(d, p.id)) {
    if (x.verdict.result === 'open' || x.run.pin.setV == null) continue;
    const id = `${x.revision}.${x.run.pin.setV}`;
    if (!sides.has(id)) sides.set(id, { id, kind: 'draft', version: x.revision, at: x.at, setV: x.run.pin.setV, rows: {} });
    sides.get(id).rows[x.case.id] ??= rowResult(x);
  }
  return [...sides.values()].sort((a, b) => (a.at < b.at ? -1 : 1));
}
export function sideOf(d, p, id) {
  const x = rowsOf(d, p.id).find((r) => r.id === id);
  if (x) return x.verdict.result === 'open' ? null : { id, kind: 'run', version: x.revision, at: x.at, setV: x.run.pin.setV ?? null, rows: { [x.case.id]: rowResult(x) } };
  return sidesOf(d, p).find((s) => s.id === id) ?? null;
}
const same = (a, b) => { const f = ({ input, expected, stay, cut }) => JSON.stringify([input, expected, stay ?? [], cut ?? []]); return f(a) === f(b); };
const ORDER = { worse: 0, better: 1, undecided: 2, same: 3, only: 4 };
const settled = (x) => ['pass', 'fail'].includes(x.result);
export function compareSides(a, b) {
  if (a.setV !== b.setV && !(a.kind === 'run' && b.kind === 'run')) return { error: 'set', a: a.setV, b: b.setV };
  const ids = [...new Set([...Object.keys(a.rows), ...Object.keys(b.rows)])];
  const rows = ids.map((id) => {
    const x = a.rows[id] ?? null, y = b.rows[id] ?? null;
    const p = x?.result === 'pass', q = y?.result === 'pass';
    return { id, case: (y ?? x).case, a: x, b: y, change: !x || !y ? 'only' : !settled(x) || !settled(y) ? 'undecided' : p === q ? 'same' : p ? 'worse' : 'better' };
  }).sort((x, y) => ORDER[x.change] - ORDER[y.change] || x.id.localeCompare(y.id));
  if (a.kind === 'run' && b.kind === 'run') {
    if (rows.length > 1) return { error: 'case' };
    if (!same(rows[0].a.case, rows[0].b.case)) return { error: 'changed', a: a.setV, b: b.setV };
  }
  return { rows, count: Object.fromEntries(Object.keys(ORDER).map((k) => [k, rows.filter((r) => r.change === k).length])) };
}
// two results, line by line: what only the first has, what only the second has, what both have
export function diffOut(x, y) {
  const lines = (o) => (o?.cuts ? o.cuts.map((c) => ({ key: `${c.from}-${c.to}`, cut: c })) : o?.text != null ? o.text.split('\n').map((t) => ({ key: t, text: t })) : []);
  const a = lines(x?.out), b = lines(y?.out), ka = new Set(a.map((l) => l.key)), kb = new Set(b.map((l) => l.key));
  return { a: a.map((l) => ({ ...l, op: kb.has(l.key) ? ' ' : '-' })), b: b.map((l) => ({ ...l, op: ka.has(l.key) ? ' ' : '+' })), differs: a.some((l) => !kb.has(l.key)) || b.some((l) => !ka.has(l.key)) };
}
export { setCases };
