// The press that takes something away, the same on every page: it says Delete, Archive, Retire, Disable or Detach as remove.js decides,
// shows every place that is affected before it is done, and where it may not be pressed it says why.
import { h } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { btn } from '../ui/parts.js';
import { confirmDialog, toast } from '../ui/overlays.js';
import { w } from '../words.js';
import { person } from '../model.js';
import { removalOf } from './remove.js';
import { act } from './parts.js';

const IC = { delete: 'trash', archive: 'archive', retire: 'archive', disable: 'hide', detach: 'archive' }, MOST = 4;
const say = (key, kind) => { const own = w(`${key}.${kind}`); return own === `${key}.${kind}` ? w(key) : own; };

// what is affected, place by place; an item of another project is said to be there
export function impactEl(p, r, kind) {
  return h('span', { class: 'rm-body' }, h('span', null, w(r.used ? 'rm.used' : 'rm.free')),
    Object.entries(r.refs).map(([place, l]) => h('span', { class: 'rm-row', 'data-place': place }, h('span', { class: 'muted' }, `${w(`rm.kind.${place}`)} (${l.length})`), h('span', null, l.slice(0, MOST).map((x) => (x.project && x.project !== p.id ? w('rm.other', { name: x.name }) : x.name)).join(', '), l.length > MOST ? ` ${w('rm.more', { n: l.length - MOST })}` : ''))),
    h('span', { class: 'rm-then' }, say(`rm.then.${r.does}`, kind)));
}
// after: where to go when it is gone (deleted things have no page any more)
export function removeBtn(ctx, what, { id, after, kind = 'sm' } = {}) {
  const { d, p } = ctx, r = removalOf(d, p, what), label = w(`rm.do.${r.does}`);
  if (!r.may.ok) return h('div', { class: 'rm-no' }, btn(label, { kind, icon: IC[r.does], id, disabled: true, 'aria-describedby': `${id}-no` }), h('p', { class: 'small muted', id: `${id}-no` }, icon('lock', 's16'), w(r.may.why, { who: r.may.who ? person(d, r.may.who).name : '' })));
  const go = () => { const out = act('rmDo', { project: p.id, ...what, does: r.does }); if (out.error) return; if (!out.label) toast(w(`rm.done.${what.kind}`, { name: r.name, v: out.v })); after?.(r); };
  return btn(label, { kind: `${kind} ${r.does === 'delete' ? 'danger' : ''}`.trim(), icon: IC[r.does], id, 'data-does': r.does, onClick: () => confirmDialog({ title: w('rm.ask', { do: label, name: r.name }), body: impactEl(p, r, what.kind), confirm: label, danger: r.does === 'delete', onConfirm: go }) });
}
export const backBtn = (ctx, what, label, id) => btn(label, { kind: 'sm', icon: 'undo', id, onClick: () => { const o = act('rmBack', { project: ctx.p.id, ...what }); if (!o.error && !o.label && o.v) toast(w('rm.done.back', { name: what.id, v: o.v })); } });
