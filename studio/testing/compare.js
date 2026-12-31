// Compare: two versions on the same cases, worse first; one case open shows both results, the exact difference and the way to both traces.
import { h } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { go } from '../router.js';
import { w } from '../words.js';
import { graphOf } from '../model.js';
import { ago } from '../ui/format.js';
import { revisionOf } from './pins.js';
import { sidesOf, sideOf, compareSides, diffOut } from './results.js';
import { verdictMark, executionText, checkWhy, sub, select, cutLine } from './parts.js';

const nameOf = (s, today) => (s.kind === 'round' ? w('rn.round', { n: s.n, v: s.version }) : s.kind === 'run' ? w('cm.run', { id: s.id, rev: s.version }) : `${w('xt.rev', { rev: s.version })}${s.version === today ? ` (${w('rn.today')})` : ''}, ${w('cs.set', { v: s.setV })}`);
export function compareTab(ctx, aId, bId, open) {
  const { d, p, route } = ctx;
  const sides = sidesOf(d, p), today = revisionOf(graphOf(d, p));
  if (sides.length < 2 && !(aId && bId)) return h('div', { class: 'tst-one' }, h('div', { class: 'xt-none' }, h('h2', null, w('cm.none')), h('p', { class: 'ink2' }, w('cm.noneWhy'))));
  const a = aId ? sideOf(d, p, aId) : sides.at(-2), b = bId ? sideOf(d, p, bId) : sides.at(-1);
  if (!a || !b) return null;
  const to = (x, y, c) => sub(route, p, `compare/${x}/${y}${c ? `/${c}` : ''}`);
  const list = (on) => [...sides, ...(sides.some((s) => s.id === on.id) ? [] : [on])].map((s) => [s.id, nameOf(s, today)]);
  const x = compareSides(a, b);
  // without a case in the address the first one that changed is open; a closed one leaves /none
  open ??= x.rows?.find((r) => ['worse', 'better'].includes(r.change))?.id;
  return h('div', { class: 'tst-one', id: 'cm' }, h('div', { class: 'tst-h cm-h' },
    h('div', { class: 'field' }, h('label', { for: 'cm-a' }, w('cm.a')), select('cm-a', w('cm.a'), list(a), a.id, (v) => go(to(v, b.id)))),
    h('a', { class: 'icon-btn', id: 'cm-swap', href: to(b.id, a.id, open), 'aria-label': w('cm.swap'), title: w('cm.swap') }, icon('updown', 's16')),
    h('div', { class: 'field' }, h('label', { for: 'cm-b' }, w('cm.b')), select('cm-b', w('cm.b'), list(b), b.id, (v) => go(to(a.id, v)))),
    x.error ? null : h('p', { class: 'cm-n', id: 'cm-count' }, ['worse', 'better', 'undecided', 'same', 'only'].filter((k) => x.count[k]).map((k) => h('span', { class: `cm-${k}` }, `${x.count[k]} ${w(`cm.${k}`)}`)))),
  x.error ? h('div', { class: 'xt-none', id: 'cm-no' }, h('h2', null, w('cm.no')), h('p', { class: 'ink2' }, w(`cm.no.${x.error}`, { a: x.a ?? '—', b: x.b ?? '—' })), h('a', { class: 'btn', href: sub(route, p, 'new') }, icon('flask', 's16'), w('ts.run')))
    : a.id === b.id ? h('p', { class: 'pad muted' }, w('cm.sameSide'))
    : h('div', { class: 'tst-scroll', 'data-scroll': 'compare' }, h('table', { class: 'table', id: 'cm-table' }, h('thead', null, h('tr', null, h('th', null, w('cs.col.case')), h('th', null, w('cm.change')), h('th', null, `A · ${nameOf(a, today)}`), h('th', null, `B · ${nameOf(b, today)}`))),
      h('tbody', null, x.rows.map((r) => { const on = r.id === open, href = to(a.id, b.id, on ? 'none' : r.id);
        return [h('tr', { class: 'click', 'data-case': r.id, 'data-change': r.change, onClick: (e) => { if (!e.target.closest('a')) go(href, { replace: on }); } }, h('td', null, h('a', { href, id: `cm-${r.id}`, 'aria-expanded': on ? 'true' : 'false', class: 'cm-c' }, icon(on ? 'chevDown' : 'chevRight', 's16'), `${r.id} ${r.case.name}`)), h('td', null, h('b', { class: `cm-${r.change}` }, w(`cm.${r.change}`))), cell(r.a), cell(r.b)),
          on ? h('tr', { class: 'cm-open', 'data-open': r.id }, h('td', { colspan: 4 }, both(ctx, r))) : null]; })))));
}
const cell = (x) => h('td', null, x ? [verdictMark(x.result), h('span', { class: 'small muted' }, ' ', x.state ? [executionText(x.state, x.result), ' · '] : '', `${x.run ?? ''} ${ago(x.at)}`)] : h('span', { class: 'muted' }, w('cm.notRun')));
function both(ctx, r) {
  const { route, p } = ctx;
  const df = r.a && r.b ? diffOut(r.a, r.b) : null;
  const col = (x, name, lines) => h('div', { class: 'cm-col', 'data-side': name }, h('div', { class: 'cm-t' }, h('b', null, name), x ? verdictMark(x.result) : null, x?.state ? h('span', { class: 'muted small' }, executionText(x.state, x.result)) : null, x?.run ? h('a', { href: sub(route, p, `run/${x.run}`), id: `cm-trace-${name}` }, w('cm.trace', { id: x.run })) : x ? h('span', { class: 'muted small' }, w('cm.noTrace')) : null),
    !x ? h('p', { class: 'muted' }, w('cm.notRun')) : [
      lines?.length ? h('ul', { class: 'cuts' }, lines.map((l) => h('li', { class: l.op === ' ' ? '' : l.op === '-' ? 'del' : 'add', 'data-op': l.op.trim() || 'both' }, l.cut ? cutLine(l.cut, l.op) : [h('span', { class: 'op' }, l.op), h('span', null, l.text)]))) : h('p', { class: 'muted small' }, w('cm.noOut')),
      (x.checks ?? []).filter((c) => c.result === 'fail').map((c) => h('p', { class: 'small bad' }, `${c.name}: ${checkWhy(c)}`))]);
  return h('div', { class: 'cm-both' }, h('p', { class: 'small' }, h('b', null, w('xt.f.expected')), ` ${r.case.expected}`), df ? h('p', { class: 'small muted', id: 'cm-diff' }, w(df.differs ? 'cm.differs' : 'cm.equal')) : null, h('div', { class: 'xt-two' }, col(r.a, 'A', df?.a ?? (r.a ? diffOut(r.a, r.a).a : null)), col(r.b, 'B', df?.b ?? (r.b ? diffOut(r.b, r.b).b : null))));
}
