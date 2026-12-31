// The contract of a step in the inspector: looked at as rows, edited in the same form as the rest of the step. One contract
// (contract.js), read by the test setup and by Testing too.
import { h } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { btn } from '../ui/parts.js';
import { url } from '../router.js';
import { w } from '../words.js';
import { ago } from '../ui/format.js';
import { person } from '../model.js';
import { modeOf } from '../mode.js';
import { clients } from '../testing/fixtures.js';
import { rowsOf } from '../testing/results.js';
import { failureOf } from '../testing/failure.js';
import { failureBox } from '../testing/failureBox.js';
import { verdictMark } from '../testing/parts.js';
import { ruleBy, stepCheckedBy } from '../live/checkedBy.js';
import { sourceWords } from '../live/diffWords.js';
import { capabilityOf } from '../testing/capabilities.js';
import { contractOf, coverageOf, ruleKey, readsOf, isWork, EVIDENCE, ON_MISSING, ON_FAIL } from './contract.js';

const row = (k, ...v) => h('div', { class: 'bind-row', 'data-ct': k }, h('span', { class: 'k' }, w(`ct.${k}`)), h('div', { class: 'v' }, v));
const muted = (t) => h('span', { class: 'muted' }, t);
/** a check step says who looks: its rules know (../live/checkedBy.js) */
const checker = (n) => (n.type === 'check' && n.raw ? stepCheckedBy(n) : null);
export const executorWords = (d, n, ex) => (ex === 'touchstone' && checker(n) ? checker(n) : ['input', 'file', 'branch', 'output'].includes(n.type) && ex === 'touchstone' ? w('res.ct.itself') : ex === 'person' && n.who ? `${w('res.ct.person')}: ${person(d, n.who).name}` : w(`res.ct.${ex}`));
const CAP = { unchecked: ['todo', 'todo'], available: ['link', 'wait'], unavailable: ['block', 'block'], received: ['ok', 'ok'] };
export const capMark = (c) => h('span', { class: `st ${CAP[c.state][1]}`, 'data-cap': c.state }, icon(CAP[c.state][0], 's16'), w(`cap.${c.state}`));
export const capSource = (c) => (c.run ? w('cap.who', { client: clients[c.client]?.name ?? c.client, when: ago(c.at), run: c.run }) : null);
const list = (types) => { const x = types.map((t) => w(`ev.the.${t}`)); return x.length > 1 ? `${x.slice(0, -1).join(', ')} and ${x.at(-1)}` : x[0]; };
const sentence = (n, g) => (n.raw ? w('ct.readsWhat', { what: sourceWords(n.raw.from || 'answer', (id) => g.nodes.find((x) => x.id === id)?.name ?? id) ?? n.raw.from }) : !n.reads?.length ? w('ct.readsInput') : `${w('ct.readsWhat', { what: list(n.reads) })}${n.reads.includes('clip') ? '' : ` ${w('ct.notClip')}`}`);

export function contractLook(ctx, m, n) {
  const { d, p } = ctx;
  const c = contractOf(p, m.g, n), cap = c.capability ? capabilityOf(d, p, n.id) : null;
  const names = Object.fromEntries((d.evaluators?.[p.id] ?? []).map((e) => [e.id, e]));
  const known = new Set(coverageOf(d, p, m.g).map((r) => ruleKey(r.text)));
  const work = isWork(n), judged = (k) => (k.byCode ? null : n.type === 'check' && n.raw ? ruleBy({ rule: 'ai-reads' }) : k.evaluator && names[k.evaluator] ? w('ct.judged', { name: names[k.evaluator].name, v: names[k.evaluator].versions.at(-1).v }) : work || n.type === 'check' ? w('ct.notJudged') : null);
  const lacks = n.type === 'check' && !d.live ? readsOf(m.g, n).lacks : [];
  return h('section', { class: 'ins-sec binds ct', id: 'ins-contract' }, h('h3', null, w('ct.h')),
    row('id', h('code', null, c.id), muted(` · ${c.revision}`)),
    row('mode', w(`mode.${modeOf(p).id}`)),
    row('executor', h('span', { id: 'ct-executor' }, executorWords(d, n, c.executor)), n.type === 'check' ? h('p', { class: 'small', id: 'ct-reads' }, sentence(n, m.g)) : null, lacks.length ? h('p', { class: 'small st wait' }, icon('warn', 's16'), w('ct.readsLacks', { what: list(lacks) })) : null,
      c.evidence.some((e) => e.type === 'clip') && n.type === 'capability' ? h('p', { class: 'small muted' }, w('ct.renderNo')) : null),
    work ? row('constraints', c.constraints || muted('—')) : null,
    work ? row('capability', c.capability || muted(w('ct.capNone')), cap ? h('p', { class: 'small', id: 'ct-cap' }, capMark(cap), capSource(cap) ? muted(` · ${capSource(cap)}`) : null) : null, cap?.state === 'available' ? h('p', { class: 'tiny muted' }, w('cap.word')) : null) : null,
    n.type === 'check' ? null : ['input', 'file', 'branch'].includes(n.type) ? null : row('evidence', c.evidence.length ? h('ul', { class: 'checks' }, c.evidence.map((e) => h('li', null, e.name, muted(`${e.name ? ' · ' : ''}${w(`ev.t.${e.type}`)}${e.required === false ? ` · ${w('ct.optional')}` : ''}`)))) : muted(w('ct.evNone'))),
    work || n.type === 'check' || c.checks.length ? row('checks', c.checks.length ? h('ul', { class: 'checks' }, c.checks.map((k) => h('li', { 'data-check': k.id }, k.text, h('span', { class: 'sub muted' }, [k.v ? `${k.id} v${k.v}` : k.id, k.critical ? w('ct.critical') : null, judged(k), n.type === 'check' && k.byCode ? ruleBy(n.raw?.check?.[Number(/\.c(\d+)$/.exec(k.id)?.[1]) - 1]) : null].filter(Boolean).join(' · ')),
      k.rule ? h('span', { class: 'sub muted' }, `${w('ct.rule')}: “${k.rule}”${known.has(ruleKey(k.rule)) ? '' : ` (${w('ct.ruleGone')})`}`) : null))) : muted(w('ct.checksNone'))) : null,
    work && c.capability ? row('onMissing', w(`ct.do.${c.onMissing}`)) : null,
    work ? row('onFail', c.onFail === 'retry' ? w(c.retries === 1 ? 'ct.do.retry1' : 'ct.do.retry', { n: c.retries }) : w(`ct.do.${c.onFail}`)) : null);
}

// the run that led here: what was expected and what came, beside the contract of today; the run itself never changes
export function fromRun(ctx, n) {
  const { d, p, route } = ctx;
  const r = route.wf?.from ? rowsOf(d, p.id).find((x) => x.id === route.wf.from) : null;
  if (!r) return null;
  const f = failureOf(r);
  const back = url.page(route.company, p.id, 'testing', `run/${r.id}`);
  return h('section', { class: 'ins-sec from', id: 'ins-from' }, h('h3', null, h('span', null, w('fl.from'), ' ', h('a', { href: back, id: 'ins-from-run' }, r.id)), verdictMark(r.verdict.result)),
    h('p', { class: 'small muted' }, `${r.case.id} ${r.case.name} · ${w('xt.rev', { rev: r.revision })}`),
    f && f.step === n.id ? failureBox(f, { id: 'ins-fail' }) : null,
    h('p', { class: 'small muted' }, w('fl.today')));
}

// ---------- edited ----------
export const contractDraft = (n, g, p) => { const c = contractOf(p, g, n); return { constraints: c.constraints, capability: c.capability ?? '', evidence: structuredClone(n.evidence ?? []), rows: structuredClone(c.checks), reads: [...(n.reads ?? [])], onMissing: c.onMissing, onFail: c.onFail }; };
export function contractEdit(ctx, m, n, f, redraw) {
  const { d, p } = ctx;
  const field = (id, label, control, help) => h('div', { class: 'field' }, h('label', { for: id }, label), control, help ? h('div', { class: 'help' }, help) : null);
  const pick = (id, label, opts, on, set, word) => h('select', { class: 'input sm', id, 'aria-label': label, onChange: (e) => set(e.target.value) }, opts.map((o) => h('option', { value: o, selected: o === on }, word(o))));
  const x = (id, text, onClick) => h('button', { type: 'button', class: 'icon-btn sm', id, 'aria-label': w('ct.remove', { what: text }), title: w('ct.remove', { what: text }), onClick }, icon('close', 's16'));
  const work = isWork({ ...n, executor: f.executor }), handsIn = work || n.type === 'output';
  const rules = coverageOf(d, p, m.g).map((r) => r.text);
  const out = [];
  if (work) {
    out.push(field('ed-constraints', w('ct.constraints'), h('textarea', { class: 'textarea', id: 'ed-constraints', rows: 2, value: f.constraints, onInput: (e) => { f.constraints = e.target.value; } }), w('ct.constraintsHelp')));
    out.push(field('ed-capability', w('ct.capability'), h('input', { class: 'input', id: 'ed-capability', value: f.capability, onInput: (e) => { f.capability = e.target.value; } }), w('ct.capabilityHelp')));
  }
  if (handsIn) out.push(h('div', { class: 'field' }, h('span', { class: 'lab' }, w('ct.evidence')),
    h('ul', { class: 'pe-list' }, f.evidence.map((e, i) => h('li', { class: 'ce' }, h('input', { class: 'input sm', id: `ce-n-${i}`, 'aria-label': w('ct.evName'), placeholder: w('ct.evName'), value: e.name, onInput: (v) => { e.name = v.target.value; } }),
      x(`ce-x-${i}`, e.name || w('ct.evidence'), () => { f.evidence.splice(i, 1); redraw(); }),
      h('span', { class: 'two' }, pick(`ce-t-${i}`, w('ct.evType'), d.live ? [...new Set(['output', e.type])] : EVIDENCE, e.type, (v) => { e.type = v; }, (o) => w(`ev.t.${o}`)), h('label', { class: 'check small' }, h('input', { type: 'checkbox', id: `ce-r-${i}`, checked: e.required !== false, onChange: (v) => { e.required = v.target.checked; } }), w('ct.required')))))),
    btn(w('ct.evAdd'), { kind: 'sm', icon: 'plus', id: 'ce-add', onClick: () => { f.evidence.push({ name: '', type: 'output', required: true }); redraw(); queueMicrotask(() => document.getElementById(`ce-n-${f.evidence.length - 1}`)?.focus()); } })));
  // what a check of a real project reads is a row of its own (contractLook says it); these kinds are of the sample of a video workflow
  if (n.type === 'check' && !d.live) out.push(h('fieldset', null, h('legend', { class: 'lab' }, w('ct.reads')), EVIDENCE.map((t) => h('label', { class: 'check small' }, h('input', { type: 'checkbox', id: `cr-${t}`, checked: f.reads.includes(t), onChange: (e) => { f.reads = e.target.checked ? [...f.reads, t] : f.reads.filter((k) => k !== t); } }), w(`ev.t.${t}`))), h('div', { class: 'help' }, w('ct.readsHelp'))));
  if (work || n.type === 'check' || n.type === 'human') out.push(h('div', { class: 'field' }, h('span', { class: 'lab' }, w('ct.checks')),
    h('ul', { class: 'pe-list' }, f.rows.map((c, i) => (c.exact ? h('li', { class: 'ce', 'data-exact': c.id }, h('p', { class: 'small', id: `cc-n-${i}` }, c.text), x(`cc-x-${i}`, c.text, () => { f.rows.splice(i, 1); redraw(); }), h('p', { class: 'help two' }, w('ct.byCode'))) : h('li', { class: 'ce' }, h('input', { class: 'input sm', id: `cc-n-${i}`, 'aria-label': w('ct.checkText'), placeholder: w('ct.checkText'), value: c.text, onInput: (v) => { c.text = v.target.value; } }),
      x(`cc-x-${i}`, c.text || w('ct.checks'), () => { f.rows.splice(i, 1); redraw(); }),
      h('span', { class: 'two' }, rules.length ? pick(`cc-r-${i}`, w('ct.rule'), ['', ...rules, ...(c.rule && !rules.some((r) => ruleKey(r) === ruleKey(c.rule)) ? [c.rule] : [])], rules.find((r) => ruleKey(r) === ruleKey(c.rule ?? '')) ?? c.rule ?? '', (v) => { c.rule = v || undefined; }, (o) => o || w('ct.noRule')) : h('span', null, ''),
        h('label', { class: 'check small' }, h('input', { type: 'checkbox', id: `cc-k-${i}`, checked: !!c.critical, onChange: (v) => { c.critical = v.target.checked; } }), w('ct.critical'))))))),
    btn(w('ct.checkAdd'), { kind: 'sm', icon: 'plus', id: 'cc-add', onClick: () => { f.rows.push({ text: '', critical: false }); redraw(); queueMicrotask(() => document.getElementById(`cc-n-${f.rows.length - 1}`)?.focus()); } })));
  if (work) out.push(h('div', { class: 'ed-row' }, field('ed-onmissing', w('ct.onMissing'), pick('ed-onmissing', w('ct.onMissing'), ON_MISSING, f.onMissing, (v) => { f.onMissing = v; }, (o) => w(`ct.do.${o}`))),
    field('ed-onfail', w('ct.onFail'), pick('ed-onfail', w('ct.onFail'), ON_FAIL, f.onFail, (v) => { f.onFail = v; }, (o) => w(o === 'retry' ? 'ct.do.retryN' : `ct.do.${o}`)))));
  return out;
}
