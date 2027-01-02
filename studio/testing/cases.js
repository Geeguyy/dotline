// Cases: the set at its newest version, one case beside it, writing and changing one. Expected values are written by a person.
import { h } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { btn, field, sample } from '../ui/parts.js';
import { toast } from '../ui/overlays.js';
import { go } from '../router.js';
import { w } from '../words.js';
import { person } from '../model.js';
import { ago, dayTime } from '../ui/format.js';
import { fileSetsOf } from './pins.js';
import { media } from './fixtures.js';
import { rowsOf, roundsOf, runById, lastResult } from './results.js';
import { setOf, setLatest, setCase, spanText, parseSpans } from './sets.js';
import { removeBtn, backBtn } from '../brain/removeView.js';
import { testFilesOf, refsTo } from '../brain/remove.js';
import { typed, asSent, onUnsaved } from '../ui/typed.js';
import { size } from '../ui/format.js';
import { sendCaseFile } from '../live/api.js';
import { formOf, partOf, wordIn, wrongIn } from '../live/cases.js';
import { act, canEditTest, verdictMark, executionText, fold, sub, select, redraw, cutLine } from './parts.js';

const drafts = new Map(), own = {}, wrong = {}; // own: the forms of the live app, by project and case; wrong: what each still lacks
const keyOf = (project, id) => `${project}/${id ?? 'new'}`;
onUnsaved(['caseSave'], ({ project, payload }) => { own[keyOf(project, payload.id)] = payload.form; });
const timed = (d, p) => fileSetsOf(d, p).some((s) => media[s.id]);

export function casesTab(ctx, id, mode) {
  const { d, p, route } = ctx;
  const set = setOf(d, p), v = setLatest(set), cases = v?.cases ?? [];
  const proposals = (d.caseProposals ?? []).filter((x) => x.project === p.id);
  const edit = canEditTest(d, p), isNew = id === 'new';
  const out = v?.retired ?? [], gone = out.find((x) => x.id === id) ?? null;
  const c = isNew ? null : cases.find((x) => x.id === id) ?? gone;
  if (id && !isNew && !c) return null;
  const on = c ?? (isNew ? null : cases[0] ?? null);
  const row = (x) => { const last = lastResult(d, p, x.id); const href = sub(route, p, `cases/${x.id}`);
    return h('tr', { class: 'click', 'data-case': x.id, 'aria-current': on?.id === x.id ? 'true' : null, onClick: (e) => { if (!e.target.closest('a')) go(href); } },
      h('td', { class: 'c-name' }, h('a', { href, id: `cs-${x.id}` }, x.id), x.critical ? h('span', { class: 'crit' }, w('xt.critical')) : null, h('div', null, x.name)), h('td', null, x.input), h('td', null, x.expected), h('td', { class: 'c-tags' }, (x.tags ?? []).join(', ') || '—'),
      h('td', { class: 'nowrap' }, last ? [verdictMark(last.result), h('div', { class: 'small' }, last.state ? h('div', { class: 'muted' }, executionText(last.state, last.result)) : null, h('a', { title: last.version, href: sub(route, p, `run/${last.run ?? last.round}`) }, last.run ?? w('cs.round', { id: last.round })))] : h('span', { class: 'muted' }, w('cs.never')))); };
  return h('div', { class: 'tst-cases' },
    h('section', { class: 'tst-main', 'aria-labelledby': 'cs-h' }, h('div', { class: 'tst-h' }, h('div', { class: 'tst-ht' }, h('h2', { id: 'cs-h' }, w('cs.h', { n: cases.length })), h('span', { class: 'muted small', id: 'cs-v' }, v ? w('cs.set', { v: v.v }) : ''), h('span', { class: 'grow' }), edit ? h('a', { class: 'btn sm', id: 'cs-add', href: sub(route, p, 'cases/new') }, icon('plus', 's16'), w('cs.add')) : null)),
      h('div', { class: 'tst-scroll', 'data-scroll': 'cases' },
        cases.length ? h('table', { class: 'table', id: 'cs-table' }, h('thead', null, h('tr', null, ['case', 'input', 'expected', 'tags', 'last'].map((k) => h('th', null, w(`cs.col.${k}`))))), h('tbody', null, cases.map(row))) : h('div', { class: 'xt-none' }, h('h2', null, w('cs.none')), h('p', { class: 'ink2' }, w('cs.noneWhy'))),
        proposals.map((x) => h('div', { class: 'cs-prop', 'data-proposal': x.id }, h('div', null, h('p', null, icon('agent', 's16'), h('b', null, w('cs.proposed')), sample(w('truth.simulated'))), h('p', null, `${x.name}: ${x.input}`), x.expected ? h('p', { class: 'small' }, h('span', { class: 'muted' }, `${w('cs.wouldExpect')}: `), x.expected) : null, h('p', { class: 'small muted' }, `${x.why} ${w('cs.proposedNeeds')}`)), edit ? h('div', { class: 'actions' }, x.expected ? btn(w('cs.confirm'), { kind: 'sm', id: `cs-ok-${x.id}`, onClick: () => { const out = act('caseSave', { project: p.id, proposal: x.id, value: { name: x.name, input: x.input, expected: x.expected, critical: x.critical, tags: x.tags, files: x.files, stay: x.stay, cut: x.cut } }); if (out.id) { toast(w('cs.saved', { id: out.id, v: out.v })); go(sub(route, p, `cases/${out.id}`)); } } }) : null, h('a', { class: 'btn sm', id: `cs-take-${x.id}`, href: sub(route, p, `cases/new/${x.id}`) }, w('cs.take')), btn(w('cs.dismiss'), { kind: 'sm ghost', id: `cs-no-${x.id}`, onClick: () => act('caseDismiss', { project: p.id, id: x.id }) })) : null)),
        out.length ? fold(`${p.id}/retired`, w('cs.retired', { n: out.length }), h('ul', { class: 'plain hist', id: 'cs-retired' }, out.map((x) => h('li', null, h('a', { href: sub(route, p, `cases/${x.id}`) }, `${x.id} ${x.name}`)))), { cls: 'pad', start: !!gone }) : null,
        testFiles(ctx),
        v && !d.live ? fold(`${p.id}/sets`, w('cs.history', { n: set.versions.length }), h('ul', { class: 'plain hist', id: 'cs-history' }, [...set.versions].reverse().map((x) => h('li', null, h('b', null, `v${x.v}`), ` ${x.change === 'first' ? w('cs.first', { n: x.cases.length }) : x.change}`, h('span', { class: 'muted' }, ` · ${person(d, x.by).name} · ${dayTime(x.at)}`)))), { cls: 'pad' }) : null)),
    isNew || mode === 'edit' ? form(ctx, c, isNew ? mode : null, edit) : on ? look(ctx, on, v, edit, !!gone) : null);
}

// what the tests may be fed with: used ones are detached and can come back, unused ones are deleted; a run keeps its own copy
function testFiles(ctx) {
  const { d, p } = ctx, all = testFilesOf(d, p), off = p.testFilesOff ?? [];
  if (!all.length && !off.length) return null;
  const used = (s) => { const r = refsTo(d, p, { kind: 'testfile', id: s.id }); return [r.tests ? r.tests.map((x) => x.id).join(', ') : null, r.runs ? w(r.runs.length === 1 ? 'tf.run' : 'tf.runs', { n: r.runs.length }) : null].filter(Boolean).join(' · ') || w('sk.notUsed'); };
  return h('section', { class: 'tf', id: 'tf', 'aria-labelledby': 'tf-h' }, h('h3', { id: 'tf-h' }, w('tf.h')), h('table', { class: 'table', id: 'tf-table' }, h('thead', null, h('tr', null, ['name', 'files', 'used', 'do'].map((k) => h('th', { scope: 'col' }, w(`tf.c.${k}`))))),
    h('tbody', null, [...all, ...off].map((s) => h('tr', { 'data-testfile': s.id, class: off.includes(s) ? 'is-off' : '' }, h('td', null, s.name, off.includes(s) ? h('div', { class: 'small muted' }, w('tf.off')) : null), h('td', { class: 'small' }, s.files.map((f) => f.name).join(', ')), h('td', { class: 'small' }, used(s)), h('td', { class: 'nw' }, off.includes(s) ? (canEditTest(d, p) ? backBtn(ctx, { kind: 'testfile', id: s.id }, w('rm.attach'), `tf-back-${s.id}`) : null) : removeBtn(ctx, { kind: 'testfile', id: s.id }, { id: `tf-out-${s.id}`, kind: 'sm ghost' })))))));
}

const spanList = (l) => (l?.length ? h('ul', { class: 'plain' }, l.map((s) => h('li', null, spanText(s)))) : h('span', { class: 'muted' }, w('cs.noTimes')));
function look(ctx, c, v, edit, gone) {
  const { d, p, route } = ctx;
  const runs = rowsOf(d, p.id).filter((r) => r.case.id === c.id), rounds = roundsOf(d, p).reverse().map((r) => ({ r, c: r.cases.find((x) => x.case.id === c.id) })).filter((x) => x.c);
  const set = fileSetsOf(d, p).find((s) => s.id === c.files);
  return h('section', { class: 'tst-side', 'aria-labelledby': 'cs-t' }, h('div', { class: 'tst-h' }, h('h2', { id: 'cs-t', tabindex: '-1' }, `${c.id} ${c.name}`),
    gone ? h('p', { class: 'small muted', id: 'cs-gone' }, w('cs.gone')) : null,
    h('div', { class: 'actions' }, gone ? (edit ? backBtn(ctx, { kind: 'case', id: c.id }, w('rm.back'), 'cs-back') : null) : edit ? h('a', { class: 'btn sm primary', id: 'cs-run', href: sub(route, p, `new/${c.id}`) }, icon('flask', 's16'), w('cs.run')) : null, edit && !gone ? h('a', { class: 'btn sm', id: 'cs-edit', href: sub(route, p, `cases/${c.id}/edit`) }, icon('draft', 's16'), w('cs.edit')) : null)),
    h('div', { class: 'tst-scroll', 'data-scroll': `case/${c.id}` }, h('dl', { class: 'cs-kv' }, h('dt', null, w('rn.io.input')), h('dd', null, c.input), h('dt', null, w('xt.f.expected')), h('dd', { id: 'cs-expected' }, c.expected),
      timed(d, p) ? [h('dt', null, w('cs.stay')), h('dd', null, spanList(c.stay)), h('dt', null, w('cs.cut')), h('dd', null, spanList(c.cut))] : null, set?.name ? [h('dt', null, w('xt.f.files')), h('dd', null, set.name)] : null, h('dt', null, w('cs.f.critical')), h('dd', null, w(c.critical ? 'cs.critYes' : 'cs.critNo'))),
      h('h3', null, w('cs.results')), runs.length + rounds.length ? h('ul', { class: 'plain cs-runs' }, runs.map((r) => h('li', null, verdictMark(r.verdict.result), h('a', { href: sub(route, p, `run/${r.id}`) }, r.id), h('span', { class: 'muted small' }, executionText(r.state, r.verdict), ` · ${r.revision} · ${r.run.pin.setV != null ? w('cs.set', { v: r.run.pin.setV }) : w('rn.setNone')} · ${ago(r.at)}`))), rounds.map(({ r, c: x }) => h('li', null, verdictMark(x.result), h('a', { href: sub(route, p, `run/${r.id}`) }, w('rn.round', { n: r.n, v: r.version })), h('span', { class: 'muted small' }, ago(r.at))))) : h('p', { class: 'muted' }, w('cs.never')),
      gone ? null : h('section', { class: 'tst-sec br-away' }, removeBtn(ctx, { kind: 'case', id: c.id }, { id: 'cs-remove', after: () => go(sub(route, p, 'cases')) }))));
}

/** what the window for a file offers, by the sort the input takes (server/uploads.ts) */
const FILE_KINDS = { image: '.jpg,.jpeg,.png,.webp', table: '.csv', sound: '.wav,.mp3', video: '.mp4,.mov' }, sendingFile = {};
/** the form of a case as the server's cases are made: one box for each input of the workflow, and the words a right answer has or must not have */
function ownForm(ctx, c) {
  const { p, route } = ctx, key = keyOf(p.id, c?.id), fields = p.live.fields, files = p.live.files, f = typed(own, key, formOf(c?.own, fields, files)), err = wrong[key] ?? {}, back = sub(route, p, c ? `cases/${c.id}` : 'cases');
  const box = (id, label, value, on, { rows = 0, help, error, pick } = {}) => { const all = { id, 'aria-invalid': error ? 'true' : null }; const el = pick ? h('select', { ...all, class: 'select', onChange: (e) => on(e.target.value) }, [['', '—'], ...pick].map(([v, t]) => h('option', { value: v, selected: v === value }, t))) : h(rows ? 'textarea' : 'input', { ...all, class: rows ? 'textarea' : 'input', rows: rows || null, value, onInput: (e) => on(e.target.value) }); if (rows) el.value = value; return field({ id, label, help, error, control: el }); };
  const tick = (id, label, on, set) => h('label', { class: 'check' }, h('input', { type: 'checkbox', id, checked: on, onChange: (e) => { set(e.target.checked); redraw(); } }), label);
  // an input that takes a file: what the case keeps, and the way to choose it. The bytes go to the project at once, the case when it is saved
  const fileBox = (x) => { const id = `cf-file-${x.id}`, has = f.files[x.id], again = () => { redraw(); document.getElementById(id)?.focus(); }, pick = h('input', { type: 'file', hidden: true, accept: FILE_KINDS[x.accept] ?? null, onChange: async (e) => { const file = e.target.files[0]; if (!file) return; sendingFile[`${key}/${x.id}`] = true; wrong[key] = { ...wrong[key], [`file-${x.id}`]: null }; redraw();
    try { f.files[x.id] = await sendCaseFile(file, p.id, x.id); } catch (error) { wrong[key] = { ...wrong[key], [`file-${x.id}`]: error.message }; } delete sendingFile[`${key}/${x.id}`]; again(); } }), busy = sendingFile[`${key}/${x.id}`];
    return field({ id, label: x.name, help: w('cs.f.fileHelp'), error: err[`file-${x.id}`], control: h('div', { class: 'actions' }, h('span', { class: has ? '' : 'muted' }, busy ? w('cs.f.fileSending') : has ? `${has.name} · ${size(has.bytes)}` : w('cs.f.fileNone')), h('button', { type: 'button', class: 'btn sm', id, disabled: busy, onClick: () => pick.click() }, w(has ? 'cs.f.fileOther' : 'cs.f.fileChoose')), has && !busy ? h('button', { type: 'button', class: 'btn sm ghost', id: `${id}-x`, onClick: () => { delete f.files[x.id]; again(); } }, w('cs.f.fileAway')) : null, pick) }); };
  const save = () => {
    const bad = wrongIn(f, c?.own, files); wrong[key] = bad; const first = Object.keys(bad)[0];
    if (first) { redraw(); document.getElementById(first === 'input' ? `cf-in-${fields[0]?.id ?? ''}` : `cf-${first}`)?.focus(); return; }
    const out = act('caseSave', { project: p.id, id: c?.id, form: asSent(f) }); if (out.error) return;
    delete own[key]; delete wrong[key]; if (out.same) toast(w('cs.sameNow')); go(sub(route, p, `cases/${c?.id ?? out.id}`));
  };
  // a workflow with several outputs: each word is a row with the output it has to be in
  const outs = p.live.outputs.filter((o) => !String(o.from ?? '').startsWith('file:')), many = outs.length > 1, lines = (k) => f[k].split('\n');
  const wordRow = (id, label, read, write, away) => { const now = () => partOf(read(), outs), x = now(); return h('div', { class: 'cf-word' }, h('input', { class: 'input', id, 'aria-label': label, value: x.word, onInput: (e) => write(wordIn(now().at, e.target.value)) }),
    h('select', { class: 'select', id: `${id}-in`, 'aria-label': `${label}: ${w('cs.f.inOutput')}`, onChange: (e) => write(wordIn(e.target.value, now().word)) }, [['', w('cs.f.anyOutput')], ...outs.map((o) => [o.id, o.name || o.id])].map(([v, t]) => h('option', { value: v, selected: v === x.at }, t))),
    away ? h('button', { type: 'button', class: 'icon-btn', id: `${id}-x`, 'aria-label': `${w('cs.f.wordAway')} ${x.word}`.trim(), title: w('cs.f.wordAway'), onClick: away }, icon('close', 's16')) : null); };
  const wordRows = (k) => { const put = (next) => { f[k] = next.join('\n'); }; return field({ id: `cf-${k}-0`, label: w(`cs.f.${k}`), control: h('div', { id: `cf-${k}` }, lines(k).map((line, i, all) => wordRow(`cf-${k}-${i}`, w(`cs.f.${k}`), () => lines(k)[i], (x) => put(lines(k).map((y, j) => (j === i ? x : y))), all.length > 1 ? () => { put(lines(k).filter((_, j) => j !== i)); redraw(); } : null)),
    h('button', { type: 'button', class: 'btn sm', id: `cf-${k}-add`, onClick: () => { put([...lines(k), '']); redraw(); queueMicrotask(() => document.getElementById(`cf-${k}-${lines(k).length - 1}`)?.focus()); } }, w('cs.f.wordAdd'))) }); };
  const word = (k, more) => box(`cf-${k}`, w(`cs.f.${k}`), f[k], (x) => { f[k] = x; }, { error: err[k], ...more });
  return h('section', { class: 'tst-side', 'aria-labelledby': 'cs-t' }, h('div', { class: 'tst-h' }, h('h2', { id: 'cs-t', tabindex: '-1' }, c ? w('cs.editing', { id: c.id }) : w('cs.adding')), h('p', { class: 'small muted' }, w('cs.formWhy'))),
    h('form', { class: 'tst-scroll tst-form', 'data-scroll': 'caseform', id: 'cs-form', onSubmit: (e) => { e.preventDefault(); save(); } }, word('name'),
      Object.keys(f.given).map((id, i) => { const x = fields.find((y) => y.id === id); return box(`cf-in-${id}`, x?.name || w('cs.f.input'), f.given[id], (y) => { f.given[id] = y; }, { rows: 2, error: i ? null : err.input, ...(x?.kind === 'choice' ? { pick: x.options ?? [] } : {}) }); }),
      files.map(fileBox),
      f.empty || err.input || files.some((x) => err[`file-${x.id}`]) ? tick('cf-empty', w('cs.f.empty'), f.empty, (x) => { f.empty = x; }) : null,
      many ? [field({ id: 'cf-expect', label: w('cs.f.expect'), help: w('cs.f.expectIn'), error: err.expect, control: wordRow('cf-expect', w('cs.f.expect'), () => f.expect, (x) => { f.expect = x; }) }), wordRows('must'), wordRows('not')]
        : [word('expect', { rows: 2, help: w('cs.f.expectHelp') }), word('must', { rows: 2, help: w('cs.f.lineHelp') }), word('not', { rows: 2, help: w('cs.f.lineHelp') })],
      h('div', { class: 'field' }, h('label', { for: 'cf-tags' }, w('cs.f.tags')), h('input', { class: 'input', id: 'cf-tags' })),
      tick('cf-critical', w('cs.critHelp'), f.critical, (x) => { f.critical = x; }), c?.critical && !f.critical ? word('why', { help: w('cs.f.whyHelp') }) : null,
      h('div', { class: 'actions' }, h('button', { type: 'submit', class: 'btn primary', id: 'cs-save' }, w('cs.save')), h('a', { class: 'btn ghost', id: 'cs-cancel', href: back, onClick: () => { delete own[key]; delete wrong[key]; } }, w('shell.cancel')))));
}

function form(ctx, c, from, edit) {
  const { d, p, route } = ctx;
  if (!edit) return h('section', { class: 'tst-side' }, h('p', { class: 'pad' }, w('xt.no.role')));
  if (d.live) return ownForm(ctx, c);
  const prop = (d.caseProposals ?? []).find((x) => x.id === from && x.project === p.id), run = from ? runById(d, p.id, from) : null;
  const src = c ?? prop ?? (run ? { name: '', input: run.pin.case.input, files: run.pin.files.id, tags: run.pin.case.tags } : {});
  const key = `${p.id}/${c?.id ?? `new/${from ?? ''}`}`, sets = fileSetsOf(d, p).filter((s) => s.kind === 'test');
  const f = drafts.get(key) ?? { name: src.name ?? '', input: src.input ?? '', expected: src.expected ?? '', stay: (src.stay ?? []).map(spanText).join('\n'), cut: (src.cut ?? []).map(spanText).join('\n'), tags: (src.tags ?? []).join(', '), critical: !!src.critical, files: src.files ?? sets[0]?.id ?? '', err: {} };
  drafts.set(key, f);
  const withTimes = timed(d, p), back = sub(route, p, c ? `cases/${c.id}` : run ? `run/${run.id}` : 'cases');
  const text = (k, attrs = {}) => { const id = `cf-${k}`; const el = h(attrs.rows ? 'textarea' : 'input', { class: attrs.rows ? 'textarea' : 'input', id, rows: attrs.rows, value: f[k], 'aria-invalid': f.err[k] ? 'true' : null, onInput: (e) => { f[k] = e.target.value; } }); if (attrs.rows) el.value = f[k]; return field({ id, label: w(`cs.f.${k}`), help: attrs.help, error: f.err[k], control: el }); };
  const save = () => {
    const stay = parseSpans(f.stay), cut = parseSpans(f.cut);
    f.err = {};
    for (const k of ['name', 'input', 'expected']) if (!f[k].trim()) f.err[k] = w(`cs.need.${k}`);
    if (stay.bad.length) f.err.stay = w('cs.badTime', { line: stay.bad[0] });
    if (cut.bad.length) f.err.cut = w('cs.badTime', { line: cut.bad[0] });
    if (Object.keys(f.err).length) { redraw(); document.getElementById(`cf-${Object.keys(f.err)[0]}`)?.focus(); return; }
    const out = act('caseSave', { project: p.id, id: c?.id, proposal: prop?.id, value: { name: f.name, input: f.input, expected: f.expected, critical: f.critical, tags: f.tags.split(',').map((x) => x.trim()).filter(Boolean), files: f.files || undefined, ...(withTimes ? { stay: stay.spans, cut: cut.spans } : {}) } });
    if (out.error) return;
    drafts.delete(key);
    toast(out.same ? w('cs.sameNow') : w('cs.saved', { id: out.id, v: out.v }));
    go(sub(route, p, `cases/${c?.id ?? out.id}`));
  };
  const got = run ? (rowsOf(d, p.id).find((r) => r.id === run.id)?.view.out ?? null) : null;
  return h('section', { class: 'tst-side', 'aria-labelledby': 'cs-t' }, h('div', { class: 'tst-h' }, h('h2', { id: 'cs-t', tabindex: '-1' }, c ? w('cs.editing', { id: c.id }) : run ? w('cs.fromRun', { id: run.id }) : w('cs.adding')), h('p', { class: 'small muted' }, w('cs.formWhy'))),
    h('form', { class: 'tst-scroll tst-form', 'data-scroll': 'caseform', id: 'cs-form', onSubmit: (e) => { e.preventDefault(); save(); } },
      got ? h('div', { class: 'cs-got', id: 'cs-got' }, h('b', null, w('cs.runGave')), got.text != null ? h('p', { class: 'out' }, got.text) : got.cuts ? h('ul', { class: 'cuts' }, got.cuts.map((x) => h('li', null, cutLine(x)))) : h('p', { class: 'muted small' }, w('ck.w.noCuts'))) : null,
      text('name'), text('input', { rows: 2 }), text('expected', { rows: 2, help: w('cs.expectedHelp') }), withTimes ? [text('stay', { rows: 2, help: w('cs.timeHelp') }), text('cut', { rows: 2 })] : null, text('tags', { help: w('cs.tagsHelp') }),
      sets.length ? h('div', { class: 'field' }, h('label', { for: 'cf-files' }, w('xt.f.files')), select('cf-files', w('xt.f.files'), sets.map((s) => [s.id, s.name]), f.files, (x) => { f.files = x; })) : null,
      h('label', { class: 'check' }, h('input', { type: 'checkbox', id: 'cf-critical', checked: f.critical, onChange: (e) => { f.critical = e.target.checked; } }), w('cs.critHelp')),
      h('div', { class: 'actions' }, h('button', { type: 'submit', class: 'btn primary', id: 'cs-save' }, w('cs.save')), h('a', { class: 'btn ghost', id: 'cs-cancel', href: back, onClick: () => drafts.delete(key) }, w('shell.cancel')))));
}
/** the form alone, beside the list of cases of the live app (live/tests.js) */
export const caseForm = (ctx, id) => { const v = setLatest(setOf(ctx.d, ctx.p)); return form(ctx, id ? [...(v?.cases ?? []), ...(v?.retired ?? [])].find((x) => x.id === id) : null, null, canEditTest(ctx.d, ctx.p)); };
export { setCase };
