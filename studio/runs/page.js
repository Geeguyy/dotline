// Runs: one list over the records that exist. A row opens the detail that is already there; nothing is started from here.
import { whenceEl } from '../live/whence.js';
import { runUsage, spentEl } from '../live/usage.js';
import { h } from '../ui/dom.js';
import { url, go } from '../router.js';
import '../words.testing.js';
import '../words.engineering.js';
import { w } from '../words.js';
import { person, graphOf, firstOf } from '../model.js';
import { revisionOf } from '../testing/pins.js';
import { ago, dayTime, dur } from '../ui/format.js';
import { clients } from '../testing/fixtures.js';
import { shell, redraw } from '../brain/parts.js';
import { executionMark, verdictMark } from './marks.js';
import { EXECUTIONS, VERDICTS } from './words.js';
import { askRecord } from './record.js';
import { runRows, filterRuns, countsOf, elsewhere, KINDS, LIVE_KINDS } from './adapter.js';

const mem = {}, LIVE = ['agent', 'test', 'session'], kindWord = (d, k) => w(d.live && LIVE.includes(k) ? `runs.live.${k}` : `rl.kind.${k}`);
const shortOf = (t) => { const x = [...String(t ?? '').trim().split('\n')[0]]; return x.length > 90 ? `${x.slice(0, 90).join('').trimEnd()}…` : x.join('') || null; };
const na = () => h('span', { class: 'muted' }, w('rl.na'));
export function runHref({ route, p }, r) {
  const o = r.open, co = route.company;
  if (!o) return null;
  if (o.page === 'playground') return url.pg(co, p.id, o.thread, o.tab, o.id);
  if (o.page === 'workflow') return url.wf(co, p.id, { panel: 'run' });
  return url.page(co, p.id, o.page, o.sub);
}

/** a press that failed before anything was said stands in no thread, so it is read here */
const runRecord = (r) => h('section', { class: 'tst-one' }, h('div', { class: 'tst-h' }, h('h2', { tabindex: '-1' }, r.id), h('p', { class: 'small muted' }, [r.error?.what, r.agentName, r.source.provider, r.source.model, r.source.effort, r.simulated ? 'Simulated: a pretend program answered' : null].filter(Boolean).join(' · '))), h('div', { class: 'pad' }, h('h3', null, 'Where each fault came from'), whenceEl(r)));

export function renderRuns(ctx) {
  const { d, p, route } = ctx;
  if (route.sub) { const rec = (d.asks ?? []).find((a) => a.id === route.sub && a.project === p.id), run = (d.agentRuns ?? []).find((a) => a.id === route.sub && a.project === p.id && a.live); const el = shell(ctx, { page: 'runs', title: w('menu.runs'), tabs: [['all', '']], on: 'all', note: w(d.live ? 'runs.live.note' : 'rl.note'), body: rec ? askRecord(ctx, rec) : run ? runRecord(run) : h('section', { class: 'tst-one' }, h('div', { class: 'tst-h' }, h('h2', { tabindex: '-1' }, w('br.gone')), h('p', { class: 'small muted' }, w('br.goneWhy')))) }); el.classList.add('deep'); return el; }
  const m = (mem[p.id] ??= { q: '', kind: '', execution: '', verdict: '' }), all = runRows(d, p, { clients }), n = countsOf(all), rows = filterRuns(all, { q: m.q, kind: m.kind || undefined, execution: m.execution || undefined, verdict: m.verdict || undefined });
  const more = elsewhere(d, p), steps = new Map(graphOf(d, p).nodes.map((x) => [x.id, x.name])), today = graphOf(d, p).nodes.length ? revisionOf(graphOf(d, p)) : null;
  const pick = (id, k, first, opts) => h('select', { class: 'select', id, 'aria-label': w(`rl.c.${k}`), onChange: (e) => { m[k] = e.target.value; redraw(); } }, h('option', { value: '' }, first), opts.map(([v, t]) => h('option', { value: v, selected: m[k] === v }, t)));
  const links = (r) => [r.message ? h('a', { href: url.pg(route.company, p.id, r.message.thread, r.message.msg ? 'msg' : undefined, r.message.msg ?? undefined) }, w('rl.message')) : null, r.case ? h('a', { href: url.page(route.company, p.id, 'testing', `cases/${r.case}`) }, r.case) : null, r.question ? h('a', { href: url.page(route.company, p.id, 'testing', `knowledge/${r.question}`) }, r.question) : null, r.step ? (steps.has(r.step) ? h('a', { href: url.wf(route.company, p.id, { step: r.step, from: r.kind === 'mcp' ? r.id : undefined }) }, steps.get(r.step)) : r.step) : null].filter(Boolean);
  const body = h('section', { class: 'tst-one' }, spentEl(p),
    h('div', { class: 'tst-filter br-gf' }, h('input', { class: 'input sm', type: 'search', id: 'rl-q', placeholder: w('rl.find'), 'aria-label': w('rl.find'), value: m.q, onInput: (e) => { m.q = e.target.value; redraw(); } }),
      pick('rl-kind', 'kind', w(d.live ? 'runs.live.all' : 'rl.all', { n: n.all }), (d.live ? LIVE_KINDS : KINDS).map((k) => [k, `${kindWord(d, k)} (${n[k] ?? 0})`])), pick('rl-exec', 'execution', w('rl.anyExecution'), EXECUTIONS.map((x) => [x, w(`run.execution.${x}`)])), pick('rl-verdict', 'verdict', w('rl.anyVerdict'), VERDICTS.map((x) => [x, w(`run.verdict.${x}`)]))),
    h('div', { class: 'tst-scroll', 'data-scroll': 'runs' }, rows.length ? h('table', { class: 'table', id: 'rl-table' }, h('thead', null, h('tr', null, ['run', 'kind', 'execution', 'verdict', 'executor', 'draft', 'time', 'links'].map((k) => h('th', { scope: 'col' }, w(k === 'draft' && d.live ? 'ru.version' : `rl.c.${k}`))))), h('tbody', null, rows.map((r) => { const href = runHref(ctx, r); return h('tr', { class: href ? 'click' : '', 'data-run': r.id, onClick: href ? (e) => { if (!e.target.closest('a')) go(href); } : null },
      h('td', null, href ? h('a', { href }, h('b', null, r.id)) : h('b', null, r.id), h('div', { class: 'small muted br-clip', title: r.title ?? null }, shortOf(r.title) ?? w('rl.canvas'))), h('td', { 'data-kind': r.kind }, kindWord(d, r.kind), h('div', { class: 'small muted' }, r.mode ? w(`rl.mode.${r.mode}`) : na(), r.usage?.calls ? h('span', { 'data-tokens': '' }, ` · ${runUsage(r).tokens}`) : null), r.kind === 'test' && p.live?.versions ? h('div', { class: 'small muted', 'data-source': '' }, r.source ? `${w('ru.mcp')} · ${r.source}` : w('ru.app')) : null),
      h('td', { class: 'nw' }, executionMark(r.execution)), h('td', { class: 'nw' }, verdictMark(r.verdict)), h('td', null, r.executor ?? na(), r.agentVersion ? h('span', { class: 'muted' }, ` ${r.agentVersion}`) : null, r.asked ? h('div', { class: 'small muted' }, r.asked) : null), h('td', null, r.version ? [h('a', { href: url.wf(route.company, p.id, { version: String(r.version) }) }, `V${r.version}`), h('div', { class: 'small muted' }, h('code', null, r.draft))] : r.draft ? [h('code', null, r.draft), r.draft === today ? h('div', { class: 'small muted' }, w('rl.today')) : null] : na()),
      h('td', { class: 'nw' }, h('span', { title: dayTime(r.at) }, ago(r.at)), h('div', { class: 'small muted' }, `${r.by ? firstOf(person(d, r.by).name) : ''}${r.ms != null ? `${r.by ? ', ' : ''}${dur(r.ms)}` : ''}`)), h('td', { class: 'br-lnk' }, links(r).length ? links(r).map((a, i) => [i ? ', ' : '', a]) : na())); }))) : h('p', { class: 'pad muted' }, w(all.length ? 'br.noMatch' : d.live ? 'runs.live.none' : 'rl.none')),
      more.released ? h('p', { class: 'pad small muted', id: 'rl-released' }, w('rl.released', { n: more.released })) : null, more.rounds ? h('p', { class: 'pad small muted' }, w('rl.rounds', { n: more.rounds }), ' ', h('a', { href: url.page(route.company, p.id, 'testing') }, w('menu.testing'))) : null));
  return shell(ctx, { page: 'runs', title: w('menu.runs'), tabs: [['all', '']], on: 'all', note: w(d.live ? 'runs.live.note' : 'rl.note'), body });
}
