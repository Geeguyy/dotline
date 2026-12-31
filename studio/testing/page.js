// Testing & evaluation: the head and the tabs, the one clock, and the manual MCP test (setting one up, one session).
// Nothing connects: a session's state is read from the clock against a script (session.js); the Preview control starts it.
import { modeTag } from '../ui/modeTag.js';
import { h } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { btn, aiBtn, sample } from '../ui/parts.js';
import { confirmDialog, toast } from '../ui/overlays.js';
import { ui, setUi, data } from '../store.js';
import { url, go, restOf, testAt } from '../router.js';
import { w } from '../words.js';
import { person, graphOf } from '../model.js';
import { dayTime, size, dur } from '../ui/format.js';
import { openAgent } from '../context/open.js';
import { clients, mcpTools, SCENARIOS } from './fixtures.js';
import { canPin, casesOf, fileSetsOf, draftVerdict, drift, revisionOf, asksOf } from './pins.js';
import { viewOf, can, lastAttempt } from './session.js';
import { scenariosFor } from './script.js';
import { sessionOf } from './actions.js';
import { runsTab, reviewer } from './runs.js';
import { casesTab } from './cases.js';
import { compareTab } from './compare.js';
import { evaluatorsTab } from './evaluators.js';
import { knowledgeTab } from './knowledge.js';
import { runWords } from '../runs/words.js';
import { testPinBar } from '../context/chips.js';
import { act, backTo, canEditTest, evidenceRows, fold, keepScroll, stateMark, what, sub } from './parts.js';
import { follow, liveRuns, pickVersion } from '../live/tests.js';
import { liveCompare, liveEvaluation, stepPage } from '../live/evaluation.js';
import { liveSession } from '../live/clientTest.js';
import { modeOf } from '../mode.js';
import { preflightEl, contextProblems } from './preflight.js';
import { READINGS, makeManifest } from '../runs/manifest.js';
import { capabilitiesOf } from './capabilities.js';
import { runsOfSet } from './results.js';
import { verdictMark, runState } from './parts.js';
import { addressOf, tokenText, masked, configOf, envLine, instructionsOf } from './setup.js';

// what a person opened or chose on the page and that a redraw must keep (a session redraws with every message)
let shown = null; // the token shown by the eye: `${run}/${token}`
let logAll = null;
let scenario = {}, reading = {}; // what the preview's control has chosen, per run

const reviewerOf = (d, run) => { const r = reviewer(d, run); return r && { id: r.id, name: r.first }; };
const busy = (state) => ['waiting', 'connected', 'receiving'].includes(state);
async function copy(text) {
  try { await navigator.clipboard.writeText(text); toast(w('xt.copied')); } catch { toast(w('xt.copyFail')); }
}

const TABS = ['runs', 'cases', 'knowledge', 'compare', 'evaluators'];
export function renderTesting(ctx) {
  const [area = '', a, b, c] = restOf(ctx.route).split('/');
  if (ctx.d.live && area === 'of') { const v = ctx.p.live.versions?.list.find((x) => String(x.n) === a); queueMicrotask(() => go(testAt(ctx.route.company, ctx.p.id, v ?? (a ? { n: a, rev: 'none' } : null)), { replace: true })); } // an address of before
  if (ctx.d.live) { const no = follow(ctx); if (no) return shell(ctx, 'cases', h('div', { class: 'xt-none', id: 'te-gone' }, h('h2', { tabindex: '-1' }, `V${ctx.route.ver.n}`), h('p', { class: 'ink2', role: 'status' }, no)), true); }
  if (ctx.d.live && ctx.p.live.versions && ['evaluation', 'compare', 'step'].includes(area)) return shell(ctx, area, area === 'step' ? stepPage(ctx, a) : area === 'compare' ? liveCompare(ctx, a, b) : liveEvaluation(ctx, a), area === 'step');
  if (ctx.d.live && ['', 'of', 'run', 'new', 'cases'].includes(area)) { const body = area === 'run' && !a ? null : liveRuns(ctx, area === 'of' ? '' : area, area === 'of' ? undefined : a, area === 'cases' ? b : b === 'step' ? c : null); return body && shell(ctx, 'cases', body, !!a); }
  if (ctx.d.live && area === 'external') return shell(ctx, 'runs', liveSession(ctx, a && a !== 'new' ? a : null), true);
  clock();
  if (area === 'external') {
    if (!a || a === 'new') return newPage(ctx);
    const run = sessionOf(ctx.d, ctx.p.id, a);
    return run ? sessionPage(ctx, run) : null;
  }
  const inRuns = ['', 'run', 'new'].includes(area);
  const tab = inRuns ? 'runs' : TABS.includes(area) ? area : null;
  if (!tab || (area === 'run' && !a)) return null;
  const body = tab === 'runs' ? runsTab(ctx, area, a, area === 'new' ? b : b === 'step' ? c : null) : tab === 'cases' ? casesTab(ctx, a, b) : tab === 'knowledge' ? knowledgeTab(ctx, a, b) : tab === 'compare' ? compareTab(ctx, a, b, c) : evaluatorsTab(ctx, a, b);
  return body ? shell(ctx, tab, body, area === 'new' || !!a) : null;
}

// ---------- head and tabs, the same on the four pages ----------
function shell(ctx, tab, body, deep) {
  const { p, route } = ctx, live = ctx.d.live === true; // the live app has one page here: the other tabs are hidden, their addresses still open
  const was = document.querySelector('.tst') ? document.activeElement?.id : null, before = !!document.querySelector('.tst');
  keepScroll();
  const page = h('div', { class: `page tst xt-list ${deep ? 'deep' : ''}` },
    h('div', { class: 'head' }, live && deep ? backTo(sub(route, p, ''), w('tc.back')) : backTo(url.page(route.company, p.id), w('soon.back')), h('h1', { tabindex: '-1' }, w(live ? 'tc.title' : 'xt.list.title')), modeTag(p), h('span', { class: 'grow' }),
      h('div', { class: 'actions' }, aiBtn(w('ov.ask'), { id: 'ask-agent', 'aria-haspopup': 'dialog', title: w('ov.askTip'), onClick: (e) => openAgent(ctx, { intent: 'ask', anchor: e.currentTarget }) }), null, canEditTest(ctx.d, p) && !ctx.d.live ? h('a', { class: 'btn primary', id: 'rn-new-btn', href: sub(route, p, 'new') }, icon('flask', 's16'), w('ts.run')) : null)),
    testPinBar(ctx),
    h('div', { class: `tst-frame ${live && !p.live.versions ? 'tc-frame' : ''}` },
      live ? (p.live.versions ? h('div', { class: 'tst-tabs' }, h('nav', { class: 'tabs', 'aria-label': w('tc.title') }, ['cases', 'evaluation', 'compare'].map((t) => h('a', { class: 'tab', id: `ts-${t}`, href: sub(route, p, t === 'cases' ? '' : t), 'aria-selected': t === (tab === 'step' ? 'cases' : tab) ? 'true' : 'false', 'aria-current': t === tab ? 'page' : null }, w(`te.${t}`)))), h('span', { class: 'grow' }), pickVersion(ctx)) : null) : h('div', { class: 'tst-tabs' }, h('nav', { class: 'tabs', 'aria-label': w('xt.list.title') }, TABS.map((t) => h('a', { class: 'tab', id: `ts-${t}`, href: sub(route, p, t === 'runs' ? '' : t), 'aria-selected': t === tab ? 'true' : 'false', 'aria-current': t === tab ? 'page' : null }, w(`ts.${t}`)))),
        h('p', { class: 'small muted', id: 'ts-real' }, w('ts.real'))), body));
  // moving inside Testing keeps the focus on the row that was pressed; on a narrow window the opened thing comes into view
  page.restore = () => { if (!before) return false; const el = (was && document.getElementById(was)) || page.querySelector('h2[tabindex]') || page.querySelector('h1'); el.focus({ preventScroll: true }); return true; };
  return page;
}

// one clock for every session: it asks for a redraw when the next message is due, or a token ends
let timer = null;
function clock() {
  clearTimeout(timer);
  const now = Date.now();
  let next = Infinity;
  for (const run of data().testRuns ?? []) {
    const a = lastAttempt(run);
    if (a.end) continue;
    if (run.mode === 'simulated') { const t0 = Date.parse(a.play.at); for (const at of [...a.play.frames.map((f) => f.at), a.play.endsAt]) if (t0 + at > now) { next = Math.min(next, t0 + at); break; } continue; }
    if (a.play) for (const r of a.play.script) { const at = Date.parse(a.play.at) + r.at; if (at > now) { next = Math.min(next, at); break; } }
    const ends = Date.parse(a.token.expiresAt);
    if (ends > now) next = Math.min(next, ends, now + 60_000); // the minutes left are shown
  }
  if (next < Infinity) timer = setTimeout(() => window.dispatchEvent(new Event('studio:redraw')), Math.max(30, next - now));
}

// ---------- parts of the setup and session pages ----------
const part = (n, title, right, ...kids) => h('section', { class: 'panel xt-part', 'aria-labelledby': `xt-p${n}`, id: `xt-part${n}` },
  h('div', { class: 'panel-h' }, h('span', { class: 'xt-n', 'aria-hidden': 'true' }, String(n)), h('h2', { id: `xt-p${n}` }, title), h('span', { class: 'grow' }), right), h('div', { class: 'panel-b' }, kids));
const fact = (label, ...v) => h('div', null, h('dt', null, label), h('dd', null, v));
const setName = (s) => (s.kind === 'words' ? w('xt.files.words') : s.kind === 'project' ? w('xt.files.project') : s.name);
const lacksLine = (d, lacks) => {
  if (!lacks.length) return h('p', { class: 'xt-line' }, h('span', { class: 'st ok' }, icon('ok', 's16'), w('xt.lacks.none')));
  return h('ul', { class: 'xt-lacks' }, lacks.map((l) => h('li', null, h('span', { class: 'st wait' }, icon('warn', 's16')), h('span', null, l.text, ['tool', 'file'].includes(l.kind) ? h('span', { class: 'muted' }, ` ${w(`xt.lacks.${l.kind}`)}`) : null))));
};
const clientTabs = (current, onPick, locked) => h('div', { class: 'seg', role: 'group', 'aria-label': w('xt.s.client') }, Object.values(clients).map((c) => h('button', { type: 'button', id: `xt-c-${c.id}`, 'aria-pressed': c.id === current ? 'true' : 'false', disabled: locked && c.id !== current, onClick: () => onPick(c.id) }, c.name)));
const scope = () => h('dl', { class: 'xt-scope' }, h('dt', null, icon('check', 's16'), w('xt.may')), h('dd', null, w('xt.may.what')), h('dt', null, icon('close', 's16'), w('xt.mayNot')), h('dd', null, w('xt.mayNot.what')));

// ---------- setting one up ----------
function newPage(ctx) {
  const { d, p, route } = ctx;
  if (!modeOf(p).tests.includes('manual-mcp')) return h('div', { class: 'page xt' }, h('div', { class: 'head' }, backTo(url.page(route.company, p.id, 'testing'), w('xt.back')), h('h1', { tabindex: '-1' }, w('xt.title')), modeTag(p)),
    h('div', { class: 'xt-none', id: 'xt-app' }, h('h2', null, w('xt.app')), h('p', { class: 'ink2' }, w('xt.no.app')), h('a', { class: 'btn', href: sub(route, p, 'new') }, icon('flask', 's16'), w('ts.run'))));
  const g = graphOf(d, p);
  const cases = casesOf(d, p), sets = fileSetsOf(d, p);
  const kept = ui().xt?.[p.id] ?? {};
  const c = cases.find((x) => x.id === kept.caseId) ?? cases[0] ?? null;
  const set = sets.find((x) => x.id === kept.filesId) ?? sets.find((x) => x.id === c?.files) ?? sets[0] ?? null;
  const client = clients[kept.client] ? kept.client : 'claude-code';
  const keep = (patch) => setUi({ xt: { ...ui().xt, [p.id]: { ...kept, ...patch } } });
  const ok = canPin(d, p, { caseId: c?.id, filesId: set?.id });
  const v = g.nodes.length ? draftVerdict(d, p) : null;
  const asks = ok.ok ? asksOf(d, g, p) : [];
  const create = () => { const out = act('xtCreate', { project: p.id, caseId: c.id, filesId: set.id, client }); if (out.id) go(url.xt(route.company, p.id, out.id), { replace: true }); };
  const pick = (id, list, on, label, change) => h('select', { class: 'select', id, 'aria-label': label, onChange: (e) => change(e.target.value) }, list.map((x) => h('option', { value: x.id, selected: x.id === on?.id }, x.label)));
  return h('div', { class: 'page xt' },
    h('div', { class: 'head' }, backTo(url.page(route.company, p.id, 'testing'), w('xt.back')), h('h1', { tabindex: '-1' }, w('xt.title')), modeTag(p)),
    h('p', { class: 'lead' }, w('xt.lead')),
    h('div', { class: 'xt-cols' },
      h('div', { class: 'xt-left' },
        part(1, w('xt.p1'), v ? h('span', { class: `st ${v.designOk ? 'ok' : 'block'}` }, icon(v.designOk ? 'ok' : 'block', 's16'), w(v.designOk ? 'xt.designOk' : 'xt.designBad')) : null,
          ok.ok ? null : h('div', { class: 'xt-no', role: 'status', id: 'xt-no' }, h('b', null, w('xt.no.head')), ok.why.map((x) => h('div', null, h('p', null, w(x.key, x.vars)), x.items ? h('ul', null, x.items.map((i) => h('li', null, i))) : null, x.pins ? contextProblems(ctx, x.pins) : null)),
            v && !v.designOk || !g.nodes.length ? h('a', { class: 'btn sm', href: url.wf(route.company, p.id) }, icon('workflow', 's16'), w('xt.canvas')) : null),
          h('div', { class: 'xt-form' },
            h('div', { class: 'field' }, h('span', { class: 'label' }, w('xt.f.draft')), h('span', { class: 'xt-val', title: w('xt.rev.tip') }, w('xt.rev', { rev: g.nodes.length ? revisionOf(g) : '—' }))),
            cases.length ? h('div', { class: 'field' }, h('label', { for: 'xt-case' }, w('xt.f.case')), pick('xt-case', cases.map((x) => ({ id: x.id, label: `${x.id} · ${x.name}` })), c, w('xt.f.case'), (id) => keep({ caseId: id, filesId: undefined }))) : null,
            sets.length ? h('div', { class: 'field' }, h('label', { for: 'xt-files' }, w('xt.f.files')), pick('xt-files', sets.map((x) => ({ id: x.id, label: setName(x) })), set, w('xt.f.files'), (id) => keep({ filesId: id }))) : null),
          c ? h('dl', { class: 'xt-case' }, h('dt', null, w('xt.f.case')), h('dd', null, c.input, c.critical ? h('span', { class: 'chip bad' }, w('xt.critical')) : null), h('dt', null, w('xt.f.expected')), h('dd', null, c.expected),
            set?.files.length ? [h('dt', null, w('xt.f.files')), h('dd', null, set.files.map((f) => `${f.name} (${size(f.size)})`).join(', '), ' ', sample())] : null) : null,
          v?.designOk ? [h('h3', null, w('pre.h')), preflightEl({ files: (set?.files ?? []).map((f) => f.name), fileLacks: set ? [] : Object.entries(p.files ?? {}).filter(([, f]) => !f).map(([slot]) => g.nodes.find((n) => n.file === slot)?.name ?? slot), caps: capabilitiesOf(d, p, g).map((x) => ({ ...x, onMissing: g.nodes.find((n) => n.id === x.step)?.onMissing })), evidence: { asked: asks.length }, context: ok.ok ? sources(makeManifest(d, p, { run: null, revision: null, graph: g }, null).items ?? []) : null })] : null),
        part(2, w('xt.p2'), null, h('div', { class: 'xt-conn' }, clientTabs(client, (id) => keep({ client: id })), scope()))),
      h('aside', { class: 'panel xt-side', 'aria-labelledby': 'xt-s' },
        h('div', { class: 'panel-h' }, h('h2', { id: 'xt-s' }, w('xt.s.h'))),
        h('div', { class: 'panel-b' },
          h('p', { class: 'xt-state' }, h('span', { class: 'chip' }, icon('todo'), w('xt.s.new'))), h('p', { class: 'ink2' }, w('xt.s.newWhy')),
          btn(w('xt.create'), { kind: 'primary', id: 'xt-create', disabled: !ok.ok, 'aria-describedby': ok.ok ? null : 'xt-no', onClick: create }),
          asks.length ? [h('h3', null, w('xt.ev.asked'), h('span', { class: 'count' }, String(asks.length))), evidenceRows(d, asks.map((a) => ({ ...a, status: 'missing' })), true, { graph: g, key: `new/${p.id}` })] : null))));
}

// ---------- one session ----------
function sessionPage(ctx, run) {
  const { d, p, route } = ctx;
  const v = viewOf(run), may = can(run), m = { project: p.id, id: run.id };
  const edit = canEditTest(d, p);
  return h('div', { class: 'page xt', 'data-run': run.id, 'data-state': v.state },
    h('div', { class: 'head' }, backTo(url.page(route.company, p.id, 'testing'), w('xt.back')), h('h1', { tabindex: '-1' }, `${w('xt.title')} ${run.id}`), modeTag(p), h('span', { class: 'grow' }),
      edit && may.cancel ? btn(w('xt.do.cancel'), { kind: 'ghost', icon: 'stop', id: 'xt-cancel', onClick: () => confirmDialog({ title: w('xt.do.cancel'), body: w('xt.cancel.ask', { run: run.id }), confirm: w('xt.cancel.keep'), danger: true, onConfirm: () => act('xtCancel', m) }) }) : null),
    h('p', { class: 'lead' }, w('xt.lead')),
    edit ? previewControl(ctx, run, v, may, m) : null,
    run.set ? setPart(ctx, run, edit) : null,
    h('div', { class: 'xt-cols' },
      h('div', { class: 'xt-left' }, pinnedPart(ctx, run), connectPart(ctx, run, v, may, m, edit), testPart(ctx, run, v)),
      side(ctx, run, v, may, m, edit)));
}

// the other sessions of the same whole-set test, and the preview's shortcuts for them
function setPart(ctx, run, edit) {
  const { d, p, route } = ctx, rows = runsOfSet(d, p.id, run.set), m = { project: p.id, set: run.set };
  const toPlay = rows.filter((r) => can(r.run).play).length, toReview = rows.filter((r) => can(r.run).review && r.state === 'review').length;
  return h('section', { class: 'panel xt-set', id: 'xt-set', 'aria-labelledby': 'xt-set-h' }, h('div', { class: 'panel-h' }, h('h2', { id: 'xt-set-h' }, w('xt.set.h', { n: rows.length })), h('span', { class: 'grow' }),
    edit && (toPlay || toReview) ? h('span', { class: 'xt-pc in' }, h('span', { class: 'xt-pc-h' }, icon('eye', 's16'), h('b', null, w('xt.pc.h'))), toPlay ? btn(w('xt.set.play', { n: toPlay }), { kind: 'sm', id: 'xt-play-all', onClick: () => act('xtPlayAll', m) }) : null, toReview ? btn(w('xt.set.accept', { n: toReview }), { kind: 'sm', id: 'xt-accept-all', onClick: () => act('xtReviewAll', m) }) : null) : null),
    h('ul', { class: 'plain xt-set-l' }, rows.map((r) => h('li', { 'data-set-run': r.id }, h('a', { href: url.xt(route.company, p.id, r.id), 'aria-current': r.id === run.id ? 'page' : null }, r.id), h('span', null, `${r.case.id} ${r.case.name}`), r.verdict.result === 'open' ? runState(r) : verdictMark(r.verdict.result)))));
}

function previewControl(ctx, run, v, may, m) {
  const a = lastAttempt(run);
  const list = scenariosFor(run.pin, SCENARIOS);
  const pick = list.includes(scenario[run.id]) ? scenario[run.id] : 'all';
  const rv = reviewerOf(ctx.d, run);
  let body;
  if (may.play) body = [h('label', { for: 'xt-sc' }, w('xt.pc.label')), h('select', { class: 'select', id: 'xt-sc', onChange: (e) => { scenario[run.id] = e.target.value; } }, list.map((s) => h('option', { value: s, selected: s === pick }, w(`xt.sc.${s}`)))),
    run.pin.context?.items?.length ? [h('label', { for: 'xt-reading' }, w('xt.reading')), h('select', { class: 'select', id: 'xt-reading', onChange: (e) => { reading[run.id] = e.target.value; } }, READINGS.map((s) => h('option', { value: s, selected: s === reading[run.id] }, w(`xt.reading.${s}`))))] : null,
    btn(w('xt.pc.play'), { id: 'xt-play', onClick: () => act('xtPlay', { ...m, scenario: document.getElementById('xt-sc').value, reading: document.getElementById('xt-reading')?.value ?? 'reads' }) })];
  else if (may.review && rv) body = [h('span', null, w('xt.pc.review', { who: rv.name })), btn(w('xt.pc.accept'), { id: 'xt-accept', onClick: () => act('xtReview', { ...m, by: rv.id, decision: 'accepted' }) }), btn(w('xt.pc.changes'), { id: 'xt-changes', onClick: () => act('xtReview', { ...m, by: rv.id, decision: 'changes' }) })];
  else body = [h('span', null, [a.play ? w(v.playing ? 'xt.pc.playing' : 'xt.pc.played', { what: w(`xt.sc.${a.play.scenario}`) }) : '', v.playing ? '' : ` ${w(['complete', 'cancelled'].includes(v.state) ? 'xt.pc.closed' : 'xt.pc.over')}`.replace(/^ /, a.play ? '. ' : '')])];
  return h('section', { class: 'xt-pc', 'aria-label': w('xt.pc.h'), id: 'xt-pc' }, h('span', { class: 'xt-pc-h' }, icon('eye', 's16'), h('b', null, w('xt.pc.h')), h('span', { class: 'muted' }, w('xt.pc.why'))), h('span', { class: 'xt-pc-b' }, body));
}

// the same four lines for a test under way: read from its own pin and what this attempt brought, never from today's draft
const sources = (items) => [...new Set(items.map((x) => `${x.name} v${x.version}`))];
function sessionFlight(run) {
  const v = viewOf(run), { pin } = run, done = !busy(v.state);
  const caps = (pin.capabilities ?? []).map((c) => { const said = v.caps?.[c.step], mine = v.evidence.filter((e) => e.step === c.step && e.by === 'client');
    const got = mine.length > 0 && mine.every((e) => e.status === 'received' || e.required === false);
    return { ...c, state: got ? 'received' : said ? (said.ok ? 'available' : 'unavailable') : 'unchecked', onMissing: pin.graph.nodes.find((n) => n.id === c.step)?.onMissing }; });
  return { files: pin.files.files.map((f) => f.name), fileLacks: [], caps, context: pin.context ? sources(pin.context.items) : null, evidence: { asked: pin.asks.length, lacks: done ? (v.lacks.some((e) => e.by !== 'person') ? v.lacks : []).map((e) => e.text ?? e.stepName) : null } };
}

function pinnedPart(ctx, run) {
  const { d, p, route } = ctx;
  const { pin } = run;
  const dr = drift(d, pin);
  return part(1, w('xt.p1done'), h('span', { class: 'st ok' }, icon('ok', 's16'), w('xt.designOk')),
    dr.moved ? h('div', { class: 'xt-moved', id: 'xt-moved', role: 'status' }, icon('diff', 's16'), h('span', null, w(dr.count === 0 ? 'xt.moved0' : dr.count === 1 ? 'xt.movedOne' : 'xt.moved', { n: dr.count, rev: pin.revision })), h('a', { class: 'btn sm', id: 'xt-today', href: url.xt(route.company, p.id) }, w('xt.newOnToday'))) : null,
    h('dl', { class: 'xt-facts' },
      fact(w('xt.f.draft'), h('b', { title: w('xt.rev.tip') }, w('xt.rev', { rev: pin.revision })), h('span', { class: 'sub' }, dayTime(pin.at))),
      fact(w('xt.f.case'), h('b', null, pin.case.name), h('span', { class: 'sub' }, pin.case.id)),
      fact(w('xt.f.files'), h('b', null, setName(pin.files)), h('span', { class: 'sub' }, pin.files.files.map((f) => f.name).join(', ') || pin.case.input)),
      fact(w('xt.f.expected'), pin.case.expected)),
    pin.steps ? preflightEl(sessionFlight(run)) : pin.lacks.length ? fold(`${run.id}/lacks`, w('xt.lacks', { what: pin.lacks.map((l) => l.text).join(', ') }), lacksLine(d, pin.lacks), { id: 'xt-lacks' }) : lacksLine(d, []));
}

function connectPart(ctx, run, v, may, m, edit) {
  const c = clients[run.client], t = v.token, key = `${run.id}/${t.n}`;
  const on = shown === key;
  const setup = h('div', { class: 'xt-setup' },
    h('div', { class: 'xt-two' },
      h('div', { class: 'field' }, h('span', { class: 'label' }, w('xt.addr')), h('code', { class: 'xt-box', id: 'xt-addr' }, addressOf(run))),
      h('div', { class: 'field' }, h('span', { class: 'label' }, w('xt.token')), h('span', { class: 'xt-box' }, h('code', { id: 'xt-token' }, on ? tokenText(t) : masked()),
        h('button', { type: 'button', class: 'icon-btn', id: 'xt-eye', 'aria-pressed': on ? 'true' : 'false', 'aria-label': w(on ? 'xt.token.hide' : 'xt.token.show'), title: w(on ? 'xt.token.hide' : 'xt.token.show'), onClick: () => { shown = on ? null : key; window.dispatchEvent(new Event('studio:redraw')); } }, icon('eye', 's16'))))),
    h('div', { class: 'field' }, h('span', { class: 'label' }, w('xt.cfg.in', { file: c.file }), ' ', sample()), h('pre', { class: 'code', id: 'xt-config' }, configOf(run))),
    h('div', { class: 'actions' },
      btn(w('xt.cfg.copy'), { kind: v.state === 'waiting' ? 'primary' : '', icon: 'copy', id: 'xt-copy-config', onClick: () => copy(configOf(run)) }),
      btn(w('xt.cfg.env'), { icon: 'copy', id: 'xt-copy-env', onClick: () => copy(envLine(t)) }),
      edit && v.state === 'waiting' && may.renew ? btn(w('xt.do.renew'), { kind: 'ghost', icon: 'reset', id: 'xt-renew-wait', onClick: () => act('xtRenew', m) }) : null),
    scope());
  const conn = v.connection, live = ['connected', 'receiving'].includes(v.state);
  return part(2, w('xt.p2'), clientTabs(run.client, (id) => act('xtClient', { ...m, client: id }), !may.client || !edit),
    h('p', { class: 'xt-line', id: 'xt-conn' }, h('span', { class: `st ${live ? 'ok' : 'todo'}` }, icon(conn ? 'link' : 'todo', 's16'), conn ? w(!live ? 'xt.conn.was' : v.tools.length ? 'xt.conn.yes' : 'xt.conn.yes0', { client: conn.client, protocol: conn.protocol, n: v.tools.length }) : w('xt.conn.none')), conn ? sample(w('truth.simulated')) : null),
    v.state === 'waiting' ? setup : v.tokenLive ? fold(`${run.id}/setup`, w('xt.conn.setup'), setup, { id: 'xt-setup' }) : null);
}

function eventText(d, run, e) {
  const a = run.pin.asks.find((x) => x.id === e.ask);
  if (e.kind === 'opened') return w('xt.lg.opened', { n: e.attempt });
  if (e.kind === 'failed') return w(`xt.lg.failed.${e.code}`);
  if (e.kind === 'reviewed') return w(`xt.lg.reviewed.${e.decision}`, { who: person(d, e.by).name });
  return w(`xt.lg.${e.kind}`, { client: e.client, n: e.n, step: a?.stepName, what: a ? what(a) : '' });
}
const clockTime = (iso) => new Date(iso).toLocaleTimeString('en-GB');
function testPart(ctx, run, v) {
  const cmd = run.client === 'codex' ? 'codex mcp list' : '/mcp';
  const started = v.events.length > 1;
  const ev = [...v.events].reverse();
  const list = logAll === run.id ? ev : ev.slice(0, 5);
  return part(3, w('xt.p3'), v.tokenLive ? btn(w('xt.ins.copy'), { kind: 'sm', icon: 'copy', id: 'xt-copy-ins', onClick: () => copy(instructionsOf(run)) }) : null,
    v.state === 'waiting' ? h('ol', { class: 'xt-steps' }, [1, 2, 3].map((n) => h('li', null, w(`xt.steps.${n}`, { client: clients[run.client].name, cmd })))) : null,
    h('h3', null, w('xt.log'), started && lastAttempt(run).play ? sample(w('truth.simulated')) : null),
    started ? [h('ol', { class: 'xt-log', id: 'xt-log' }, list.map((e) => h('li', { class: ['failed', 'refused', 'expired'].includes(e.kind) ? 'bad' : '' }, h('time', { datetime: e.at }, clockTime(e.at)), h('span', null, eventText(ctx.d, run, e))))),
      ev.length > 5 ? h('button', { type: 'button', class: 'link-btn small', id: 'xt-log-all', onClick: () => { logAll = logAll === run.id ? null : run.id; window.dispatchEvent(new Event('studio:redraw')); } }, w(logAll === run.id ? 'xt.log.less' : 'xt.log.all', { n: ev.length })) : null]
      : h('p', { class: 'muted small' }, w('xt.log.none')),
    v.messages.length ? diagnostics(run, v) : null);
}

function diagnostics(run, v) {
  const key = `${run.id}/${v.attempt}/dg`;
  const json = (x) => h('pre', { class: 'code' }, JSON.stringify(x, null, 2));
  return fold(key, [w('xt.dg.h'), h('span', { class: 'muted' }, w('xt.dg.count', { n: v.messages.length }))], h('div', { class: 'xt-dg' },
    h('p', { class: 'small muted' }, w('xt.dg.lead')),
    h('div', { class: 'xt-msgs' }, v.messages.map((r, i) => fold(`${key}/${i}`, [h('time', null, clockTime(r.time)), h('span', { class: 'dir' }, w(r.dir === 'client' ? 'xt.dg.toServer' : 'xt.dg.toClient')), h('span', { class: 'mt' }, r.name ? `${r.method} · ${r.name}` : r.method), h('span', { class: `st ${r.ok ? 'ok' : 'block'}` }, icon(r.ok ? 'ok' : 'fail', 's16'), w(r.ok ? 'xt.dg.ok' : 'xt.dg.err')), h('span', { class: 'muted' }, r.response ? dur(r.ms) : '')],
      h('div', { class: 'xt-two' }, h('div', null, h('h4', null, w('xt.dg.req')), json(r.request)), h('div', null, h('h4', null, w('xt.dg.res')), r.response ? json(r.response) : h('p', { class: 'small muted' }, w('xt.dg.noRes')))), { start: !r.ok && i === v.messages.length - 1, cls: 'msg' }))),
    v.tools.length ? [h('h3', null, w('xt.dg.tools')), h('ul', { class: 'xt-tools' }, mcpTools.filter((t) => v.tools.includes(t.name)).map((t) => h('li', null, h('b', null, t.name), h('span', null, t.about), h('span', { class: 'muted small' }, `${w('xt.dg.in')} ${Object.keys(t.input).join(', ')} · ${w('xt.dg.out')} ${Object.keys(t.output).join(', ')}`))))] : null), { start: v.state === 'failed', id: 'xt-dg' });
}

function side(ctx, run, v, may, m, edit) {
  const { d, p, route } = ctx;
  const rv = reviewerOf(d, run);
  const said = v.state === 'failed' ? problem(run, v)
    : h('p', { class: 'ink2', id: 'xt-say' }, w(v.state === 'complete' ? (run.review ? (run.review.decision === 'changes' ? 'xt.say.completeChanges' : 'xt.say.complete') : 'xt.say.completeNoReview') : v.state === 'incomplete' && v.lacks.length === 1 ? 'xt.say.incomplete1' : `xt.say.${v.state}`, { client: clients[run.client].name, who: rv?.name, n: v.lacks.length, steps: [...new Set(v.lacks.map((e) => e.stepName))].join(', ') }));
  const left = Math.max(0, Math.ceil((Date.parse(v.token.expiresAt) - Date.now()) / 60_000));
  const before = v.attempts.slice(0, -1);
  const openRun = btn(w('xt.open'), { icon: 'flask', id: 'xt-open', kind: ['complete', 'review'].includes(v.state) ? 'primary' : '', href: url.page(route.company, p.id, 'testing', `run/${run.id}`) });
  const again = v.state !== 'waiting' && edit;
  return h('aside', { class: 'panel xt-side', 'aria-labelledby': 'xt-s' },
    h('div', { class: 'panel-h' }, h('h2', { id: 'xt-s' }, w('xt.s.h')), h('span', { class: 'grow' }), lastAttempt(run).play ? sample(w('truth.simulated')) : null),
    h('div', { class: 'panel-b' },
      h('div', { class: 'xt-state', role: 'status' }, stateMark(v.state, 'big')), said,
      h('div', { class: 'actions' },
        again && may.retry ? btn(w('xt.do.retry'), { kind: 'primary', icon: 'reset', id: 'xt-retry', onClick: () => { delete scenario[run.id]; act('xtRetry', m); } }) : null,
        again && may.renew ? btn(w('xt.do.renew'), { kind: may.retry ? '' : 'primary', id: 'xt-renew', onClick: () => act('xtRenew', m) }) : null,
        v.state === 'cancelled' && edit ? btn(w('xt.list.new'), { kind: 'primary', id: 'xt-again', href: url.xt(route.company, p.id) }) : null,
        openRun,
        edit && may.revoke ? btn(w('xt.do.revoke'), { kind: 'danger', icon: 'lock', id: 'xt-revoke', onClick: () => confirmDialog({ title: w('xt.revoke.h', { run: run.id }), body: w('xt.revoke.ask'), confirm: w('xt.do.revoke'), danger: true, onConfirm: () => act('xtRevoke', m) }) }) : null,
        edit ? null : h('p', { class: 'small muted', id: 'xt-no-role' }, icon('lock', 's16'), w('rm.no.role'))),
      h('dl', { class: 'xt-kv' },
        h('dt', null, w('xt.s.run')), h('dd', { id: 'xt-runid' }, run.id), h('dt', null, w('xt.f.draft')), h('dd', null, run.pin.revision), h('dt', null, w('xt.s.client')), h('dd', null, clients[run.client].name),
        h('dt', null, w('xt.s.attempt')), h('dd', { id: 'xt-attempt' }, String(v.attempt)), h('dt', null, w('xt.s.expiry')), h('dd', { id: 'xt-expiry', class: 'wide' }, v.tokenLive ? w('xt.s.expiryVal', { when: dayTime(v.token.expiresAt), n: left }) : w('xt.s.ended'))),
      h('h3', null, w('xt.ev.h'), h('span', { class: 'count', id: 'xt-count' }, w('xt.ev.count', { n: v.received, total: v.evidence.length }))),
      evidenceRows(d, v.evidence, busy(v.state), { graph: run.pin.graph, key: `${run.id}/session`, short: true }),
      before.length ? h('p', { class: 'small muted', id: 'xt-before' }, w('xt.ev.newest', { what: before.map((a) => w('xt.ev.attempt', { n: a.n, state: w(`run.execution.${runWords(a.finished && !['revoked', 'cancelled'].includes(a.state) ? 'incomplete' : a.state).execution}`).toLowerCase() })).join(', ') })) : null));
}
function problem(run, v) {
  const c = v.fail.code;
  const missing = mcpTools.map((t) => t.name).filter((n) => !v.tools.includes(n));
  const vars = { n: c === 'tools' ? v.tools.length : v.received, total: c === 'tools' ? mcpTools.length : v.evidence.length, missing: missing.join(', '), sent: v.fail.sent, rev: run.pin.revision };
  return h('div', { class: 'xt-problem', id: 'xt-say' }, h('b', null, w(`xt.e.${c}.what`)), h('dl', null, h('dt', null, w('xt.e.why')), h('dd', null, w(`xt.e.${c}.why`, vars)), h('dt', null, w('xt.e.do')), h('dd', null, w(`xt.e.${c}.do`))));
}
