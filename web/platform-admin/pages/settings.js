// Settings: what platform access has today.
import { fill, h } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { api } from '../api.js';
import { w } from '../words.js';
import { btn, head, kv, mono } from '../ui/parts.js';

/** the operator's own password, for both roles */
function password() {
  const err = h('p', { class: 'err', role: 'alert', hidden: true }), done = h('p', { class: 'small', role: 'status', id: 'pw-done' }), field = (id, label, auto, help) => { const el = h('input', { class: 'input', id, type: 'password', autocomplete: auto, 'aria-describedby': help ? `${id}-h` : null }); return [el, h('div', { class: 'field' }, h('label', { for: id }, label), el, help ? h('span', { class: 'help', id: `${id}-h` }, help) : null)]; };
  const [was, wasF] = field('pw-was', w('set.pwWas'), 'current-password'), [now, nowF] = field('pw-now', w('set.pwNow'), 'new-password', w('set.pwHelp')), go = h('button', { type: 'submit', class: 'btn', id: 'pw-go' }, w('set.pwGo'));
  const send = (e) => { e.preventDefault(); err.hidden = true; fill(done); go.disabled = true; api('POST', '/api/me/password', { current: was.value, password: now.value }).then(() => { was.value = ''; now.value = ''; fill(done, w('set.pwDone')); }, (x) => { err.hidden = false; fill(err, icon('warn'), x.message); }).finally(() => { go.disabled = false; }); };
  return h('section', { class: 'panel pad' }, h('h2', null, w('set.pw')), h('p', { class: 'small muted' }, w('set.pwSub')), h('form', { class: 'pw-form', onSubmit: send }, wasF, nowF, err, done, h('div', { class: 'actions' }, go)));
}
export function settings({ d, me, theme, redraw, leave }) {
  const now = theme();
  return h('div', { class: 'page pa' }, head(w('menu.settings'), w('set.lead'), btn(w('sign.out'), { id: 'out', onClick: leave })),
    h('section', { class: 'panel pad' }, kv([
      [w('set.person'), me.displayName], [w('set.role'), w('set.owner')], [w('set.may'), h('ul', { class: 'plain' }, me.companyActions.map((a) => h('li', null, w(`can.${a}`) === `can.${a}` ? a : w(`can.${a}`))))],
      [w('set.theme'), h('div', { class: 'seg', role: 'group', 'aria-label': w('set.theme') }, ['light', 'dark'].map((t) => h('button', { type: 'button', id: `th-${t}`, 'aria-pressed': now === t ? 'true' : 'false', onClick: () => { theme(t); redraw(); } }, w(`shell.${t}`))))],
      [w('set.copy'), h('span', { id: 'start-mode' }, `${w(d.link.test ? 'set.copyTest' : 'set.copyReal')} ${d.link.pretend ? w('set.pretend') : w('set.official')}`)], [w('set.harness'), mono(d.link.harness)],
    ])),
    me.operator ? password() : null);
}
