// Evaluation, Compare and the test of one step. The server judged each case when it ran and keeps the rows (server/studio/evaluate.ts); these pages only show them. Nothing is judged here and no score is made up.
import { h } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { btn } from '../ui/parts.js';
import { closePop, confirmDialog, popover, toast } from '../ui/overlays.js';
import { ago, dayTime } from '../ui/format.js';
import { go, url } from '../router.js';
import '../words.engineering.js';
import { w } from '../words.js';
import { open, redraw, sub, canEditTest } from '../testing/parts.js';
import { mdOf } from '../brain/item.js';
import { givenWords, sentWords, testWords } from './english.js';
import { wordOf } from './caseWords.js';
import { answersRead, kindOf } from './map.js';
import { graphOf } from '../model.js';
import { api } from './api.js';
import { stepAlone, versionHeld, versionsOf } from './versions.js';

const seen = {}, at = (p, more) => `/api/studio/projects/${encodeURIComponent(p)}/${more}`;
function get(p, more) { if (!(more in seen)) { seen[more] = undefined; api('GET', at(p, more), undefined, p).then((x) => { seen[more] = x; }, (e) => { seen[more] = { refused: e.message }; }).finally(redraw); } return seen[more]; } // of runs that are over: they never change
/** Vn where the snapshot is that of a saved version, else the revision of the draft */
export const ranAs = (r) => (r.version ? `V${r.version}` : w('te.rev', { x: String(r.revision).slice(0, 6) }));
const over = (p) => (p.live.tests ?? []).filter((r) => r.state === 'done' && !r.only), runName = (r) => `${r.id} · ${ranAs(r)} · ${r.right}/${r.of} · ${ago(r.at)}`;
const T = { pass: ['good', 'ok'], fail: ['bad', 'fail'], blocked: ['wait', 'block'], not_evaluated: ['', 'todo'] }, mark = (s, sham) => h('span', { class: `chip ${sham && s === 'pass' ? '' : T[s][0]}`, 'data-result': s }, icon(T[s][1]), w(`ev2.${s}`), sham ? ` · ${w('ev2.sim')}` : '');
const text = (ctx, x, last) => (x ? h('div', { class: 'live-io tc-md' }, mdOf(ctx, givenWords(x, last), { level: 4 })) : h('p', { class: 'muted' }, w('ev2.noOut')));
const none = (ctx, key) => h('div', { class: 'xt-none' }, h('p', { class: 'ink2' }, w(key)), h('a', { class: 'btn', href: sub(ctx.route, ctx.p, '') }, w('ev2.toCases'))), frame = (title, bar, ...kids) => h('section', { class: 'tst-one tst-wide' }, h('div', { class: 'tst-h' }, h('div', { class: 'tst-ht' }, h('h2', { tabindex: '-1' }, title), h('span', { class: 'grow' }), bar)), h('div', { class: 'tst-scroll', 'data-scroll': 'evaluation' }, kids));
const pick = (id, label, runs, on, to) => h('label', { class: 'ev-pick', for: id }, h('span', { class: 'small muted' }, label), h('select', { class: 'select', id, onChange: (e) => go(to(e.target.value)) }, runs.map((r) => h('option', { value: r.id, selected: r.id === on }, runName(r)))));
const inputOf = (x) => (typeof x === 'string' ? x : Object.entries(x ?? {}).map(([k, v]) => `**${k}**\n\n${v}`).join('\n\n'));

/** what a request to test names: the version with its exact revision, or the revision of the draft this page shows */
export const askFor = (p, route) => (route.ver ? { version: route.ver.n, revision: versionsOf(p)?.list.find((x) => x.n === route.ver.n)?.revision ?? route.ver.rev } : { revision: p.live.print });
/** a test that was not started: why, and the page reads again what it showed too old */
export function refusedTest(e) { toast(['draft_stale', 'test_stale'].includes(e.code) ? w('te.moved') : e.code === 'version_other' ? w('te.other') : e.message); if (e.stale || ['test_stale', 'version_other'].includes(e.code)) window.dispatchEvent(new Event('studio:load')); }

export function liveEvaluation(ctx, id) {
  const { p, route } = ctx, runs = over(p), on = id ?? (route.ver ? runs.find((r) => r.version === route.ver.n) : runs[0])?.id; if (!on) return frame(w('te.evaluation'), null, none(ctx, 'ev2.none'));
  const e = get(p.id, `tests/${encodeURIComponent(on)}/evaluation`), bar = pick('ev-run', w('ev2.run'), runs.some((r) => r.id === on) ? runs : [...(p.live.tests ?? []).filter((r) => r.id === on), ...runs], on, (x) => sub(route, p, `evaluation/${x}`));
  if (!e) return frame(w('te.evaluation'), bar, h('p', { class: 'pad muted', role: 'status' }, w('ev2.reading'))); if (e.refused) return frame(w('te.evaluation'), bar, h('p', { class: 'pad err', role: 'alert' }, e.refused));
  return frame(w('te.evaluation'), bar, h('p', { class: 'pad ink2', id: 'ev-sum' }, w('cp.passed', { v: ranAs(e), n: e.right, of: e.of }), ` · ${dayTime(e.at)} · `, h('a', { href: sub(route, p, `run/${e.id}`) }, w('tc.openRun', { id: e.id }))), e.cases.map((c) => {
    const key = `ev/${e.id}/${c.n}`; return h('section', { class: 'ev-case', 'data-case': c.id }, h('div', { class: 'tc-now' }, h('h3', null, c.name), mark(c.state, c.simulated)), c.why && c.state !== 'pass' ? h('p', null, testWords(c.why)) : null,
      h('table', { class: 'table' }, h('thead', null, h('tr', null, ['criterion', 'expected', 'actual', 'result', 'judge'].map((k) => h('th', { scope: 'col' }, w(`ev2.${k}`))))), h('tbody', null, c.criteria.map((x) => h('tr', { 'data-result': x.result }, h('td', null, x.name), h('td', null, ['Must contain', 'Must not contain'].includes(x.name) ? wordOf(x.expected, ctx.p.live.outputs) : x.expected), h('td', null, testWords(x.actual) || '—', x.evidence ? h('div', { class: 'small muted ev-e' }, testWords(sentWords(x.evidence))) : null), h('td', { class: 'nw' }, mark(x.result, x.simulated)), h('td', null, w(`ev2.${x.judge}`)))))),
      c.approvals.length ? h('p', { class: 'small' }, `${w('ev2.approval')}: `, c.approvals.map((a) => `${a.said}, ${a.by} (${a.step})`).join('; ')) : null,
      h('details', { open: open.get(key) ?? false, onToggle: (x) => open.set(key, x.currentTarget.open) }, h('summary', null, w('ev2.raw')), h('h4', null, w('ev2.in')), text(ctx, inputOf(c.input)), h('h4', null, w(c.output_is === 'last_step' ? 'ev2.lastOut' : 'ev2.out')), text(ctx, c.output, c.output_is === 'last_step')));
  }));
}
/** why, without the first words of the result, which stands whole below it */
const whyOf = (c) => (c.output ? String(c.why ?? '').replace(/(?:^| · )ได้คำตอบ: [\s\S]*$/, '') : c.why);
export function liveCompare(ctx, from, to) {
  const { p, route } = ctx, runs = over(p), b = to ?? runs[0]?.id, now = runs.find((r) => r.id === b), a = from ?? (runs.find((r) => r.id !== b && now && r.at < now.at && r.revision !== now.revision) ?? runs.find((r) => r.id !== b))?.id; if (!a || !b) return frame(w('te.compare'), null, none(ctx, 'cp.none'));
  const x = get(p.id, `tests-compare?from=${encodeURIComponent(a)}&to=${encodeURIComponent(b)}`), bar = [pick('cp-a', w('cp.a'), runs, a, (y) => sub(route, p, `compare/${y}/${b}`)), pick('cp-b', w('cp.b'), runs, b, (y) => sub(route, p, `compare/${a}/${y}`))];
  if (!x) return frame(w('te.compare'), bar, h('p', { class: 'pad muted', role: 'status' }, w('ev2.reading'))); if (x.refused) return frame(w('te.compare'), bar, h('p', { class: 'pad err', role: 'alert' }, x.refused));
  const side = (c, r) => h('div', null, h('h4', null, ranAs(r)), c ? [mark(c.state, c.simulated), whyOf(c) ? h('p', null, testWords(whyOf(c))) : null, c.output_is === 'last_step' && c.output ? h('p', { class: 'small muted', 'data-last': '' }, w('ev2.lastOut')) : null, text(ctx, c.output, c.output_is === 'last_step')] : h('p', { class: 'muted' }, w('cp.absent')));
  return frame(w('te.compare'), bar, h('div', { class: 'pad cp-sum', id: 'cp-sum', 'data-comparable': String(x.comparable) }, h('p', null, h('b', null, w('cp.passed', { v: ranAs(x.from), n: x.passed.from, of: x.of.from })), ' → ', h('b', null, w('cp.passed', { v: ranAs(x.to), n: x.passed.to, of: x.of.to }))), x.comparable ? h('p', { class: 'small muted' }, w('cp.yes')) : [h('p', null, w('cp.no')), h('ul', null, x.differences.map((y) => h('li', { 'data-differs': y.code }, y.words)))], x.notes.map((y) => h('p', { class: 'small muted' }, y)), h('p', { class: 'small muted' }, w('cp.pick'))),
    h('table', { class: 'table', id: 'cp-table' }, h('thead', null, h('tr', null, h('th', { scope: 'col' }, w('cp.case')), h('th', { scope: 'col' }, ranAs(x.from)), h('th', { scope: 'col' }, ranAs(x.to)), h('th', { scope: 'col' }, w('cp.outcome')))), h('tbody', null, x.rows.flatMap((r) => { const key = `cp/${a}/${b}/${r.id}`, on = open.get(key) ?? false, turn = () => { open.set(key, !on); redraw(); };
      return [h('tr', { class: 'click', 'data-case': r.id, 'data-outcome': r.outcome, onClick: (e) => { if (!e.target.closest('button')) turn(); } }, h('td', null, h('button', { type: 'button', class: 'link-btn', id: `cp-${r.id}`, 'aria-expanded': String(on), onClick: turn }, r.name)), [r.from, r.to].map((c) => h('td', { class: 'nw' }, c ? mark(c.state, c.simulated) : w('cp.absent'))), h('td', null, w(`cp.${r.outcome}`))), on ? h('tr', null, h('td', { colspan: 4 }, h('div', { class: 'cp-two' }, side(r.from, x.from), side(r.to, x.to)))) : null]; }))));
}

// ---------- one step alone ----------
/** the step as the draft has it, when dotline can run it alone; null: it cannot */
export const aloneStep = (p, id, steps = p.live?.steps) => { const s = p.live?.versions && steps?.find((x) => x.id === id); return s && stepAlone(s) ? s : null; };
/** in the panel of a step: the test of it, or the plain word that it has none */
export function stepTest(ctx, n) { const { p, route } = ctx; if (!p.live?.versions || ['input', 'output'].includes(n.type)) return null; return aloneStep(p, n.id) ? h('a', { class: 'btn sm', id: 'ins-test', href: sub(route, p, `step/${n.id}`) }, icon('flask', 's16'), w('te.step')) : h('p', { class: 'small muted', id: 'ins-test-no' }, w('te.stepNo')); }
const forms = {}; let busy = false;
export function stepPage(ctx, id) {
  const { d, p, route } = ctx, ver = route.ver, v = ver ? versionHeld(p, ver.n) : null; if (ver && !v?.draft) return frame(w('te.stepOf', { step: id }), null, h('p', { class: 'pad muted', role: 'status' }, v?.refused ?? w('vr.reading')));
  const steps = v ? v.draft.steps : p.live.steps, s = aloneStep(p, id, steps), name = steps?.find((x) => x.id === id)?.name ?? id; if (!s) return frame(w('te.stepOf', { step: name }), null, h('p', { class: 'pad ink2' }, w('te.stepNo')));
  const f = (forms[`${p.id}/${ver ? `v${ver.n}` : ''}/${id}`] ??= { input: {}, given: {}, must: '', expect: 'pass' }), i = steps.indexOf(s), read = new Set(answersRead(s)), before = steps.slice(0, i).filter((x) => read.has(x.id) || (kindOf(s) !== 'tool' && !s.from && x === steps.slice(0, i).findLast((y) => kindOf(y) === 'ai')));
  const area = (key, label, box, k) => h('div', { class: 'field' }, h('label', { for: key }, label), h('textarea', { class: 'textarea', id: key, rows: 4, onInput: (e) => { box[k] = e.target.value; } }, box[k] ?? ''));
  const send = async (max) => {
    if (busy) return; busy = true; redraw();
    try { const r = await api('POST', at(p.id, 'tests'), { step: id, input: f.input, given: f.given, must: f.must.split('\n').map((x) => x.trim()).filter(Boolean), expect: f.expect, max_calls: max, ...askFor(p, route) }, p.id); window.dispatchEvent(new Event('studio:load')); go(sub(route, p, `run/${r.id}`)); }
    catch (e) { if (e.code === 'over_budget' && e.estimate && max === 0) confirmDialog({ title: w('te.askT'), body: w('te.askB', { n: e.estimate }), confirm: w('te.runStep'), onConfirm: () => send(e.estimate) }); else refusedTest(e); } finally { busy = false; redraw(); } // the server counts first; nothing was started
  };
  return frame(w('te.stepOf', { step: name }), null, h('div', { class: 'form', id: 'st-form' }, h('p', { class: 'ink2' }, w('te.stepLead')), h('p', { class: 'small muted', id: 'st-of' }, w('te.of', { v: ver ? `V${ver.n} · ${String(v.revision).slice(0, 8)}` : ranAs({ revision: p.live.print }) })), (v ? v.draft.fields : p.live.fields ?? []).map((x) => area(`st-in-${x.id}`, x.name || x.id, f.input, x.id)), before.map((x) => area(`st-gave-${x.id}`, w('te.gave', { step: x.name }), f.given, x.id)),
    h('div', { class: 'field' }, h('label', { for: 'st-want' }, w('te.want')), h('select', { class: 'select', id: 'st-want', onChange: (e) => { f.expect = e.target.value; } }, ['pass', 'reject'].map((x) => h('option', { value: x, selected: f.expect === x }, w(`te.${x}`))))), area('st-must', w('te.must'), f, 'must'), h('div', { class: 'actions' }, btn(w('te.runStep'), { kind: 'primary', icon: 'flask', id: 'st-run', disabled: busy || !canEditTest(d, p), onClick: () => send(0) }))));
}
/** a session of the draft for a person's own AI. Where it cannot be, the press says why; from a saved version it offers the Draft, which only a second press opens */
export function yourAi({ p, route }) {
  if (!p.live.versions) return null; const steps = p.live.steps ?? [], why = route.ver ? w('te.yaVersion', { v: `V${route.ver.n}` }) : !steps.some((s) => kindOf(s) === 'ai') ? w('te.yaNoStep') : null, to = url.xt(route.company, p.id);
  if (!why) return h('a', { class: 'btn sm', id: 'xt-open', href: to, title: w('te.yourAiTip') }, w('te.yourAi'));
  return h('button', { type: 'button', class: 'btn sm off', id: 'xt-open', 'aria-haspopup': 'dialog', 'data-off': route.ver ? 'version' : 'no-step', title: why, onClick: (e) => popover(e.currentTarget, h('div', { class: 'pop-say', id: 'xt-why', role: 'dialog', 'aria-label': w('te.yourAi') }, h('p', null, why), route.ver ? h('a', { class: 'btn sm', id: 'xt-draft', href: to, onClick: () => closePop() }, w('te.yaDraft')) : null), { align: 'right' }) }, w('te.yourAi'));
}
