// The rows of what a project lacks (lacks.js) as they stand on a page, and “Fill it by hand”: the address where one is filled, and the field itself. Only the live app has them.
import { h } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { btn } from '../ui/parts.js';
import { canEdit, graphOf } from '../model.js';
import { go, nextUrl, url } from '../router.js';
import { dispatch, setUi, ui } from '../store.js';
import '../words.engineering.js';
import { w } from '../words.js';
import { mcpOn } from '../live/mcpMark.js';
import { alsoOpen, byHand, hotOf, toFill } from './lacks.js';
import { cardRows } from './card.js';
import { standOf } from './stand.js';

/** “4 to fill”, the same words and the same number everywhere */
export const fillWords = (n) => (n === 0 ? w('lk.none') : n === 1 ? w('lk.one') : w('lk.n', { n }));
/** the list of a project as a page shows it: what to fill, what stands in colour, what is not connected */
export function listOf(d, p) {
  const rows = p.live?.lacks ?? [], fill = toFill(rows), hot = new Set(hotOf(d, p).map((r) => r.id));
  return { rows, fill, also: alsoOpen(rows), hot, words: fillWords(fill.length), at: (id) => rows.filter((r) => r.node === id), calm: (id) => !rows.some((r) => r.node === id && hot.has(r.id)) };
}

// the control a field stands in; one with press adds the line that is to be written, and has the focus itself
const PLACE = { purpose: '#ed-purpose', capability: '#ed-capability', who: '#ed-who', executor: '#ed-exec', tool: '#ed-tool', evidence: ['#ce-add'], checks: ['#cc-add', '#ed-checks'], paths: '.pe-list [id^="pe-f-"], #pe-add', over: '#lp-over', limit: '#lp-max', steps: '#loop-put', context: '[id$="-pin"], #bind-skill, #bind-brain, #ins-edit', source: '[id^="mend-"][id$="-from"]', goesTo: '[id^="mend-"][id$="-to"]' };
let last = 0;
function reach(sel, then) { const mine = ++last; let n = 0; const look = () => { if (mine !== last) return; const el = document.querySelector(sel); if (el) then(el); else if (++n < 80) setTimeout(look, 25); }; setTimeout(look, 0); }
/** the list of steps that can be added, with the kind that is wanted under the hand */
export function addStep(company, p, type) { setUi({ cv: { ...ui().cv, palette: 'open' } }); go(url.wf(company, p.id, {})); reach(type ? `#pal-${type}` : '#pal-q', (el) => el.focus()); }
/** a row whose press opens the list of steps: that is done on a wide screen only */
export const addsStep = (r) => r.open.page === 'canvas' && !r.open.step && !r.open.frame;
/** opens the field a row is about. home: the pages' own way to an address */
export function fillIt(company, p, row) {
  if (row.sort === 'decide' && cardRows([row]).length) { go(url.page(company, p.id)); return reach('#oc', (el) => { const at = el.querySelector(`[data-ask="${CSS.escape(row.id)}"]`) ?? el; at.scrollIntoView({ block: 'center' }); at.querySelector('input:checked, input, textarea')?.focus({ preventScroll: true }); }); } // questions are answered together, on the one card
  if (row.words) return go(url.item(company, p.id, row.words)); // words that wait for an approval are approved where they stand
  const { page, step, frame, field } = row.open, id = step ?? frame;
  if (page === 'list') return go(nextUrl(company, p, { kind: 'evidence', ref: { kind: 'validation' } })); // nothing fills it: the list says why
  if (addsStep(row)) return addStep(company, p, row.kind === 'noOutput' ? 'output' : null);
  go(nextUrl(company, p, { kind: 'fill', row }));
  if (page === 'overview') return reach('#goal-input, #goal-edit-btn', (el) => (el.id === 'goal-input' ? el.focus() : el.click()));
  if (page === 'brain') return reach('#nn-name', (el) => el.focus());
  if (page === 'cases') return reach('.tst-form input:not([type=checkbox]), .tst-form textarea', (el) => el.focus());
  const at = `.ins[data-ins="${CSS.escape(id)}"]`, place = PLACE[field] ?? '#ins-edit', add = Array.isArray(place), sel = (add ? place : place.split(', ')).map((x) => `${at} ${x}`).join(', ');
  reach(sel, (el) => { el.scrollIntoView({ block: 'center' }); if (add && el.matches('button')) el.click(); else el.focus(); });
}

/** what the Architect said with a row that is its own words: why, what instead, or what the note should hold */
export const saidOf = (r) => (r.by === 'architect' ? [r.why && w('lk.why', { why: r.why }), r.instead && w('lk.instead', { instead: r.instead }), r.wants && w('lk.holds', { wants: r.wants })].filter(Boolean).map((x) => h('p', { class: 'small ink2' }, x)).concat(h('p', { class: 'small muted' }, w('lk.itsWords'))) : null);
/** one row: grey, or red when it stops the draft and was asked about */
export function rowEl(ctx, l, r, { id, control } = {}) {
  const hot = l.hot.has(r.id), wide = addsStep(r) && window.innerWidth < 720;
  return h('li', { 'data-row': r.id, 'data-group': r.group }, h('span', { class: `st ${hot ? 'block' : 'todo'}` }, icon(hot ? 'block' : 'todo', 's16')),
    h('div', null, h('p', null, r.text), saidOf(r), r.by === 'architect' ? settle(ctx, r, id) : wide ? h('p', { class: 'small muted' }, w('lk.wide')) : control ?? btn(w(byHand(r)), { kind: 'sm', id, onClick: () => fillIt(ctx.route.company, ctx.p, r) })));
}
const settle = (ctx, r, id) => (canEdit(ctx.d, ctx.p) ? h('div', { class: 'actions pad0' }, r.kind === 'toWrite' ? btn(w(byHand(r)), { kind: 'sm', id, onClick: () => fillIt(ctx.route.company, ctx.p, r) }) : null,
  btn(w('lk.aside'), { kind: 'sm', id: id && `${id}-aside`, onClick: () => dispatch('lackAside', { project: ctx.p.id, row: r }) })) : null);
/** what one run needs, grey, each with its own way and none of them the agent: how to give it, what connects, or the step. An input that two steps read is one line */
export function runEl(ctx, items, front, short = false) {
  const { p, route } = ctx, mcp = mcpOn(), seen = new Set(), rows = items.filter((i) => (i.way !== 'connect' || mcp === false) && !(i.row?.slot && seen.has(i.row.slot)) && seen.add(i.row?.slot)); if (!rows.length) return null;
  return h('ul', { class: 'ins-lacks at-run' }, rows.map((i, k) => h('li', { 'data-run': i.way, 'data-row': i.id }, h('span', { class: 'st todo' }, icon({ give: 'attach', connect: 'link' }[i.way] ?? 'todo', 's16')), h('div', null,
    i.way === 'open' && i.name ? h('p', { class: 'small ink2' }, i.name) : null, h('p', null, i.why), i.how ? h('p', { class: 'small muted' }, i.how) : null, i.way === 'aside' && !short ? saidOf(i.row) : null,
    i.way === 'connect' ? h('a', { class: 'btn sm', id: `${front}-${k}`, href: url.connect(route.company) }, icon('link', 's16'), w('mc.open')) : i.way === 'aside' ? settle(ctx, i.row, `${front}-${k}`) : i.way === 'open' && i.step && canEdit(ctx.d, p) ? btn(w('lk.open'), { kind: 'sm', id: `${front}-${k}`, onClick: () => fillIt(route.company, p, i.row) }) : null))));
}
/** the same for a page that has not told the draft apart itself */
export const runOf = (ctx) => standOf(ctx.p.live?.lacks, graphOf(ctx.d, ctx.p), ctx.p.live?.files).run;
export const rowsEl = (ctx, l, rows, front) => h('ul', { class: 'ins-lacks' }, rows.map((r, k) => rowEl(ctx, l, r, { id: `${front}-${k}` })));
