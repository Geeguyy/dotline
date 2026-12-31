// A test case and what became of it, in plain words. Passed, failed and blocked are read from the rounds the server kept (server/studio/tests.ts), never guessed. No DOM and no store: tested without a browser.
import '../words.testing.js';
import { w } from '../words.js';
import { partOf } from './cases.js';

/** a word of a case as a person reads it: output:<name>:<word> is about that one thing the workflow gives */
export const wordOf = (x, outs = []) => { const p = partOf(x, outs), m = /^output:([^:]+):\s*(.+)$/is.exec(x); return p.at ? `“${p.word.trim()}” in ${outs.find((o) => o.id === p.at).name || p.at}` : m ? `“${m[2]}” in ${m[1].trim()}` : `“${x}”`; };
const OVER = ['done', 'stopped'], list = (x) => (Array.isArray(x) ? x : []), quoted = (xs, outs) => { const q = xs.map((x) => wordOf(x, outs)); return q.length > 1 ? `${q.slice(0, -1).join(', ')} and ${q.at(-1)}` : q[0]; }, capital = (x) => x.charAt(0).toUpperCase() + x.slice(1);
/** a short name, and why the case is there: its own words after “;”, else what a case of its kind proves */
export function headOf(c) {
  const [first, ...rest] = String(c.name ?? '').split(c.edge ? /:\s+/ : /;\s+/), more = rest.join('; ').trim();
  const why = c.edge ? w('tc.why.edge') : more ? capital(more) : w(c.want === 'ask' ? 'tc.why.ask' : c.want === 'reject' ? 'tc.why.reject' : list(c.not).length ? 'tc.why.not' : 'tc.why.pass');
  return { title: first.trim() || c.id, why };
}
/** what a right end is. outs: the outputs of the workflow, for their names */
export function expectedOf(c, outs = []) {
  if (c.edge) return w(c.want === 'reject' ? 'tc.ex.edgeNo' : 'tc.ex.edgeYes', { n: c.edge.n });
  const not = list(c.not).filter(Boolean), no = not.length ? ` ${w('tc.ex.not', { words: quoted(not, outs) })}` : '', must = [c.expect, ...list(c.must)].filter(Boolean);
  if (c.want === 'ask') return w('tc.ex.ask') + no;
  if (c.want === 'reject') return w('tc.ex.reject') + no;
  return (must.length ? w('tc.ex.has', { words: quoted(must, outs) }) : w('tc.ex.gives')) + no;
}
/** what one case of one round came to: queued · running · waiting · pass · sham (right, but a pretend program answered) · fail · blocked (it could not be brought to an end) · stopped */
export function endOf(r, c) {
  if (c.ok !== null) return c.got === 'error' ? 'blocked' : !c.ok ? 'fail' : r.simulated ? 'sham' : 'pass';
  if (r.state === 'stopped') return 'stopped';
  if (c.state === 'queued') return 'queued';
  return r.state === 'held' ? 'blocked' : c.state === 'waiting' ? 'waiting' : 'running';
}
/** the newest that is known of a case. runs: newest first. A round that ended before it came to the case says nothing of it */
export function actualOf(runs, id) {
  for (const r of list(runs)) {
    const c = r.cases.find((x) => x.id === id); if (!c || (c.state === 'queued' && c.ok === null && OVER.includes(r.state))) continue;
    return { state: endOf(r, c), run: r.id, n: c.n, old: r.old === true, why: c.why ?? null, step: c.step ?? null, now: c.now ?? null, ms: c.ms, at: r.at, version: r.version ?? null, revision: r.revision ?? null };
  }
  return { state: 'none', run: null, old: false };
}
/** what a case gave: the result that was judged. An older run (or server) did not keep it: then what a person read or the last step gave, and that is said (last). done: the steps of this case. null: nothing to show */
export function resultOf(c, done) {
  if (typeof c?.gave === 'string') return c.gave ? { output: c.gave, last: false } : null;
  const read = done.findLast((s) => s.evidence === 'person' && s.input), step = done.findLast((s) => s.kind !== 'check' && s.output);
  return read ? { output: read.input, last: true } : step ? { output: step.output, last: true } : null;
}
export function countsOf(r) {
  const ends = r.cases.map((c) => endOf(r, c)), of = (...k) => ends.filter((x) => k.includes(x)).length;
  return { passed: of('pass', 'sham'), failed: of('fail'), blocked: of('blocked'), left: of('queued', 'running', 'waiting', 'stopped') };
}
