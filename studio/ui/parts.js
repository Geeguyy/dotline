// Small parts used on more than one page.
import { h } from './dom.js';
import { icon } from './icons.js';
import { w } from '../words.js';
import { person, firstOf } from '../model.js';

const STATE = {
  blocked: ['block', 'bad'], failing: ['fail', 'bad'], awaiting: ['wait', 'wait'], approved: ['ok', 'accent'],
  decide: ['wait', 'wait'], deployed: ['rocket', 'good'], draft: ['draft', ''], archived: ['archive', ''],
};
/** more: what stands behind the state, as “4 to fill” */
export function stateChip(state, more) {
  const [ic, tone] = STATE[state] ?? ['todo', ''];
  return h('span', { class: `chip ${tone}`, 'data-state': state }, icon(ic), more ? `${w(`state.${state}`)} · ${more}` : w(`state.${state}`));
}

const STATUS = { ok: 'ok', block: 'block', wait: 'wait', todo: 'todo' };
export function statusMark(status, word = w(`status.${status}`)) {
  return h('span', { class: `st ${status}` }, icon(STATUS[status] ?? 'todo'), word);
}

export function avatar(d, id, cls = '') {
  const p = person(d, id);
  if (id === 'agent') return h('span', { class: `avatar agent ${cls}`, title: p.name }, icon('agent', 's16'));
  if (id === 'system') return h('span', { class: `avatar agent ${cls}`, title: p.name }, icon('pulse', 's16'));
  return h('span', { class: `avatar ${cls}`, title: p.name }, p.initials);
}

export function who(d, id, { me = true, sm = true, short = false } = {}) {
  if (!id) return h('span', { class: 'muted' }, '—');
  const p = person(d, id);
  if (short) return h('span', { class: 'who', title: p.name }, avatar(d, id, 'sm'), id === d.me ? w('shell.youCap') : id === 'agent' ? 'Agent' : firstOf(p.name));
  return h('span', { class: 'who' }, avatar(d, id, sm ? 'sm' : ''), p.name, me && id === d.me ? h('span', { class: 'muted' }, ` (${w('shell.you')})`) : null);
}

export const sample = (word = w('truth.sample')) => h('span', { class: 'tag', title: w('truth.badgeTip') }, word);

// A press that belongs to a later checkpoint says so where it stands, instead of pretending.
export function laterNote(text) {
  return h('div', { class: 'later-note' }, icon('later'), h('span', null, text));
}

export function btn(label, { kind = '', icon: ic, onClick, href, ...rest } = {}) {
  const kids = [ic ? icon(ic, 's16') : null, label];
  if (href) return h('a', { class: `btn ${kind}`, href, ...rest }, kids);
  return h('button', { type: 'button', class: `btn ${kind}`, onClick, ...rest }, kids);
}

// what is not in this preview is shown and named, never pressed: no link, no button, no stop for the Tab key
export const soonTag = () => h('span', { class: 'badge soon' }, w('soon.tag'));
export const soonBtn = (label, { icon: ic, kind = '', ...rest } = {}) => h('span', { class: `btn soon ${kind}`.trim(), 'aria-disabled': 'true', title: w('soon.tip'), ...rest }, ic ? icon(ic, 's16') : null, label, soonTag());
export const betaTag = () => h('span', { class: 'badge beta' }, w('mode.beta'));

// every button that calls the agent looks the same (Gate v3, page 12); Save, Edit and Delete never do. solid: the one main AI press of a page
export const aiBtn = (label, { solid = false, kind = '', ...rest } = {}) => btn(label, { icon: 'ai', kind: `ai ${solid ? 'solid' : ''} ${kind}`.trim(), ...rest });

export function field({ id, label, help, error, control }) {
  return h('div', { class: `field ${error ? 'bad' : ''}` },
    h('label', { for: id }, label),
    control,
    error ? h('div', { class: 'err', id: `${id}-err`, role: 'alert' }, icon('warn'), error) : null,
    help ? h('div', { class: 'help', id: `${id}-help` }, help) : null,
  );
}
