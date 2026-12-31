// What an answer of the server has beside the words of the preview: the changed expectations a person ticks, the cases, what was left out, and the trace in one line. The thread itself is the preview's (playground/chat.js, context/proposal.js).
import { h } from '../ui/dom.js';
import { data } from '../store.js';
import { nameOf, setOfRun } from './standing.js';

const OP = { add: 'new', change: 'changed', remove: 'taken away' }, ticked = {};
export const tickedOf = (run) => [...(ticked[run] ?? [])];
/** what a person decides beside Apply, and why a press was refused: on the card */
export function liveAsk(it, open) {
  const x = it.live, no = data().projects ? data().refusedIn?.(it.run) : null;
  return [
    open && x.ticks.length ? h('fieldset', { class: 'live-ticks' }, h('legend', { class: 'small' }, 'These change what a test case expects. Only the ones you tick are applied.'), x.ticks.map((t) => h('label', { class: 'small' }, h('input', { type: 'checkbox', checked: ticked[x.run]?.has(t.n), onChange: (e) => { ticked[x.run] ??= new Set(); ticked[x.run][e.target.checked ? 'add' : 'delete'](t.n); } }), t.words))) : null,
    no && !(open && x.stale) ? h('p', { class: 'clash small', role: 'alert' }, no) : null,
  ];
}
/** what the agent could not do or left out: under Details */
export function liveMore(it) {
  const x = it.live, cases = Object.entries(x.cases).filter(([, xs]) => xs.length);
  return [
    cases.length && !x.fill ? h('p', { class: 'small ink2' }, `Test cases: ${cases.map(([op, xs]) => `${xs.join(', ')} (${OP[op]})`).join(' · ')}`) : null,
    x.refused.length ? h('p', { class: 'small muted' }, `Not possible, so left out: ${x.refused.join(' · ')}`) : null,
    x.wanted.length ? h('p', { class: 'small ink2' }, `Tools this needs that are not here yet: ${x.wanted.map((y) => y.name).join(', ')}`) : null,
    x.left.length ? h('p', { class: 'small muted' }, `Left out: ${x.left.join(' ')}`) : null,
  ];
}
/** the trace in one line: which version of which set answered, through which program, whether a real AI did, and the revision an Apply made */
const REAL = { live: 'Real AI', simulated: 'Simulated: a pretend program answered', recorded: 'Recorded answer' };
export const traceLine = (m) => (m.source ? h('p', { class: 'tiny muted live-trace' }, [`${nameOf(m.source)} v${m.source.version}`, setOfRun(m.source), m.source.provider, m.source.model, m.source.effort, REAL[m.source.evidence], `run ${m.run}`, m.revision ? `made revision ${m.revision.slice(0, 8)}` : null].filter(Boolean).join(' · ')) : null);
/** how a proposal ended. The server does not keep who and when for every press: then only what is known is said */
export const saidOf = (it, when) => {
  const m = it.live, by = m.by ? ` by ${m.by}` : '', at = m.decidedAt ? `, ${when(m.decidedAt)}` : '';
  return { applied: `Applied${by}${at}. The overview works out readiness and the next action anew.`, discarded: `Declined${by}${at}. The draft is as it was.`, undone: 'Taken back. The draft is as it was before.' }[m.state] ?? 'A newer proposal took its place. The draft is as it was.';
};
