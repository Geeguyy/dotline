// What the pages in front of the app share: the question to the server, a field, the card, and the way in.
import { fill, h } from '/platform-admin/ui/dom.js';
import { icon, lockup } from '/platform-admin/ui/icons.js';

const main = document.getElementById('main'), AWAY = 'dotline does not answer. Check that it is running, then try again.';
/** the last step of setup, for whoever is signed in (connect.js) */
export const CONNECT = '/platform-admin/connect.html';
export async function ask(method, path, body = method === 'GET' ? undefined : {}) {
  let r; try { r = await fetch(path, { method, headers: body ? { 'content-type': 'application/json' } : {}, body: body && JSON.stringify(body) }); } catch { throw new Error(AWAY); }
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(data.error ?? AWAY), { status: r.status, field: data.field, code: data.code });
  return data;
}
/** one labelled field with its own line for what is wrong. { el, box, bad(words), ok() } */
export function field(id, label, { type = 'text', auto = 'off', help = null } = {}) {
  const err = h('span', { class: 'err', id: `${id}-err`, role: 'alert', hidden: true }), el = h('input', { class: 'input', id, name: id, type, autocomplete: auto, autocapitalize: 'none', spellcheck: 'false', 'aria-describedby': [help ? `${id}-help` : '', `${id}-err`].filter(Boolean).join(' ') });
  const show = type === 'password' ? h('button', { type: 'button', 'aria-label': 'Show password', 'aria-pressed': 'false', onClick: () => { const on = el.type === 'password'; el.type = on ? 'text' : 'password'; fill(show, on ? 'Hide' : 'Show'); show.setAttribute('aria-label', on ? 'Hide password' : 'Show password'); show.setAttribute('aria-pressed', String(on)); el.focus(); } }, 'Show') : null;
  const box = h('div', { class: 'field' }, h('label', { for: id }, label), show ? h('div', { class: 'pass' }, el, show) : el, help ? h('span', { class: 'help', id: `${id}-help` }, help) : null, err);
  const ok = () => { box.classList.remove('bad'); el.removeAttribute('aria-invalid'); err.hidden = true; };
  el.addEventListener('input', ok);
  return { el, box, ok, bad: (words) => { box.classList.add('bad'); el.setAttribute('aria-invalid', 'true'); err.hidden = false; fill(err, icon('warn'), words); } };
}
/** the top of every card. step: which of the four steps of setup it is */
export const top = (title, lead, step) => [h('div', { class: 'door-b' }, lockup()), h('div', null, step ? h('p', { class: 'step' }, `Step ${step} of 4`) : null, h('h1', { tabindex: '-1' }, title), lead ? h('p', null, lead) : null)];
/** said: what is wrong before anything was typed. rules: what is wrong with a field, in words, before anything is sent. back: the way to the step before; what was typed stays in its fields. wrong: a refusal of the server that belongs to a field here */
export function card({ title, lead, note, said, fields, go, busy, wide, needs, rules = {}, step, back, wrong, send }) {
  const err = h('div', { class: 'err', role: 'alert', id: 'door-err', hidden: true }), press = h('button', { type: 'submit', class: 'btn primary go', id: 'door-go' }, go), all = Object.values(fields), prev = back ? h('button', { type: 'button', class: 'btn', id: 'door-back', onClick: back }, 'Back') : null;
  const stand = (on) => { press.disabled = on; if (prev) prev.disabled = on; if (on) { press.setAttribute('aria-busy', 'true'); fill(press, h('span', { class: 'busy-dot', 'aria-hidden': 'true' }), busy); } else { press.removeAttribute('aria-busy'); fill(press, go); } };
  const submit = async (e) => {
    e.preventDefault(); if (press.disabled) return;
    err.hidden = true; all.forEach((f) => f.ok());
    const bad = Object.entries(fields).map(([k, f]) => [f, f.el.value.trim() ? rules[k]?.(f.el.value) : needs[k]]).filter(([, words]) => words);
    if (bad.length) { for (const [f, words] of bad) f.bad(words); bad[0][0].el.focus(); return; }
    stand(true);
    try { await send(Object.fromEntries(Object.entries(fields).map(([k, f]) => [k, f.el.value]))); } catch (x) {
      stand(false);
      if (x.field && fields[x.field]) { fields[x.field].bad(x.message); fields[x.field].el.focus(); } else { err.hidden = false; fill(err, icon('warn'), x.message); if (fields.password) { fields.password.el.focus(); fields.password.el.select(); } }
    }
  };
  document.title = `dotline · ${title}`;
  fill(main, h('section', { class: `door ${wide ? 'wide' : ''}` }, top(title, lead, step), note ? h('p', { class: 'ok', role: 'status' }, note) : null, h('form', { novalidate: true, onSubmit: submit }, all.map((f) => f.box), err, prev ? h('div', { class: 'ways' }, prev, press) : press)));
  if (said) { err.hidden = false; fill(err, icon('warn'), said); }
  if (wrong) fields[wrong.field].bad(wrong.message);
  (fields[wrong?.field] ?? all.find((f) => !f.el.value) ?? all[0]).el.focus();
}
/** the server gave no answer to begin with */
export const away = (e, again) => fill(main, h('section', { class: 'door' }, h('div', { class: 'door-b' }, lockup()), h('p', { class: 'err', role: 'alert' }, icon('warn'), e.message), h('button', { type: 'button', class: 'btn primary go', onClick: again }, 'Try again')));

/** the page of the role: the operator who came for Engineering goes there with the same session. An account without a page (a role from older data, or a temporary password, which no page changes) is signed out again, and the card says why */
export async function enter(me) {
  const to = new URLSearchParams(location.search).get('to');
  if (me.operator) { try { localStorage.setItem('touchstone.platform-admin.in', 'true'); } catch { /* storage is off */ } if ((to === 'studio') !== (me.role === 'builder') && to) me = await ask('POST', '/api/session/role', { role: to === 'studio' ? 'engineer' : 'owner' }); }
  const home = me.mustChangePassword ? null : { owner: '/platform-admin/', builder: '/studio/' }[me.role];
  if (!home) { await ask('POST', '/api/logout', {}); throw new Error('This account has no page in this version of dotline.'); }
  location.replace(home + (to ? location.hash : ''));
}
