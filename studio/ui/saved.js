// The mark of saving at the head of the canvas: on its way, kept, or not saved and why. A draft without a word about it is kept.
import { icon } from './icons.js';
import { fill } from './dom.js';
import { w } from '../words.js';
/** saving: null | { state: 'saving' } | { state: 'bad', why } · kept: the words when it is kept */
export function paintSaved(btn, saving, kept, tip = btn.dataset.tip ?? w('wf.changesTip')) {
  btn.dataset.tip = tip;
  const bad = saving?.state === 'bad', on = saving?.state === 'saving', st = btn.querySelector('.st'), words = bad ? w('wf.notSaved') : on ? w('wf.saving') : kept;
  btn.dataset.kept = kept; btn.dataset.state = saving?.state ?? 'kept'; btn.classList.toggle('bad', bad); st.className = `st ${bad ? 'block' : on ? 'todo' : 'ok'}`; fill(st, icon(bad ? 'warn' : on ? 'clock' : 'check', 's16')); btn.querySelector('.when').textContent = words;
  btn.title = bad ? `${words}: ${saving.why}` : `${words}. ${tip}`;
  return btn;
}
/** the same beside the words of a draft: saving is null when the server has them */
export function paintWords(el, saving) {
  const bad = saving?.state === 'bad'; el.dataset.state = saving?.state ?? 'kept'; el.classList.toggle('bad', bad); el.classList.toggle('muted', !bad);
  el.textContent = !saving ? w('br.saved') : saving.why ? `${w('br.notSaved')}: ${saving.why}` : w('br.notSaved'); return el;
}
