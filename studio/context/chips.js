// How a reference looks: a chip in the composer (it opens its thing, and can be taken out), the same as links under a sent message, and the
// line that says what was pinned for Testing. Everything of a chip comes from refs.js, read again at every drawing.
import { h } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { url } from '../router.js';
import { ui, setUi } from '../store.js';
import { w } from '../words.js';
import { ago, dayTime } from '../ui/format.js';
import { person, graphOf } from '../model.js';
import { groupOf } from '../workflow/graph.js';
import { revisionOf } from '../testing/pins.js';
import { readRef } from './refs.js';

export const KIND_ICON = { node: 'workflow', brain: 'brain', skill: 'book', file: 'doc', msg: 'chat' };
export function refUrl({ d, p, route }, r) {
  if (r.kind === 'node') return url.wf(route.company, p.id, groupOf(graphOf(d, p), r.id) ? { frame: r.id } : { step: r.id });
  if (r.kind === 'brain' && r.id === '*') return url.page(route.company, p.id, 'brain');
  if (r.kind === 'msg') return url.pg(route.company, p.id, readRef(d, p, r).thread, 'msg', r.id);
  return url.item(route.company, p.id, r);
}
const about = (x) => [w(`ctx.kind.${x.kind}`), x.name, x.state === 'restricted' || x.all ? null : `${x.kind === 'node' ? 'step' : x.kind}:${x.ref.id}@${x.version}`, x.scope, x.source].filter(Boolean).join(' · ');
// onRemove: only in the composer
export function chip(ctx, r, { onRemove = null, id } = {}) {
  const x = readRef(ctx.d, ctx.p, r), gone = ['restricted', 'missing'].includes(x.state), old = !onRemove && x.state === 'moved'; // a sent message keeps the revision it was sent with
  const inner = [icon(x.ok || old ? KIND_ICON[x.kind] : x.state === 'restricted' ? 'lock' : 'warn', 's16'), h('span', { class: 'n' }, x.name), x.v ? h('span', { class: 'v' }, x.v) : null, x.ok || old ? null : h('span', { class: 'why' }, w(`ctx.st.${x.state}`))];
  return h('span', { class: `cchip k-${x.kind} ${x.ok || old ? '' : 'off'}`, 'data-ref': `${r.kind}:${r.id}@${r.version ?? ''}`, 'data-state': x.state },
    gone ? h('span', { class: 'in', title: about(x) }, inner) : h('a', { class: 'in', href: refUrl(ctx, r), title: about(x) }, inner),
    onRemove ? h('button', { type: 'button', class: 'x', id, 'aria-label': w('ctx.remove', { name: x.name }), title: w('ctx.remove', { name: x.name }), onClick: onRemove }, icon('close', 's16')) : null);
}
export const chipLinks = (ctx, refs, cls = '') => (refs?.length ? h('div', { class: `cchips ${cls}` }, refs.map((r) => chip(ctx, r))) : null);

// a thread's line for a press of Test: what went to Testing, and that nothing ran
export function testItem(ctx, it) {
  const { d, p, route } = ctx;
  return h('section', { class: 'test-item', 'data-item': it.id, id: `item-${it.id}`, tabindex: '-1' },
    h('p', { class: 'small' }, h('span', { class: 'mode-tag' }, w('ctx.said.test')), ' ', h('b', null, person(d, it.who).name), ' ', w('ctx.test.sent', { rev: it.rev }), h('span', { class: 'muted', title: dayTime(it.at) }, ` ${ago(it.at)}`)),
    it.words ? h('p', { class: 'small ink2' }, it.words) : null, chipLinks(ctx, it.refs),
    h('p', { class: 'small muted' }, w('ctx.test.nothing'), ' ', h('a', { href: url.page(route.company, p.id, 'testing') }, w('ctx.openTest'))));
}
// the same, on the page of Testing & evaluation: what is pinned, whether the draft is still that one, and the way back to the thread
export function testPinBar(ctx) {
  const { d, p, route } = ctx, pin = ui().testPin?.[p.id];
  if (!pin) return null;
  const now = revisionOf(graphOf(d, p)), t = d.threads[pin.thread];
  return h('div', { class: 'test-pin', id: 'test-pin', role: 'status' },
    h('b', { class: 'small' }, w('ctx.pin.h', { rev: pin.rev })), chipLinks(ctx, pin.refs.length ? pin.refs : []), pin.refs.length ? null : h('span', { class: 'small' }, w('ctx.pin.whole')),
    h('span', { class: `small ${now === pin.rev ? 'muted' : 'st wait'}`, id: 'test-pin-state' }, now === pin.rev ? w('ctx.test.nothing') : w('ctx.pin.moved', { now })), h('span', { class: 'grow' }),
    t && !t.deleted ? h('a', { class: 'small', id: 'test-pin-back', href: url.pg(route.company, p.id, t.id) }, w('ctx.pin.back')) : null,
    h('button', { type: 'button', class: 'icon-btn sm', id: 'test-pin-off', 'aria-label': w('ctx.pin.off'), title: w('ctx.pin.off'), onClick: () => setUi({ testPin: { ...ui().testPin, [p.id]: null } }) }, icon('close', 's16')));
}
