// Evaluators and the verdict. A pin carries the full settings of every evaluator it was set up with, so a later change of one touches
// no earlier result. Exact checks are worked out here; the AI judge is simulated and decides nothing; a person decides last.
import { overlap } from './media.js';
import { clockOf } from './sets.js';

const na = (why, vars) => ({ result: 'na', why, vars });
const listOf = (out, key) => (key === 'candidates' ? out?.candidates : out?.cuts) ?? null;

// a span held back only because it was marked, though the case never asked for it to stay: the marking is the cause, not the branch
const overMarked = (out, c, s) => (out.marks ?? []).some((m) => overlap(m, s) > 0 && !(c.stay ?? []).some((k) => overlap(m, k) > 0));

const EXACT = {
  // no cut may touch a span that must stay by more than maxOverlap ms
  spans(e, { c, out }) {
    const want = c[e.map.expected] ?? [], cuts = listOf(out, e.map.output);
    if (!want.length) return na('noSpans');
    if (!cuts) return na('noCuts');
    const diff = want.map((s) => { const hit = cuts.map((x) => ({ x, ms: overlap(s, x) })).sort((a, b) => b.ms - a.ms)[0]; const ms = hit?.ms ?? 0; return { what: s.what, expected: `${clockOf(s.from)}–${clockOf(s.to)}`, actual: ms ? `${clockOf(hit.x.from)}–${clockOf(hit.x.to)}` : null, ms, ok: ms <= e.params.maxOverlap, span: s, cut: hit?.x }; });
    const bad = diff.filter((x) => !x.ok);
    const first = bad[0];
    const marked = first && (out.marks ?? []).some((m) => overlap(m, first.span) > 0);
    return bad.length ? { result: 'fail', why: 'spans', vars: { n: bad.length, what: first.what, ms: first.ms }, diff, step: marked ? out.branch ?? 'detect' : 'protect' } : { result: 'pass', why: 'spansOk', vars: { n: want.length }, diff };
  },
  // every span that must be gone is covered by the cuts
  gone(e, { c, out }) {
    const want = c[e.map.expected] ?? [], cuts = listOf(out, e.map.output);
    if (!want.length) return na('noSpans');
    if (!cuts) return na('noCuts');
    const diff = want.map((s) => { const ms = cuts.reduce((t, x) => t + overlap(s, x), 0); const pct = Math.floor((100 * ms) / (s.to - s.from)); return { what: s.what, expected: `${clockOf(s.from)}–${clockOf(s.to)}`, actual: ms ? `${pct} %` : null, ms: s.to - s.from - ms, ok: pct >= e.params.minCover, span: s }; });
    const bad = diff.filter((x) => !x.ok);
    const first = bad[0]?.span;
    const take = first && /take/i.test(first.what);
    const held = first && (out.review ?? []).some((x) => overlap(x, first) > 0);
    return bad.length ? { result: 'fail', why: 'gone', vars: { n: bad.length, what: bad[0].what }, diff, step: held ? (overMarked(out, c, first) ? 'protect' : out.branch) : take ? 'takes' : 'detect' } : { result: 'pass', why: 'goneOk', vars: { n: want.length }, diff };
  },
  length(e, { out }) {
    if (out?.clip == null) return na('noClip');
    if (!out.cuts) return na('noCuts');
    const want = out.length - out.cuts.reduce((s, x) => s + x.to - x.from, 0), ms = Math.abs(out.clip - want);
    const diff = [{ what: 'clip', expected: clockOf(want), actual: clockOf(out.clip), ms, ok: ms <= e.params.tolerance }];
    return ms <= e.params.tolerance ? { result: 'pass', why: 'lengthOk', vars: { length: clockOf(want) }, diff } : { result: 'fail', why: 'length', vars: { ms }, diff, step: 'render' };
  },
  match(e, { c, out }) {
    if (out?.text == null) return na('noText');
    const f = (x) => (e.params.ignoreCase ? String(x).toLowerCase() : String(x)).trim();
    const parts = (x) => f(x).split(',').map((y) => y.trim());
    const ok = f(c.expected) === f(out.text) || (/under \d+ chars/.test(c.expected) && parts(c.expected).every((q) => { const m = /under (\d+) chars/.exec(q), n = /(\d+) chars/.exec(f(out.text)); return m ? !!n && Number(n[1]) < Number(m[1]) : parts(out.text).includes(q); }));
    return { result: ok ? 'pass' : 'fail', why: ok ? 'matchOk' : 'match', vars: { expected: c.expected, got: out.text }, diff: [{ what: 'value', expected: c.expected, actual: out.text, ok }], step: ok ? undefined : 'last' };
  },
  chars(e, { out }) {
    if (out?.text == null) return na('noText');
    const n = Math.max(...out.text.split('\n').map((x) => [...x].length)), ok = n <= e.params.maxChars;
    return { result: ok ? 'pass' : 'fail', why: ok ? 'charsOk' : 'chars', vars: { n, max: e.params.maxChars }, diff: [{ what: 'longest line', expected: `≤ ${e.params.maxChars}`, actual: String(n), ok }], step: ok ? undefined : 'last' };
  },
};

export function evaluateOne(e, { c, out, review, asksPerson = false, open = false }) {
  const base = { id: e.id, v: e.v, name: e.name, kind: e.kind, critical: !!e.critical };
  if (open) return { ...base, ...na('open') };
  if (e.kind === 'exact') return { ...base, ...EXACT[e.id](e, { c, out }) };
  // the judge reads the final result: with no clip and no text there is nothing to like
  const noFinal = e.map.output === 'final' && out?.clip == null && out?.text == null;
  if (e.kind === 'judge') return { ...base, ...(out?.score == null || noFinal ? na('noOutput') : { result: out.score >= e.params.min ? 'pass' : 'fail', why: out.score >= e.params.min ? 'judgeOk' : 'judge', vars: { n: out.score, min: e.params.min } }) };
  if (review) return { ...base, result: review.decision === 'accepted' ? 'pass' : 'fail', why: review.decision === 'accepted' ? 'person' : 'personNo', by: review.by, note: review.reason };
  return { ...base, ...(asksPerson ? { result: 'missing', why: out?.clip == null && out?.text == null ? 'personNoClip' : 'personWait' } : na('noPerson')) };
}
// a step the result names but this graph has not: the step before the output
function stepIn(g, id) {
  if (g.nodes.some((n) => n.id === id)) return id;
  const out = g.nodes.find((n) => n.type === 'output');
  const before = g.edges.filter((e) => e.to === out?.id && e.kind !== 'data').map((e) => g.nodes.find((n) => n.id === e.from)).find(Boolean);
  return before?.id ?? out?.id ?? g.nodes[0]?.id ?? null;
}
export function evaluate(pin, { out, review, open }) {
  const asksPerson = pin.asks.some((a) => a.by === 'person');
  return (pin.evaluators ?? []).map((e) => { const r = evaluateOne(e, { c: pin.case, out, review, asksPerson, open }); return r.result === 'fail' && r.step ? { ...r, step: stepIn(pin.graph, r.step) } : r; });
}

export const OPEN = ['waiting', 'connected', 'receiving', 'running'];
// Fail before everything: an exact check that failed counts above any score. Then what is missing blocks. Only then a pass.
export function verdictOf({ pin, state, evidence, review, checks, caps = {} }) {
  if (OPEN.includes(state)) return { result: 'open', why: state };
  const failing = (checks ?? []).filter((c) => c.kind === 'exact' && c.result === 'fail').sort((a, b) => b.critical - a.critical);
  if (failing.length) return { result: 'fail', why: 'check', check: failing[0], step: failing[0].step };
  if (review?.decision === 'changes') return { result: 'fail', why: 'changes' };
  const noClip = evidence.find((e) => e.kind === 'clip' && !['received', 'na'].includes(e.status));
  const cannot = Object.entries(caps).find(([, c]) => !c.ok);
  if (state === 'incomplete' && cannot) return { result: 'blocked', why: 'capability', step: cannot[0], capability: cannot[1].name, rule: cannot[1].onMissing };
  if (state === 'incomplete' && noClip) return { result: 'blocked', why: 'noClip', step: noClip.step };
  const unread = evidence.find((e) => e.kind === 'source' && ['missing', 'refused'].includes(e.status));
  if (state === 'incomplete' && unread) return { result: 'blocked', why: 'unread', step: unread.step, source: unread.source };
  if (state !== 'complete') return { result: 'blocked', why: state };
  if (!pin.evaluators) return review ? { result: 'pass', why: 'accepted' } : { result: 'blocked', why: 'noReviewer' }; // a run from before evaluators
  if (!review && !checks.some((c) => c.kind === 'exact' && c.result === 'pass')) return { result: 'blocked', why: 'nothing' };
  return { result: 'pass', why: review ? 'accepted' : 'checked' };
}
// how many of the checks that apply passed; what does not apply is said beside it, never counted in, and the AI judge, which decides nothing, is not counted
export function countOf(checks) {
  const own = checks.filter((c) => c.kind !== 'judge'), applies = own.filter((c) => c.result !== 'na');
  return { passed: applies.filter((c) => c.result === 'pass').length, total: applies.length, na: own.length - applies.length };
}
