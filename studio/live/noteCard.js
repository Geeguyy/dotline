// "Remember this" in the talk: the note an answer offered, as the server reads it (server/studio/remember.ts). Nothing of it is written before the press; what a person changes here stays in this tab until then.
import '../words.remember.js';
import { h } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { btn } from '../ui/parts.js';
import { ago, dayTime } from '../ui/format.js';
import { diffEl } from '../brain/parts.js';
import { canEdit } from '../model.js';
import { dispatch } from '../store.js';
import { url } from '../router.js';
import { w } from '../words.js';

export const NOTE_KINDS = ['decision', 'constraint', 'lesson', 'note'];
const hand = new Map(); // run → what a person changed on the open card (memory only)
/** the card as it would be saved now: the note as offered, with what a person changed. renews: the note it becomes a new version of */
export function noteNow(n, own = {}) {
  const renews = own.renews === undefined ? n.renews : own.renews, old = n.near.find((x) => x.name === renews) ?? null;
  return { name: own.name ?? n.name, kind: own.kind ?? n.kind, renews: old?.name ?? null, seen: old?.seen ?? null, was: old?.text ?? null, text: own.text ?? (old ? old.to : n.text) };
}
/** what the press sends: exactly what the card shows */
export const pressOf = (run, x) => ({ run, what: 'save', name: x.name.trim(), kind: x.kind, text: x.text.trim(), ...(x.renews ? { renews: x.renews, seen: x.seen } : {}) });

export function noteCard(ctx, m) {
  const { d, p, route } = ctx, n = m.live?.note, run = m.live?.run ?? m.run; if (!n) return null;
  const edit = canEdit(d, p), id = (x) => `nt-${x}-${run}`;
  if (n.state !== 'open') return h('section', { class: 'proposal tk-card folded nt-card', 'data-kind': 'note', 'data-state': n.state, 'aria-labelledby': id('t') },
    h('div', { class: `st ${n.state === 'saved' ? 'ok' : n.state === 'proposed' ? 'wait' : 'todo'} small` }, icon(n.state === 'saved' ? 'ok' : n.state === 'proposed' ? 'wait' : 'block', 's16'), w(`nt.${n.state}`)), h('h3', { id: id('t') }, n.as ?? n.name),
    n.state === 'proposed' && n.approver ? h('p', { class: 'small ink2' }, w('nt.who', { name: n.approver })) : null, n.at ? h('p', { class: 'small muted', title: dayTime(n.at) }, `${n.by}, ${ago(n.at)}`) : null,
    n.id && n.state !== 'cancelled' ? h('div', { class: 'actions' }, h('a', { class: 'btn sm', id: id('go'), href: url.item(route.company, p.id, { kind: 'brain', id: n.id }) }, icon('brain', 's16'), w('nt.open'))) : null);
  const own = hand.get(run) ?? {}, x = noteNow(n, own), set = (patch, draw = true) => { hand.set(run, { ...(hand.get(run) ?? {}), ...patch }); if (draw) ctx.redraw(); };
  const focus = (what) => requestAnimationFrame(() => document.getElementById(id(what))?.focus({ preventScroll: true }));
  const press = async (body) => { if (hand.get(run)?.busy) return; set({ busy: true, error: null }); const out = await dispatch('keepNote', { project: p.id, body }); if (out?.error) { set({ busy: false, error: out.error }); focus('save'); } else { hand.delete(run); ctx.redraw(); focus('go'); } };
  const field = (what, label, el) => h('div', { class: 'field' }, h('label', { for: id(what) }, label), el);
  return h('section', { class: 'proposal tk-card nt-card open', 'data-kind': 'note', 'data-state': 'open', 'aria-labelledby': id('t') },
    h('div', { class: 'tk-kind small' }, icon('brain', 's16'), w('nt.kind'), h('span', { class: 'st wait', 'data-pending': '' }, w('pr.pending'))),
    h('h3', { id: id('t') }, x.renews ?? x.name),
    h('p', { class: 'small muted' }, `${w(`nt.t.${x.kind}`)} · ${w('nt.source')}: ${w('nt.from', { when: ago(m.at) })}`),
    n.near.length ? [h('p', { class: 'small ink2' }, w('nt.near', { names: n.near.map((y) => y.name).join(', ') })), field('where', w('nt.where'), h('select', { class: 'select', id: id('where'), disabled: !edit, onChange: (e) => { set({ renews: e.target.value || null, text: undefined }); focus('where'); } }, h('option', { value: '', selected: !x.renews }, w('nt.new')), n.near.map((y) => h('option', { value: y.name, selected: y.name === x.renews }, w('nt.renew', { name: y.name })))))] : null,
    n.skills.length ? h('p', { class: 'small ink2' }, w('nt.skill', { names: n.skills.map((s) => s.name).join(', ') })) : null,
    own.editing ? [x.renews ? null : field('name', w('nt.title'), h('input', { class: 'input', id: id('name'), maxlength: 60, value: x.name, onInput: (e) => set({ name: e.target.value }, false) })),
      field('kind', w('nt.sort'), h('select', { class: 'select', id: id('kind'), onChange: (e) => set({ kind: e.target.value }, false) }, NOTE_KINDS.map((k) => h('option', { value: k, selected: k === x.kind }, w(`nt.t.${k}`))))),
      field('text', w('nt.words'), h('textarea', { class: 'textarea', id: id('text'), rows: 4, value: x.text, onInput: (e) => set({ text: e.target.value }, false) }))]
      : x.renews ? diffEl(x.was, x.text, id('diff')) : h('p', { class: 'nt-text' }, x.text),
    h('p', { class: 'small muted' }, w('nt.none'), n.approver ? ` ${w('nt.who', { name: n.approver })}` : ''),
    own.error ? h('p', { class: 'clash small', role: 'alert' }, icon('warn', 's16'), h('span', null, own.error)) : null,
    edit ? h('div', { class: 'actions' }, btn(own.busy ? w('nt.saving') : w(n.approver ? 'nt.propose' : 'nt.save'), { kind: 'sm primary', icon: 'check', id: id('save'), disabled: !!own.busy, onClick: () => press(pressOf(run, noteNow(n, hand.get(run)))) }),
      btn(w(own.editing ? 'nt.done' : 'nt.edit'), { kind: 'sm', icon: 'draft', id: id('edit'), disabled: !!own.busy, onClick: () => { const on = !hand.get(run)?.editing; set({ editing: on }); focus(on ? 'text' : 'edit'); } }),
      btn(w('nt.cancel'), { kind: 'sm ghost', id: id('cancel'), disabled: !!own.busy, onClick: () => press({ run, what: 'cancel' }) })) : null);
}
