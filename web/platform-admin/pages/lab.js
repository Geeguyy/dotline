// Lab Connection, after atlas 8, 9 and 10: address, key, Test, Sync; what the Lab has against what is here; and the review of one version before it is imported. Nothing on this page changes what is in use.
import { h } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { confirmDialog } from '../ui/overlays.js';
import { howMany, modelEn, nameEn, say, w } from '../words.js';
import { api } from '../api.js';
import { context, evidence, failedCheck, isTestLab, labName, linkNow, linkState, linkTone, refusal, roleName, syncOf, url, verName } from '../model.js';
import { at, btn, card, chip, crumbs, empty, grid, head, kv, mono, note, result, stateChip, strip, time } from '../ui/parts.js';

const LINK = '/api/owner/lab-link', SCOPES = ['catalog:read', 'evidence:read', 'artifact:read'], may = (l) => l.map((s) => (w(`lab.mayN.${s}`) === `lab.mayN.${s}` ? s : w(`lab.mayN.${s}`))).join(', ');
export function lab(ctx) { return ctx.route.parts[0] === 'review' ? review(ctx, ctx.route.parts.slice(1)) : connection(ctx); }

const byWhom = (a) => (a ? `${w(a.scope === 'release' ? 'reg.apRelease' : 'reg.apTest')}, ${w('imp.who', { by: a.by, at: at(a.at) })}` : w('reg.apNone'));

/** does the Lab answer now, with the time it was asked: a fact of its own beside the last sync that went through */
export const labAnswers = (l, lab) => { const st = linkNow(l, lab), yes = ['connected', 'stale'].includes(st); return h('span', { id: 'lab-answers' }, h('strong', { class: linkTone(yes ? 'connected' : st) === 'bad' ? 'bad-t' : '' }, st === 'unchecked' ? w('lab.nowUnchecked') : yes ? w('reg.yes') : `${w('reg.no')}, ${w(`link.${st}`).toLowerCase()}`), st !== 'unchecked' && l.hasToken && lab?.checkedAt ? h('span', { class: 'muted' }, ', ', w('lab.askedAt', { at: at(lab.checkedAt) })) : null); };
/** beside the title: how the Lab answers now */
export const labChip = (l, lab) => { const st = linkNow(l, lab); return h('span', { id: 'lab-now' }, chip(st, w(`link.${st}`))); };
function connection(ctx) {
  const { d, ui } = ctx, { link, map } = d, l = link.link, st = linkState(l), sync = syncOf(l), set = map.set.version, editing = !l.hasToken || ui.labEdit;
  // the form is kept as it is while this page is drawn again, so nothing typed is lost; it is gone with the page
  if (!editing || (ui.labForm && !ui.labForm.box.isConnected)) ui.labForm = null;
  const F = editing ? (ui.labForm ??= form(ctx, l)) : null, tab = ui.labTab ?? 'summary';
  if (F) F.ctx = ctx; // the form stays while the page is read again: what it says goes with the newest reading
  const kinds = l.scopes?.length && l.state === 'connected' ? may(l.scopes) : null, lacks = st === 'connected' || st === 'stale' ? SCOPES.filter((s) => !l.scopes.includes(s)) : [], count = (x) => l.catalog.versions.filter((v) => v.status === x).length;
  const facts = tab === 'summary' ? [[w('lab.now'), labAnswers(l, ctx.lab)], [w('lab.ok'), l.okAt ? [time(l.okAt), sync === 'fresh' ? null : h('span', { class: 'wait-t' }, `, ${w(`lab.sy.${sync}`).toLowerCase()}`)] : w('link.never')], [w('lab.lab'), l.lab && l.state !== 'not_connected' ? labName(l.lab) : null], [w('lab.versions'), l.catalog.asOf ? w('lab.versionsN', { n: l.catalog.versions.length, a: count('approved') }) : null], [w('lab.tried'), l.triedAt ? time(l.triedAt) : w('link.never')]]
    : [[w('reg.contract'), st === 'contract_mismatch' ? w('lab.contractNo') : l.okAt ? w('lab.contractOk') : null], [w('lab.may'), kinds], [w('lab.commit'), l.lab?.commit ? mono(l.lab.commit) : null], [w('lab.instance'), l.lab?.instance ? mono(l.lab.instance) : null], [w('lab.listOf'), l.catalog.asOf ? time(l.catalog.asOf) : null], [w('lab.said'), l.reason ? say(l.reason) : w('runs.noErrors')]];
  return h('div', { class: 'page pa' }, head(w('menu.lab'), w('lab.lead'), l.hasToken ? [
    btn(w('lab.forget'), { id: 'forget', onClick: () => confirmDialog({ title: w('lab.forget'), body: w('lab.forgetAsk'), confirm: w('lab.forget'), danger: true, onConfirm: () => ctx.tryPress('POST', `${LINK}/forget`, {}, w('lab.forgot')) }) }),
    editing ? null : btn(w('lab.change'), { id: 'change', onClick: () => { ui.labEdit = true; ctx.redraw(); document.getElementById('l-key')?.focus(); } }),
    h('button', { type: 'button', class: `btn ${editing ? '' : 'primary'}`, id: 'sync', title: w('lab.syncTip'), onClick: (e) => wait(ctx, e.currentTarget, () => ctx.press('POST', `${LINK}/sync`, {}, (x) => (x.link.state === 'connected' ? w('lab.synced', { n: set }) : say(x.link.reason)))) }, icon('reset', 's16'), w('lab.sync'))] : null, labChip(l, ctx.lab)),
    strip(context(d, at, Date.now(), ctx.lab)), st !== 'connected' && l.reason ? note(linkTone(st), l.hasToken && l.triedAt ? `${w('lab.tryNo', { at: at(l.triedAt) })} ${say(l.reason)}` : say(l.reason)) : null, lacks.length ? note('wait', w('lab.missing', { x: may(lacks) })) : null, h('div', { class: 'live', id: 'l-wait', role: 'status' }, ui.labSaid?.at === d.at ? note(ui.labSaid.tone ?? 'bad', h('span', null, ui.labSaid.head ? h('strong', null, `${ui.labSaid.head}. `) : null, ui.labSaid.text)) : null),
    h('div', { class: 'three lab3' },
      card(w('lab.conn'), w('lab.connSub'), editing ? F.box : h('div', { class: 'pad0' }, kv([[w('lab.addr'), mono(l.base)], [w('lab.signIn'), w('lab.signInKey')], [w('lab.key'), [h('span', { class: 'mask', 'aria-hidden': 'true' }, '••••••••••••'), h('div', { class: 'small muted' }, w('lab.keySaved'))]]], 'tight')), { cls: 'conn' }),
      card(w('lab.last'), w('lab.lastSub'), [h('div', { class: 'tabs', role: 'tablist', 'aria-label': w('lab.last') }, ['summary', 'details'].map((t) => h('button', { type: 'button', role: 'tab', id: `lt-${t}`, class: `tab ${tab === t ? 'on' : ''}`, 'aria-selected': tab === t ? 'true' : 'false', onClick: () => { ui.labTab = t; ctx.redraw(); } }, w(`lab.t.${t}`)))), h('div', { class: 'pad0 padt' }, kv(facts.map(([a, b]) => [a, b ?? h('span', { class: 'muted' }, w('reg.notGiven'))]), 'tight'))], { cls: 'lastr' }),
      card(w('lab.does'), w('lab.doesSub'), h('ul', { class: 'rows' }, [['ok', 'dRead', 'dReadSub'], ['ok', 'dHere', 'dHereSub'], ['minus', 'dNever', 'dNeverSub']].map(([ic, a, b]) => h('li', null, h('span', { class: `st ${ic === 'ok' ? 'ok' : 'todo'}` }, icon(ic)), h('span', { class: 'grow' }, h('strong', null, w(`lab.${a}`)), h('span', { class: 'sub' }, w(`lab.${b}`, { n: set })))))))),
    catalogue(ctx, st),
    card(w('lab.refusals'), w('lab.refusalsNote'), l.refusals.length ? h('ul', { class: 'lines' }, l.refusals.map((x) => h('li', null, h('span', { class: 'when muted' }, time(x.at)), h('span', { class: 'grow' }, refusal(x))))) : h('p', { class: 'pad0 muted' }, w('lab.noRefusals')), { side: h('span', { class: 'big' }, String(l.refusals.length)) }),
    F?.foot);
}
/** a press that asks the Lab: the button says so while it waits, and no field is lost */
async function wait(ctx, button, f) {
  const label = document.getElementById('l-wait'); button.disabled = true; ctx.ui.labSaid = null; if (label) label.textContent = w('lab.testing');
  try { await f(); return true; } catch (e) { button.disabled = false; ctx.ui.labSaid = { at: ctx.d.at, text: e.message }; ctx.redraw(); return false; } // kept until the page is read again: another redraw must not wipe it
}
/** ask the Lab what it is and what the key may read; nothing is stored, and what was typed stays typed */
const tested = (ctx, button, body, passed) => wait(ctx, button, async () => {
  const said = body(), t = await api('POST', `${LINK}/test`, said), { d, ui } = ctx; passed(t.ok ? said : null);
  ui.labSaid = t.ok ? { at: d.at, tone: t.missing.length || t.sameLab === false ? 'wait' : 'good', head: w('lab.testPassed'), text: [w('lab.testLab', { name: labName(t.lab), c: t.contract, n: howMany(t.versions, 'version') }), w('lab.testMay', { x: may(t.scopes) }), t.missing.length ? w('lab.testMiss', { x: may(t.missing) }) : null, t.sameLab === false ? w('lab.testOther') : null, w('lab.testOk')].filter(Boolean).join(' ') }
    : { at: d.at, head: w(`link.${t.state}`), text: `${say(t.reason)} ${w(d.link.link.hasToken ? 'lab.stands' : 'lab.nothingYet')}` };
  button.disabled = false; ctx.redraw();
});
function form(ctx, l) {
  const { ui } = ctx, now = () => ui.labForm?.ctx ?? ctx; let good = null; // good: the very address and key that passed the test; anything typed after it is untested again
  const base = h('input', { class: 'input', id: 'l-base', type: 'text', inputmode: 'url', value: l.base ?? '', autocomplete: 'off', spellcheck: 'false', 'aria-describedby': 'l-base-h' });
  const key = h('input', { class: 'input', id: 'l-key', type: 'password', autocomplete: 'off', spellcheck: 'false', 'aria-describedby': 'l-key-h' }), help = h('span', { class: 'help', id: 'l-key-h' }, w('lab.keyHelp')), go = h('button', { type: 'submit', form: 'l-form', class: 'btn primary', id: 'l-save', disabled: true }, w('lab.saveTest')), said = h('span', { class: 'grow', role: 'status' });
  const field = h('div', { class: 'field' }, h('label', { for: 'l-key' }, w('lab.key')), key, help), first = base.value;
  const foot = h('div', { class: 'foot-bar', hidden: true }, said, h('button', { type: 'button', class: 'btn', id: 'l-no', onClick: () => { base.value = first; key.value = ''; ui.labEdit = false; ui.labForm = null; ctx.redraw(); (document.getElementById('change') ?? document.getElementById('l-base'))?.focus({ preventScroll: true }); } }, w('shell.cancel')), go);
  const typed = () => ({ base: base.value.trim(), token: key.value.trim() }), changed = () => base.value.trim() !== first || Boolean(key.value.trim()), fits = () => { const t = typed(); return Boolean(good) && good.base === t.base && good.token === t.token; };
  const test = btn(w('lab.test'), { kind: 'primary sm', id: 'l-test', title: w('lab.testTip'), hidden: true, onClick: () => ask() }), ask = () => { if (whole()) tested(now(), test, typed, (t) => { good = t; dirty(); if (fits()) queueMicrotask(() => go.focus({ preventScroll: true })); }).then(() => { test.disabled = false; }); };
  const dirty = () => { foot.hidden = !changed(); test.hidden = !changed(); go.disabled = !fits(); test.classList.toggle('primary', !fits()); said.textContent = w(fits() ? 'lab.testedOk' : 'lab.testFirst'); };
  base.addEventListener('input', dirty); key.addEventListener('input', () => { field.classList.remove('bad'); help.textContent = w('lab.keyHelp'); dirty(); });
  const whole = () => { const t = key.value.trim(); if (t.length >= 20 && !/\s/.test(t)) return true; field.classList.add('bad'); help.textContent = w('lab.keyBad'); key.focus(); return false; };
  const box = h('form', { class: 'stack pad0', id: 'l-form', onKeydown: (e) => { if (e.key === 'Enter' && e.target.tagName === 'INPUT') { e.preventDefault(); if (fits()) go.click(); else if (changed()) ask(); } }, onSubmit: (e) => {
    e.preventDefault(); if (!whole() || !fits()) return;
    // the Lab is asked before anything is stored: when it says no, the form stays as it was typed and the earlier connection works on
    wait(now(), go, () => ctx.press('PUT', LINK, typed(), (r, is) => {
      if (r.tried.state === 'connected') { key.value = ''; ui.labEdit = false; ui.labForm = null; return w('lab.synced', { n: is.map.set.version }); }
      good = null;
      ui.labSaid = { at: is.at, head: w(`link.${r.tried.state}`), text: `${say(r.tried.reason)} ${w(is.link.link.hasToken ? 'lab.stands' : 'lab.nothingYet')}` }; return null;
    }).then(() => { dirty(); ctx.redraw(); (ui.labForm ? key : document.getElementById('sync') ?? document.querySelector('main h1')).focus({ preventScroll: true }); }));
  } },
    h('div', { class: 'field' }, h('label', { for: 'l-base' }, w('lab.addr')), base, h('span', { class: 'help', id: 'l-base-h' }, w('lab.addrHelp'))), h('div', { class: 'field' }, h('span', { class: 'label' }, w('lab.signIn')), h('span', { class: 'ink2' }, w('lab.signInKey'))), field, l.hasToken ? note('wait', w('lab.replaces')) : null,
    h('div', { class: 'actions' }, test, l.hasToken ? btn(w('lab.keep1'), { kind: 'sm', id: 'l-back', onClick: () => { ui.labEdit = false; ui.labForm = null; ctx.redraw(); } }) : null));
  return { box, foot };
}

function catalogue(ctx, st) {
  const { d, ui } = ctx, { link, rows } = d, l = link.link, made = isTestLab(l.lab), now = (role) => rows.find((r) => r.role === role && r.state === 'inuse');
  const cat = l.catalog, kind = ui.labKind ?? 'all';
  const all = [...rows.filter((r) => r.lab).map((r) => ({ kind: 'agent', id: r.agent, version: r.version, name: r.name, sub: r.noRole ? w('lab.noRole', { role: r.role }) : r.name === roleName(r.role) ? null : roleName(r.role), here: [...new Set(rows.filter((x) => x.here && x.role === r.role && (x.agent === r.agent)).map((x) => verName(rows, x)))].join(', '), use: now(r.role), role: r.role, state: r.state, evidence: r.here ? evidence(r.lab.proof, made) : r.evidence, row: r })),
    ...link.teams.map((t) => ({ kind: 'team', id: t.id, version: t.version, name: nameEn(t.name), sub: w('lab.team'), here: '', use: null, state: t.here ? 'imported' : t.status === 'approved' ? 'available' : t.status === 'withdrawn' ? 'withdrawn' : 'unapproved', evidence: evidence(t.proof, made) }))];
  const group = (x) => (x.state === 'available' ? 'todo' : ['imported', 'inuse', 'shelf'].includes(x.state) ? 'have' : 'other'), list = all.filter((x) => kind === 'all' || group(x) === kind);
  const old = !cat.current && cat.versions.length;
  return card(w('lab.cat'), cat.asOf ? `${labName(l.lab)}, ${w('lab.catAt', { at: at(cat.asOf) })}` : w('lab.catSub'), [
    old ? h('div', { class: 'pad0' }, note('wait', w('lab.catOld', { at: at(cat.asOf) }))) : null,
    !all.length ? empty(st === 'connected' ? w('lab.emptyList') : w('lab.empty'), st === 'connected' ? null : w('lab.emptyDo'))
      : [grid(h('table', { class: 'table grid cards' }, h('thead', null, h('tr', null, ['role', 'inLab', 'here', 'use', 'status', 'ev', 'action'].map((k) => h('th', { scope: 'col' }, w(`lab.${k}`))))),
        h('tbody', null, list.map((x) => h('tr', null, h('td', { class: 'c-name' }, h('strong', null, x.name), x.sub ? h('span', { class: 'muted' }, ` · ${x.sub}`) : null), cell('lab.inLab', `v${x.version}`), cell('lab.here', x.here || '—'), cell('lab.use', x.use ? `${x.use.agent === x.id ? '' : `${x.use.name} `}${verName(rows, x.use)}` : x.role?.startsWith('slot:') ? w('map.self') : '—'), h('td', null, stateChip(x.state)), h('td', null, result(x.evidence)),
          h('td', { class: 'c-do' }, group(x) === 'have' && x.row ? btn(w('lab.open'), { kind: 'sm', href: url.agent(x.row, x.version) }) : btn(w(x.state === 'available' ? 'lab.review' : 'lab.look'), { kind: 'sm', href: url.review(x.kind, x.id, x.version, x.row?.sha), id: `rv-${x.id}-${x.version}` }))))))), h('p', { class: 'rows-n' }, w('ov.awShow', { a: list.length, b: all.length }))]],
    { side: all.length ? h('div', { class: 'seg', role: 'group', 'aria-label': w('lab.cat') }, ['all', 'todo', 'have', 'other'].map((k) => h('button', { type: 'button', id: `cat-${k}`, 'aria-pressed': kind === k ? 'true' : 'false', onClick: () => { ui.labKind = k; ctx.redraw(); } }, w(`lab.${k}`), h('span', { class: 'muted num' }, String(k === 'all' ? all.length : all.filter((x) => group(x) === k).length))))) : null });
}
const cell = (k, v) => h('td', { 'data-k': w(k) }, v);

// ---------- one version of the Lab, before it is imported ----------
/** what the Lab says of it now, asked once for each reading of the page */
function fromLab(ctx, kind, id, version, sha) {
  const { d, ui } = ctx, path = `${LINK}/version?kind=${kind}&id=${encodeURIComponent(id)}&version=${version}${sha ? `&package=${sha}` : ''}`, c = ui.lv; if (c?.path === path && c.at === d.at) return c;
  const mine = (ui.lv = { path, at: d.at, data: c?.path === path ? c.data : null, error: null });
  api('GET', path).then((x) => { mine.data = x; }, (e) => { mine.error = e.message; }).finally(() => { if (ui.lv === mine) ctx.redraw(); });
  return mine;
}
const yesNo = (x) => w(x ? 'reg.yes' : 'reg.no');
function packageCard(got, team) {
  const v = got.data; if (!v) return card(w('imp.now2'), w('imp.nowSub'), got.error ? h('div', { class: 'pad0' }, note('bad', got.error)) : h('p', { class: 'pad0 muted' }, w('imp.reading')));
  const p = v.permissions;
  return card(w('imp.now2'), w('imp.nowSub'), [h('div', { class: 'pad0' }, kv([
    team ? null : [w('reg.contract'), v.roleContract === null ? null : w(v.contractFits === false ? 'imp.fitsNo' : v.contractOlder ? 'imp.fitsOld' : 'imp.fits', { n: v.roleContract, m: v.contractHere })], [w('reg.harness'), v.harness ? [mono(v.harness.commit), ` ${w(v.sameHarness ? 'reg.hSame' : 'reg.hOther')}`] : null],
    ...(team ? [] : [[w('reg.model'), modelEn(v.model)], [w('reg.effort'), v.effort], [w('reg.limit'), v.seconds ? w('reg.seconds', { n: v.seconds }) : null], [w('reg.tools'), v.tools.length ? v.tools.join(', ') : w('reg.noTools')], ...(p ? [[w('reg.pNet'), yesNo(p.network)], [w('reg.pFiles'), p.files === 'none' ? w('reg.no') : p.files], [w('reg.pHand'), p.delegates.length ? p.delegates.join(', ') : w('reg.no')]] : [])]),
    [w('reg.sha'), v.packageSha ? mono(v.packageSha) : null]].filter(Boolean).map(([a, b]) => [a, b ?? h('span', { class: 'muted' }, w('reg.notGiven'))]))),
    v.seats ? grid(h('table', { class: 'table grid cards' }, h('thead', null, h('tr', null, [w('imp.seat'), w('reg.agent'), w('imp.hash')].map((x) => h('th', { scope: 'col' }, x)))), h('tbody', null, v.seats.map((s) => h('tr', null, h('td', { class: 'c-name' }, s.roleHere ? roleName(s.role) : w('lab.noRole', { role: s.role })), h('td', null, s.source === 'empty' ? h('span', { class: 'muted' }, s.role.startsWith('slot:') ? w('map.self') : w('imp.empty')) : `${!s.agent || s.agent === s.role ? roleName(s.role) : nameEn(s.agent)} v${s.version}`), h('td', null, s.packageSha ? mono(`${s.packageSha.slice(0, 12)}…`) : s.source === 'code' ? w('imp.withApp') : '—')))))) : null]);
}
export function resultsCard(got) {
  const v = got.data; if (!v) return null;
  return card(w('imp.results'), w('imp.resultsSub'), v.runs === null ? h('div', { class: 'pad0' }, note('wait', say(v.runsWhy))) : !v.runs.length ? h('p', { class: 'pad0 muted' }, w('imp.noRuns')) : v.runs.map((r) => [
    h('div', { class: 'pad0 padt', 'data-run': r.id }, h('p', null, result({ text: w('ev.of', { a: r.passed ?? '?', b: r.of ?? '?' }), kind: r.real ? 'real' : 'simulated' }), ' ', h('span', { class: 'small muted' }, w('imp.runBy', { model: modelEn(r.model) || w('reg.notGiven'), calls: w('imp.calls', { n: r.calls ?? '?' }), at: r.at ? at(r.at) : '' })), ' ', mono(r.id))),
    r.cases.length ? grid(h('table', { class: 'table grid wrap' }, h('thead', null, h('tr', null, [w('imp.case'), w('reg.evidence'), w('imp.caseWhy')].map((x) => h('th', { scope: 'col' }, x)))), h('tbody', null, r.cases.map((c) => h('tr', null, h('td', { class: 'c-name' }, c.id), h('td', null, h('span', { class: `sig ${c.passed ? 'good' : 'bad'}` }, h('i', { class: `dot ${c.passed ? 'good' : 'bad'}`, 'aria-hidden': 'true' }), w(c.passed ? 'imp.right' : 'imp.wrong'))), h('td', { class: 'ink2' }, c.why || '—')))))) : null]));
}
function review(ctx, [kind, id, v]) {
  const { d, ui, route } = ctx, l = d.link.link, version = Number(v), set = d.map.set.version, team = kind === 'team', x = l.catalog.versions.find((c) => c.kind === kind && c.id === id && c.version === version), key = `${kind}/${id}/${version}`, last = ui.imp?.key === key ? ui.imp : null;
  const up = [[w('menu.lab'), '#/lab']], back = crumbs(up, w('imp.title', { name: nameEn(id), v: version }));
  if (!x) return h('div', { class: 'page pa' }, back, head(`${nameEn(id)} v${version}`), h('div', { class: 'panel' }, empty(w('imp.notHere'), null, btn(w('imp.back'), { href: '#/lab' }))));
  if (route.q.pkg && !(x.package_sha256 ?? '').startsWith(route.q.pkg)) return h('div', { class: 'page pa' }, back, head(`${nameEn(id)} v${version}`), h('div', { class: 'panel' }, empty(w('imp.otherPkg'), null, btn(w('imp.back'), { href: '#/lab' }))));
  const got = fromLab(ctx, kind, id, version, x.package_sha256), seen = got.data, made = isTestLab(l.lab), role = x.role, name = team ? nameEn(x.name) : roleName(x.id, x.name), row = d.rows.find((r) => r.lab && r.agent === id && r.version === version), here = Boolean(row?.here), now = d.rows.find((r) => r.role === role && r.state === 'inuse'), approved = x.status === 'approved', hasRole = team || x.roleHere, refuses = !approved || !hasRole || row?.state === 'unfit' || seen?.contractFits === false;
  const failed = last?.said ? failedCheck(last.raw) : null, order = ['approved', 'role', 'hash', 'contract', 'perm'], done = last?.done || here;
  const mark = (c) => { const known = c === 'approved' ? approved : c === 'role' ? hasRole : null; if (done) return [true, w('imp.passed')]; if (known === false) return [false, c === 'approved' ? w(`imp.statusWord.${x.status}`) : role]; if (known) return [true, w('imp.passed')]; if (!failed) return c === 'contract' && seen && seen.contractFits !== null ? [seen.contractFits, w(seen.contractFits === false ? 'imp.fitsNo' : seen.contractOlder ? 'imp.fitsOld' : 'imp.fits', { n: seen.roleContract, m: seen.contractHere })] : [null, w('imp.atImport')]; const i = order.indexOf(c), f = order.indexOf(failed); return i === f ? [false, last.said] : i < f ? [true, w('imp.passed')] : [null, w('imp.notReached')]; };
  const line = (c, label) => { const [ok, said] = mark(c); return h('li', null, h('span', { class: `st ${ok === true ? 'ok' : ok === false ? 'block' : 'todo'}` }, icon(ok === true ? 'ok' : ok === false ? 'block' : 'todo')), h('span', { class: 'grow' }, h('strong', null, w(label)), ' ', h('span', { class: ok === false ? 'bad' : 'ink2' }, said))); };
  const press = async (e) => { const b = e.currentTarget; b.disabled = true; b.textContent = w('shell.working'); try { await ctx.press('POST', `${LINK}/import`, { kind, id, version, package_sha256: x.package_sha256 ?? undefined }); ui.imp = { key, done: true }; } catch (err) { ui.imp = { key, said: err.message, raw: err.said }; await ctx.refresh(); } ctx.redraw(); };
  const do2 = done ? btn(w(team ? 'imp.nextMap' : 'imp.next'), { kind: 'primary', id: 'imp-next', href: team ? '#/map' : url.agent({ role, agent: id, version, src: 'lab', sha: x.package_sha256 }, version) }) : h('button', { type: 'button', class: `btn ${refuses ? '' : 'primary'}`, id: 'imp', onClick: press }, refuses ? w('imp.try') : team ? w('imp.doTeam') : w('imp.do', { v: version }));
  return h('div', { class: 'page pa' }, back, head(w('imp.title', { name, v: version }), team ? w('imp.nothingTeam', { n: set }) : w('imp.nothing', { n: set }), do2, stateChip(done && !here ? 'imported' : row?.state ?? (approved ? 'available' : 'unapproved'))),
    last?.said ? note('bad', h('span', null, h('strong', null, w('imp.refused', { n: set })), ' ', last.said)) : last?.done ? note('good', team ? w('imp.doneTeam') : w('imp.done', { name, v: version })) : here ? note('good', w('imp.already')) : refuses ? note('wait', w('imp.willRefuse')) : null,
    h('div', { class: 'halves' },
      card(w('imp.checks'), w('imp.checksSub'), h('ul', { class: 'checks pad0' }, line('approved', 'imp.cApproved'), line('role', 'imp.cRole'), line('hash', 'imp.cHash'), line('contract', 'imp.cContract'), line('perm', 'imp.cPerm'), seen ? h('li', { id: 'imp-harness' }, h('span', { class: `st ${seen.sameHarness ? 'ok' : seen.sameHarness === false ? 'wait' : 'todo'}` }, icon(seen.sameHarness ? 'ok' : seen.sameHarness === false ? 'warn' : 'todo')), h('span', { class: 'grow' }, h('strong', null, w('imp.cHarness')), ' ', h('span', { class: 'ink2' }, w(seen.sameHarness ? 'imp.hSame' : seen.sameHarness === false ? 'imp.hOther' : 'imp.hNone', { c: seen.harness?.commit || '?' })))) : null)),
      card(`${name} v${version}`, w('imp.about'), h('div', { class: 'pad0' }, kv([[w('reg.role'), team ? w('lab.team') : hasRole ? roleName(role) : w('lab.noRole', { role })], team ? null : [w('imp.now'), now ? `${now.name} ${verName(d.rows, now)}` : role?.startsWith('slot:') ? w('map.self') : '—'], [w('reg.source'), labName(l.lab)], [w('reg.approval'), byWhom(x.approval)], [w('reg.evidence'), result(evidence(x.evidence, made))], [w('reg.change'), say(x.changed) || '—']]),
        h('details', { class: 'more' }, h('summary', null, w('reg.details')), kv([[w('reg.id'), mono(id)], [w('reg.sha'), mono(x.package_sha256)], [w('reg.labId'), mono(l.base)]]))))),
    h('div', { class: 'halves' }, packageCard(got, team), resultsCard(got)));
}
