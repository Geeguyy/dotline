// Who comes in. The trial button stands only where the server says this copy is open for a trial on this machine.
import { fill, h } from '../ui/dom.js';
import { icon, lockup } from '../ui/icons.js';
import { api } from '../api.js';
import { w } from '../words.js';
import { btn } from '../ui/parts.js';

export function signIn({ options, notOwner, operator, enter }) {
  const owner = options?.trial ? options.accounts.find((a) => a.role === 'owner') : null, err = h('div', { class: 'err', role: 'alert', hidden: true });
  const say = (e) => { err.hidden = false; fill(err, icon('warn'), e.message); };
  const user = h('input', { class: 'input', id: 'si-user', autocomplete: 'username' }), pass = h('input', { class: 'input', id: 'si-pass', type: 'password', autocomplete: 'current-password' });
  // the operator is in as the engineer: one press goes over, with the same session
  if (operator) return h('div', { class: 'page signin' }, h('div', { class: 'panel' }, lockup(), h('h1', { tabindex: '-1' }, w('sign.engineer')), h('p', { class: 'ink2' }, w('sign.engineerLead')), btn(w('sign.toAdmin'), { kind: 'primary', id: 'si-over', onClick: () => api('POST', '/api/session/role', { role: 'owner' }).then(enter, say) }), h('p', { class: 'small' }, h('a', { href: '/studio/' }, w('sign.backTo'))), err));
  return h('div', { class: 'page signin' }, h('div', { class: 'panel' }, lockup(), h('h1', { tabindex: '-1' }, w('sign.title')), h('p', { class: 'ink2' }, w('sign.lead')),
    notOwner ? h('p', { class: 'err' }, icon('warn'), w('sign.notOwner', { name: notOwner })) : null,
    owner ? [btn(w('sign.trial', { name: owner.displayName }), { kind: 'primary', id: 'si-trial', onClick: () => api('POST', '/api/login/trial', { username: owner.username }).then(enter, say) }), h('p', { class: 'small muted' }, w('sign.trialNote')), h('p', { class: 'small or' }, w('sign.or'))] : null,
    h('form', { onSubmit: (e) => { e.preventDefault(); api('POST', '/api/login', { username: user.value, password: pass.value }).then(enter, say); } },
      h('div', { class: 'field' }, h('label', { for: 'si-user' }, w('sign.user')), user), h('div', { class: 'field' }, h('label', { for: 'si-pass' }, w('sign.pass')), pass),
      h('button', { type: 'submit', class: `btn ${owner ? '' : 'primary'}` }, w('sign.go'))), err));
}
