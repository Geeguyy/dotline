// Who is here. Engineering is a page of the engineer: the operator who is in as the owner goes over with one press, and nobody has a second login.
// Whoever is not signed in goes to the one sign-in page of the app (web/login).
import { h, fill } from '../ui/dom.js';
import { icon, lockup } from '../ui/icons.js';
import { api } from './api.js';

const card = (host, title, lead, ...rest) => { document.getElementById('app')?.classList.add('live-out'); fill(host, h('div', { class: 'page live-in' }, h('div', { class: 'panel' }, lockup(), h('h1', { tabindex: '-1' }, title), lead ? h('p', { class: 'ink2' }, lead) : null, ...rest))); };
const err = () => h('p', { class: 'err', role: 'alert', hidden: true });
const say = (el, text) => { el.hidden = !text; fill(el, icon('warn', 's16'), text); };
/** answers when somebody who may use Engineering is in */
export function comeIn(host) {
  return new Promise((done) => {
    // Platform Admin asks who is here only when this browser has been in before: for the operator it has
    const enter = (me) => { if (me.operator) try { localStorage.setItem('touchstone.platform-admin.in', 'true'); } catch { /* storage is off: Platform Admin shows its sign-in */ } if (me.role === 'builder') { document.getElementById('app')?.classList.remove('live-out'); fill(host); done(me); } else if (me.role === 'owner' && me.operator) over(); else other(me); };
    const over = () => { const bad = err(), go = h('button', { type: 'button', class: 'btn primary', id: 'to-engineering', onClick: () => { go.disabled = true; api('POST', '/api/session/role', { role: 'engineer' }).then(enter, (e) => { go.disabled = false; say(bad, e.message); }); } }, 'Switch to Engineering'); card(host, 'You are in as Platform Admin', 'Engineering is your other role. The same session goes over; you do not sign in again.', h('div', { class: 'actions' }, go, h('a', { class: 'btn ghost', href: '/platform-admin/' }, 'Back to Platform Admin')), bad); go.focus(); };
    const other = (me) => card(host, 'Engineering is for engineers', `${me.displayName} has no engineer role here.`, h('div', { class: 'actions' }, h('button', { type: 'button', class: 'btn', onClick: () => api('POST', '/api/logout', {}).then(form, form) }, 'Sign in as somebody else')));
    const form = () => { location.replace(`/login?to=studio${location.hash}`); };
    api('GET', '/api/me').then(enter, (e) => (e.away ? waitForPress(host, e.message).then(() => comeIn(host)).then(done) : form()));
  });
}
export const waitForPress = (host, words) => new Promise((done) => { card(host, 'Engineering could not be opened', words, h('div', { class: 'actions' }, h('button', { type: 'button', class: 'btn primary', onClick: done }, 'Try again'))); });
/** to the other role of the operator: the page of that role opens, with the same session */
export const toAdmin = (page = '') => api('POST', '/api/session/role', { role: 'owner' }).then(() => { location.href = `/platform-admin/${page}`; });
export const leave = () => api('POST', '/api/logout', {}).finally(() => { location.href = '/login'; });
