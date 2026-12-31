// Overview, in the order of atlas 2 and 3: what is true now, five numbers, the next action beside the priorities (it names what to do, they count what waits), three cards, the agents to watch. Each number is a count of the server's rows and opens them.
import { h } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { w } from '../words.js';
import { auditRows, context, evidenceKind, evKind, filterRows, nextAction, priorities, runAgent, signals, STATES, url, usedAt, worksNow } from '../model.js';
import { at, bar, btn, card, chip, cut, empty, head, kindTag, lastUsed, result, ring, stateChip, strip, time } from '../ui/parts.js';
import { auditWhat } from './runs.js';
import { healthCard } from './health.js';

export function overview(ctx) {
  const { d, runs, runsError, ui } = ctx, { map, link, rows } = d, next = nextAction(d, rows, at), used = filterRows(rows, { state: 'inuse' }), filled = new Set(used.map((r) => r.role)).size, waits = filterRows(rows, { state: 'available' }).length, bare = filterRows(rows, { state: 'inuse', ev: 'none' }).length, run = runs?.runs[0], prio = priorities(d), open = prio.filter(([, n]) => n);
  const tile = (tone, href, label, n, sub) => h('a', { class: `tile ${tone}`, href }, h('span', { class: 'k' }, label), h('span', { class: 'n' }, n), h('span', { class: 's' }, sub));
  const top = ui.prioAll ? open : open.slice(0, 3), changes = auditRows({ uses: d.uses, versions: d.versions, subs: d.subs, stops: d.stops, link, people: d.people }).slice(0, 4);
  const evs = [['real', 'evReal', 'c-inuse'], ['simulated', 'evSim', 'c-available'], ['none', 'evNone', 'c-shelf']];
  const primary = { kind: next.calm ? '' : 'primary', href: next.href, id: 'next' };
  return h('div', { class: 'page pa' }, head(w('menu.overview'), w('ov.lead'), null, chip('inuse', w('strip.set', { x: w('ov.setN', { n: map.set.version }) }))),
    strip(context(d, at, Date.now(), ctx.lab)),
    h('section', { class: 'tiles facts', 'aria-label': w('menu.overview') },
      tile('t1', url.registry({ state: 'inuse' }), w('ov.tRoles'), [String(filled), h('small', null, ` ${w('ov.tRolesOf', { n: link.roles.length })}`)], w('ov.tRolesSub', { n: used.length })),
      tile('t2', '#/map', w('ov.tSet'), String(map.set.version), map.set.at ? w('ov.sinceAt', { at: at(map.set.at) }) : w('ov.setFirst')),
      tile('t3', url.registry({ state: 'available' }), w('ov.tWait'), String(waits), link.link.state === 'connected' ? w('ov.waitSub') : link.link.okAt ? w('ov.waitOld', { at: at(link.link.okAt) }) : w('ov.noOk')),
      tile('t4', url.registry({ state: 'inuse', ev: 'none' }), w('ov.tNone'), String(bare), w('ov.tNoneSub', { n: used.length })),
      run ? tile('t5', url.run(run.id), w('ov.tRun'), at(run.at), [w('ov.runSub', { agent: runAgent(run), v: run.version }), worksNow(rows, run) ? '' : `, ${w('runs.notNow')}`, ' ', kindTag(evidenceKind(run.evidence))]) : tile('t5', '#/runs', w('ov.tRun'), '—', runsError ? runsError.message : runs ? w('ov.noRun') : w('shell.loading'))),
    healthCard(ctx.health, ctx.loadHealth),
    h('div', { class: 'ov-top' },
      h('section', { class: 'panel card next1' }, h('div', { class: 'next-b' }, h('div', { class: 'grow' }, h('span', { class: 'k' }, w('ov.next')), h('h2', null, next.title), h('p', { class: 'ink2' }, next.why)), btn(next.do, primary))),
      card(w('ov.prio'), null, [h('ul', { class: 'prio' }, top.map(([k, n, tone, href]) => h('li', null, h('a', { href, title: w(`ov.${k}Sub`) }, h('span', { class: 'grow' }, w(`ov.${k}`)), h('span', { class: `cnt ${tone}` }, String(n)))))),
        h('p', { class: 'prio-n small muted' }, open.length > 3 ? h('button', { type: 'button', class: 'link-btn', id: 'prio-more', 'aria-expanded': ui.prioAll ? 'true' : 'false', onClick: () => { ui.prioAll = !ui.prioAll; ctx.redraw(); } }, ui.prioAll ? w('ov.prioLess') : w('ov.prioMore', { n: open.length - 3 })) : null, open.length ? (open.length < prio.length ? h('span', null, w('ov.prioClear', { n: prio.length - open.length })) : null) : w('ov.prioAll'))], { side: h('span', { class: 'big' }, String(open.length)) })),
    h('div', { class: 'three' },
      card(w('ov.vs'), w('ov.vsSub'), h('div', { class: 'ring-b' }, ring(STATES.map((s) => [`c-${s}`, filterRows(rows.map((r) => ({ ...r, flags: [] })), { state: s }).length]), rows.length, w('ov.vsAll')), h('ul', { class: 'legend' }, STATES.map((s) => h('li', null, h('a', { href: url.registry({ state: s }) }, h('i', { class: `dot c-${s}`, 'aria-hidden': 'true' }), h('span', { class: 'grow' }, w(`state.${s}`)), h('strong', null, String(filterRows(rows, { state: s }).length)))))))),
      card(w('ov.evCard'), w('ov.evSub'), h('ul', { class: 'bars' }, evs.map(([k, word, c]) => { const n = rows.filter((r) => evKind(r) === k).length; return h('li', null, h('a', { href: url.registry({ ev: k }) }, h('span', { class: 'bl' }, w(`ov.${word}`)), bar(n, rows.length, c), h('span', { class: 'bn' }, w('ev.of', { a: n, b: rows.length })))); }))),
      card(w('ov.recent'), w('ov.recentSub'), changes.length ? h('ul', { class: 'recent' }, changes.map((a) => h('li', null, chip(a.kind, w(`audit.${a.kind}`)), h('span', { class: 'cut grow' }, auditWhat(a)), h('span', { class: 'muted small' }, time(a.at))))) : h('p', { class: 'muted pad' }, w('ov.noActivity')), { side: h('a', { href: '#/runs/audit' }, w('ov.allActivity')) })),
    toWatch(ctx, ui));
}
function toWatch(ctx, ui) {
  const { d, runs } = ctx, all = signals(d), q = (ui.watchQ ?? '').toLowerCase(), fit = all.filter(({ r }) => `${r.name} ${r.agent}`.toLowerCase().includes(q)), list = fit.slice(0, 8);
  return card(w('ov.aw'), null, !all.length ? empty(w('ov.awNone')) : [
    fit.length ? h('div', { class: 'table-wrap' }, h('table', { class: 'table grid cards' }, h('thead', null, h('tr', null, [w('reg.agent'), w('reg.state'), w('reg.version'), w('reg.source'), w('reg.evidence'), w('ov.awUse'), w('ov.awSignal')].map((x) => h('th', { scope: 'col' }, x)))),
      h('tbody', null, list.map(({ r, signal, tone }) => { const to = url.agent(r, r.version); return h('tr', { class: 'click', onClick: (e) => { if (!e.target.closest('a')) ctx.go(to); } }, h('td', { class: 'c-name' }, h('a', { href: to }, cut(r.name))), h('td', null, stateChip(r.state)), h('td', { 'data-k': w('reg.version') }, `v${r.version}`), h('td', { 'data-k': w('reg.source') }, w(`from.${r.source}`)), h('td', null, result(r.evidence)), h('td', { 'data-k': w('ov.awUse') }, lastUsed(runs ? usedAt(runs, r) : null)), h('td', null, h('span', { class: `sig ${tone}` }, h('i', { class: `dot ${tone}`, 'aria-hidden': 'true' }), w(`ov.${signal}`)))); })))) : empty(w('ov.awMiss')),
    h('p', { class: 'rows-n' }, w('ov.awRows', { a: list.length, b: all.length }))], { side: h('div', { class: 'actions' }, h('div', { class: 'search-box' }, icon('search', 's16'), h('input', { class: 'input', id: 'aw-q', type: 'search', placeholder: w('ov.awFind'), 'aria-label': w('ov.awFind'), value: ui.watchQ ?? '', onInput: (e) => { ui.watchQ = e.target.value; ctx.redraw(); } })), h('a', { href: '#/registry' }, w('ov.awAll'))), cls: 'aw' });
}
