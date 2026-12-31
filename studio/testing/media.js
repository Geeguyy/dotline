// What a pinned draft makes of a case, worked out from made-up material (fixtures.js) by plain arithmetic: which spans its Skill and
// Brain texts protect, which cuts touch them, which stay in the list. Only the pinned versions are read. No media, no AI, no DOM.
import { resolve, parseRef } from '../resources.js';
import { parseWhen } from '../workflow/graph.js';
import { media } from './fixtures.js';
import { clockOf } from './sets.js';
import { w } from '../words.js';

export const overlap = (a, b) => Math.max(0, Math.min(a.to, b.to) - Math.max(a.from, b.from));

// the rules a step was given, read from the text of its Skill and Brain at the pinned version, and from its own instruction and
// constraints. The made-up client understands these few sentences and no others
function rulesOf(d, pin, step) {
  const n = pin.graph.nodes.find((x) => x.id === step);
  const own = [n?.instructions, n?.constraints].filter(Boolean).join('\n');
  const bound = pin.refs.filter((r) => r.step === step).map((r) => { const x = resolve(d, parseRef(r.ref)); return x.ok && !x.restricted ? x.content ?? '' : ''; }).join('\n');
  const text = `${bound}\n${own}`;
  const every = /\b(?:every|all|any) (?:pauses?|silences?)\b(?![^.\n]*\bprice)/i.test(text);
  return { every, terms: /product names|prices/i.test(text), showPause: every || /while the host shows/i.test(text), pricePause: every || /before a price/i.test(text) || /\bpauses?\b[^.\n]*\bbefore\b[^.\n]*\bprices?\b/i.test(text), laterTake: /keep the later one/i.test(text) };
}

export function outputOf(d, pin) {
  const m = media[pin.files?.id];
  if (!m && pin.case.got == null && d.projects?.[pin.project]?.testKind === 'plain') return { text: w('xt.madeUp', { input: pin.case.input }), score: 3 };
  if (!m) return pin.case.got != null ? { text: pin.case.got, score: 4 } : null;
  const g = pin.graph, has = (id) => g.nodes.some((n) => n.id === id);
  const mark = rulesOf(d, pin, 'protect'), take = rulesOf(d, pin, 'takes');
  const marks = has('protect') ? m.spans.filter((s) => mark[s.needs]).map(({ from, to, what }) => ({ from, to, what })) : [];
  const candidates = m.candidates.filter((c) => (c.kind === 'take' ? has('takes') && (!c.needs || take[c.needs]) : has('detect'))).map(({ id, from, to, why, kind }) => ({ id, from, to, why, kind }));
  // the loop that checks the cuts: a step that measures, then a Condition whose named path takes the cut out of the list
  const loop = g.groups.find((x) => x.kind === 'loop' && x.nodes.some((id) => g.nodes.find((n) => n.id === id)?.type === 'branch')) ?? null;
  const branch = loop ? g.nodes.find((n) => loop.nodes.includes(n.id) && n.type === 'branch') : null;
  const feeds = (n) => pin.graph.edges.some((e) => e.from === n.id && e.to === branch?.id);
  const checker = loop ? g.nodes.find((n) => loop.nodes.includes(n.id) && (n.type === 'tool' || (['capability', 'agent', 'check'].includes(n.type) && feeds(n)))) : null;
  const named = branch?.conditions?.find((c) => c.when !== 'default') ?? null;
  const when = parseWhen(named?.when);
  const out = (ms) => !!(checker && when && when.field === 'overlap_ms' && (when.op === 'gt' ? ms > Number(when.value) : when.op === 'lt' ? ms < Number(when.value) : when.op === 'eq' ? ms === Number(when.value) : ms !== Number(when.value)));
  const cuts = [], review = [];
  let fail = null;
  for (const [i, c] of candidates.entries()) {
    const worst = marks.map((s) => ({ s, ms: overlap(c, s) })).sort((a, b) => b.ms - a.ms)[0] ?? null;
    const ms = worst?.ms ?? 0;
    if (checker && c.to > m.length) { // the checker refuses a cut that ends after the video
      fail ??= { round: i + 1, node: checker.id, cut: c.id, to: c.to, length: m.length };
      if ((loop.onFail ?? 'stop') === 'stop') break;
      review.push({ ...c, ms: 0, touches: null, failed: true });
      continue;
    }
    if (out(ms)) review.push({ ...c, ms, touches: worst.s.what }); else cuts.push(c);
  }
  const total = cuts.reduce((s, c) => s + c.to - c.from, 0);
  return { marks, candidates, cuts, review, fail, stopped: !!fail && (loop?.onFail ?? 'stop') === 'stop', length: m.length, clip: m.length - total, lines: m.lines, takes: m.takes, loop: loop?.id ?? null, branch: branch?.id ?? null, path: named?.label ?? null, checker: checker?.id ?? null, score: 4 };
}

// the same material as rows of a sample run (workflow/sample.js takes them instead of its own)
export function sampleRows(pin, out) {
  if (!out?.candidates) return null;
  const f = (slot) => pin.files.files.find((x) => x.slot === slot)?.name ?? '';
  const len = clockOf(out.length), n = out.candidates.length;
  const of = (k) => String(out.candidates.filter((c) => c.kind === k).length);
  const S = {
    transcript: { count: out.lines, unit: 'lines', ms: 180, rows: [['file', f('transcript')], ['length', len]] },
    source: { count: 1, unit: 'video', ms: 90, rows: [['file', f('source-video')], ['length', len]] },
    takes: { count: out.takes, unit: 'takes heard', ms: 3100, rows: [['takes to cut', of('take')]] },
    protect: { count: out.marks.length, unit: 'spans', ms: 2400, rows: out.marks.map((s) => [`${clockOf(s.from)}–${clockOf(s.to)}`, s.what]) },
    detect: { count: n, unit: 'candidates', ms: 610, rows: [['takes', of('take')], ['fillers', of('filler')], ['silences', of('silence')]] },
    cutlist: { count: n, unit: 'cuts', ms: 70, rows: [['in order', 'yes']] },
    render: { count: 1, unit: 'video', ms: 8400, rows: [['length', clockOf(out.clip)], ['cuts applied', String(out.cuts.length)]] },
    qa: { count: 1, unit: 'report', ms: 1200, rows: [['black frames', '0'], ['length', clockOf(out.clip)]] },
    approve: { count: 1, unit: 'approval', ms: 0, note: 'approve' },
    export: { count: 2, unit: 'files', ms: 400, rows: [['video', 'draft-clip.mp4'], ['cut list', 'cut-list.json']] },
  };
  const at = (r) => out.candidates[r - 1];
  const paths = {}, values = {}, fail = {};
  for (let r = 1; r <= n; r++) {
    const c = at(r), rv = out.review.find((x) => x.id === c.id);
    if (rv && !rv.failed && out.path) paths[r] = out.path;
    if (rv?.touches) values[r] = `touches ${rv.touches} by ${rv.ms} ms`;
    if (c.to > out.length && out.checker) fail[r] = { node: out.checker, why: `Cut ${r} ends at ${clockOf(c.to)}, after the video ends (${len}).`, todo: 'wf.run.todo.cutEnd' };
  }
  const R = out.loop ? { [out.loop]: { item: (r) => `${clockOf(at(r).from)}–${clockOf(at(r).to)} ${at(r).why}`, paths: out.branch ? { [out.branch]: paths } : {}, values, fail, ms: { validate: 40, safe: 2, review: 15 } } } : {};
  return { S, R };
}
