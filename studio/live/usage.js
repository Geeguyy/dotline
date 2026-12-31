// What was used of AI, as the server counted it from the rows of the calls (server/studio/spent.ts). What no call told is N/A, never 0, and how many calls told it stands beside it. Costs are shown nowhere: none is measured.
import { h } from '../ui/dom.js';
import { dur } from '../ui/format.js';
import '../words.engineering.js';
import { w } from '../words.js';

const num = (n) => n.toLocaleString('en');
/** x: { calls, reported, in, out }. No call: 0 is known. Calls that told nothing: not known */
export const tokensOf = (x) => (!x ? w('us.na') : !x.calls ? '0' : !x.reported ? w('us.na') : num(x.in + x.out));
export const inOutOf = (x) => (x?.reported ? w('us.inOut', { i: num(x.in), o: num(x.out) }) : null);
export const coverOf = (x) => (x?.calls ? w('us.cover', { n: x.reported, of: x.calls }) : null);
/** Tokens and Time of a run of the live app, for Run info. r.usage: null where the server kept none */
export const runUsage = (r) => { const u = r.usage; return u?.calls ? { tokens: [tokensOf(u), inOutOf(u) && `(${inOutOf(u)})`, coverOf(u)].filter(Boolean).join(' · ').replace(' · (', ' ('), time: u.ms ? dur(u.ms) : w('us.na'), cost: w('us.na') } : { tokens: u ? w('us.noCall') : w('us.na'), time: w('us.na'), cost: w('us.na') }; };
/** the few lines at the top of Runs */
export function spentEl(p) {
  const s = p.live?.spent; if (!s) return null; const t = s.total, fact = (k, v, sub) => h('div', null, h('dt', null, w(k)), h('dd', null, v, sub ? h('span', { class: 'small muted' }, ` ${sub}`) : null)), part = (k) => (s[k].calls ? fact(`us.${k}`, tokensOf(s[k]), [w(s[k].calls === 1 ? 'us.call1' : 'us.calls', { n: num(s[k].calls) }), s[k].reported < s[k].calls ? coverOf(s[k]) : null].filter(Boolean).join(' · ')) : fact(`us.${k}`, w('us.none')));
  return h('section', { class: 'us', id: 'us', 'aria-label': w('us.h') }, h('dl', null, fact('us.total', tokensOf(t), inOutOf(t)), fact('us.aiCalls', num(t.calls), t.reported < t.calls ? coverOf(t) : null), fact('us.runs', num(t.runs)), h('div', { class: 'us-sep', 'aria-hidden': 'true' }), part('agent'), part('tests'), part('outside'), s.released.calls ? part('released') : null),
    s.simulated.calls ? h('p', { class: 'small muted', id: 'us-sham' }, w('us.sham', { n: num(s.simulated.calls) })) : null);
}
