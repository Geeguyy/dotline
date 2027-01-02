// Testing in the live app: the cases with what became of each, one case with its run, and one run case by case and step by step. The server runs it (server/studio/tests.ts); this page only asks where it stands, so a reload finds it again.
import { h } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { btn } from '../ui/parts.js';
import { toast } from '../ui/overlays.js';
import { url, go, restOf, testAt } from '../router.js';
import { w } from '../words.js';
import { ago, dayTime, dur } from '../ui/format.js';
import { graphOf } from '../model.js';
import { open, redraw, sub, canEditTest } from '../testing/parts.js';
import { factWords, failLine, givenWords, say, sentWords, testWords, whyWords } from './english.js';
import { api } from './api.js';
import { versionHeld, versionPicker } from './versions.js';
import { askFor, ranAs, refusedTest, yourAi } from './evaluation.js';
import { mdOf } from '../brain/item.js';
import { actualOf, countsOf, endOf, expectedOf, headOf, resultOf } from './caseWords.js';
import { setOf, setLatest } from '../testing/sets.js';
import { caseForm } from '../testing/cases.js';
import { removeBtn, backBtn } from '../brain/removeView.js';
import { byOwnAi, standOf } from '../workflow/stand.js';
import { issueEl } from '../workflow/fixBtn.js';
import { ranBy } from './checkedBy.js';

const at = (p, more = '') => `/api/studio/projects/${encodeURIComponent(p)}/tests${more}`, some = (n, one, many = `${one}s`) => `${n.toLocaleString('en')} ${n === 1 ? one : many}`;
const lists = {}, rounds = {}, words = {}; // what was read last, by project and by round, and the words of a send-back that are not sent yet
const chosen = {}; // project → the saved version the address names (router.js testAt); none: the draft
/** the page goes by its address alone. → why the version it names cannot be shown, or null */
export function follow({ p, route }) {
  const to = route.ver?.n ?? null, row = to ? p.live.versions?.list.find((x) => x.n === to) : null; if ((chosen[p.id] ?? null) !== to) { chosen[p.id] = to; delete lists[p.id]; }
  if (!to) return null; if (!row) return w('vr.gone'); return row.revision.startsWith(route.ver.rev) ? versionHeld(p, to)?.refused ?? null : w('te.other');
}
/** another version is another address: the case that is open stays open, a run belongs to the version it ran */
export const pickVersion = ({ p, route }) => {
  const r = route.ver?.n, [area, a] = restOf(route).split('/');
  return versionPicker({ p, id: 'tc-version', on: r ?? 'draft', label: h('span', null, w('te.of', { v: r ? `V${r} · ${route.ver.rev.slice(0, 8)}` : w('te.rev', { x: String(p.live.print).slice(0, 8) }) })), onPick: (x) => go(testAt(route.company, p.id, p.live.versions.list.find((v) => String(v.n) === x) ?? null, area === 'cases' && a && a !== 'new' ? `cases/${a}` : ['evaluation', 'compare'].includes(area) ? area : area === 'step' && a ? `step/${a}` : '')) });
};
/** the rounds that say something of what is chosen: of a saved version only its own, and those never grow old */
const runsFor = (p, runs) => (chosen[p] ? (runs ?? []).filter((r) => r.version === chosen[p]).map((r) => ({ ...r, old: false })) : runs);
let timer = null, reading = null, pressing = false;
const LIVE = ['running'], OVER = ['done', 'stopped'];
/** reads what this page shows, and again soon while something moves. One reading at a time */
async function read(p, id) {
  const of = chosen[p] ?? null, key = `${p}/${id ?? ''}/${of}`; if (reading === key) return; reading = key; clearTimeout(timer); // an answer about a version that is no longer looked at is let go
  try {
    const was = lists[p]?.runs.find((r) => r.id === id)?.state, [list, one] = await Promise.all([api('GET', at(p, chosen[p] ? `?version=${chosen[p]}` : ''), undefined, p), id ? api('GET', at(p, `/${id}`), undefined, p) : null]);
    if (one) rounds[id] = one; if ((chosen[p] ?? null) !== of) return; lists[p] = { ...list, read: Date.now() };
    if (was && was !== one?.state) window.dispatchEvent(new Event('studio:load')); // Overview and Runs count it too
  } catch (e) { if ((chosen[p] ?? null) !== of) return; lists[p] = { ...(lists[p] ?? { plan: null, runs: [] }), read: Date.now(), error: e.message }; if (id && e.status === 404) rounds[id] = null; } finally { if (reading === key) reading = null; }
  redraw();
}
function watch(p, id) {
  const list = lists[p], one = id ? rounds[id] : undefined, moves = list?.runs.some((r) => LIVE.includes(r.state)), old = !list || (id && one === undefined);
  clearTimeout(timer); if (old) { read(p, id); return; }
  if (moves && !document.hidden) timer = setTimeout(() => { if (location.hash.includes('/testing')) read(p, id); }, 900); else if (Date.now() - list.read > 4000) read(p, id);
}
async function press(p, id, body, then) {
  if (pressing) return; pressing = true; redraw();
  try { const r = await api('POST', at(p, id ? `/${id}` : ''), body ?? {}, p); then?.(r); } catch (e) { refusedTest(e); } finally { pressing = false; }
  await read(p, id); window.dispatchEvent(new Event('studio:load'));
}

const mark = (tone, ic, text, more = {}) => h('span', { class: `chip ${tone}`, ...more }, icon(ic), text);
const V = { pass: ['good', 'ok', 'Passed'], fail: ['bad', 'fail', 'Failed'], simulated: ['', 'todo', 'Simulated: no pass'] }, S = { running: ['accent', 'pulse', 'Running'], waiting: ['wait', 'person', 'Waits for you'], held: ['wait', 'warn', 'Stands still'], stopped: ['', 'stop', 'Stopped'] };
const standing = (r) => { const [tone, ic, text] = r.verdict ? V[r.verdict] : S[r.state]; return mark(tone, ic, text, { 'data-state': r.state, 'data-verdict': r.verdict ?? 'none' }); };
const WHO = { claude: 'Claude', codex: 'Codex' }, askedOf = (r) => r.asked.map((x) => [WHO[x.provider] ?? x.provider, x.model, x.effort].filter(Boolean).join(' · ')).join(', ');

/** Testing. area: '' or new (the cases) · cases (one of them, or its form) · run (one run) */
export function liveRuns(ctx, area, id, step) {
  const { d, p } = ctx, list = lists[p.id], wide = (...kids) => h('div', { class: 'tst-one tst-wide' }, kids);
  if (area === 'run') {
    const r = rounds[id]; watch(p.id, id); const own = r?.saved ? p.live.versions?.list.find((v) => v.n === r.saved) : null, at0 = ctx.route.ver?.n ?? null;
    if (r && (own ? at0 !== own.n : at0 && at0 !== r.version)) queueMicrotask(() => go(testAt(ctx.route.company, p.id, own, `run/${id}${step ? `/step/${step}` : ''}`), { replace: true })); // a run is shown beside what it ran, whatever the address said
    return h('div', { class: 'tst-runs tc-run' }, !list || r === undefined ? wide(h('p', { class: 'pad muted', role: 'status' }, 'Reading the run…')) : r === null ? wide(h('div', { class: 'xt-none' }, h('h2', { tabindex: '-1' }, 'This run is not here'), h('p', { class: 'ink2' }, 'It is of another project, or the project has no such run.'))) : [caseCol(ctx, r, step), sideCol(ctx, r)]);
  }
  const of = chosen[p.id], kept = of ? versionHeld(p, of) : null; if (of && !kept?.draft) return wide(h('p', { class: 'pad muted', role: 'status' }, w('vr.reading')));
  const held = of ? kept.draft.cases ?? [] : null, v = setLatest(setOf(d, p)), cases = held ? held.filter((x) => !x.off) : (v?.cases ?? []).map((x) => x.own), off = held ? [] : (v?.retired ?? []).map((x) => x.own), one = area === 'cases' && !(held && id === 'new') ? id : null, isNew = one === 'new';
  const c = isNew ? null : one ? [...cases, ...off].find((x) => x.id === one) ?? null : cases[0] ?? null;
  if (one && !isNew && !c && !held) return null;
  const now = c && list ? actualOf(runsFor(p.id, list.runs), c.id) : null; watch(p.id, now?.run ?? null);
  return h('div', { class: 'tst-cases tc' }, listCol(ctx, list, cases, off, c?.id), !held && (isNew || step === 'edit') ? caseForm(ctx, c?.id ?? null) : c ? oneCase(ctx, list, c, now) : one ? h('section', { class: 'tst-side', id: 'te-notin' }, h('div', { class: 'xt-none' }, h('p', { class: 'ink2', role: 'status' }, w('te.notIn', { id: one, v: `V${of}` })))) : null);
}
const ST = { none: ['', 'todo'], queued: ['', 'clock'], running: ['accent', 'pulse'], waiting: ['wait', 'person'], pass: ['good', 'ok'], sham: ['', 'todo'], fail: ['bad', 'fail'], blocked: ['wait', 'block'], stopped: ['', 'stop'] };
/** what became of a case. The result of an older draft is never said in colour */
const actualMark = (x) => mark(x.old ? '' : ST[x.state][0], ST[x.state][1], w(`tc.s.${x.state}`), { 'data-actual': x.state, ...(x.old ? { 'data-old': '1' } : {}) });
const run = (ctx, only) => press(ctx.p.id, null, { ...(only ? { only: [only] } : {}), ...askFor(ctx.p, ctx.route) }, (r) => { if (!only) go(sub(ctx.route, ctx.p, `run/${r.id}`)); });
const goingOf = (list) => list?.runs.find((r) => !OVER.includes(r.state));

// ---------- the cases ----------
function listCol(ctx, list, cases, off, on) {
  const { d, p, route } = ctx, may = canEditTest(d, p), plan = list?.plan, stop = blockOf(ctx, list);
  const left = plan?.left, enough = !left || Object.values(left).some((n) => n === null || n >= plan.most), limits = left ? Object.entries(left).filter(([, n]) => n !== null).map(([k, n]) => `${WHO[k] ?? k} ${n.toLocaleString('en')}`).join(', ') : '';
  return h('section', { class: 'tst-main', 'aria-labelledby': 'tc-h' }, h('div', { class: 'tst-h' }, h('div', { class: 'tst-ht' }, h('h2', { id: 'tc-h' }, w('tc.h'), ' ', h('span', { class: 'muted' }, String(cases.length))), h('span', { class: 'grow' }),
    yourAi(ctx), may && !chosen[p.id] ? h('a', { class: 'btn sm', id: 'cs-add', href: sub(route, p, 'cases/new') }, icon('plus', 's16'), w('cs.add')) : null,
    may && cases.length ? btn(w('tc.runAll'), { kind: 'sm primary', icon: 'flask', id: 'rn-go', disabled: pressing || !plan?.ok || Boolean(goingOf(list)), 'aria-describedby': stop ? 'rn-no' : 'rn-plan', onClick: () => run(ctx) }) : null),
  h('p', { class: 'small muted', id: 'rn-plan' }, [chosen[p.id] ? w('nx.leadV', { v: `V${chosen[p.id]}` }) : w('tc.lead'), plan?.ok ? (plan.most ? w('tc.most', { n: plan.most.toLocaleString('en') }) : asksAny(plan) ? w('tc.mostUnknown') : w('tc.mostNone')) : null, plan?.ok && limits ? w('tc.left', { left: limits }) : null, plan?.ok && !enough ? w('tc.enough') : null, chosen[p.id] ? w('te.held', { v: `V${chosen[p.id]}` }) : null].filter(Boolean).join(' '))),
  h('div', { class: 'tst-scroll', 'data-scroll': `cases/${p.id}` }, list?.error ? h('p', { class: 'pad err', role: 'alert' }, list.error) : null, stop,
    cases.length ? h('ul', { class: 'tc-list', id: 'tc-list' }, h('li', { class: 'tc-row tc-head', 'aria-hidden': 'true' }, ['case', 'expected', 'actual'].map((k) => h('span', null, w(`tc.${k}`)))), cases.map((c) => caseRow(ctx, list, c, c.id === on))) : h('div', { class: 'xt-none' }, h('h3', null, w('cs.none')), h('p', { class: 'ink2' }, w('cs.noneWhy'))),
    off.length ? h('details', { class: 'pad small', id: 'cs-retired', open: off.some((c) => c.id === on) }, h('summary', null, w('cs.retired', { n: off.length })), h('ul', { class: 'plain' }, off.map((c) => h('li', null, h('a', { href: sub(route, p, `cases/${c.id}`) }, `${c.id} ${c.name}`))))) : null));
}
function caseRow(ctx, list, c, on) {
  const { p, route } = ctx, x = headOf(c), a = actualOf(runsFor(p.id, list?.runs), c.id);
  return h('li', null, h('a', { class: 'tc-row', id: `cs-${c.id}`, 'data-case': c.id, href: sub(route, p, `cases/${c.id}`), 'aria-current': on ? 'true' : null },
    h('span', { class: 'tc-t' }, h('b', { title: c.name }, x.title), h('span', { class: 'tc-y', title: x.why }, x.why)), h('span', { class: 'tc-e', title: expectedOf(c, p.live.outputs) }, expectedOf(c, p.live.outputs)),
    h('span', { class: 'tc-a' }, list ? actualMark(a) : null, a.run && p.live.versions ? h('span', { class: 'small muted', 'data-ran': '' }, ranAs(a)) : null, a.old && !a.version ? h('span', { class: 'small muted' }, w('tc.old')) : null)));
}
/** an AI is asked, but no number came for it: every case has its answer written already, or the count is not known */
const asksAny = (plan) => Boolean(plan.left) && !(plan.each && Object.keys(plan.each).length);
/** how many calls [Run this case] makes at most */
export const mostOf = (plan, id) => { const n = plan.each?.[id]; return n === undefined ? w(plan.left ? 'tc.mostUnknown' : 'tc.oneNone') : n === 0 ? w('tc.oneNone') : n === 1 ? w('tc.mostOne1') : w('tc.mostOne', { n }); };
/** the one box that says why nothing can run, with the one thing to do next */
function blockOf(ctx, list) {
  const { d, p, route } = ctx, plan = list?.plan, going = goingOf(list), box = (...kids) => h('div', { class: 'tc-no', role: 'status', id: 'rn-no' }, kids); if (!plan) return null;
  if (going) return box(h('p', null, w(going.state === 'waiting' ? 'tc.goingWaits' : 'tc.going', { id: going.id })), h('a', { class: 'btn sm', id: 'rn-open', href: sub(route, p, `run/${going.id}`) }, w('tc.openIt')));
  if (plan.ok || plan.code === 'no_cases') return null; // the empty list says it
  const { design, cannot: own0, run: needs } = standOf(p.live.lacks, graphOf(d, p), p.live.files), cannot = [...own0, ...needs.filter((i) => i.halts)], asked = new Set((plan.lacks ?? []).map((l) => l.step)), all = [...design, ...cannot], own = all.filter((i) => cannot.includes(i) || asked.has(i.step)), rows = own.length ? own : all; // a round needs less than a whole design: only what stops it is said
  if (!all.length && needs.some(byOwnAi)) return box(h('h3', null, w('ar.test')), h('p', null, w('ar.testWhy')), h('a', { class: 'btn sm', id: 'rn-own', href: url.xt(route.company, p.id) }, w('ar.test')));
  return box(h('h3', null, w('st.cannotT')), rows.length ? h('ul', { class: 'ins-lacks' }, rows.map((i, k) => issueEl(ctx, i, { id: `tc-no-${k}`, control: k === 0 }))) : h('p', null, say(plan.why)));
}

// ---------- one case ----------
function oneCase(ctx, list, c, now) {
  const { d, p, route } = ctx, may = canEditTest(d, p), x = headOf(c), r = now?.run ? rounds[now.run] : null, fields = (chosen[p.id] ? versionHeld(p, chosen[p.id])?.draft?.fields : [...p.live.fields, ...p.live.files]) ?? [], kv = (k, v) => [h('dt', null, k), h('dd', null, v)], ready = list?.plan?.ok && !goingOf(list), own = chosen[p.id] ? versionHeld(p, chosen[p.id])?.draft : null, stepName = (id) => (own ? own.steps : graphOf(d, p).nodes).find((n) => n.id === id)?.name ?? id;
  const rc = r?.cases.find((y) => y.n === now.n), mine = r ? r.done.filter((s) => s.n === now.n) : [], out = resultOf(rc, mine), waits = now?.state === 'waiting' && r?.waits?.n === now.n, more = r && `${r.id}/${c.id}/more`;
  return h('section', { class: 'tst-side', 'aria-labelledby': 'tc-t', 'data-case-open': c.id }, h('div', { class: 'tst-h' }, h('h2', { id: 'tc-t', tabindex: '-1' }, `${c.id} ${x.title}`), h('p', { class: 'small ink2' }, x.why),
    may ? h('div', { class: 'actions' }, c.off ? backBtn(ctx, { kind: 'case', id: c.id }, w('rm.back'), 'cs-back') : [btn(w('tc.runOne'), { kind: 'sm primary', icon: 'flask', id: 'cs-run', disabled: pressing || !ready, 'aria-describedby': ready ? null : 'rn-no', onClick: () => run(ctx, c.id) }), chosen[p.id] ? null : h('a', { class: 'btn sm', id: 'cs-edit', href: sub(route, p, `cases/${c.id}/edit`) }, icon('draft', 's16'), w('cs.edit'))]) : null,
    may && !c.off && ready ? h('p', { class: 'small muted', id: 'cs-most' }, mostOf(list.plan, c.id)) : null),
  h('div', { class: 'tst-scroll', 'data-scroll': `case/${c.id}` },
    waits ? waitBox(r, may, (body) => press(p.id, r.id, body)) : null,
    h('section', { id: 'tc-actual', class: 'tc-s' }, h('h3', null, w('tc.actual')), now ? h('p', { class: 'tc-now', role: 'status' }, actualMark(now), now.old ? h('span', { class: 'small muted' }, w('tc.old')) : null, now.state === 'running' && now.now ? h('span', { class: 'small ink2' }, w('tc.atStep', { step: now.now })) : null) : h('p', { class: 'muted', role: 'status' }, 'Reading the runs…'),
      now?.state === 'sham' ? h('p', { class: 'small ink2' }, w('tc.shamWhy')) : null, now?.why && ['fail', 'blocked'].includes(now.state) ? h('p', null, now.step && !/^(?:หยุดที่ขั้น|Sent back at)/.test(now.why) ? `${w('tc.atStep', { step: stepName(now.step) })}: ` : '', testWords(out ? now.why.replace(/ · ได้คำตอบ: [\s\S]*$/, '') : now.why)) : null, now?.state === 'blocked' && r?.state === 'held' ? h('p', null, say(r.why)) : null, now?.old ? h('p', { class: 'small ink2' }, w('tc.oldWhy')) : null,
      out?.last && !waits ? h('p', { class: 'small muted', id: 'tc-last' }, w('tc.lastStep')) : null,
      out && !waits ? h('div', { class: 'live-io tc-md', id: 'tc-out', tabindex: '0', 'aria-label': w('tc.actual') }, mdOf(ctx, givenWords(out.output, out.last), { level: 4 })) : ['pass', 'sham'].includes(now?.state) && r ? h('p', { class: 'small ink2' }, w(typeof rc?.gave === 'string' ? 'tc.gaveNone' : 'tc.notKept')) : null,
      now?.run ? h('a', { id: 'tc-run', href: sub(route, p, `run/${now.run}`) }, w('tc.openRun', { id: now.run })) : null),
    h('section', { class: 'tc-s' }, h('h3', null, w('tc.expected')), h('p', { id: 'cs-expected' }, expectedOf(c, p.live.outputs)), c.important ? h('p', { class: 'small ink2' }, w('cs.critYes')) : null),
    h('section', { class: 'tc-s' }, h('h3', null, w('tc.input')), c.edge ? h('p', null, w('tc.edgeIn', { n: c.edge.n, step: stepName(c.edge.step) })) : [c.reply ? h('p', null, w('tc.replyIn', { reply: c.reply })) : null, h('dl', { class: 'tc-in', id: 'tc-in' }, fields.length ? fields.map((f) => kv(f.name || f.id, valueOf(c, f, fields))) : kv(w('tc.input'), c.given || h('span', { class: 'muted' }, w('tc.empty'))))]),
    rc && mine.length ? h('details', { id: 'tc-details', open: open.get(more) ?? false, onToggle: (e) => open.set(more, e.currentTarget.open) }, h('summary', null, w('tc.details')), h('ol', { class: 'tr' }, r.steps.map((s) => stepRow(ctx, r, rc, s, mine.findLast((y) => y.step === s.id), null)))) : null,
    may && !c.off && !chosen[p.id] ? h('section', { class: 'tst-sec br-away' }, removeBtn(ctx, { kind: 'case', id: c.id }, { id: 'cs-remove', after: () => go(sub(route, p, 'cases')) })) : null));
}
const valueOf = (c, f, fields) => { const file = c.files?.[f.id], v = c.input?.[f.id] ?? (fields.length === 1 ? c.given : ''); return (file ? file.name ?? String(file) : v) || h('span', { class: 'muted' }, w('tc.empty')); };

// ---------- one round ----------
const T = { ok: ['ok', 'ok', 'Done'], bad: ['fail', 'block', 'Failed'], now: ['pulse', 'accent', 'Under way'], waits: ['person', 'wait', 'Waits for you'], sham: ['check', 'todo', 'Right, but simulated'], none: ['todo', 'todo', 'Not done'] };
const icn = (k) => h('span', { class: `st ${T[k][1]}`, role: 'img', 'aria-label': T[k][2], title: T[k][2] }, icon(T[k][0], 's16'));
const EV = { live: 'Real AI', simulated: 'Simulated', code: 'Done by dotline', person: 'Decided by a person' };
function caseCol(ctx, r, step) {
  const { p } = ctx, [n0, at0] = String(step ?? '').split('.'), hot = r.cases.find((c) => ['running', 'waiting'].includes(c.state)) ?? r.cases.find((c) => c.ok === false) ?? r.cases[0];
  return h('section', { class: 'tst-trace', 'aria-labelledby': 'rn-title', 'data-run-open': r.id, 'data-state': r.state }, h('div', { class: 'tst-h' }, h('div', { class: 'tst-ht' }, h('h2', { id: 'rn-title', tabindex: '-1' }, w('tc.r.title', { id: r.id })), standing(r), h('span', { class: 'grow' }), h('a', { class: 'small', id: 'rn-all', href: url.page(ctx.route.company, p.id, 'runs') }, w('tc.r.all'))), h('p', { class: 'small muted', id: 'rn-now', role: 'status' }, whereNow(r))),
    h('div', { class: 'tst-scroll', 'data-scroll': `trace/${r.id}` }, r.cases.map((c) => {
      const key = `${p.id}/${r.id}/${c.n}`, isOpen = open.get(key) ?? (n0 ? Number(n0) === c.n : c === hot), mine = r.done.filter((s) => s.n === c.n);
      return h('section', { 'data-case': c.id, 'data-ok': String(c.ok) }, h('div', { class: 'tr-r' }, h('button', { type: 'button', class: 'tr-b', id: `case-${c.n}`, 'aria-expanded': isOpen ? 'true' : 'false', onClick: () => { open.set(key, !isOpen); redraw(); } }, icn(c.ok === true ? (endOf(r, c) === 'sham' ? 'sham' : 'ok') : c.ok === false ? 'bad' : c.state === 'waiting' ? 'waits' : c.state === 'running' && r.state === 'running' ? 'now' : 'none'),
        h('span', { class: 'tr-n' }, h('b', null, `${c.id} ${c.name}`), h('span', { class: 'tr-l' }, c.ok === false ? whyWords(c, r.done) : c.ok ? w(`tc.s.${endOf(r, c)}`) : c.state === 'waiting' ? 'Waits for a person' : c.state === 'running' ? (r.state === 'running' ? `At “${c.now ?? '…'}”` : `Stopped at “${c.now ?? '…'}”`) : 'Not begun')), h('span', { class: 'tr-m' }, c.ms ? dur(c.ms) : ''))),
        isOpen && c.wants ? h('p', { class: 'small ink2 tr-want', 'data-criteria': '' }, h('b', null, `${w('ru.criteria')}: `), expectedOf(c.wants, p.live.outputs)) : null,
        isOpen ? h('ol', { class: 'tr' }, r.steps.map((s) => stepRow(ctx, r, c, s, mine.findLast((x) => x.step === s.id && !(x.kind === 'check' && x.evidence === 'person')) ?? mine.findLast((x) => x.step === s.id), at0))) : null);
    })));
}
const whereNow = (r) => { const c = r.cases.find((x) => ['running', 'waiting'].includes(x.state)); return [r.state === 'running' && c ? `Case ${c.n} of ${r.of}, at “${c.now ?? '…'}”` : r.state === 'waiting' && r.waits ? `Case ${r.waits.n} of ${r.of} waits at “${r.waits.name}”` : `${r.cases.filter((x) => x.ok !== null).length} of ${some(r.of, 'case')} finished`, dayTime(r.at), r.by].join(' · '); };
const firstOf = (t) => { const x = [...String(t ?? '').trim().split('\n')[0]]; return x.length > 140 ? `${x.slice(0, 140).join('')}…` : x.join('') || 'Done'; };
/** the step as this run used it: in the drawing of its version, else on the canvas while the draft is still that one */
const stepAt = ({ p, route }, r, step) => url.wf(route.company, p.id, { ...(r.version ? { version: String(r.version) } : {}), step });
function stepRow(ctx, r, c, s, x, at0) {
  const { d, p, route } = ctx, key = `${r.id}/${c.n}/${s.id}`, blamed = c.step === s.id, isOpen = open.get(key) ?? (at0 ? at0 === s.id : blamed), here = r.version ? true : !r.old && graphOf(d, p).nodes.some((n) => n.id === s.id), waits = r.waits?.n === c.n && r.waits.step === s.id;
  const now = !x && r.state === 'running' && c.state === 'running' && c.now === s.name, k = x ? (x.failed || x.ok === false || blamed ? 'bad' : 'ok') : waits ? 'waits' : now ? 'now' : 'none', line = blamed ? whyWords(c, r.done) : x ? (k === 'bad' && failLine(x.output)) || (x.provider ? testWords(firstOf(x.output)) : x.said ? testWords(x.said) : 'Done') : waits ? 'Waits for you' : now ? 'Under way' : c.ok === null ? 'Not begun' : 'Not reached';
  return h('li', { class: `tr-s in ${isOpen && x ? 'open' : ''}`, 'data-step': s.id, 'data-tr': k === 'bad' ? 'failed' : k }, h('div', { class: 'tr-r' },
    h('button', { type: 'button', class: 'tr-b', id: `tr-${c.n}-${s.id}`, 'aria-expanded': isOpen && x ? 'true' : 'false', disabled: !x, onClick: () => { open.set(key, !isOpen); redraw(); } }, icn(k), h('span', { class: 'tr-n' }, h('b', null, s.name), h('span', { class: 'tr-l' }, line)), h('span', { class: 'tr-m' }, x ? dur(x.ms) : '')),
    here ? h('a', { class: 'icon-btn', id: `tr-open-${c.n}-${s.id}`, href: stepAt(ctx, r, s.id), 'aria-label': w('tr.openStep', { step: s.name }), title: w('tr.openStep', { step: s.name }) }, icon('workflow', 's16')) : h('span', { class: 'icon-btn off', title: w(r.old && !r.version ? 'ru.unsaved' : 'tr.gone') }, icon('hide', 's16'))),
    isOpen && x ? h('div', { class: 'tr-d' }, h('dl', null, h('dt', null, 'By'), h('dd', null, x.by ? `${x.by}, a person` : x.kind === 'check' ? ranBy(x.output, x.evidence === 'code' ? null : x.evidence) ?? EV[x.evidence] : EV[x.evidence]), x.provider ? [h('dt', null, 'Asked'), h('dd', null, [WHO[x.provider] ?? x.provider, x.model, x.effort].join(' · ')), h('dt', null, 'Tokens'), h('dd', null, `${x.tokensIn.toLocaleString('en')} in, ${x.tokensOut.toLocaleString('en')} out`)] : null, h('dt', null, 'Went in'), h('dd', null, h('pre', { class: 'live-io' }, sentWords(x.input) || '—')), h('dt', null, 'Came out'), h('dd', null, h('pre', { class: 'live-io' }, testWords(x.output) || '—')))) : null);
}
function sideCol(ctx, r) {
  let other = null;
  const { d, p, route } = ctx, may = canEditTest(d, p), bad = r.cases.find((c) => c.ok === false), n = countsOf(r), send = (body) => press(p.id, r.id, body), kv = (k, ...v) => [h('dt', null, k), h('dd', null, v)];
  const V = p.live.versions, src = V ? [h('p', { class: 'tc-now', id: 'rn-ran' }, h('b', null, ranAs(r)), r.only ? ` · ${w('te.only', { step: r.steps[0]?.name ?? r.only })}` : ''), h('dl', { class: 'cs-kv' }, r.workflow ? kv(w('ru.workflow'), r.workflow) : null, kv(w('ru.source'), r.via ? `${w('ru.mcp')} · ${r.via}` : w('ru.app')), kv(w('ru.model'), askedOf(r) || w('ru.noAi'))), h('div', { class: 'actions' }, r.version ? h('a', { class: 'btn sm', id: 'rn-snap', href: url.wf(route.company, p.id, { version: String(r.version) }) }, w('ru.snapshot')) : h('p', { class: 'small muted' }, w('ru.unsaved')), OVER.includes(r.state) ? h('a', { class: 'btn sm', id: 'rn-eval', href: sub(route, p, `evaluation/${r.id}`) }, w('ru.evaluation')) : null, r.state === 'done' && !r.only && (other = (p.live.tests ?? []).find((x) => x.id !== r.id && x.state === 'done' && !x.only && x.revision !== r.revision)) ? h('a', { class: 'btn sm', id: 'rn-cmp', href: sub(route, p, `compare/${[r, other].sort((a, b) => (a.at < b.at ? -1 : 1)).map((x) => x.id).join('/')}`) }, w('ru.compare')) : null)] : null;
  return h('aside', { class: 'tst-side', 'aria-label': 'What this round says' }, h('div', { class: 'tst-scroll', 'data-scroll': `side/${r.id}` }, src,
    h('section', { class: 'tc-s', id: 'rn-sum' }, h('p', { class: 'tc-now' }, [['passed', 'good'], ['failed', 'bad'], ['blocked', 'wait'], ['left', '']].filter(([k]) => n[k]).map(([k, tone]) => h('span', { class: `chip ${k === 'passed' && (r.simulated || r.old) ? '' : tone}`, 'data-n': k }, w(k === 'passed' && r.simulated ? 'tc.r.sham' : `tc.r.${k}`, { n: n[k] }))))),
    r.waits ? waitBox(r, may, send) : null,
    r.state === 'held' ? h('section', { class: 'xt-no', id: 'rn-held', role: 'status' }, h('h3', null, 'It stands still'), h('p', null, say(r.why)), h('p', { class: 'small' }, 'What was done is kept.'), h('div', { class: 'actions' }, btn('Continue', { kind: 'primary', id: 'rn-continue', disabled: !may || pressing, onClick: () => send({ what: 'continue' }) }))) : null,
    bad ? h('section', { class: 'tst-sec', id: 'rn-bad' }, h('h3', null, `${w('tc.r.first')}: ${bad.id}${bad.step ? ` at “${r.steps.find((s) => s.id === bad.step)?.name ?? bad.step}”` : ''}`), h('p', null, whyWords(bad, r.done)), bad.step && (r.version || !r.old) ? h('div', { class: 'actions' }, h('a', { class: 'btn sm', id: 'rn-to-step', href: stepAt(ctx, r, bad.step) }, icon('workflow', 's16'), 'Open the step')) : null) : null,
    r.verdict === 'simulated' ? h('p', { id: 'rn-sham' }, 'Every case came out right, but a pretend program answered. That is no pass.') : null,
    r.old ? h('p', { id: 'rn-old', class: 'small ink2' }, icon('clock', 's16'), ' The draft has changed since this round. Run the cases again to know how it does now.') : null,
    h('dl', { class: 'cs-kv' }, kv(r.simulated ? 'Right' : 'Passed', `${n.passed} of ${r.of}`), kv('Calls', r.most >= r.calls ? `${r.calls.toLocaleString('en')} of at most ${r.most.toLocaleString('en')}` : r.calls.toLocaleString('en')), kv('Tokens', r.tokens === null ? w('us.na') : `${r.tokens.toLocaleString('en')}${r.tokensIn === undefined || !r.tokens ? '' : ` (${w('us.inOut', { i: r.tokensIn.toLocaleString('en'), o: r.tokensOut.toLocaleString('en') })})`}`), r.asked.length ? kv('Asked', askedOf(r)) : null, r.simulated ? kv('Answers', 'Simulated: a pretend program answered') : null, kv('Time', dur(r.ms)), kv('Draft', h('code', null, r.revision.slice(0, 8)))),
    h('div', { class: 'actions' }, !OVER.includes(r.state) ? btn(w('rn.stop'), { icon: 'stop', id: 'rn-stop', disabled: !may || pressing, onClick: () => send({ what: 'stop' }) }) : null)));
}
function waitBox(r, may, send) {
  const x = r.waits, key = `${r.id}/${x.n}/${x.step}`, go2 = (what) => { const said = words[key] ?? ''; if (what === 'back' && !said.trim()) { toast('Say what is wrong when you send it back.'); document.getElementById('rn-words')?.focus(); return; } delete words[key]; send({ what, n: x.n, step: x.step, words: said }); };
  return h('section', { id: 'rn-wait', class: 'tst-rv' }, h('h3', null, `“${x.name}” waits for you`), x.does ? h('p', { class: 'small ink2' }, x.does) : null, h('p', { class: 'small ink2' }, w('tc.approval')), h('pre', { class: 'live-io', id: 'rn-draft', tabindex: '0', 'aria-label': 'The answer so far' }, x.draft || 'There is no answer yet.'),
    x.facts.length ? h('dl', { class: 'cs-kv' }, x.facts.map(factWords).map((f) => [h('dt', null, f.name), h('dd', null, typeof f.value === 'string' ? f.value : JSON.stringify(f.value))])) : null,
    h('div', { class: 'field' }, h('label', { for: 'rn-words' }, 'What is wrong, if you send it back'), h('textarea', { class: 'input', id: 'rn-words', rows: 2, disabled: !may, onInput: (e) => { words[key] = e.target.value; } }, words[key] ?? '')),
    h('div', { class: 'actions' }, btn('Approve', { kind: 'primary', id: 'rn-approve', disabled: !may || pressing, onClick: () => go2('approve') }), btn('Send back', { id: 'rn-back', disabled: !may || pressing, onClick: () => go2('back') })));
}
