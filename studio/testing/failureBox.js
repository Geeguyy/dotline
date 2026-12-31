// The drawing of failure.js: used in a run's verdict and beside the contract of the step it leads to.
import { h } from '../ui/dom.js';
import { w } from '../words.js';

export function failureBox(f, { id = 'rn-fail' } = {}) {
  return h('div', { class: 'fl', id, 'data-step': f.step },
    h('p', { class: 'small' }, h('b', null, f.name), h('span', { class: 'muted' }, [f.revision ? ` · ${w('fl.rev', { rev: f.revision })}` : '', f.executor ? ` · ${w(`res.ct.${f.executor}`)}` : ''].join(''))),
    f.rows.length ? h('table', { class: 'ins-io' }, h('thead', null, h('tr', null, h('th', null, ''), h('th', null, w('fl.expected')), h('th', null, w('fl.actual')))),
      h('tbody', null, f.rows.map((r) => h('tr', null, h('td', null, r.what), h('td', null, r.expected), h('td', { class: 'bad' }, r.actual ?? '—'))))) : null,
    f.evidence.length && f.result !== 'blocked' ? h('p', { class: 'small' }, h('span', { class: 'muted' }, `${w('fl.evidence')}: `), f.evidence.map((e) => `${e.name} (${e.from}${e.status === 'received' ? '' : `, ${w(e.status === 'refused' ? 'fl.refused' : 'fl.notCame').toLowerCase()}`})`).join(' · ')) : null);
}
