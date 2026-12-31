// Parts the pages of Testing share: marks, folds, evidence by step, a kept scroll and what a redraw must not lose.
import { h } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { toast } from '../ui/overlays.js';
import { dispatch } from '../store.js';
import { w } from '../words.js';
import { person, firstOf } from '../model.js';
import { avatar } from '../ui/parts.js';
import { testAt, url } from '../router.js';
import { runWords } from '../runs/words.js';
import { executionMark, verdictMark, executionText } from '../runs/marks.js';
import { clockOf } from './sets.js';

export const open = new Map(); // folds a person opened or closed: a run redraws with every event
export const redraw = () => window.dispatchEvent(new Event('studio:redraw'));
export const act = (type, m) => { const out = dispatch(type, m); if (out.error) toast(out.error); return out; };
export const canEditTest = (d, p) => !p.archived && ['owner', 'editor'].includes(p.roles?.[d.me]);
export const backTo = (href, label) => h('a', { class: 'icon-btn back', href, 'aria-label': label, title: label }, icon('back'));
export const firstName = (d, id) => firstOf(person(d, id).name);

// how far a run went and what was judged of it: the words and marks of runs/, with the record's own state beside them
export const stateMark = (state, cls = '', verdict = null) => executionMark(runWords(state, verdict).execution, { class: cls, 'data-state': state });
export const runState = (r) => stateMark(r.state, '', r.verdict);
export { verdictMark, executionText };
const CHECK = { pass: ['ok', 'ok'], fail: ['fail', 'block'], na: ['minus', 'todo'], missing: ['warn', 'wait'] };
export const checkMark = (result) => h('span', { class: `st ${CHECK[result][1]}` }, icon(CHECK[result][0], 's16'), w(`ck.${result}`));
export const checkWhy = (c) => w(`ck.w.${c.why}`, c.vars);

export const fold = (key, summary, body, { start = false, id, cls = '' } = {}) => {
  const el = h('details', { class: `xt-fold ${cls}`, id, onToggle: (e) => { if (e.target === el) open.set(key, el.open); } }, h('summary', null, icon('chevRight', 's16'), summary), body);
  el.open = open.get(key) ?? start;
  return el;
};
export const evMark = (e, quiet) => { const [ic, tone] = e.status === 'received' ? ['ok', 'ok'] : e.status === 'refused' ? ['fail', 'block'] : e.status === 'na' ? ['minus', 'todo'] : [quiet ? 'todo' : 'warn', quiet ? 'todo' : 'wait']; const word = w(e.status === 'missing' && quiet ? 'xt.ev.notYet' : `xt.ev.${e.status}`); return { mark: h('span', { class: `st ${tone}`, role: 'img', 'aria-label': word, title: word }, icon(ic, 's16')), word, tone }; };
export const what = (a) => a.text ?? w('xt.ask.result');
// the output step hands its files in before the person has decided: they are drafts until then
export const stepLabel = (graph, step, name) => { const g = graph ?? { nodes: [] }; return g.nodes.find((n) => n.id === step)?.type === 'output' && g.nodes.some((n) => n.type === 'human') ? w('xt.draftFiles') : name; };

// evidence, one line per step; a step with something missing or refused is open, the others open on a press with their references
export function evidenceRows(d, list, quiet, { graph, key = '', short = false } = {}) {
  const steps = [];
  for (const e of list) { const last = steps.at(-1); if (last?.id === e.step) last.rows.push(e); else steps.push({ id: e.step, name: stepLabel(graph, e.step, e.stepName), rows: [e] }); }
  const isBad = (s) => !quiet && s.rows.some((e) => ['missing', 'refused'].includes(e.status));
  const good = steps.filter((s) => !isBad(s)), pack = good.length > 2 && good.length < steps.length; // what lacks comes first; the rest is one line
  const line = (s) => {
    const bad = isBad(s);
    const worst = s.rows.find((e) => e.status === 'refused') ?? s.rows.find((e) => e.status === 'missing') ?? s.rows[0];
    const got = s.rows.filter((e) => e.status === 'received').length, by = [...new Set(s.rows.map((e) => e.by))];
    return fold(`${key}/ev/${s.id}`, [evMark(worst, quiet).mark, h('span', { class: 't' }, s.name), h('span', { class: 'by' }, w(`xt.ev.by.${by[0]}`)), h('span', { class: 'n' }, worst.status === 'na' ? w('ck.na') : w('xt.of', { n: got, total: s.rows.length }))],
      h('ul', null, s.rows.map((e) => { const m = evMark(e, quiet); return h('li', { 'data-ask': e.id, 'data-status': e.status, class: e.status }, m.mark,
        h('span', { class: 't' }, what(e), e.why ? h('span', { class: 'why' }, w(`xt.ev.refusedWhy.${e.why}`)) : null, e.claim ? h('span', { class: 'muted sub' }, w('xt.ev.claim')) : null, e.ref ? h('code', { class: 'sub' }, e.ref, h('br'), e.hash) : null,
          e.reviewer ? h('span', { class: 'who sub' }, avatar(d, e.reviewer, 'sm'), person(d, e.reviewer).name, e.note ? `: ${e.note}` : '') : null), h('span', { class: 'by' }, m.word)); })), { start: bad && !short, cls: bad ? 'bad' : '' });
  };
  return h('div', { class: 'xt-ev' }, pack ? [steps.filter(isBad).map(line), fold(`${key}/good`, [h('span', { class: 'st ok' }, icon('ok', 's16')), h('span', { class: 't' }, w('xt.ev.good', { n: good.length }))], h('div', { class: 'xt-ev in' }, good.map(line)))] : steps.map(line));
}
export const cutLine = (c, ops) => [ops ? h('span', { class: 'op', 'aria-hidden': 'true' }, ops) : null, h('span', { class: 'tm' }, `${clockOf(c.from)}–${clockOf(c.to)}`), h('span', null, c.why)];

/** an address inside Testing: it stays with the version that is tested */
export const sub = (route, p, path) => testAt(route.company, p.id, route.ver, path);
// a list or a column that scrolls by itself stays where it was when the page is drawn again
export function keepScroll() {
  const was = Object.fromEntries([...document.querySelectorAll('.tst [data-scroll]')].map((e) => [e.dataset.scroll, e.scrollTop]));
  queueMicrotask(() => { for (const e of document.querySelectorAll('.tst [data-scroll]')) { if (was[e.dataset.scroll]) e.scrollTop = was[e.dataset.scroll]; const on = e.closest('.tst-list') && was[e.dataset.scroll] == null && e.querySelector('[aria-current]'); if (on && e.scrollHeight > e.clientHeight) e.scrollTop = Math.max(0, on.offsetTop - e.offsetTop - 80); } });
}
export const select = (id, label, list, on, change) => h('select', { class: 'select', id, 'aria-label': label, onChange: (e) => change(e.target.value) }, list.map(([v, t]) => h('option', { value: v, selected: v === on }, t)));
