// What keeps a draft from running, as rows on a page, and “Fix with Agent”: it asks the agent with the step, the reason and the limits. The agent only proposes; Apply stays a press of its own.
import { h } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { aiBtn, btn } from '../ui/parts.js';
import { canEdit, graphOf } from '../model.js';
import { url } from '../router.js';
import { w } from '../words.js';
import { byHand } from './lacks.js';
import { fillIt } from './fill.js';
import { fixWords } from './stand.js';

export const tellAgent = (p, i) => window.dispatchEvent(new CustomEvent('studio:tell-agent', { detail: { project: p.id, about: i.step, words: fixWords(i) } }));
/** the one way out of an issue: words that wait are read and approved where they stand, a tool is the agent's work, the rest is a field */
export function fixEl(ctx, i, id) {
  const { d, p, route } = ctx;
  if (i.fix === 'agent') return canEdit(d, p) ? aiBtn(w('st.fix'), { kind: 'sm', id, title: w('st.fixTip'), onClick: () => tellAgent(p, i) }) : null;
  return btn(w(byHand(i.row)), { kind: 'sm', id, onClick: () => fillIt(route.company, p, i.row) });
}
/** one issue: its step (the way there, unless this is its step already), the reason, and the one control */
export function issueEl(ctx, i, { id, here = false, control = true } = {}) {
  const { p, route } = ctx;
  return h('li', { 'data-issue': i.id, 'data-step': i.step }, h('span', { class: 'st wait' }, icon('block', 's16')), h('div', null,
    i.name && !here ? h('a', { class: 'is-step', id: `${id}-step`, href: url.wf(route.company, p.id, isFrame(ctx, i.step) ? { frame: i.step } : { step: i.step }) }, i.name) : null,
    h('p', null, i.why), control ? fixEl(ctx, i, `${id}-fix`) : null));
}
const isFrame = ({ d, p }, id) => graphOf(d, p).groups.some((x) => x.id === id);
