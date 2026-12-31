// Who answers in a project: Claude Code or Codex, its model, the effort. One quiet line of words beside Send, the same in the Playground, on Start New and in the drawer. What it offers is what the server read from the connected programs (server/studio/choice.ts); nothing is written here.
import { fill, h } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { closePop, popover, toast } from '../ui/overlays.js';
import { dispatch } from '../store.js';
import { toAdmin } from './session.js';

const OF_AGENT = ['agent_unread', 'agent_stopped', 'model_open', 'position_unknown', 'unread']; // no choice of a model opens these
/** who would answer with this choice (null: what the agent names), as words, and why nobody would */
export function answerer(d, choice) {
  const all = d.choices?.providers ?? [], s = d.choices?.start, x = choice ?? { provider: s?.provider ?? null, model: d.ai.model, effort: d.ai.effort };
  const p = all.find((q) => q.id === x.provider), m = p?.models.find((q) => q.id === x.model);
  const base = { provider: x.provider, model: x.model, effort: x.effort, chosen: Boolean(choice), tested: !choice || Boolean(s && s.model === x.model && s.effort === x.effort), words: [p?.name, m?.name ?? x.model, x.effort].filter(Boolean).join(' · ') || 'Nobody answers now' };
  if (!choice || !d.choices || OF_AGENT.includes(d.ai.code)) return { ...base, ready: d.ai.ready, why: d.ai.why };
  const why = !p ? d.choices.words.model : p.code ? `${p.name}: ${p.reason}` : !m ? d.choices.words.model : !m.efforts.includes(x.effort) ? d.choices.words.effort : null;
  return { ...base, ready: why === null, why };
}
export const choiceIn = (d, project) => d.choices?.projects[project] ?? null;
export const answererOf = (d, project) => answerer(d, choiceIn(d, project));

/** the control. onPick(choice): keeps it, → words when it was refused. fixed: why it cannot be opened here */
export function chooser(d, { id, choice, onPick, fixed = null }) {
  if (!d.live || !d.choices) return null;
  const a = answerer(d, choice), label = `Who answers: ${a.words}${a.tested ? '' : '. Not tested with this agent'}`;
  return h('button', { type: 'button', class: `btn sm ghost who-ai ${a.ready ? '' : 'shut'}`, id, 'aria-haspopup': 'dialog', 'aria-expanded': 'false', 'aria-label': label, title: fixed ?? label, disabled: Boolean(fixed), onClick: (e) => open(d, e.currentTarget, a, onPick) },
    h('span', { class: 'who-ai-w' }, a.words), icon('chevDown', 's16'));
}
/** the control of a project that is there: what it says is kept by the server, for every page of it */
export const projectChooser = (d, p, id, editable) => chooser(d, { id, choice: choiceIn(d, p.id), fixed: !editable ? 'You cannot change this project.' : p.owner !== d.me ? 'Only the owner of a project chooses who answers in it.' : null, onPick: async (choice) => (await dispatch('chooseAi', { project: p.id, choice }))?.error ?? null });
/** said under the words when it is so */
export const untested = (d, choice) => (d.live && d.choices && !answerer(d, choice).tested ? 'Not tested with this agent.' : null);

/** why nobody would answer in this project (that a choice was not tested stands in the chooser): under a Send that has no composer of a thread */
export function whoNotes(d, p, id) {
  if (!d.live) return null;
  const a = answererOf(d, p.id);
  return a.ready ? null : h('p', { class: 'ctx-no small', role: 'status', id: `${id}-ai` }, icon('warn', 's16'), h('span', null, a.why));
}

function open(d, anchor, now, onPick) {
  const { providers, start, words } = d.choices, pick = { provider: now.provider, model: now.model, effort: now.effort }, of = () => providers.find((p) => p.id === pick.provider), model = () => of()?.models.find((m) => m.id === pick.model);
  let sending = false, no = null;
  const el = h('div', { class: 'who-pop', role: 'dialog', 'aria-label': 'Who answers', onKeydown: (e) => {
    if (e.key !== 'Tab') return;
    const all = [...el.querySelectorAll('input:not(:disabled), button:not(:disabled)')].filter((x) => x.type !== 'radio' || x.checked || !el.querySelector(`input[name="${x.name}"]:checked`)), i = all.indexOf(document.activeElement), next = e.shiftKey ? i - 1 : i + 1; // stays inside until it is closed
    if (next < 0 || next >= all.length) { e.preventDefault(); all.at(next < 0 ? -1 : 0)?.focus(); }
  } });
  const radio = (name, value, on, inner, { disabled = false, onChange }) => h('label', { class: `who-row ${disabled ? 'off' : ''}` }, h('input', { type: 'radio', name: `who-${name}`, value, checked: on, disabled, onChange: () => { onChange(); no = null; draw(name); } }), h('span', { class: 'grow' }, inner));
  const group = (name, title, rows, more) => h('fieldset', { class: `who-g who-g-${name}` }, h('legend', null, title), rows, more);
  async function save() {
    sending = true; draw('save'); no = await onPick({ ...pick }); sending = false;
    if (no) { if (el.isConnected) draw('save'); else toast(no); } else { if (el.isConnected) closePop(); setTimeout(() => document.getElementById(anchor.id)?.focus({ preventScroll: true }), 50); } // the page was drawn again: the focus goes to the new one
  }
  function draw(at) {
    const p = of(), m = p && !p.code ? model() : null, whole = Boolean(m?.efforts.includes(pick.effort)), top = el.querySelector('.who-list')?.scrollTop ?? null, tested = start.model === pick.model && start.effort === pick.effort;
    fill(el,
      group('ai', 'AI', providers.map((q) => h('div', null, radio('ai', q.id, q.id === pick.provider, q.name, { disabled: Boolean(q.code), onChange: () => { if (pick.provider !== q.id) Object.assign(pick, { provider: q.id, model: null, effort: null }); } }),
        q.code ? h('p', { class: 'who-why small muted' }, q.reason, h('button', { type: 'button', class: 'link-btn small', id: `who-connect-${q.id}`, onClick: () => toAdmin('#/ai').catch((e) => toast(e.message)) }, 'Open AI Connection')) : null))),
      !p || p.code ? null : group('model', 'Model', h('div', { class: 'who-list' }, p.models.map((q) => radio('model', q.id, q.id === pick.model, q.name, { onChange: () => { pick.model = q.id; if (!q.efforts.includes(pick.effort)) pick.effort = q.efforts.includes(q.usual) ? q.usual : q.efforts[0]; } }))),
        pick.model && !m ? h('p', { class: 'who-why small' }, words.model) : null),
      m ? group('effort', 'Effort', h('div', { class: 'who-efforts' }, m.efforts.map((x) => radio('effort', x, x === pick.effort, x, { onChange: () => { pick.effort = x; } }))), !whole ? h('p', { class: 'who-why small' }, words.effort) : null) : null,
      h('div', { class: 'who-end' }, no ? h('p', { class: 'who-no small', role: 'alert' }, no) : h('p', { class: 'small muted', role: 'status' }, !whole ? (p && !p.code ? 'Choose a model.' : '') : tested ? 'The agent’s own model and effort.' : 'Not tested with this agent.'),
        h('button', { type: 'button', class: 'btn sm primary', id: 'who-save', disabled: !whole || sending, onClick: save }, sending ? 'Checking…' : 'Use in this project')));
    const list = el.querySelector('.who-list'); if (list && at !== 'ai') { if (top !== null) list.scrollTop = top; else { const on = list.querySelector('input:checked'); if (on) list.scrollTop = on.closest('label').offsetTop - list.offsetTop - 40; } }
    if (at) (at === 'save' ? el.querySelector('#who-save') : el.querySelector(`input[name="who-${at}"]:checked`))?.focus({ preventScroll: true });
    if (at) place();
  }
  /** it grows and shrinks with what is chosen: kept inside the window, on the side it opened */
  function place() { const r = anchor.getBoundingClientRect(), hgt = el.offsetHeight, below = r.bottom + 6; if (r.width) el.style.top = `${below + hgt <= innerHeight - 8 ? below : Math.max(8, r.top - 6 - hgt)}px`; }
  draw(null); popover(anchor, el, { align: 'right' }); draw(null); (el.querySelector('input:checked:not(:disabled)') ?? el.querySelector('input:not(:disabled), button'))?.focus({ preventScroll: true });
}
