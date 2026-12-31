// A creation is not left by accident: Back, a link or Cancel ask first. Continue setup stays where one was; Leave without saving throws the unfinished creation away, and only that.
import { h } from '../ui/dom.js';
import { dispatch } from '../store.js';
import { url, go } from '../router.js';
import { w } from '../words.js';
import { toast } from '../ui/overlays.js';
import '../words.talk.js';

let kept = null; // { hash, company, project, made, gone }: the creation this page is in. made: the project is still being made, a promise of its id. gone: what else is let go with it
export const holdSetup = (x) => { kept = x; };
export const letSetup = () => { const was = kept; kept = null; return was; };
export const inSetup = (project) => kept?.project === project;

// before any other listener: a page that asks first is not drawn away under the question
window.addEventListener('hashchange', (e) => {
  if (!kept || location.hash === kept.hash) return;
  const to = location.hash; e.stopImmediatePropagation(); history.pushState(null, '', kept.hash); askLeave(to);
}, true);

export function askLeave(to = null) {
  if (document.getElementById('su-ask') || !kept) return;
  const back = document.activeElement, x = kept, close = () => { scrim.remove(); document.removeEventListener('keydown', key, true); back?.isConnected && back.focus({ preventScroll: true }); };
  const stay = h('button', { type: 'button', class: 'btn primary', id: 'su-stay', onClick: close }, w('su.stay')), out = h('button', { type: 'button', class: 'btn danger', id: 'su-leave', onClick: leave }, w('su.leave'));
  const key = (e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); } if (e.key === 'Tab') { e.preventDefault(); (document.activeElement === stay ? out : stay).focus(); } };
  const scrim = h('div', { class: 'scrim', id: 'su-ask', onPointerdown: (e) => { if (e.target === scrim) close(); } }, h('div', { class: 'dialog', role: 'alertdialog', 'aria-modal': 'true', 'aria-labelledby': 'su-ask-t', 'aria-describedby': 'su-ask-b' }, h('h2', { id: 'su-ask-t' }, w('su.leaveT')), h('p', { id: 'su-ask-b', class: 'ink2' }, w('su.leaveB')), h('div', { class: 'actions' }, out, stay)));
  async function leave() {
    out.disabled = true; x.gone?.();
    if (!x.project) { close(); letSetup(); x.made?.then((r) => dispatch('leaveSetup', { project: r.id })).catch(() => {}); go(to ?? url.projects(x.company)); toast(w('su.left')); return; } // it is thrown away as soon as it is there
    const r = await dispatch('leaveSetup', { project: x.project }); close(); if (r?.error) return; letSetup();
    if (r?.made) return go(url.page(x.company, x.project), { replace: true }); // it was finished a moment ago, so it is kept
    const off = `/p/${encodeURIComponent(x.project)}/`; go(to && !to.includes(off) ? to : url.projects(x.company), { replace: true }); toast(w('su.left'));
  }
  document.getElementById('layer').append(scrim); document.addEventListener('keydown', key, true); stay.focus();
}
