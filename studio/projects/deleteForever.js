// Delete permanently, asked in one calm dialog: what goes, counted by the server, what stays, and the project's name typed by hand. The red button stays off until the name is the same. Esc and Cancel leave everything as it was.
// The server looks at all of it again by itself (server/projectDelete.ts); when something changed meanwhile it says so, and the new numbers stand here.
import { h, fill } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { size } from '../ui/format.js';
import { closePop } from '../ui/overlays.js';
import { dispatch } from '../store.js';
import { myRole } from '../model.js';
import { w } from '../words.js';
import { typedFor } from './many.js';

/** the live app only: the preview has no server that could do it */
export const mayDelete = (d, p) => Boolean(d.live && p.archived && myRole(d, p) === 'owner');
const count = (key, n) => w(`del.n.${key}${n === 1 ? '1' : ''}`, { n: n.toLocaleString('en-US') });
/** the parts that go, one line each. What there is none of is said as none: the numbers are the server's */
export const partsOf = (n) => ['steps', 'notes', 'skills', 'cases'].map((k) => count(k, n[k])).concat(n.messages ? w('del.talk', { messages: count('messages', n.messages) }) : count('conversations', 0), count('runs', n.runs), `${count('files', n.files)} (${size(n.bytes)})`);

let open = false;
export async function deleteForever(p, { onGone } = {}) {
  if (open) return; open = true; closePop();
  const back = document.activeElement, look = await dispatch('deleteLook', { project: p.id });
  if (!look || look.error) { open = false; return; }
  let now = look, busy = false;
  const close = () => { if (busy) return; open = false; scrim.remove(); document.removeEventListener('keydown', keys, true); if (back?.isConnected) back.focus({ preventScroll: true }); };
  const input = h('input', { class: 'input', id: 'del-name', type: 'text', autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false', 'aria-describedby': 'del-once', onInput: () => mark() });
  const red = h('button', { type: 'button', class: 'btn danger solid', id: 'del-go', disabled: true, onClick: () => press() }, w('del.go')), cancel = h('button', { type: 'button', class: 'btn', id: 'del-cancel', onClick: close }, w('shell.cancel'));
  const goes = h('ul', { class: 'del-goes', id: 'del-goes' }), said = h('div', { id: 'del-said', role: 'alert' });
  const mark = () => { red.disabled = busy || input.value !== now.name; cancel.disabled = busy; input.readOnly = busy; };
  const list = () => fill(goes, partsOf(now.numbers).map((x) => h('li', null, x)));
  const say = (text) => fill(said, text ? h('div', { class: 'banner bad' }, icon('warn'), h('span', null, text)) : null);
  async function press() {
    if (red.disabled) return; busy = true; mark(); fill(red, w('del.going')); say(null);
    const r = await dispatch('deleteForever', { project: p.id, name: input.value, print: now.print }); busy = false; fill(red, w('del.go'));
    if (!r.error) { close(); onGone?.(); return; }
    if (r.look) { now = r.look; list(); input.value = ''; }
    say(r.error); mark(); input.focus();
  }
  const dlg = now.why
    ? h('div', { class: 'dialog del', role: 'alertdialog', 'aria-modal': 'true', 'aria-labelledby': 'del-t', 'aria-describedby': 'del-why' }, h('h2', { id: 'del-t' }, w('del.not', { name: now.name })), h('p', { id: 'del-why', class: 'ink2' }, now.why), h('div', { class: 'actions' }, cancel))
    : h('div', { class: 'dialog del', role: 'alertdialog', 'aria-modal': 'true', 'aria-labelledby': 'del-t', 'aria-describedby': 'del-goes del-stays del-once' },
      h('h2', { id: 'del-t' }, w('del.title', { name: now.name })),
      h('div', null, h('h3', null, w('del.goes')), goes), h('div', null, h('h3', null, w('del.stays')), h('p', { id: 'del-stays', class: 'ink2' }, w('del.staysText'))),
      h('p', { id: 'del-once' }, h('b', null, w('del.once'))),
      h('div', { class: 'field' }, h('label', { for: 'del-name' }, w('del.type'), ' ', h('span', { class: 'del-is' }, now.name)), input), said, h('div', { class: 'actions' }, cancel, red));
  if (now.why) fill(cancel, w('del.close'));
  const scrim = h('div', { class: 'scrim', onPointerdown: (e) => { if (e.target === scrim) close(); } }, dlg);
  function keys(e) {
    if (e.key === 'Escape') { e.stopPropagation(); close(); } if (e.key !== 'Tab') return;
    const all = [...dlg.querySelectorAll('input, button')].filter((x) => !x.disabled), i = all.indexOf(document.activeElement); e.preventDefault(); (all[(i + (e.shiftKey ? -1 : 1) + all.length) % all.length] ?? dlg).focus?.();
  }
  list(); document.getElementById('layer').append(scrim); document.addEventListener('keydown', keys, true); (now.why ? cancel : input).focus();
}

// ---------- several at once, from the list under Archived ----------
/** one dialog with every name and its numbers. What the server would refuse now is listed apart with its reason and is not among the count that is typed. → the ones that stayed; null: it was left without a delete */
export async function deleteSeveral(ids) {
  if (open) return null; open = true; closePop();
  const back = document.activeElement, looks = await dispatch('deleteLooks', { projects: ids }), can = looks.filter((x) => !x.why), cannot = looks.filter((x) => x.why), words = typedFor(can.length);
  return new Promise((answer) => {
    let busy = false, stayed = null;
    const close = () => { if (busy) return; open = false; scrim.remove(); document.removeEventListener('keydown', keys, true); if (back?.isConnected) back.focus({ preventScroll: true }); answer(stayed); };
    const rows = (items, more) => h('ul', { class: 'dm-list' }, items.map((x) => h('li', null, h('b', null, x.name), h('span', { class: 'ink2' }, more(x)))));
    const input = h('input', { class: 'input', id: 'dm-words', type: 'text', autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false', 'aria-describedby': 'dm-once', onInput: () => { red.disabled = input.value !== words; } });
    const red = h('button', { type: 'button', class: 'btn danger solid', id: 'dm-go', disabled: true, onClick: () => press() }, w('del.go')), cancel = h('button', { type: 'button', class: 'btn', id: 'dm-cancel', onClick: close }, w(can.length ? 'shell.cancel' : 'del.close'));
    const held = cannot.length ? h('div', null, h('h3', null, w('many.del.cannot')), rows(cannot, (x) => x.why)) : null;
    const dlg = h('div', { class: 'dialog del', role: 'alertdialog', 'aria-modal': 'true', 'aria-labelledby': 'dm-t', tabindex: '-1' }, h('h2', { id: 'dm-t' }, can.length ? w(can.length === 1 ? 'many.del.title1' : 'many.del.title', { n: can.length }) : w('many.del.none')),
      can.length ? rows(can, (x) => partsOf(x.numbers).join(' · ')) : null, held,
      can.length ? [h('div', null, h('h3', null, w('del.stays')), h('p', { class: 'ink2' }, w('del.staysText'))), h('p', { id: 'dm-once' }, h('b', null, w('del.once'))), h('div', { class: 'field' }, h('label', { for: 'dm-words' }, w('many.del.type'), ' ', h('span', { class: 'del-is' }, words)), input)] : null,
      h('div', { class: 'actions' }, cancel, can.length ? red : null));
    async function press() {
      if (red.disabled) return; busy = true; red.disabled = cancel.disabled = input.readOnly = true; fill(red, w('del.going'));
      const r = await dispatch('deleteMany', { looks: can }); busy = false; stayed = [...r.stayed, ...cannot].map((x) => x.project);
      if (!r.stayed.length) return close();
      const end = h('button', { type: 'button', class: 'btn', id: 'dm-end', onClick: close }, w('del.close'));
      fill(dlg, h('h2', { id: 'dm-t' }, w('many.del.end')), r.went.length ? h('div', null, h('h3', null, w(r.went.length === 1 ? 'many.deleted1' : 'many.deleted', { n: r.went.length })), rows(r.went, () => null)) : null, rows([...r.stayed, ...cannot].map((x) => ({ ...x, name: w('many.stayed', { name: x.name }) })), (x) => x.why), h('div', { class: 'actions' }, end)); end.focus();
    }
    const scrim = h('div', { class: 'scrim', onPointerdown: (e) => { if (e.target === scrim) close(); } }, dlg);
    function keys(e) {
      if (e.key === 'Escape') { e.stopPropagation(); close(); } if (e.key !== 'Tab') return;
      const all = [...dlg.querySelectorAll('input, button')].filter((x) => !x.disabled), i = all.indexOf(document.activeElement); e.preventDefault(); (all[(i + (e.shiftKey ? -1 : 1) + all.length) % all.length] ?? dlg).focus();
    }
    document.getElementById('layer').append(scrim); document.addEventListener('keydown', keys, true); (can.length ? input : cancel).focus();
  });
}
