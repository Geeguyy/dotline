// Things that float: popover menus and switchers, the confirm dialog, the toast with Undo. Each closes with Esc and gives focus back.
import { h, clear } from './dom.js';
import { icon } from './icons.js';
import { w } from '../words.js';

const layer = () => document.getElementById('layer');
let openPop = null;

export function closePop() {
  if (!openPop) return false;
  const { el, anchor, onClose } = openPop;
  openPop = null;
  el.remove();
  document.removeEventListener('pointerdown', outside, true);
  anchor?.setAttribute('aria-expanded', 'false');
  onClose?.();
  anchor?.focus({ preventScroll: true });
  return true;
}
function outside(e) { if (openPop && !openPop.el.contains(e.target) && !openPop.anchor?.contains(e.target)) closePop(); }

// popover(anchor, el): places el under anchor and keeps it inside the window.
export function popover(anchor, el, { onClose, align = 'left' } = {}) {
  closePop();
  el.classList.add('pop');
  layer().append(el);
  const r = anchor.getBoundingClientRect();
  const width = el.offsetWidth;
  let left = align === 'right' ? r.right - width : r.left;
  left = Math.max(8, Math.min(left, window.innerWidth - width - 8));
  el.style.left = `${left}px`;
  // below the anchor when it fits, else above it, and never past the window's edge
  const hgt = el.offsetHeight;
  const below = r.bottom + 6;
  const top = below + hgt <= window.innerHeight - 8 ? below : Math.max(8, r.top - 6 - hgt);
  el.style.top = `${top}px`;
  anchor.setAttribute('aria-expanded', 'true');
  openPop = { el, anchor, onClose };
  setTimeout(() => document.addEventListener('pointerdown', outside, true));
  return el;
}

// A list you move through with the arrow keys; Enter picks. Used by the switchers and the row menus.
export function pickList({ items, search, placeholder, label, empty, wrap = false, onPick }) {
  let q = '';
  let active = Math.max(0, items.findIndex((i) => i.on));
  const list = h('div', { class: `pop-list ${wrap ? 'wrap' : ''}`, role: 'listbox', 'aria-label': label });
  const input = search ? h('input', { class: 'input search', type: 'search', placeholder, 'aria-label': placeholder, autocomplete: 'off' }) : null;
  const shown = () => items.filter((i) => i.sep || i.head || !q || i.text.toLowerCase().includes(q) || (i.sub ?? '').toLowerCase().includes(q)).filter((i, k, all) => !(i.head && (!all[k + 1] || all[k + 1].head)));
  function draw() {
    clear(list);
    const s = shown();
    const real = s.filter((i) => !i.sep && !i.head);
    if (active >= real.length) active = Math.max(0, real.length - 1);
    if (!real.length) { list.append(h('div', { class: 'pop-empty' }, empty?.(q) ?? '')); return; }
    let n = 0;
    for (const i of s) {
      if (i.sep) { list.append(h('div', { class: 'pop-sep' })); continue; }
      if (i.head) { list.append(h('div', { class: 'pop-h' }, i.head)); continue; }
      const k = n++;
      const b = h('button', {
        type: 'button', role: 'option', 'aria-selected': i.on ? 'true' : 'false', id: `opt-${k}`,
        class: `pop-item ${i.on ? 'on' : ''} ${k === active ? 'active' : ''}`,
        'aria-disabled': i.disabled ? 'true' : null, onClick: () => { if (i.disabled) return; closePop(); onPick(i); },
        onMousemove: () => { if (active !== k) { active = k; mark(); } },
      }, i.mark ?? (i.icon ? icon(i.icon, 's16') : null), h('span', { class: 'grow' }, i.text, i.sub ? h('div', { class: 'sub' }, i.sub) : null), i.right ?? (i.on ? icon('check', 's16') : null));
      list.append(b);
    }
  }
  function mark() { [...list.querySelectorAll('.pop-item')].forEach((b, k) => b.classList.toggle('active', k === active)); list.querySelector('.active')?.scrollIntoView({ block: 'nearest' }); }
  function key(e) {
    const real = shown().filter((i) => !i.sep && !i.head);
    if (e.key === 'ArrowDown') { active = (active + 1) % real.length; mark(); e.preventDefault(); }
    else if (e.key === 'ArrowUp') { active = (active - 1 + real.length) % real.length; mark(); e.preventDefault(); }
    else if (e.key === 'Enter' && real[active]) { e.preventDefault(); if (real[active].disabled) return; const it = real[active]; closePop(); onPick(it); }
    else if (e.key === 'Tab') { closePop(); }
  }
  const el = h('div', { onKeydown: key }, input, list);
  if (input) input.addEventListener('input', () => { q = input.value.trim().toLowerCase(); active = 0; draw(); });
  draw();
  el.focusFirst = () => (input ?? list.querySelector('.pop-item'))?.focus();
  return el;
}

export function confirmDialog({ title, body, confirm, danger = false, onConfirm }) {
  const back = document.activeElement;
  const close = () => { scrim.remove(); document.removeEventListener('keydown', esc, true); back?.focus?.({ preventScroll: true }); };
  const esc = (e) => { if (e.key === 'Escape') { e.stopPropagation(); close(); } if (e.key === 'Tab') trap(e); };
  const ok = h('button', { type: 'button', class: `btn ${danger ? 'danger solid' : 'primary'}`, onClick: () => { close(); onConfirm(); } }, confirm);
  const cancel = h('button', { type: 'button', class: 'btn', onClick: close }, w('shell.cancel'));
  const dlg = h('div', { class: 'dialog', role: 'alertdialog', 'aria-modal': 'true', 'aria-labelledby': 'dlg-t', 'aria-describedby': 'dlg-b' },
    h('h2', { id: 'dlg-t' }, title), h('p', { id: 'dlg-b', class: 'ink2' }, body), h('div', { class: 'actions' }, cancel, ok));
  const scrim = h('div', { class: 'scrim', onPointerdown: (e) => { if (e.target === scrim) close(); } }, dlg);
  function trap(e) {
    const f = [cancel, ok];
    const i = f.indexOf(document.activeElement);
    if (e.shiftKey && i <= 0) { ok.focus(); e.preventDefault(); } else if (!e.shiftKey && i === f.length - 1) { cancel.focus(); e.preventDefault(); }
  }
  layer().append(scrim);
  document.addEventListener('keydown', esc, true);
  cancel.focus();
}

let toastTimer = null;
export function toast(text, { undo, redo } = {}) {
  const box = document.getElementById('toasts');
  clear(box);
  clearTimeout(toastTimer);
  // closing says nothing and undoes nothing. Pressed by mouse it takes no focus; by keyboard the focus goes back to where it came from
  let from = null;
  const close = () => { clearTimeout(toastTimer); clear(box); if (from?.isConnected) from.focus({ preventScroll: true }); };
  const t = h('div', { class: 'toast', role: 'status' }, h('span', null, text),
    undo ? h('button', { type: 'button', onClick: () => { clear(box); undo(); } }, w('shell.undo')) : null,
    redo ? h('button', { type: 'button', onClick: () => { clear(box); redo(); } }, w('shell.redo')) : null,
    h('button', { type: 'button', class: 'toast-x', 'aria-label': w('shell.closeMessage'), title: w('shell.closeMessage'), onPointerdown: (e) => e.preventDefault(), onMousedown: (e) => e.preventDefault(), onClick: close }, icon('close', 's16')));
  t.addEventListener('focusin', (e) => { if (e.relatedTarget && !t.contains(e.relatedTarget)) from = e.relatedTarget; });
  box.append(t);
  toastTimer = setTimeout(() => clear(box), 7000);
}

export const popIsOpen = () => !!openPop;
