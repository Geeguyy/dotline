// What the Overview counts: which steps are filled, the four numbers, and the dots of the chart. Only from rows; what no row says is “—” with why, never 0. No DOM.
import { w, has } from '../words.js';
import { caseCount, graphOf, runsOf, testSummary, validate } from '../model.js';
import { ago, dur } from '../ui/format.js';
import { hotOf, toFill } from '../workflow/lacks.js';
import { flowOrder } from '../workflow/graph.js';
import { pinned } from '../skills/bind.js';
import { modeOf } from '../mode.js';

const NOT = '—', n0 = (n) => n.toLocaleString('en'), some = (one, many, n) => w(n === 1 ? one : many, { n: n0(n) });
const word = (r) => (r.words ? w('wf.st.words') : has(`wf.st.${r.kind}`) ? w(`wf.st.${r.kind}`) : r.text);

/** what each step or group still lacks, in a few words: id → { text, hot }. What is not connected is no fault of a step */
export function lacksAt(d, p) {
  const rows = d.live ? toFill(p.live.lacks ?? []) : validate(d, p).filter((i) => !i.soft), hot = d.live ? new Set(hotOf(d, p).map((r) => r.id)) : null, at = {};
  for (const r of rows) if (r.node) { const x = (at[r.node] ??= { words: new Set(), hot: false }); x.words.add(word(r)); x.hot ||= hot ? hot.has(r.id) : true; }
  return Object.fromEntries(Object.entries(at).map(([id, x]) => { const all = [...x.words]; return [id, { text: all.slice(0, 2).join(' · ') + (all.length > 2 ? ` · +${all.length - 2}` : ''), hot: x.hot }]; }));
}
/** every step in the order it runs */
export function mapRows(d, p, at = lacksAt(d, p)) {
  return flowOrder(graphOf(d, p)).steps.map((id) => ({ id, filled: !at[id], lacks: at[id]?.text ?? null, hot: !!at[id]?.hot }));
}

/** the test rounds and runs that ended, oldest first. The preview's sample rounds never said how long they took, so only its runs are dots */
export function dotsOf(d, p) {
  if (d.live) return { dots: p.live.ran.rows, of: p.live.ran.of };
  const dots = runsOf(d, p).map((r) => ({ id: r.id, kind: 'run', at: r.startedAt, ms: r.durationMs, ok: r.status !== 'failed', passed: null, of: null, version: r.version, by: 'sample' })).sort((a, b) => a.at.localeCompare(b.at));
  return { dots: dots.slice(-40), of: dots.length };
}
export const byWords = (r) => w(`ov.by.${r.by}`);

export function lastRound(d, p) {
  if (d.live) { const r = p.live.ran.rows.findLast((x) => x.kind === 'test'); const old = p.live.tests?.find((x) => x.id === r?.id)?.old; return r ? { passed: r.passed, of: r.of, real: r.by !== 'recorded', version: r.version, sub: `${r.version}, ${ago(r.at)}, ${byWords(r)}${old ? `. ${w('ov.num.old')}` : ''}` } : null; }
  const t = testSummary(d, p); return t ? { passed: t.passed, of: t.total, sub: `${t.latest.version}, ${ago(t.latest.at)}` } : null;
}
const calls = (u) => `${some('ov.num.call', 'ov.num.calls', u.calls)}, ${u.tokens == null ? w('ov.num.noTokens') : w('ov.num.tokens', { n: n0(u.tokens) })}`;

export function numbersOf(d, p) {
  const rows = mapRows(d, p), open = rows.filter((r) => !r.filled).length, cases = caseCount(d, p), last = lastRound(d, p), use = d.live ? p.live.use : null;
  const num = (id, value, sub, apart = null) => ({ id, name: w(`ov.num.${id}`), value, sub, apart }), of = (a, b) => w('ov.num.of', { a: n0(a), b: n0(b) });
  return [
    rows.length ? num('filled', of(rows.length - open, rows.length), open ? some('ov.num.openOne', 'ov.num.open', open) : w('ov.num.openNone')) : num('filled', NOT, w('ov.num.noSteps')),
    num('cases', n0(cases), w('ov.num.casesIn')),
    last?.of ? num('passed', of(last.passed, last.of), last.sub) : num('passed', NOT, w(last ? 'ov.num.roundUnread' : 'ov.num.noRound')),
    !use ? num('use', NOT, w('ov.num.useUnknown'))
      : num('use', n0(use.real.calls), use.real.calls ? (use.real.tokens == null ? w('ov.num.noTokens') : w('ov.num.useTokens', { n: n0(use.real.tokens) })) : w('ov.num.useNone'), use.simulated.calls ? w('ov.num.simulated', { what: calls(use.simulated) }) : null),
  ];
}
export const dotWords = (r) => [w(r.kind === 'test' ? 'ov.dot.test' : 'ov.dot.run', { v: r.version }), r.of ? w('ov.dot.passed', { a: r.passed, b: r.of }) : w(r.ok ? 'ov.dot.ok' : 'ov.dot.bad'), dur(r.ms), ago(r.at)].join(', ');
/** what the steps work from, each version once. null: an app holds none. why: said in place of the rows */
export function contextRows(d, p, g) {
  if (!modeOf(p).contract) return null;
  if (d.live && !p.live?.knows) return { rows: [], why: 'unread' }; // the live app reads the notes and Skills of the project that is open
  const rows = pinned(d, p, g); return { rows, why: rows.length ? null : 'none' };
}
