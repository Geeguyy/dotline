// The project list of one company. On top what needs attention now, each with its one button; then the states with their numbers,
// which are the filter; then the table: state, last test, owner, last activity, active version, the next action.
// Search, filter and sort are kept, and so is the row you opened: coming back puts you on it.
import { draftSays, newestOf } from '../live/versions.js';
import { h } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { stateChip, who, btn } from '../ui/parts.js';
import { popover, pickList, confirmDialog, popIsOpen } from '../ui/overlays.js';
import { ago, day } from '../ui/format.js';
import { ui, setList, setUi, dispatch } from '../store.js';
import { deleteForever, deleteSeveral, mayDelete } from './deleteForever.js';
import { leadWords, onlyShown } from './many.js';
import { url, go, nextUrl, withPanel } from '../router.js';
import { w } from '../words.js';
import '../words.talk.js';
import '../words.pages.js';
import { fillWords } from '../workflow/fill.js';
import { modeBadge } from '../ui/modeTag.js';
import { lastRound } from '../overview/numbers.js';
import { projectsOf, assess, myRole, lastActivity, person, runWindow } from '../model.js';

const STATES = ['blocked', 'failing', 'decide', 'awaiting', 'approved', 'deployed', 'draft'];
const TONE = { blocked: 'bad', failing: 'bad', decide: 'wait', awaiting: 'wait', approved: 'accent', deployed: 'good', draft: 'plain' };
const SORTS = ['urgency', 'activity', 'name'];

// several at once: null while nobody is choosing, else the ids that are chosen. It lasts as long as this page is open, and holds only rows that are shown
let chosen = null, pressing = false;
const redraw = () => window.dispatchEvent(new Event('studio:redraw'));
function choose(set, focus) { chosen = set; redraw(); if (focus) document.getElementById(focus)?.focus({ preventScroll: true }); }
window.addEventListener('hashchange', () => { chosen = null; });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && chosen && !pressing && !popIsOpen() && document.getElementById('many')) { e.preventDefault(); choose(null, 'many-on'); } });
/** the bar of choosing: how many, and what can be done with them */
function manyBar(rows, archived) {
  const all = rows.length > 0 && chosen.size === rows.length, box = h('input', { type: 'checkbox', id: 'many-all', checked: all, disabled: pressing || !rows.length, onChange: () => choose(new Set(all ? [] : rows.map((x) => x.p.id)), 'many-all') }); box.indeterminate = chosen.size > 0 && !all;
  const press = (id, text, ic, work, kind = 'sm') => btn(text, { kind, icon: ic, id, disabled: pressing || !chosen.size, onClick: async () => { const ids = [...chosen]; pressing = true; redraw(); let stay; try { stay = await work(ids); } finally { pressing = false; } if (chosen) choose(stay.length ? new Set(stay) : null, stay.length ? id : 'many-on'); } });
  const move = (type) => async (projects) => (await dispatch(type, { projects })).stayed.map((x) => x.id);
  return h('div', { class: 'many', id: 'many', role: 'group', 'aria-label': w('many.bar') }, h('label', { class: 'many-all' }, box, w('many.all')), h('b', { 'aria-live': 'polite' }, w('many.count', { n: chosen.size })), h('span', { class: 'grow' }),
    archived ? [press('many-restore', w('list.restore'), 'archive', move('restoreMany')), press('many-delete', w('list.delete'), 'trash', async (ids) => (await deleteSeveral(ids)) ?? ids, 'sm danger')] : press('many-archive', w('list.archive'), 'archive', move('archiveMany')),
    btn(w('shell.cancel'), { kind: 'sm', id: 'many-off', disabled: pressing, onClick: () => choose(null, 'many-on') }));
}

// how soon a project needs someone: 0 is first. Up to 3 counts as needing attention.
export function urgency(d, p, a) {
  if (p.archived) return 9;
  if (a.state === 'blocked') return 0;
  if (a.state === 'failing') return 1;
  if (a.state === 'decide' || a.next?.waits) return 2;
  if (a.state === 'awaiting' && (p.approval.requestedBy === d.me || p.approval.reviewer === d.me)) return 2;
  if (a.state === 'deployed' && runWindow(d, p, 7).some((r) => r.status === 'failed')) return 3;
  return { awaiting: 4, approved: 5, draft: 6, deployed: 7 }[a.state] ?? 8;
}

export function renderList(ctx) {
  const { d, route } = ctx;
  const co = d.companies.find((c) => c.id === route.company);
  const L = ui().list;
  const sort = SORTS.includes(L.sort) ? L.sort : 'urgency';
  const all = projectsOf(d, route.company).map((p) => { const a = assess(d, p); return { p, a, at: lastActivity(d, p), u: urgency(d, p, a) }; });
  const active = all.filter((x) => !x.p.archived);
  const counts = Object.fromEntries(STATES.map((s) => [s, active.filter((x) => x.a.state === s).length]));
  const archived = all.length - active.length;
  const q = L.q.trim().toLowerCase();
  let rows = all.filter((x) => (L.state === 'archived' ? x.p.archived : !x.p.archived && (L.state === 'active' || x.a.state === L.state)));
  if (q) rows = rows.filter((x) => [x.p.name, x.p.goal, person(d, x.p.owner).name].join(' ').toLowerCase().includes(q));
  rows.sort(sort === 'name' ? (a, b) => a.p.name.localeCompare(b.p.name) : sort === 'urgency' ? (a, b) => a.u - b.u || b.at.localeCompare(a.at) : (a, b) => b.at.localeCompare(a.at));

  if (chosen) chosen = onlyShown(chosen, rows.map((x) => x.p.id));

  const open = (p, panel) => {
    if (p.live?.setup) return go(url.page(route.company, p.id, 'start')); // a creation that is not finished goes on where it was
    setList({ focus: p.id, scroll: document.getElementById('main').scrollTop }, { silent: true });
    go(panel ? withPanel({ company: route.company, project: p.id, page: 'overview' }, panel) : url.page(route.company, p.id, 'overview'));
  };

  const search = h('div', { class: 'search-box' }, icon('search', 's16'),
    h('input', { class: 'input', id: 'list-q', type: 'search', placeholder: w('list.searchPh'), 'aria-label': w('list.search'), value: L.q, autocomplete: 'off', onInput: (e) => setList({ q: e.target.value }) }));
  const sortBtn = h('button', { type: 'button', class: 'btn', id: 'list-sort', 'aria-haspopup': 'listbox', 'aria-expanded': 'false', onClick: (e) => {
    const el = pickList({ label: w('list.sort'), items: SORTS.map((s) => ({ id: s, text: w(`list.sort.${s}`), on: sort === s })), onPick: (i) => setList({ sort: i.id }) });
    popover(e.currentTarget, el, { align: 'right' }); el.focusFirst();
  } }, icon('list', 's16'), `${w('list.sort')}: ${w(`list.sort.${sort}`)}`, icon('chevDown', 's16'));

  const table = rows.length
    ? h('div', { class: 'panel plist' }, h('table', { class: 'table' },
      h('thead', null, h('tr', null,
        h('th', null, w('list.col.name')), h('th', null, w('list.col.state')), h('th', null, w('list.col.tests')), h('th', { class: 'c-owner' }, w('list.col.owner')),
        h('th', null, w('list.col.activity')), h('th', { class: 'c-version' }, w('list.col.version')), h('th', null, w('nx.col')), h('th', null, h('span', { class: 'sr' }, w('list.more', { name: '' }))))),
      h('tbody', null, rows.map((x) => row(ctx, x, L.focus === x.p.id, open)))))
    : !all.length ? h('div', { class: 'panel' }, h('div', { class: 'empty' }, icon('projects', 's20'), h('p', null, w('list.none'))))
    : h('div', { class: 'panel' }, h('div', { class: 'empty' },
      icon('search', 's20'),
      h('p', null, L.state === 'archived' && !q ? w('list.emptyArchived', { company: co.name }) : w('list.empty')),
      btn(w('list.clear'), { onClick: () => setList({ q: '', state: 'active' }) })));

  const page = h('div', { class: 'page plist-page' },
    h('div', { class: 'head' },
      h('div', null, h('h1', { tabindex: '-1' }, w('list.title')), h('p', { class: 'lead' }, leadWords(active.length, co.name))),
      h('span', { class: 'grow' }),
      h('div', { class: 'actions' },
        d.live ? h('a', { class: 'btn', id: 'connect-ai', href: url.connect(route.company) }, w('mc.open')) : null,
        h('a', { class: 'btn', href: url.new(route.company, 'workflow', 'skill') }, icon('upload', 's16'), w('list.import')),
        h('a', { class: 'btn start-new', id: 'start-new', href: url.new(route.company) }, icon('plus', 's16'), w('list.new')))),
    attention(ctx, active, open),
    stateBar(L.state, counts, active.length, archived),
    h('div', { class: 'toolbar' }, search, h('span', { class: 'grow' }), h('span', { class: 'lbl', 'aria-live': 'polite' }, w('list.count', { n: rows.length, total: L.state === 'archived' ? archived : active.length })), d.live && !chosen && rows.length ? btn(w('many.select'), { id: 'many-on', onClick: () => choose(new Set(), 'many-all') }) : null, sortBtn),
    chosen ? manyBar(rows, L.state === 'archived') : null,
    table);

  // coming back from a project: the list scrolls to where it was and the row you opened has the focus
  page.restore = () => {
    const main = document.getElementById('main');
    if (L.scroll) main.scrollTop = L.scroll;
    const r = L.focus && page.querySelector(`tr[data-id="${L.focus}"] .pname a`);
    if (r) { r.focus({ preventScroll: !!L.scroll }); if (!L.scroll) r.scrollIntoView({ block: 'center' }); return true; }
    return false;
  };
  return page;
}

const chipOf = (a, p) => stateChip(a.state, p.live?.setup ? w('su.mark') : null);
/** a plain press opens a project here; with a key held the browser does what it does with a link */
const plainly = (open) => (e) => { if (e.metaKey || e.ctrlKey || e.shiftKey) return; e.preventDefault(); open(); };
// ---------- needs attention: what waits for a person, at most three, each with the one thing that does or opens it. It folds, and stays as it was left ----------
function attention(ctx, active, open) {
  const { d, route } = ctx;
  const shut = !!ui().attnShut, list = active.filter((x) => x.u <= 3).sort((a, b) => a.u - b.u || b.at.localeCompare(a.at));
  if (!list.length) return h('section', { class: 'panel attn calm', 'aria-labelledby': 'attn-t' }, h('div', { class: 'attn-h' }, h('h2', { id: 'attn-t' }, w('list.attn')), h('span', { class: 'muted' }, w('list.attnNone'))));
  const shown = list.slice(0, 3);
  const item = ({ p, a }) => {
    const n = a.next, act = n.action;
    let button;
    if (p.live?.setup) button = btn(w('su.open'), { kind: 'sm', onClick: () => open(p) });
    else if (act.kind === 'attach' && act.sample) button = btn(act.label, { kind: 'sm', icon: 'attach', onClick: () => dispatch('attachFile', { project: p.id, slot: act.slot, name: act.sample.name, size: act.sample.size }) });
    else if (act.kind === 'attach') button = btn(act.label, { kind: 'sm', icon: 'upload', onClick: () => open(p, { kind: 'file', id: act.slot }) });
    else if (act.kind === 'remind') button = btn(act.label, { kind: 'sm', icon: 'bell', onClick: () => dispatch('remind', { project: p.id }) });
    else if (act.kind === 'evidence') button = btn(act.label, { kind: 'sm', icon: 'next', onClick: () => open(p, act.ref) });
    else if (['fill', 'talk', 'begin'].includes(act.kind)) button = h('a', { class: 'btn sm', href: nextUrl(route.company, p, act) }, act.label);
    else if (act.kind === 'run') button = h('a', { class: 'btn sm', href: nextUrl(route.company, p, act) }, w('nx.open'));
    else if (act.kind === 'thread') button = h('a', { class: 'btn sm', href: url.page(route.company, p.id, 'start') }, icon('chat', 's16'), act.label);
    else button = btn(w('list.open'), { kind: 'sm', onClick: () => open(p) });
    button.classList.add('attn-do');
    return h('li', { class: `attn-row ${TONE[a.state]}`, 'data-id': p.id },
      h('a', { class: 'attn-name', href: url.page(route.company, p.id, 'overview'), title: p.name, onClick: plainly(() => open(p)) }, modeBadge(p), p.name),
      chipOf(a, p),
      h('span', { class: 'attn-why' }, n.title),
      h('span', { class: 'attn-who' }, n.who ? who(d, n.who, { short: true }) : null),
      button);
  };
  return h('section', { class: 'panel attn', 'aria-labelledby': 'attn-t' },
    h('h2', { id: 'attn-t' }, h('button', { type: 'button', class: 'attn-h', id: 'attn-fold', 'aria-expanded': shut ? 'false' : 'true', 'aria-controls': 'attn-list', title: w(shut ? 'nx.attnShow' : 'nx.attnHide'), onClick: () => setUi({ attnShut: !shut }) }, icon(shut ? 'chevRight' : 'chevDown', 's16'), w('list.attn'), h('span', { class: 'count' }, String(list.length)))),
    shut ? null : h('ol', { class: 'attn-list', id: 'attn-list' }, shown.map(item)),
    !shut && list.length > shown.length ? h('p', { class: 'attn-more' }, w(list.length - shown.length === 1 ? 'list.attnMoreOne' : 'list.attnMore', { n: list.length - shown.length })) : null);
}

// ---------- all projects by state: the filter ----------
function stateBar(on, counts, total, archived) {
  const one = (id, n, label, tone, ic) => h('button', { type: 'button', class: 'sb-seg', 'data-state': id, 'aria-pressed': on === id ? 'true' : 'false' }, ic ? icon(ic, 's16') : tone ? h('i', { class: `sb-dot ${tone}`, 'aria-hidden': 'true' }) : null, label, h('span', { class: 'n' }, String(n)));
  const bar = h('div', { class: 'statebar', role: 'group', 'aria-label': w('list.filter') }, one('active', total, w('state.active')),
    STATES.filter((s) => counts[s] || on === s).map((s) => one(s, counts[s], w(`state.${s}`), TONE[s])), one('archived', archived, w('state.archived'), null, 'archive'));
  bar.addEventListener('click', (e) => { const b = e.target.closest('[data-state]'); if (b) setList({ state: b.dataset.state === on && on !== 'active' ? 'active' : b.dataset.state }); });
  return bar;
}

// ---------- one row of the table ----------
function lastTest(d, p, a) {
  if (d.live) { const r = lastRound(d, p); if (!r?.of) return h('span', { class: 'muted', title: w('ov.num.noRound') }, '—'); const all = r.passed === r.of, tone = !all ? 'wait' : r.real ? 'ok' : 'todo'; return h('span', { class: `st ${tone} ltest`, title: r.sub }, icon(all ? 'ok' : 'fail'), `${r.passed}/${r.of}`); }
  const t = a.tests;
  if (!t) return h('span', { class: 'muted' }, '—');
  const tone = t.criticalFailed.length ? 'block' : t.failed.length ? 'wait' : 'ok';
  return h('span', { class: `st ${tone} ltest`, title: w('list.testTip', { passed: t.passed, total: t.total, v: t.latest.version, when: ago(t.latest.at) }) }, icon(tone === 'ok' ? 'ok' : 'fail'), `${t.passed}/${t.total}`, h('span', { class: 'muted v' }, t.latest.version));
}

function row(ctx, { p, a, at }, focus, open) {
  const { d, route } = ctx;
  const next = a.next;
  const blocker = a.blockers[0];
  const failedRuns = a.state === 'deployed' && next.action?.ref?.filter === 'failed';
  const nextKind = p.archived ? 'todo' : blocker ? 'block' : ['awaiting', 'decide'].includes(a.state) || next.waits || failedRuns ? 'wait' : a.state === 'deployed' ? 'ok' : 'todo';
  const nextText = p.archived ? w('list.archivedOn', { when: day(p.archivedAt), who: person(d, p.archivedBy).name })
    : blocker ? blocker.short + (a.blockers.length > 1 ? ` ${w('list.andMore', { n: a.blockers.length - 1 })}` : '')
      : a.state === 'awaiting' ? a.checks.find((c) => c.id === 'approval').what : next.idle ? null : next.action.kind === 'fill' && a.fill > 1 ? w('nx.fill', { what: next.title, n: a.fill }) : next.title;
  const saved = newestOf(p), version = saved ? h('span', { title: saved.note }, h('b', null, saved.name), h('span', { class: 'muted' }, ` · ${w('vr.draft')} ${draftSays(p)}`)) : p.activeVersion ? h('span', null, h('b', null, p.activeVersion), h('span', { class: 'muted' }, ` · ${p.deployment?.target ?? ''}`)) : p.versions.length ? h('span', { class: 'muted', title: w('list.savedNotActive', { v: p.versions.at(-1).id }) }, w('list.savedShort', { v: p.versions.at(-1).id })) : h('span', { class: 'muted' }, w('list.noVersion'));
  const more = h('button', { type: 'button', class: 'icon-btn', 'aria-label': w('list.more', { name: p.name }), title: w('list.more', { name: p.name }), 'aria-haspopup': 'listbox', 'aria-expanded': 'false', onClick: (e) => {
    e.stopPropagation();
    const no = ['owner', 'editor'].includes(myRole(d, p)) ? {} : { disabled: true, sub: w('list.archiveNo') };
    const items = p.archived
      ? [{ id: 'restore', text: w('list.restore'), icon: 'archive', ...no }, { id: 'open', text: w('list.open'), icon: 'overview' },
        ...(d.live ? [{ sep: true }, { id: 'delete', text: w('list.delete'), icon: 'trash', ...(mayDelete(d, p) ? {} : { disabled: true, sub: w('list.deleteNo') }) }] : [])]
      : [{ id: 'open', text: w('list.open'), icon: 'overview' }, { id: 'settings', text: w('list.settings'), icon: 'settings' }, { sep: true }, { id: 'archive', text: w('list.archive'), icon: 'archive', ...no }];
    const el = pickList({ label: w('list.more', { name: p.name }), items, onPick: (i) => {
      if (i.id === 'open') open(p);
      if (i.id === 'settings') go(url.page(route.company, p.id, 'settings'));
      if (i.id === 'restore') dispatch('restore', { project: p.id });
      if (i.id === 'delete') deleteForever(p);
      if (i.id === 'archive') confirmDialog({ title: w('settings.archive.ask', { name: p.name }), body: w('settings.archive.askBody'), confirm: w('settings.archive.confirm', { name: p.name }), danger: true, onConfirm: () => dispatch('archive', { project: p.id }) });
    } });
    popover(e.currentTarget, el, { align: 'right' }); el.focusFirst();
  } }, icon('more'));
  const pick = () => { if (!pressing) choose(new Set(chosen.has(p.id) ? [...chosen].filter((x) => x !== p.id) : [...chosen, p.id]), `pick-${p.id}`); };
  return h('tr', { class: `${chosen ? 'choosing' : 'click'} ${focus ? 'focus' : ''} ${blocker ? 'is-blocked' : ''} ${p.archived ? 'is-archived' : ''}`, 'data-id': p.id, onClick: (e) => { if (!chosen && !e.target.closest('a, button, label')) open(p); } },
    h('td', { class: 'c-name' }, h('div', { class: chosen ? 'picks' : null }, chosen ? h('label', { class: 'pick' }, h('input', { type: 'checkbox', id: `pick-${p.id}`, checked: chosen.has(p.id), disabled: pressing, 'aria-label': w('many.pick', { name: p.name }), onChange: pick })) : null, h('div', { class: 'pname' }, h('a', { href: url.page(route.company, p.id, 'overview'), title: p.name, onClick: plainly(() => open(p)) }, modeBadge(p), p.name), h('span', { class: 'muted', title: p.goal }, p.description || p.goal)))),
    h('td', { class: 'c-state' }, chipOf(a, p)),
    h('td', { class: 'c-tests' }, lastTest(d, p, a)),
    h('td', { class: 'c-owner' }, who(d, p.owner, { short: true })),
    h('td', { class: 'c-activity nowrap small' }, h('span', { title: day(at) }, ago(at))),
    h('td', { class: 'c-version small' }, version),
    h('td', { class: 'c-next' }, !nextText ? h('span', { class: 'muted', title: w('nx.dash') }, '—') : h('span', { class: `nextcell ${nextKind}`, title: nextText }, icon(nextKind === 'block' ? 'block' : nextKind === 'wait' ? 'wait' : nextKind === 'ok' ? 'ok' : 'next'), h('span', { class: 't' }, nextText))),
    h('td', { class: 'c-more' }, more));
}
