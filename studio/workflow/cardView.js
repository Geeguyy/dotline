// The card itself, on Overview: one place, one confirm (card.js says what is on it). Every other page leads here.
import '../words.once.js';
import { h } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { btn } from '../ui/parts.js';
import { toast } from '../ui/overlays.js';
import { graphOf } from '../model.js';
import { dispatch } from '../store.js';
import { w } from '../words.js';
import { answersOf, cardRows, chosenOf, keepWords } from './card.js';

const typed = {}, busy = new Set(), why = {}; // by project: what a person chose or wrote, the press that is on its way, why the last one was refused
export function askCard(ctx) {
  const { d, p } = ctx, rows = cardRows(p.live?.lacks); if (!rows.length) { delete typed[p.id]; delete why[p.id]; return null; }
  const said = (typed[p.id] = keepWords(rows, typed[p.id] ?? {})), off = busy.has(p.id), nameOf = (id) => graphOf(d, p).nodes.find((n) => n.id === id)?.name ?? null;
  const tell = () => { const n = answersOf(rows, said).open.length, el = document.getElementById('oc-left'); if (el) el.textContent = n ? w('oc.left', { n }) : w('oc.all'); };
  const press = async () => {
    const { answers, open } = answersOf(rows, said);
    if (!answers) { const el = document.getElementById(`oc-${rows.findIndex((r) => r.id === open[0])}`); el?.scrollIntoView({ block: 'center' }); el?.querySelector('input, textarea')?.focus({ preventScroll: true }); toast(w('oc.left', { n: open.length })); return; }
    busy.add(p.id); delete why[p.id]; const r = dispatch('answerCard', { project: p.id, base: p.live.print, answers }), out = await r; busy.delete(p.id);
    if (out.state === 'done') { delete typed[p.id]; toast(w('oc.done')); } else if (out.state === 'waits') toast(w('oc.waits')); else why[p.id] = out.stale ? w('oc.stale') : `${w('oc.no')} ${out.error ?? ''}`.trim();
    out.show();
  };
  const left = answersOf(rows, said).open.length;
  return h('section', { class: 'panel oc', id: 'oc', 'aria-labelledby': 'oc-t', 'aria-busy': off ? 'true' : null },
    h('div', { class: 'oc-h' }, h('h2', { id: 'oc-t', tabindex: '-1' }, w(rows.length === 1 ? 'oc.one' : 'oc.many', { n: rows.length })), h('p', { class: 'ink2' }, w(rows.some((r) => r.advice) ? 'oc.lead' : 'oc.leadPlain'))),
    h('ol', { class: 'oc-list' }, rows.map((r, i) => { const at = nameOf(r.step), set = (v) => { said[r.id] = v; tell(); }, note = `oc-${i}-why`;
      return h('li', { id: `oc-${i}`, 'data-ask': r.id }, h('fieldset', { disabled: off, 'aria-describedby': note }, h('legend', null, r.text), h('p', { class: 'small ink2', id: note }, [r.why, at && !r.text.includes(at) ? w('oc.at', { name: at }) : null, r.choices.length && !r.advice ? w('oc.noAdvice') : null, r.stops === 'design' ? null : w('oc.optional')].filter(Boolean).join(' ')),
        r.content ? h('pre', { class: 'live-io', tabindex: '0', 'aria-label': r.text }, r.content) : null,
        r.choices.length ? h('div', { class: 'oc-opts' }, r.choices.map((c) => h('label', { class: 'oc-opt' }, h('input', { type: 'radio', name: `oc-${p.id}-${i}`, value: c.value, checked: chosenOf(r, said) === c.value, onChange: () => set(c.value) }), h('span', null, h('span', { class: 'oc-l' }, c.label, c.value === r.advice ? h('span', { class: 'chip' }, w('oc.advice')) : null), c.effect ? h('span', { class: 'small ink2' }, c.effect) : null))))
          : h('textarea', { class: 'textarea', rows: 1, 'aria-label': r.text, placeholder: w('oc.own'), value: chosenOf(r, said), onInput: (e) => set(e.target.value) }))); })),
    why[p.id] ? h('p', { class: 'clash small', id: 'oc-no', role: 'alert' }, icon('warn', 's16'), h('span', null, why[p.id])) : null,
    h('div', { class: 'actions' }, btn(w('oc.confirm'), { kind: 'primary', icon: 'check', id: 'oc-go', disabled: off, 'aria-describedby': 'oc-left', onClick: press }), h('span', { class: 'small ink2', id: 'oc-left', role: 'status' }, off ? w('oc.busy') : left ? w('oc.left', { n: left }) : w('oc.all'))));
}
