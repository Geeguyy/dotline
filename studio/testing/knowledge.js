// Knowledge tests: a question, the source and the answer it should lead to, and what was found at which version. Every run is a record
// with an ID in Runs; the question at the left shows its newest one.
import { h } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { btn } from '../ui/parts.js';
import { go, url } from '../router.js';
import { w } from '../words.js';
import { person } from '../model.js';
import { ago, dayTime } from '../ui/format.js';
import { inScope, look } from '../brain/scope.js';
import { currentOf } from '../brain/versions.js';
import { removeBtn, backBtn } from '../brain/removeView.js';
import { act, canEditTest, fold, sub, redraw } from './parts.js';
import { runMarks, verdictMark } from '../runs/marks.js';
import { questionsOf, runsOfQuestion, changedSince } from './knowledgeRun.js';

const drafts = new Map();
export const expectName = ({ d, p }, e) => { if (e.kind !== 'note') return w(`br.ask.${e.kind}`); const x = look(d, p, e.ref); return x.item ? `${x.item.name} v${e.ref.version}` : w(`br.state.${x.state}`); };
export function foundEl(ctx, found, state) {
  const { d, p, route } = ctx;
  if (!found) return w(`br.ask.${state}`);
  const x = look(d, p, found);
  return x.item ? h('a', { href: url.item(route.company, p.id, found, { line: found.line }) }, `${x.item.name} v${found.version}`) : w(`br.state.${x.state}`);
}
export const whyText = (t) => w(`kt.why.${t.why}`, { found: t.found?.version, expected: t.expect.ref?.version });

export function knowledgeTab(ctx, id, mode) {
  const { d, p, route } = ctx, all = questionsOf(d, p), live = all.filter((q) => !q.retired), gone = all.filter((q) => q.retired), edit = canEditTest(d, p);
  const isNew = id === 'new', q = isNew ? null : id ? all.find((x) => x.id === id) : live[0] ?? null;
  if (id && !isNew && !q) return null;
  const runAll = () => act('ktRun', { project: p.id, ids: live.map((x) => x.id) });
  const row = (x) => { const last = runsOfQuestion(d, p, x.id)[0], href = sub(route, p, `knowledge/${x.id}`);
    return h('tr', { class: 'click', 'data-q': x.id, 'data-verdict': last?.test.verdict ?? 'none', 'aria-current': q?.id === x.id ? 'true' : null, onClick: (e) => { if (!e.target.closest('a')) go(href); } },
      h('td', null, h('a', { href, id: `kt-${x.id}` }, x.q), h('div', { class: 'small muted' }, x.id)), h('td', null, expectName(ctx, x.expect), x.answer ? h('div', { class: 'small muted' }, `“${x.answer}”`) : null),
      h('td', null, last ? foundEl(ctx, last.test.found, last.result.state) : h('span', { class: 'muted' }, '—')),
      h('td', { class: 'nw' }, last ? [verdictMark(last.test.verdict), h('div', { class: 'small' }, h('a', { href: url.page(route.company, p.id, 'runs', last.id) }, last.id), h('span', { class: 'muted' }, ` ${ago(last.at)}`))] : h('span', { class: 'muted' }, w('cs.never')))); };
  return h('div', { class: 'tst-cases' },
    h('section', { class: 'tst-main', 'aria-labelledby': 'kt-h' }, h('div', { class: 'tst-h' }, h('div', { class: 'tst-ht' }, h('h2', { id: 'kt-h' }, w('kt.h', { n: live.length })), h('span', { class: 'grow' }), edit && live.length ? btn(w('kt.runAll'), { kind: 'sm', icon: 'flask', id: 'kt-all', onClick: runAll }) : null, edit ? h('a', { class: 'btn sm', id: 'kt-add', href: sub(route, p, 'knowledge/new') }, icon('plus', 's16'), w('kt.add')) : null), h('p', { class: 'small muted' }, w('kt.what'))),
      h('div', { class: 'tst-scroll', 'data-scroll': 'kt' }, live.length ? h('table', { class: 'table', id: 'kt-table' }, h('thead', null, h('tr', null, ['q', 'expected', 'found', 'result'].map((k) => h('th', { scope: 'col' }, w(`kt.c.${k}`))))), h('tbody', null, live.map(row))) : h('div', { class: 'xt-none' }, h('h2', null, w('kt.none')), h('p', { class: 'ink2' }, w('kt.noneWhy'))),
        gone.length ? fold(`${p.id}/kt-gone`, w('kt.gone', { n: gone.length }), h('ul', { class: 'plain hist' }, gone.map((x) => h('li', null, h('a', { href: sub(route, p, `knowledge/${x.id}`) }, `${x.id} ${x.q}`)))), { id: 'kt-gone', cls: 'pad' }) : null)),
    isNew || mode === 'edit' ? form(ctx, q, edit) : q ? one(ctx, q, edit) : null);
}

function one(ctx, q, edit) {
  const { d, p, route } = ctx, runs = runsOfQuestion(d, p, q.id), last = runs[0], stale = last && changedSince(d, p, last.at);
  return h('section', { class: 'tst-side', 'aria-labelledby': 'kt-t' }, h('div', { class: 'tst-h' }, h('h2', { id: 'kt-t', tabindex: '-1' }, q.q),
    q.retired ? h('p', { class: 'small muted' }, w('kt.retiredOn', { who: person(d, q.retired.by).name, when: ago(q.retired.at) })) : null,
    edit ? h('div', { class: 'actions' }, q.retired ? backBtn(ctx, { kind: 'question', id: q.id }, w('rm.back'), 'kt-back') : [btn(w('kt.run'), { kind: 'sm primary', icon: 'flask', id: 'kt-run', onClick: () => act('ktRun', { project: p.id, ids: [q.id] }) }), h('a', { class: 'btn sm', id: 'kt-edit', href: sub(route, p, `knowledge/${q.id}/edit`) }, icon('draft', 's16'), w('cs.edit'))]) : null),
  h('div', { class: 'tst-scroll', 'data-scroll': `kt/${q.id}` },
    h('dl', { class: 'cs-kv' }, h('dt', null, w('kt.f.source')), h('dd', { id: 'kt-source' }, expectName(ctx, q.expect)), h('dt', null, w('kt.f.answer')), h('dd', { id: 'kt-answer' }, q.answer ? `“${q.answer}”` : h('span', { class: 'muted' }, w('kt.noAnswer'))), h('dt', null, w('kt.f.by')), h('dd', null, `${person(d, q.by).name}, ${q.id}`)),
    last ? h('section', { id: 'kt-last', 'data-verdict': last.test.verdict, 'data-why': last.test.why }, h('h3', null, w('kt.last')), h('p', null, runMarks(last.result.state, last.test.verdict)), h('p', null, whyText(last.test)), h('dl', { class: 'cs-kv' }, h('dt', null, w('kt.c.found')), h('dd', null, foundEl(ctx, last.test.found, last.result.state))),
      stale ? h('p', { class: 'small st wait', id: 'kt-stale' }, icon('warn', 's16'), w('kt.stale')) : null, h('p', { class: 'small' }, h('a', { href: url.page(route.company, p.id, 'runs', last.id), id: 'kt-trace' }, w('cm.trace', { id: last.id })))) : null,
    h('section', null, h('h3', null, w('ts.runs')), runs.length ? h('ul', { class: 'plain cs-runs', id: 'kt-runs' }, runs.map((r) => h('li', null, verdictMark(r.test.verdict), h('a', { href: url.page(route.company, p.id, 'runs', r.id) }, r.id), h('span', { class: 'muted small', title: dayTime(r.at) }, `${r.test.found ? `v${r.test.found.version} · ` : ''}${ago(r.at)}`)))) : h('p', { class: 'muted' }, w('kt.noRuns'))),
    q.retired ? null : h('section', { class: 'tst-sec br-away' }, removeBtn(ctx, { kind: 'question', id: q.id }, { id: 'kt-remove', after: (r) => { if (r.does === 'delete') go(sub(route, p, 'knowledge'), { replace: true }); } }))));
}

function form(ctx, q, edit) {
  const { d, p, route } = ctx, key = `${p.id}/${q?.id ?? 'new'}`, can = inScope(d, p).filter((n) => currentOf(n));
  if (!edit) return h('section', { class: 'tst-side' }, h('p', { class: 'pad', id: 'kt-no' }, w('rm.no.role')));
  const f = drafts.get(key) ?? { q: q?.q ?? '', to: q ? (q.expect.kind === 'note' ? q.expect.ref.id : q.expect.kind) : '', answer: q?.answer ?? '', err: {} };
  drafts.set(key, f);
  const back = sub(route, p, q ? `knowledge/${q.id}` : 'knowledge');
  const save = () => {
    f.err = { ...(f.q.trim() ? {} : { q: w('kt.need.q') }), ...(f.to ? {} : { to: w('kt.need.to') }) };
    if (Object.keys(f.err).length) { redraw(); document.getElementById(`kf-${Object.keys(f.err)[0]}`)?.focus(); return; }
    const n = can.find((x) => x.id === f.to), out = act('ktSave', { project: p.id, id: q?.id, q: f.q, answer: n ? f.answer : '', expect: n ? { kind: 'note', ref: { kind: 'brain', id: n.id, version: String(currentOf(n).v) } } : { kind: f.to } });
    if (out.error) return;
    drafts.delete(key); go(sub(route, p, `knowledge/${out.id}`), { replace: true });
  };
  const box = (k, control, help) => h('div', { class: `field ${f.err[k] ? 'bad' : ''}` }, h('label', { for: `kf-${k}` }, w(`kt.f.${{ q: 'q', to: 'source', answer: 'answer' }[k]}`)), control, f.err[k] ? h('div', { class: 'err', role: 'alert' }, icon('warn'), f.err[k]) : null, help ? h('div', { class: 'help' }, help) : null);
  const words = !['none', 'restricted', ''].includes(f.to);
  return h('section', { class: 'tst-side', 'aria-labelledby': 'kt-t' }, h('div', { class: 'tst-h' }, h('h2', { id: 'kt-t', tabindex: '-1' }, q ? w('cs.editing', { id: q.id }) : w('kt.add'))),
    h('form', { class: 'tst-scroll tst-form', id: 'kt-form', onSubmit: (e) => { e.preventDefault(); save(); } },
      box('q', h('input', { class: 'input', id: 'kf-q', value: f.q, onInput: (e) => { f.q = e.target.value; } })),
      box('to', h('select', { class: 'select', id: 'kf-to', onChange: (e) => { f.to = e.target.value; redraw(); } }, h('option', { value: '' }, w('br.markChoose')), can.map((n) => h('option', { value: n.id, selected: f.to === n.id }, `${n.name} v${currentOf(n).v}`)), h('option', { value: 'none', selected: f.to === 'none' }, w('br.ask.none')), q?.expect.kind === 'restricted' ? h('option', { value: 'restricted', selected: f.to === 'restricted' }, w('br.ask.restricted')) : null), w('kt.f.sourceHelp')),
      words ? box('answer', h('input', { class: 'input', id: 'kf-answer', value: f.answer, onInput: (e) => { f.answer = e.target.value; } }), w('kt.f.answerHelp')) : null,
      h('div', { class: 'actions' }, h('button', { type: 'submit', class: 'btn primary', id: 'kt-save' }, w(q ? 'kt.save' : 'kt.add')), h('a', { class: 'btn ghost', href: back, onClick: () => drafts.delete(key) }, w('shell.cancel')))));
}
