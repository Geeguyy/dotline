// A proposal of the live app in its parts: the goal, the workflow, the notes, the Skills and the test cases, each with what was, what becomes and what still lacks. What the server filled in and what it left come with the proposal
// (server/studio/proposal.ts). The one thing chosen here is whether the person takes an approval on: it is sent with Apply and stands nowhere before.
import { h } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { saidOf } from '../workflow/fill.js';
import { inputWords } from '../workflow/stand.js';
import { wordOf } from './caseWords.js';
import { say } from './english.js';
import { w } from '../words.js';
import '../words.talk.js';

const PARTS = [['goal', 'Goal'], ['workflow', 'Workflow'], ['brain', 'Brain'], ['skills', 'Skills'], ['cases', 'Test cases']];
const partOf = (r) => (r.kind === 'goal' ? 'goal' : r.kind === 'cases' ? 'cases' : r.kind === 'toWrite' ? 'brain' : r.words ? (r.words.kind === 'skill' ? 'skills' : 'brain') : 'workflow');
/** how a case ends that holds no words */
const ENDS = { ask: 'asks back', reject: 'stops without an answer' };
const you = {};
/** the approvals the person takes on with this proposal: only those that still wait for somebody */
const taken = (m) => (you[m.run] ??= new Set(m.fill?.mine ?? []));
export const youOf = (m) => [...taken(m)].filter((id) => m.fill?.approve.includes(id));
const pair = (word, xs) => (xs.length ? h('div', { class: `ba ${word === 'Before' ? 'was' : 'now'}` }, h('span', { class: 'k' }, word), h('div', null, xs.map((x) => h('p', null, x)))) : null);
const both = (was, now) => h('div', { class: 'ba-w' }, pair('Before', was), pair(was.length ? 'After' : 'Added', now));

function bodyOf(key, it, changes) {
  const m = it.live, f = m.fill, word = (kind) => f.words.filter((x) => x.kind === kind).map((x) => h('div', { class: 'pr-word' }, h('b', null, x.name), h('span', { class: 'muted' }, m.state === 'applied' ? ' was added as a draft' : ' as a draft, until you approve it'), both([], x.content.split('\n'))));
  if (key === 'goal') return f.goal ? [both(f.goal.was ? [f.goal.was] : [], [f.goal.now])] : [];
  if (key === 'workflow') return changes ? [changes] : [];
  if (key === 'brain') return word('note'); if (key === 'skills') return word('skill');
  const was = new Map((m.before.cases ?? []).map((c) => [c.id, c])), line = (c) => `${c.name}: ${[c.expect, ...(c.must ?? [])].filter(Boolean).map((x) => `must have ${wordOf(x)}`).concat((c.not ?? []).map((x) => `must not have ${wordOf(x)}`)).join(', ') || ENDS[c.want] || 'gives an answer'}`;
  const now = m.after.cases ?? [], fresh = now.filter((c) => !was.has(c.id)), other = now.filter((c) => was.has(c.id) && line(c) !== line(was.get(c.id))), gone = [...was.values()].filter((c) => !now.some((x) => x.id === c.id));
  return [fresh.length ? both([], fresh.map(line)) : null, ...other.map((c) => both([line(was.get(c.id))], [line(c)])), gone.length ? both(gone.map(line), ['Taken away']) : null].filter(Boolean);
}
/** the approvals this person can take on with Apply: one plain line each, on the card itself, since Apply sends them */
export function youEl(it) {
  const m = it.live; return (m.fill?.approve ?? []).map((id) => h('label', { class: 'small pr-you' }, h('input', { type: 'checkbox', id: `you-${it.id}-${id}`, checked: taken(m).has(id), onChange: (e) => { taken(m)[e.target.checked ? 'add' : 'delete'](id); } }), w(m.fill.mine?.includes(id) ? 'pr.youAsked' : 'pr.you', { name: m.after.steps.find((s) => s.id === id)?.name ?? '' })));
}
/** what a part still lacks */
function lackEl(it, r) {
  return h('li', { 'data-row': r.id, 'data-group': r.group }, h('span', { class: 'st todo' }, icon('todo', 's16')), h('div', null, h('p', null, r.sort === 'input' ? inputWords((it.live.after?.fields ?? []).find((f) => f.id === r.slot) ?? { name: r.text }) : r.text), saidOf(r)));
}
const LEFT = { person: 'Waits for you', agent: 'Still lacks', connect: w('ar.h') };
export function inParts(it, changes) {
  const m = it.live, f = m.fill, left = f.left.filter((r) => r.kind !== 'client'), calls = m.source?.calls ?? [], filled = calls.filter((c) => /^fill \d/.test(c.name)).length;
  return h('div', { class: 'pr-parts' },
    PARTS.map(([key, title]) => {
      const body = bodyOf(key, it, changes), rows = left.filter((r) => partOf(r) === key);
      if (!body.length && !rows.length) return null; // a part that stays as it is needs no line
      return h('section', { class: 'pr-part', 'data-part': key, 'aria-label': title }, h('h4', null, title), body,
        ['person', 'agent', 'connect'].map((g) => { const xs = rows.filter((r) => r.group === g); return xs.length ? h('div', { class: 'pr-left' }, h('p', { class: 'small ink2' }, `${LEFT[g]} (${xs.length})`), h('ul', { class: 'ins-lacks' }, xs.map((r) => lackEl(it, r)))) : null; }));
    }),
    calls.length ? h('p', { class: 'small muted pr-calls' }, `The AI was asked ${calls.length === 1 ? 'once' : `${calls.length} times`}${filled ? `: ${calls.length - filled} for the proposal, ${filled} to fill in what it lacked` : ''}.`) : null);
}
/** what the agent still does, or where it stopped: said on the card */
export function fillEl(it) {
  const f = it.live.fill; if (!f) return null;
  return f.state === 'going' ? h('p', { class: 'small', role: 'status' }, 'The agent is filling in what this proposal still lacks.') : f.state === 'stopped' ? h('p', { class: 'clash small', role: 'status' }, icon('warn', 's16'), h('span', null, `The agent stopped before everything was filled in. ${say(f.why)} The proposal is here as far as it came, with what it lacks.`)) : null;
}
/** each call of a run and why there was one, for Run info */
const WHY = [[/^architect$/, 'The proposal'], [/^ask$/, 'The answer'], [/^repair/, 'Its answer did not hold, so it was asked to mend it']];
const FAILED = ', no answer came';
export const callsEl = (calls) => h('ol', { class: 'pr-why', id: 'run-calls' }, calls.map((c) => { const n = /^fill \d+: (\d+)/.exec(c.name); return h('li', null, `${n ? (n[1] === '0' ? 'To write the note or Skill you asked for' : `To fill in ${n[1]} of what the proposal lacked`) : WHY.find(([re]) => re.test(c.name))?.[1] ?? c.name}${c.state === 'failed' ? FAILED : ''}`, h('span', { class: 'muted' }, ` · ${c.tokensIn} in, ${c.tokensOut} out`)); }));
