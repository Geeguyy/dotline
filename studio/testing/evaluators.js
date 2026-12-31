// Evaluators: what checks a run, its version, what it reads, which cases it is used for. A change makes a new version; a run keeps the
// settings it was made with. Try reads one saved output and stores nothing.
import { h } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { btn, field } from '../ui/parts.js';
import { toast } from '../ui/overlays.js';
import { go } from '../router.js';
import { w } from '../words.js';
import { person } from '../model.js';
import { dayTime } from '../ui/format.js';
import { rowsOf } from './results.js';
import { casesOf } from './pins.js';
import { evaluatorsOf } from './seed.js';
import { evaluateOne } from './evaluate.js';
import { removeBtn, backBtn } from '../brain/removeView.js';
import { act, canEditTest, checkMark, checkWhy, sub, select, redraw } from './parts.js';

const drafts = new Map(), tried = {};
const FITS = { spans: { input: ['files', 'case'], output: ['cuts', 'candidates'], expected: ['stay', 'cut'] }, gone: { input: ['files', 'case'], output: ['cuts', 'candidates'], expected: ['cut', 'stay'] }, length: { input: ['files'], output: ['clip'], expected: ['cutlist'] }, match: { input: ['case'], output: ['final'], expected: ['words'] }, chars: { input: ['case'], output: ['final'], expected: ['none'] }, wording: { input: ['case', 'files'], output: ['final'], expected: ['words', 'none'] }, playback: { input: ['case'], output: ['clip', 'final'], expected: ['words'] } };
const paramText = (e, v) => Object.entries(v.params).map(([k, x]) => w(`ev2.p.${k}.val`, { n: typeof x === 'boolean' ? w(x ? 'ev2.yes' : 'ev2.no') : x })).join('; ') || w('ev2.noParams');
const readsText = (v) => `${w(`ev2.m.${v.map.output}`)} · ${w(`ev2.m.${v.map.expected}`)}`;
const casesText = (v) => (v.cases ? (v.cases.length ? v.cases.join(', ') : w('ev2.noCases')) : w('ev2.allCases'));

export function evaluatorsTab(ctx, id, mode) {
  const { d, p, route } = ctx;
  const list = evaluatorsOf(d, p, new Date().toISOString());
  const e = id ? list.find((x) => x.id === id) : list[0];
  if (!e && (id || !d.live)) return null;
  const last = (x) => x.versions.at(-1);
  return h('div', { class: 'tst-cases' },
    h('section', { class: 'tst-main', 'aria-labelledby': 'ev-h' }, h('div', { class: 'tst-h' }, h('div', { class: 'tst-ht' }, h('h2', { id: 'ev-h' }, w('ts.evaluators')), h('span', { class: 'muted small' }, w('ev2.lead')))),
      h('div', { class: 'tst-scroll', 'data-scroll': 'evals' }, h('table', { class: 'table', id: 'ev-table' }, h('thead', null, h('tr', null, ['name', 'kind', 'version', 'reads', 'cases'].map((k) => h('th', null, w(`ev2.col.${k}`))))), h('tbody', null, e ? null : h('tr', null, h('td', { colspan: 5, class: 'muted', id: 'ev-empty' }, w('ev2.empty'))), list.map((x) => { const href = sub(route, p, `evaluators/${x.id}`); return h('tr', { class: 'click', 'data-eval': x.id, 'aria-current': x.id === e.id ? 'true' : null, onClick: (q) => { if (!q.target.closest('a')) go(href); } }, h('td', null, h('a', { href, id: `ev-${x.id}` }, x.name), x.critical ? h('span', { class: 'crit' }, w('xt.critical')) : null, last(x).off ? h('span', { class: 'chip ev-off' }, w('ev2.off')) : null), h('td', { class: 'nowrap' }, w(`ev2.k.${x.kind}`)), h('td', null, `v${last(x).v}`), h('td', null, readsText(last(x))), h('td', null, casesText(last(x)))); }))), said(ctx, e ?? { id: null }))),
    e ? side(ctx, e, mode === 'edit' && canEditTest(d, p)) : h('aside', { class: 'tst-side' }));
}

// every result this evaluator gave, with the version it had in that run
function said(ctx, e) {
  const { d, p, route } = ctx;
  const rows = rowsOf(d, p.id).map((r) => ({ r, c: r.view.checks?.find((x) => x.id === e.id) })).filter((x) => x.c && x.c.why !== 'open');
  return h('section', { class: 'ev-said', 'aria-labelledby': 'ev-said' }, h('h3', { id: 'ev-said', class: 'pad' }, w('ev2.results')), rows.length ? h('table', { class: 'table', id: 'ev-results' }, h('thead', null, h('tr', null, ['run', 'case', 'version', 'result', 'why'].map((k) => h('th', null, w(`ev2.res.${k}`))))), h('tbody', null, rows.map(({ r, c }) => h('tr', { 'data-run': r.id, 'data-v': c.v }, h('td', null, h('a', { href: sub(route, p, `run/${r.id}`) }, r.id)), h('td', null, `${r.case.id} ${r.case.name}`), h('td', null, `v${c.v}`), h('td', { class: 'nowrap' }, checkMark(c.result)), h('td', null, checkWhy(c)))))) : h('p', { class: 'pad muted small' }, w('ev2.resultsNone')));
}

function side(ctx, e, editing) {
  const { d, p, route } = ctx;
  const v = e.versions.at(-1), key = `${p.id}/${e.id}`, cases = casesOf(d, p);
  if (!editing) drafts.delete(key);
  const f = editing ? drafts.get(key) ?? { params: { ...v.params }, map: { ...v.map }, cases: v.cases, err: {} } : { params: v.params, map: v.map, cases: v.cases, err: {} };
  if (editing) drafts.set(key, f);
  const used = (n) => (d.testRuns ?? []).filter((r) => r.project === p.id && r.pin.evaluators?.some((x) => x.id === e.id && x.v === n)).length;
  const save = () => {
    f.err = {};
    for (const [k, x] of Object.entries(f.params)) if (typeof x !== 'string' || k !== 'rubric') { if (typeof v.params[k] === 'number') { const n = Number(x); if (x === '' || !Number.isFinite(n) || n < 0) f.err[k] = w('ev2.needNumber'); else f.params[k] = n; } } else if (!x.trim()) f.err[k] = w('ev2.needText');
    if (Object.keys(f.err).length) { redraw(); return; }
    const out = act('evalSave', { project: p.id, id: e.id, params: { ...f.params }, map: { ...f.map }, cases: f.cases });
    if (out.error) return;
    toast(out.same ? w('cs.sameNow') : w('ev2.saved', { name: e.name, v: out.v }));
    go(sub(route, p, `evaluators/${e.id}`));
  };
  const param = (k) => { const id = `ep-${k}`; if (typeof v.params[k] === 'boolean') return h('label', { class: 'check' }, h('input', { type: 'checkbox', id, checked: f.params[k], onChange: (x) => { f.params[k] = x.target.checked; redraw(); } }), w(`ev2.p.${k}`)); return field({ id, label: w(`ev2.p.${k}`), error: f.err[k], control: h('input', { class: 'input', id, inputmode: k === 'rubric' ? null : 'numeric', value: f.params[k], onInput: (x) => { f.params[k] = x.target.value; } }) }); };
  const toggle = (cid, on) => { const now = new Set(f.cases ?? cases.map((c) => c.id)); if (on) now.add(cid); else now.delete(cid); f.cases = now.size === cases.length ? null : cases.map((c) => c.id).filter((c) => now.has(c)); redraw(); };
  return h('section', { class: 'tst-side', 'aria-labelledby': 'ev-t', 'data-eval-open': e.id }, h('div', { class: 'tst-h' }, h('h2', { id: 'ev-t', tabindex: '-1' }, `${e.name} v${v.v}`), h('p', { class: 'small muted' }, `${w(`ev2.k.${e.kind}`)}. ${w(`ev2.why.${e.kind}`)}`), v.off ? h('p', { class: 'small st wait', id: 'ev-is-off' }, icon('hide', 's16'), w('ev2.offWhy')) : null),
    h('div', { class: 'tst-scroll', 'data-scroll': `eval/${e.id}` },
      editing ? h('form', { class: 'tst-form', id: 'ev-form', onSubmit: (x) => { x.preventDefault(); save(); } }, Object.keys(v.params).map(param),
        h('div', { class: 'three' }, ['input', 'output', 'expected'].map((k) => h('div', { class: 'field' }, h('label', { for: `em-${k}` }, w(`ev2.map.${k}`)), select(`em-${k}`, w(`ev2.map.${k}`), FITS[e.id][k].map((x) => [x, w(`ev2.m.${x}`)]), f.map[k], (x) => { f.map[k] = x; redraw(); })))),
        cases.length ? h('fieldset', null, h('legend', null, w('ev2.usedFor')), h('div', { class: 'ev-cases' }, cases.map((c) => h('label', { class: 'check' }, h('input', { type: 'checkbox', id: `ec-${c.id}`, checked: !f.cases || f.cases.includes(c.id), onChange: (x) => toggle(c.id, x.target.checked) }), `${c.id} ${c.name}`)))) : null,
        h('div', { class: 'actions' }, h('button', { type: 'submit', class: 'btn primary', id: 'ev-save' }, w('ev2.save')), h('a', { class: 'btn ghost', href: sub(route, p, `evaluators/${e.id}`) }, w('shell.cancel'))))
        : [h('dl', { class: 'cs-kv' }, h('dt', null, w('ev2.settings')), h('dd', { id: 'ev-params' }, paramText(e, v)), ['input', 'output', 'expected'].map((k) => [h('dt', null, w(`ev2.map.${k}`)), h('dd', null, w(`ev2.m.${v.map[k]}`))]), h('dt', null, w('ev2.usedFor')), h('dd', null, casesText(v))),
          canEditTest(d, p) ? h('div', { class: 'actions pad0' }, h('a', { class: 'btn', id: 'ev-edit', href: sub(route, p, `evaluators/${e.id}/edit`) }, icon('draft', 's16'), w('ev2.edit')), v.off ? backBtn(ctx, { kind: 'evaluator', id: e.id }, w('rm.enable'), 'ev-on') : removeBtn(ctx, { kind: 'evaluator', id: e.id }, { id: 'ev-off', kind: '' })) : removeBtn(ctx, { kind: 'evaluator', id: e.id }, { id: 'ev-off' })],
      e.kind === 'person' ? null : tryBox(ctx, e, v, f, editing),
      h('h3', null, w('ev2.history')), h('ul', { class: 'plain hist', id: 'ev-history' }, [...e.versions].reverse().map((x) => h('li', null, h('b', null, `v${x.v}`), ` ${x.change === 'first' ? w('ev2.first') : ['on', 'off'].includes(x.change) ? w(`ev2.ch.${x.change}`) : w('ev2.changed', { what: x.change })}: ${paramText(e, x)}`, h('div', { class: 'muted small' }, `${person(d, x.by).name} · ${dayTime(x.at)} · ${w(used(x.v) === 1 ? 'ev2.usedOne' : 'ev2.used', { n: used(x.v) })}`))))));
}
function tryBox(ctx, e, v, f, editing) {
  const { d, p } = ctx;
  const saved = rowsOf(d, p.id).filter((r) => r.view.out);
  if (!saved.length) return h('p', { class: 'small muted pad0', id: 'ev-try-none' }, w('ev2.tryNone'));
  const t = (tried[`${p.id}/${e.id}`] ??= { run: saved[0].id, shown: false });
  const r = saved.find((x) => x.id === t.run) ?? saved[0];
  const num = Object.fromEntries(Object.entries(f.params).map(([k, x]) => [k, typeof v.params[k] === 'number' ? Number(x) : x]));
  const out = t.shown ? evaluateOne({ ...e, v: v.v, params: num, map: f.map }, { c: r.case, out: r.view.out }) : null;
  return h('section', { class: 'ev-try' }, h('h3', null, w('ev2.try'), h('span', { class: 'tag' }, w('truth.simulated'))), h('p', { class: 'small muted' }, w(editing ? 'ev2.tryDraft' : 'ev2.tryWhy')),
    h('div', { class: 'ev-try-r' }, select('ev-try-run', w('ev2.tryOn'), saved.map((x) => [x.id, `${x.id} · ${x.case.id} ${x.case.name}`]), r.id, (x) => { t.run = x; redraw(); }), btn(w('ev2.tryGo'), { id: 'ev-try', onClick: () => { t.shown = true; redraw(); } })),
    out ? h('p', { class: 'ck', id: 'ev-try-out', role: 'status', 'data-result': out.result }, checkMark(out.result), h('span', null, checkWhy(out))) : null);
}
