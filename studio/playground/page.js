// Agent Playground (p05A, p05B): threads at the left (they fold), the chat in the middle, Setup · Activity · Run info at the right.
// It is a place to talk with the agent about this project, not a form that runs the workflow (that is Testing).
// Address: …/playground/<thread>[/setup|activity[/<event>]|run[/<run>]|compare|msg/<message>]; the panel's open or shut is kept.
import { modeTag } from '../ui/modeTag.js';
import { h, fill } from '../ui/dom.js';
import { allFacts } from '../resources.js';
import { icon } from '../ui/icons.js';
import { btn } from '../ui/parts.js';
import { popover, pickList, closePop, confirmDialog, toast } from '../ui/overlays.js';
import { ago, dayTime } from '../ui/format.js';
import { dispatch, data, ui, setUi } from '../store.js';
import { url, go } from '../router.js';
import { projectChooser, whoNotes } from '../live/chooser.js';
import { w } from '../words.js';
import { assess, canEdit, testSummary } from '../model.js';
import { messageList, composer, sender, richText, fmtTokens, costText } from './chat.js';
import { setupTab, activityTab, runTab, wideView } from './panel.js';
import { compareView } from './compare.js';
import { totals } from './rows.js';
import { chipLinks } from '../context/chips.js';
import { aboutOf } from '../context/refs.js';
import { onLive, liveOfThread, liveText, liveShare, openAsk, recover } from './engine.js';

// three regions need about 1060 px for the page; the menu beside it decides how much there is
export const isNarrow = () => ((document.getElementById('main')?.clientWidth ?? innerWidth) - 40) < 1060;
let wasNarrow = null;
window.addEventListener('resize', () => { const n = isNarrow(); if (wasNarrow !== null && n !== wasNarrow && document.querySelector('.page.pg')) window.dispatchEvent(new Event('studio:redraw')); wasNarrow = n; });

export const threadsOf = (d, pid) => Object.values(d.threads ?? {}).filter((t) => t.project === pid && !t.deleted).sort((a, b) => (b.updatedAt ?? '').localeCompare(a.updatedAt ?? ''));
const mem = { msgs: {}, side: 0, list: 0, follow: {} }; // scroll places, kept across redraws (memory only)
let renaming = null;
let wideFrom = null;   // the address the wide view was opened from: Esc goes back to it
let focusWide = false; // after the wide view closes, the press that opened it gets the focus again
function closeWide(to) {
  focusWide = true;
  if (wideFrom === to) history.back(); else go(to, { replace: true });
  wideFrom = null;
}
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape' || !document.getElementById('pg-wide')) return;
  e.preventDefault();
  document.getElementById('wide-close')?.click();
});
let listQ = '';
let recovered = false;

export function threadState(d, t) {
  if (liveOfThread(t.id)) return 'running';
  if (t.items.some((i) => i.type === 'need' && i.state === 'open')) return 'approval';
  if (openAsk(t)) return 'answer';
  if (t.items.some((i) => i.type === 'proposal' && i.state === 'open')) return 'change';
  const last = [...t.items].reverse().find((i) => i.type === 'msg' && i.who === 'agent' && !i.superseded);
  if (last?.state === 'failed') return 'failed';
  if (last?.state === 'stopped') return 'stopped';
  if (last?.state === 'cancelled') return 'cancelled';
  if (!t.items.length) return 'empty';
  return 'done';
}
const STATE_TONE = { running: ['clock', 'wait'], approval: ['wait', 'wait'], answer: ['help', 'wait'], change: ['diff', 'wait'], failed: ['fail', 'block'], stopped: ['stop', 'todo'], cancelled: ['stop', 'todo'], empty: ['todo', 'todo'], done: ['ok', 'ok'] };
// short: the word of the list of threads, where the time beside it must stay on one line; the whole word is its title
export const stateMark = (s, cls = '', short = false) => h('span', { class: `st ${STATE_TONE[s][1]} ${cls}`, title: short ? w(`pg.th.${s}`) : null }, icon(STATE_TONE[s][0], 's16'), h('span', { class: 'w' }, w(short ? `pg.ths.${s}` : `pg.th.${s}`)));

// three ways in for a project without threads, taken from what it lacks
export function startPrompts(d, p) {
  const a = assess(d, p);
  const t = testSummary(d, p);
  const out = [];
  if (t?.criticalFailed.length) out.push(w('pg.start.critical', { id: t.criticalFailed[0].id }));
  else if (t?.failed.length) out.push(w('pg.start.failed'));
  if (a.blockers.length) out.push(w('pg.start.blocks'));
  else out.push(w('pg.start.missing'));
  out.push(w('pg.start.explain'));
  if (out.length < 3) out.push(w('pg.start.failedAny'));
  return out.slice(0, 3);
}

// the panel can stand open without a word in the address: then the address stays the same, and only the page is drawn again
const goOrDraw = (cx, to) => (location.hash === to ? cx.redraw() : go(to));
// one that nobody has written in is the new thread: a second press makes no second one
export function newThread(p) {
  const empty = threadsOf(data(), p.id).find((t) => !t.items.length);
  if (empty) { setTimeout(() => (document.getElementById('pg-input') ?? document.getElementById('ad-input'))?.focus({ preventScroll: true }), 80); return empty.id; }
  const id = `th-${p.id}-${Date.now().toString(36)}`;
  dispatch('pgNew', { project: p.id, id });
  return id;
}

export function renderPlayground(ctx) {
  const { d, p } = ctx;
  let { route } = ctx;
  if (!recovered) { recovered = true; recover(); }
  const all = threadsOf(d, p.id);
  // no thread named: the last one opened here, else the newest; none at all: the empty state
  if (!route.sub && all.length) {
    const last = ui().pg?.last?.[p.id];
    const id = all.some((t) => t.id === last) ? last : all[0].id;
    queueMicrotask(() => go(url.pg(route.company, p.id, id), { replace: true }));
    return h('div', { class: 'page pg' });
  }
  const t = route.sub ? d.threads?.[route.sub] : null;
  // an address of a thread that is not here, was deleted, or is another project's: the Playground of this project, and nothing is said of the other
  if (route.sub && (!t || t.project !== p.id || t.deleted)) {
    queueMicrotask(() => go(url.pg(route.company, p.id), { replace: true }));
    return h('div', { class: 'page pg' });
  }
  if (t) setUi({ pg: { ...ui().pg, last: { ...(ui().pg?.last ?? {}), [p.id]: t.id } } }, { silent: true });

  // which tab the address names; an address without one shows the panel as it was left
  const pg = ui().pg ?? {};
  const tabInAddr = ['setup', 'activity', 'run'].includes(route.tab) ? route.tab : null;
  if (tabInAddr && (!pg.panel || pg.tab !== tabInAddr)) setUi({ pg: { ...pg, panel: true, tab: tabInAddr } }, { silent: true });
  // narrower than three regions, the panel lies over the chat: there it opens only when its address names a tab, so the chat comes first
  const narrow = isNarrow();
  const panelOpen = tabInAddr ? true : !narrow && !!pg.panel;
  const tab = tabInAddr ?? pg.tab ?? 'setup';
  const compare = route.tab === 'compare';
  const foldedList = !!pg.threadsFolded;

  const here = (tb, id) => url.pg(route.company, p.id, t?.id, tb, id);
  // …/activity/<event>/wide: the thing behind an event, wide over the chat and the panel
  const wideId = route.tab === 'activity' && route.tabId?.endsWith('/wide') ? route.tabId.slice(0, -5) : null;
  if (wideId) route = { ...route, tabId: wideId };
  const cx = {
    ...ctx, route, inputId: 'pg-input',
    redraw: () => window.dispatchEvent(new Event('studio:redraw')),
    openEvent: (id) => go(here('activity', id ?? undefined)),
    openWide: (id) => { wideFrom = location.hash; go(`${here('activity', id)}/wide`); },
    closeWide: () => closeWide(here('activity', wideId)),
    openRun: (id) => go(here('run', id)),
    afterSend: () => { if (t) mem.follow[t.id] = true; },
  };
  Object.assign(cx, t ? sender(cx, t) : {});

  const head = h('div', { class: 'head pg-head' },
    h('a', { class: 'icon-btn back', href: url.page(route.company, p.id), 'aria-label': w('pg.toOverview'), title: w('pg.toOverview') }, icon('back')),
    h('h1', { tabindex: '-1' }, w('pg.title')), modeTag(p),
    h('p', { class: 'pg-lead small' }, w('pg.lead')),
    h('span', { class: 'grow' }),
    h('div', { class: 'actions' },
      t && (compare || !d.live) ? (compare ? h('a', { class: 'btn', href: here(), id: 'cmp-close', 'aria-label': w('pg.cmp.back') }, icon('chat', 's16'), h('span', { class: 'lbl' }, w('pg.cmp.back'))) : h('a', { class: 'btn', href: here('compare'), id: 'cmp-open', 'aria-label': w('pg.cmp.open') }, icon('columns', 's16'), h('span', { class: 'lbl' }, w('pg.cmp.open')))) : null,
      t && !compare ? h('button', { type: 'button', class: 'btn', id: 'panel-toggle', 'aria-expanded': panelOpen ? 'true' : 'false', 'aria-controls': 'pg-side',
        'aria-label': w(panelOpen ? 'pg.hide' : 'pg.showPanel'), title: w(panelOpen ? 'pg.hide' : 'pg.showPanel'),
        onClick: () => { if (!narrow) setUi({ pg: { ...ui().pg, panel: !panelOpen } }, { silent: true }); goOrDraw(cx, panelOpen ? here() : here(tab)); } }, icon(panelOpen ? 'hide' : 'show', 's16'), h('span', { class: 'lbl' }, w(panelOpen ? 'pg.hide' : 'pg.showPanel'))) : null));

  const list = all.length ? threadList(cx, all, t, foldedList) : null; // a project with no thread shows its empty state alone
  const chat = t ? (compare ? compareView(cx, t) : chatRegion(cx, t, all, foldedList)) : emptyRegion(cx, all);
  const side = t && panelOpen && !compare ? sidePanel(cx, t, tab) : null;
  const wide = t && wideId ? wideView(cx, t, wideId) : null;
  const page = h('div', { class: `page pg ${foldedList ? 'list-folded' : ''} ${side ? 'with-side' : ''} ${all.length ? '' : 'no-threads'}` }, head,
    h('div', { class: 'pg-frame' }, list, chat, side, wide));
  page.restore = () => {
    if (route.tab === 'msg' && route.tabId) {
      const el = document.getElementById(`msg-${route.tabId}`) ?? document.getElementById(`item-${route.tabId}`);
      if (el) { el.scrollIntoView({ block: 'center' }); el.classList.add('flash'); el.focus({ preventScroll: true }); return true; }
    }
    return false;
  };
  queueMicrotask(() => {
    restoreScroll(t, route);
    if (wide && !document.getElementById('pg-wide')?.contains(document.activeElement)) document.getElementById('wide-t')?.focus({ preventScroll: true });
    if (!wide && focusWide) { focusWide = false; document.getElementById('art-wide')?.focus({ preventScroll: true }); }
  });
  return page;
}

function restoreScroll(t, route) {
  const box = document.querySelector('.pg-msgs');
  if (box && t) {
    if (route.tab === 'msg') { /* restore() put the message in view */ }
    else if (mem.follow[t.id] || mem.msgs[t.id] == null) box.scrollTop = box.scrollHeight;
    else box.scrollTop = mem.msgs[t.id];
    box.addEventListener('scroll', () => { mem.msgs[t.id] = box.scrollTop; mem.follow[t.id] = box.scrollHeight - box.scrollTop - box.clientHeight < 60; }, { passive: true });
  }
  const side = document.querySelector('.pg-side .tab-scroll');
  if (side) { side.scrollTop = mem.side; side.addEventListener('scroll', () => { mem.side = side.scrollTop; }, { passive: true }); }
}

// ---------- threads (left, folds; a menu when narrow) ----------
function threadRow(cx, x, on) {
  const { d, route, p } = cx;
  const s = threadState(d, x);
  return h('li', null, h('a', { class: `th-row ${on ? 'on' : ''}`, href: url.pg(route.company, p.id, x.id), 'aria-current': on ? 'true' : null, 'data-thread': x.id },
    h('span', { class: 'th-t' }, x.title),
    h('span', { class: 'th-s' }, stateMark(s, '', true), h('span', { class: 'tiny muted', title: dayTime(x.updatedAt) }, ago(x.updatedAt)))));
}
const matches = (x, q) => !q || x.title.toLowerCase().includes(q) || x.items.some((i) => (i.text ?? i.title ?? '').toLowerCase().includes(q));

// what the thread is about: the steps, notes and Skills its messages were given; each opens its own page
export function aboutStrip(cx, t) {
  const refs = aboutOf(t);
  return refs.length ? h('div', { class: 'about small', id: 'th-about' }, h('span', { class: 'muted' }, w('ctx.about')), chipLinks(cx, refs.slice(0, 4)), refs.length > 4 ? h('span', { class: 'muted' }, w('ctx.aboutMore', { n: refs.length - 4 })) : null) : null;
}
// deleted threads, folded under the list; Restore puts one back as it was
let showGone = false;
const goneOf = (cx) => Object.values(cx.d.threads ?? {}).filter((x) => x.project === cx.p.id && x.deleted).sort((a, b) => (b.deletedAt ?? '').localeCompare(a.deletedAt ?? ''));
function goneList(cx) {
  const gone = goneOf(cx);
  if (!gone.length) return null;
  return h('div', { class: 'th-gone' },
    h('button', { type: 'button', class: 'link-btn small', id: 'th-gone', 'aria-expanded': showGone ? 'true' : 'false', onClick: () => { showGone = !showGone; cx.redraw(); } }, icon(showGone ? 'chevDown' : 'chevRight', 's16'), w('ctx.deleted', { n: gone.length })),
    showGone ? h('ul', null, gone.map((x) => h('li', { class: 'small' }, h('span', { class: 'n', title: x.title }, x.title), canEdit(cx.d, cx.p) ? h('button', { type: 'button', class: 'link-btn small', id: `restore-${x.id}`, onClick: () => dispatch('pgRestore', { thread: x.id }) }, w('ctx.restore')) : null))) : null,
    showGone ? h('p', { class: 'tiny muted' }, w('ctx.deletedRuns')) : null);
}

function threadList(cx, all, t, folded) {
  const shown = all.filter((x) => matches(x, listQ.trim().toLowerCase()));
  const el = h('aside', { class: 'pg-threads', 'aria-labelledby': 'th-h' },
    h('div', { class: 'pg-col-h' }, h('h2', { id: 'th-h' }, w('pg.threads'), h('span', { class: 'count' }, String(all.length))), h('span', { class: 'grow' }),
      h('button', { type: 'button', class: 'icon-btn', id: 'threads-fold', 'aria-label': w('pg.foldThreads'), title: w('pg.foldThreads'), onClick: () => setUi({ pg: { ...ui().pg, threadsFolded: true } }) }, icon('fold', 's16'))),
    h('div', { class: 'th-search' }, icon('search', 's16'), h('input', { class: 'input', type: 'search', id: 'th-q', placeholder: w('pg.findThread'), 'aria-label': w('pg.findThread'), value: listQ, onInput: (e) => { listQ = e.target.value; cx.redraw(); } })),
    shown.length ? h('ul', { class: 'th-list' }, shown.map((x) => threadRow(cx, x, x.id === t?.id)))
      : h('p', { class: 'small muted th-none' }, all.length ? w('pg.noMatch', { q: listQ }) : w('pg.noThreads')),
    goneList(cx));
  if (folded) el.hidden = true;
  return el;
}

// The same list of threads at every door. to: where a chosen one opens (the drawer keeps the page it lies on)
export function openThreadMenu(cx, anchor, all, t, to = null) {
  const { route, p } = cx, open = to ?? ((id) => go(url.pg(route.company, p.id, id))), gone = goneOf(cx);
  const el = pickList({
    label: w('pg.threads'), search: true, placeholder: w('pg.findThread'), empty: (q) => w('pg.noMatch', { q }),
    items: [
      ...all.map((x) => ({ id: x.id, text: x.title, sub: `${w(`pg.th.${threadState(cx.d, x)}`)} · ${ago(x.updatedAt)}`, icon: 'chat', on: x.id === t?.id })),
      { sep: true },
      canEdit(cx.d, p) ? { id: '__new', text: w('pg.newThread'), icon: 'plus' } : null,
      ...(gone.length && canEdit(cx.d, p) ? [{ head: w('ctx.deleted', { n: gone.length }) }, ...gone.map((x) => ({ id: x.id, gone: true, text: x.title, sub: w('ctx.restore'), icon: 'undo' }))] : []),
      to ? null : { id: '__unfold', text: w('pg.unfoldThreads'), icon: 'unfold' },
    ].filter(Boolean),
    onPick: (i) => {
      if (i.gone) { dispatch('pgRestore', { thread: i.id }); return open(i.id); }
      if (i.id === '__new') return open(newThread(p));
      if (i.id === '__unfold') return setUi({ pg: { ...ui().pg, threadsFolded: false } });
      open(i.id);
    },
  });
  popover(anchor, el);
  el.focusFirst();
}

// ---------- the chat (middle) ----------
function chatRegion(cx, t, all, folded) {
  const { d, p, route } = cx;
  const runs = d.agentRuns.filter((r) => r.thread === t.id && !r.compare);
  const sum = runs.reduce((s, r) => { const x = totals(r); return { tokens: s.tokens + x.tokens, cost: s.cost + x.costUsd }; }, { tokens: 0, cost: 0 });
  const editable = canEdit(d, p);
  const titleEl = renaming === t.id
    ? h('input', { class: 'input title-in', id: 'th-rename', value: t.title, 'aria-label': w('pg.renameLabel'),
      onKeydown: (e) => { if (e.key === 'Enter') { e.preventDefault(); const v = e.target.value.trim(); renaming = null; if (v) dispatch('pgRename', { thread: t.id, title: v }); else cx.redraw(); document.getElementById('th-title')?.focus(); } if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); renaming = null; cx.redraw(); requestAnimationFrame(() => document.getElementById('th-title')?.focus()); } },
      onBlur: (e) => { if (renaming !== t.id) return; const v = e.target.value.trim(); renaming = null; if (v && v !== t.title) dispatch('pgRename', { thread: t.id, title: v }); else cx.redraw(); } })
    : h('button', { type: 'button', class: 'title-btn th-title', id: 'th-title', title: w('pg.renameTip'), 'aria-label': `${t.title}. ${w('pg.renameTip')}`, disabled: !editable,
      onClick: () => { renaming = t.id; cx.redraw(); requestAnimationFrame(() => { const i = document.getElementById('th-rename'); i?.focus(); i?.select(); }); } }, h('span', null, t.title), editable ? icon('draft', 's16') : null);
  const seen = p.live?.talk; // the revision this page shows: what the delete is about
  const remove = () => {
    const rest = threadsOf(data(), p.id).filter((x) => x.id !== t.id);
    dispatch('pgDelete', { thread: t.id, seen });
    go(rest.length ? url.pg(route.company, p.id, rest[0].id) : url.pg(route.company, p.id), { replace: true });
  };
  const askDelete = () => {
    if (threadState(data(), t) === 'running') return toast(w('pg.deleteBusy'));
    if (!t.items.length) return remove();
    confirmDialog({ title: w('pg.deleteAsk', { name: t.title }), body: w('pg.deleteBody'), confirm: w('pg.delete'), danger: true, onConfirm: remove });
  };
  const more = h('button', { type: 'button', class: 'icon-btn', id: 'th-more', 'aria-label': w('pg.threadMore'), title: w('pg.threadMore'), 'aria-haspopup': 'listbox', 'aria-expanded': 'false', onClick: (e) => {
    const el = pickList({ label: w('pg.threadMore'), items: [
      editable ? { id: 'rename', text: w('pg.rename'), icon: 'draft' } : null,
      { id: 'copy', text: w('pg.copyId'), icon: 'copy', sub: t.id },
      { sep: true },
      editable ? { id: 'delete', text: w('pg.delete'), icon: 'trash' } : null,
    ].filter(Boolean), onPick: (i) => {
      if (i.id === 'rename') { renaming = t.id; cx.redraw(); requestAnimationFrame(() => document.getElementById('th-rename')?.select()); }
      if (i.id === 'copy') navigator.clipboard?.writeText(t.id).catch(() => {});
      if (i.id === 'delete') askDelete();
    } });
    popover(e.currentTarget, el, { align: 'right' }); el.focusFirst();
  } }, icon('more', 's16'));

  const bar = h('div', { class: 'pg-bar' },
    h('button', { type: 'button', class: 'btn sm th-menu-btn', id: 'threads-menu', 'aria-haspopup': 'listbox', 'aria-expanded': 'false', onClick: (e) => openThreadMenu(cx, e.currentTarget, all, t) }, icon('threads', 's16'), w('pg.threads'), h('span', { class: 'count' }, String(all.length))),
    h('div', { class: 'th-name' }, titleEl),
    stateMark(threadState(d, t), 'bar-state'),
    h('span', { class: 'grow' }),
    d.live ? null : h('span', { class: 'bar-num small', id: 'th-tokens', title: w('pg.threadTokensTip', { n: runs.length }) }, w('pg.threadTokens', { n: fmtTokens(sum.tokens) }), h('span', { class: 'muted' }, ` · ${costText(Math.round(sum.cost * 1e6) / 1e6)}`)),
    editable ? btn(w('pg.newThread'), { kind: 'sm', icon: 'plus', id: 'new-thread', onClick: () => go(url.pg(route.company, p.id, newThread(p))) }) : null,
    editable ? h('button', { type: 'button', class: 'icon-btn', id: 'th-delete', 'aria-label': w('pg.delete'), title: w('pg.delete'), onClick: askDelete }, icon('trash', 's16')) : null,
    more);

  const msgs = messageList(cx, t);
  return h('section', { class: 'pg-chat', 'aria-label': w('pg.chat') },
    bar, aboutStrip(cx, t),
    h('div', { class: 'pg-msgs', id: 'pg-msgs', tabindex: '-1' },
      h('div', { class: 'pg-col' },
        msgs.length ? msgs : h('div', { class: 'pg-empty' }, h('p', { class: 'ink2' }, w('pg.newEmpty')), promptRows(cx, t)))),
    h('div', { class: 'pg-compose' }, h('div', { class: 'pg-col' }, composer(cx, t))));
}

function promptRows(cx, t) {
  const { d, p, route } = cx;
  return h('ul', { class: 'prompts' }, startPrompts(d, p).map((s, i) => h('li', null, h('button', { type: 'button', class: 'prompt', id: `prompt-${i}`, onClick: () => {
    let id = t?.id;
    if (!id) { id = newThread(p); go(url.pg(route.company, p.id, id)); }
    const tt = data().threads[id];
    const sx = sender({ ...cx, afterSend: () => { mem.follow[id] = true; } }, tt);
    sx.sendText(s, { as: 'ask' });
  } }, icon('chat', 's16'), h('span', null, s), icon('next', 's16')))));
}

// a project with no thread at all: what it lacks, as three ways in, and the composer
function emptyRegion(cx, all) {
  const { d, p, route } = cx;
  const ta = h('textarea', { class: 'composer-in', id: 'pg-input', rows: 3, 'aria-label': w('pg.composerLabel'), placeholder: w('pg.composerPh'), disabled: !canEdit(d, p),
    onKeydown: (e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); startWith(e.target.value); } } });
  const startWith = (text) => {
    const words = text.trim();
    if (!words) return;
    const id = newThread(p);
    go(url.pg(route.company, p.id, id));
    sender({ ...cx, afterSend: () => { mem.follow[id] = true; } }, data().threads[id]).sendText(words, { as: d.live ? 'auto' : 'ask' });
  };
  return h('section', { class: 'pg-chat no-bar', 'aria-label': w('pg.chat') },
    h('div', { class: 'pg-msgs' }, h('div', { class: 'pg-col pg-empty' },
      h('h2', null, w('pg.emptyTitle', { name: p.name })),
      h('p', { class: 'ink2' }, w('pg.emptyLead')),
      promptRows(cx, null), goneList(cx))),
    h('div', { class: 'pg-compose' }, h('div', { class: 'pg-col' }, h('div', { class: 'chatbox' }, h('div', { class: 'composer-box' }, ta,
      h('div', { class: 'composer-row' }, h('span', { class: 'tiny muted hint' }, w('pg.composerHint')), h('span', { class: 'grow' }), h('span', { class: 'who-send' }, projectChooser(d, p, 'pg-input-who', canEdit(d, p)), btn(w('pg.send'), { kind: 'sm primary', icon: 'send', id: 'pg-input-send', onClick: () => startWith(ta.value) })))), whoNotes(d, p, 'pg-input')))));
}

// ---------- the right panel ----------
function sidePanel(cx, t, tab) {
  const { route, p } = cx;
  const tabs = [['setup', w('pg.tab.setup')], ['activity', w('pg.tab.activity')], ['run', w('pg.tab.run')]];
  const body = tab === 'activity' ? activityTab(cx, t, { openId: route.tab === 'activity' ? route.tabId : null }) : tab === 'run' ? runTab(cx, t, { runId: route.tab === 'run' ? route.tabId : null }) : setupTab(cx, t);
  const el = h('aside', { class: 'pg-side', id: 'pg-side', 'aria-label': w('pg.side') },
    h('div', { class: 'pg-col-h tabs-h' },
      h('div', { class: 'tabs', role: 'tablist', 'aria-label': w('pg.side') }, tabs.map(([k, label]) => h('a', { role: 'tab', class: 'tab', id: `tab-${k}`, 'aria-selected': tab === k ? 'true' : 'false', href: url.pg(route.company, p.id, t.id, k), onClick: () => { mem.side = 0; } }, label))),
      h('span', { class: 'grow' }),
      h('button', { type: 'button', class: 'icon-btn', id: 'panel-hide', 'aria-label': w('pg.hide'), title: w('pg.hide'), onClick: () => { if (!isNarrow()) setUi({ pg: { ...ui().pg, panel: false } }, { silent: true }); goOrDraw(cx, url.pg(route.company, p.id, t.id)); } }, icon('close', 's16'))),
    h('div', { class: 'tab-scroll', role: 'tabpanel', 'aria-labelledby': `tab-${tab}` }, body));
  el.addEventListener('redraw', () => cx.redraw());
  return el;
}

// ---------- the words and the work as they come, without drawing the page again ----------
const announcer = (() => { const el = h('div', { class: 'sr', 'aria-live': 'polite', id: 'pg-announce' }); document.body.append(el); return el; })();
const say = (s) => { announcer.textContent = ''; setTimeout(() => { announcer.textContent = s; }, 30); };
const plain = (s) => String(s ?? '').replace(/⟦f:[\w-]+⟧/g, (m) => (allFacts(data()).find((f) => `⟦f:${f.id}⟧` === m)?.text) ?? '');
onLive((kind, L) => {
  const d = data();
  if (kind === 'start') say(w('pg.sayStart', { agent: `${L.setup.agentName} ${L.setup.version}` }));
  if (kind === 'end') {
    const m = d.threads[L.thread]?.items.find((i) => i.id === L.msg);
    say(m?.state === 'stopped' || m?.state === 'cancelled' ? w(`pg.say.${m.state}`) : m?.state === 'failed' ? `${w('pg.say.failed')} ${m.error?.what ?? ''}` : `${w('pg.sayDone')} ${plain(L.text)}`);
  }
  if (kind !== 'text' && kind !== 'tick') return;
  const box = document.querySelector('.pg-msgs, .agent-drawer .ad-msgs, .start-msgs');
  const near = box ? box.scrollHeight - box.scrollTop - box.clientHeight < 80 : false;
  for (const el of document.querySelectorAll(`[data-msg="${L.msg}"]`)) {
    const tx = el.querySelector('.text');
    if (!tx && L.text) { window.dispatchEvent(new Event('studio:redraw')); return; }
    const p = d.projects[d.threads[L.thread]?.project];
    if (tx && kind === 'text' && p) fill(tx, richText(liveText(L.msg) ?? '', { d, p, route: { company: p.company } }));
  }
  if (L.cur) {
    for (const el of document.querySelectorAll(`.step-line[data-ev="${L.cur.id}"] .r`)) {
      const share = liveShare(L.cur.id);
      const ev = d.agentRuns.find((r) => r.id === L.run)?.events.find((e) => e.id === L.cur.id);
      const lines = ev?.artifact?.kind === 'code' ? ev.artifact.text.split('\n').length : 0;
      el.textContent = lines && share != null ? w('pg.ev.writing', { n: Math.max(1, Math.round(share * lines)), of: lines }) : w('pg.ev.state.running');
    }
    for (const pre of document.querySelectorAll(`pre[data-live-ev="${L.cur.id}"]`)) {
      const ev = d.agentRuns.find((r) => r.id === L.run)?.events.find((e) => e.id === L.cur.id);
      const all = (ev?.artifact?.text ?? '').split('\n');
      const k = Math.max(1, Math.round((liveShare(L.cur.id) ?? 1) * all.length));
      const txt = all.slice(0, k).join('\n');
      if (pre.textContent !== txt) { pre.textContent = txt; const note = pre.previousElementSibling?.querySelector('.muted'); if (note && ev.artifact.kind === 'code') note.textContent = ` · ${w('pg.ev.writing', { n: k, of: all.length })}`; }
    }
  }
  if (box && near && (kind === 'text')) box.scrollTop = box.scrollHeight;
});
