// The shell: top bar, menu, the page of the address, the evidence panel at the right. Draws again on every address or state change.
import { mcpMark } from './live/mcpMark.js';
import { h, clear, fill } from './ui/dom.js';
import { icon, lockup, mark, word } from './ui/icons.js';
import { popover, pickList, closePop, confirmDialog, toast } from './ui/overlays.js';
import { toAdmin, leave } from './live/session.js';
import { modeBadge, modePill } from './ui/modeTag.js';
import { data, ui, subscribe, setUi, undo, redo, canUndo, undoLabel, resetDemo, dispatch } from './store.js';
import { parse, url, go, withPanel, withoutPanel } from './router.js';
import { w } from './words.js';
import './words.testing.js';
import { drawParts } from './safe.js';
import { projectsOf, assess } from './model.js';
import { fillWords } from './workflow/fill.js';
import { soonTag, btn } from './ui/parts.js';
import { renderList } from './projects/list.js';
import { renderNew } from './start/new.js';
import { renderThread } from './start/thread.js';
import { renderOverview } from './overview/overview.js';
import { renderEvidence } from './overview/evidence.js';
import { renderSettings } from './settings/settings.js';
import { renderConnect } from './settings/connect.js';
import { soonTarget } from './soon/soon.js';
import { renderBrain } from './brain/page.js';
import { renderSkills } from './skills/page.js';
import { renderRuns } from './runs/page.js';
import { renderApp } from './appws/page.js';
import { MENU } from './appws/workspaces.js';
import { renderPlayground, threadsOf } from './playground/page.js';
import { agentDrawer } from './playground/drawer.js';
import { renderTesting } from './testing/page.js';
import { renderWorkflow, CANVAS_PANELS } from './workflow/canvas.js';

const $app = document.getElementById('app');
const $top = document.getElementById('topbar');
const $nav = document.getElementById('nav');
const $main = document.getElementById('main');
const $drawer = document.getElementById('drawer-host');

let lastHash = location.hash;
let prevHash = null;
let lastPageKey = null;
let lastPanelKey = null;
let panelOpener = null;

function applyTheme() {
  const t = ui().theme ?? (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
  document.documentElement.setAttribute('data-theme', t);
  return t;
}

// ---------- context handed to every page ----------
function context(route) {
  const d = data();
  const p = route.project ? d.projects[route.project] : null;
  return {
    route, d, p, home: 'overview',
    open(ref, opener = document.activeElement) {
      // a problem of the graph opens the canvas at its step, not a panel
      if (ref?.kind === 'canvas') { go(url.wf(route.company, route.project, ref.id ? { step: ref.id } : {})); return; }
      if (ref?.kind === 'xtest') { go(d.testRuns?.find((r) => r.id === ref.id)?.mode === 'simulated' ? url.page(route.company, route.project, 'testing', `run/${ref.id}`) : url.xt(route.company, route.project, ref.id)); return; }
      if (['case', 'evaluator', 'tests'].includes(ref?.kind)) { go(url.page(route.company, route.project, 'testing', `${ref.kind === 'evaluator' ? 'evaluators' : 'cases'}${ref.id ? `/${ref.id}` : ''}`)); return; }
      panelOpener = openerKey(opener); go(withPanel(route, ref));
    },
    closePanel,
    go,
    switchProject: (anchor) => openProjectSwitcher(anchor, route),
  };
}

// the element that opened a panel is drawn again on every change, so it is remembered by what finds it again, not by the node
function openerKey(el) {
  if (!el || el === document.body) return null;
  if (el.id) return `#${CSS.escape(el.id)}`;
  if (el.dataset?.node) return `[data-node="${el.dataset.node}"]`;
  if (el.dataset?.key) return `[data-key="${el.dataset.key}"]`;
  return null;
}

function closePanel() {
  const route = parse();
  if (!route.panel) return false;
  const base = withoutPanel(route);
  if (prevHash === base) history.back(); else go(base, { replace: true });
  return true;
}

// ---------- top bar (p05A) ----------
function crumbButton(text, label, onClick, extra = '', kbd) {
  return h('button', { type: 'button', class: `crumb-btn ${extra}`, 'aria-haspopup': 'listbox', 'aria-expanded': 'false', 'aria-label': `${label}: ${text}`, onClick },
    h('span', { class: 't' }, text), kbd ? h('kbd', null, kbd) : null, icon('updown', 's16'));
}

function openCompanySwitcher(anchor, route) {
  const d = data();
  const mine = d.companies.filter((c) => d.people[d.me].companies.includes(c.id));
  const el = pickList({
    label: w('shell.switchCompany'),
    items: mine.map((c) => ({ id: c.id, text: c.name, sub: c.note, icon: 'building', on: c.id === route.company })),
    onPick: (i) => { dispatch('rememberCompany', { company: i.id }); go(url.projects(i.id)); },
  });
  popover(anchor, el);
  el.focusFirst();
}

const stateWords = (a) => [w(`state.${a.state}`), a.fill ? fillWords(a.fill) : null].filter(Boolean).join(' · ');
function openProjectSwitcher(anchor, route) {
  const d = data();
  const company = route.company ?? d.company;
  const list = projectsOf(d, company).filter((p) => !p.archived);
  const el = pickList({
    label: w('shell.switchProject'), search: true, placeholder: w('shell.findProject'),
    empty: (q) => w('shell.noMatch', { q }),
    items: [
      ...list.map((p) => ({ id: p.id, text: p.name, sub: stateWords(assess(d, p)), mark: modeBadge(p), on: p.id === route.project })),
      { sep: true },
      { id: '__all', text: w('shell.allProjects'), icon: 'list' },
      { id: '__new', text: w('menu.new'), icon: 'plus' },
    ],
    onPick: (i) => {
      if (i.id === '__all') return go(url.projects(company));
      if (i.id === '__new') return go(url.new(company));
      if (route.page === 'playground') return go(url.pg(company, i.id)); // the other project's own threads
      if (route.page === 'workflow') return go(url.wf(company, i.id));
      if (route.page === 'testing') return go(url.page(company, i.id, 'testing')); // the other project's own tests
      if (['brain', 'skills', 'runs'].includes(route.page)) return go(url.page(company, i.id, route.page));
      const keep = ['overview', 'settings'].includes(route.page) ? route.page : route.page === 'start' && d.projects[i.id].thread ? 'start' : 'overview';
      go(url.page(company, i.id, keep, keep === 'settings' ? route.sub : undefined));
    },
  });
  popover(anchor, el);
  el.focusFirst();
}

function pageName(route) {
  if (route.page === 'projects') return w('menu.projects');
  if (route.page === 'connect') return w('mc.title');
  if (route.page === 'new') return w('menu.new');
  if (route.page === 'overview') return w('menu.overview');
  if (route.page === 'start') return w('thread.title');
  if (route.page === 'settings') return w('menu.settings');
  if (route.page === 'playground') return w('menu.playground');
  if (route.page === 'workflow') return w('menu.workflow');
  if (['testing', 'brain', 'skills', 'runs', 'app'].includes(route.page)) return w(`menu.${route.page}`);
  return '';
}

function renderTop(route) {
  const d = data();
  const co = d.companies.find((c) => c.id === route.company);
  const p = route.project ? d.projects[route.project] : null;
  const theme = applyTheme();
  const inside = menuProject(route);
  const isMac = /Mac|iPhone|iPad/.test(navigator.platform);
  fill($top, 
    !inside ? null : h('button', { type: 'button', class: 'tb-btn menu-toggle', 'aria-label': w('shell.menu'), 'aria-expanded': $app.classList.contains('nav-open') ? 'true' : 'false', onClick: (e) => { $app.classList.toggle('nav-open'); e.currentTarget.setAttribute('aria-expanded', $app.classList.contains('nav-open')); } }, icon('menu')),
    h('a', { class: 'brand', href: co ? url.projects(co.id) : '#/' }, mark(), word()),
    h('div', { class: 'crumbs' },
      co ? [h('span', { class: 'sep co', 'aria-hidden': 'true' }, '/'), crumbButton(co.name, w('shell.company'), (e) => openCompanySwitcher(e.currentTarget, route), 'co')] : null,
      co ? [h('span', { class: 'sep', 'aria-hidden': 'true' }, '/'), crumbButton(p ? p.name : w('shell.allProjects'), w('shell.project'), (e) => openProjectSwitcher(e.currentTarget, route), 'pj', isMac ? '⌘K' : 'Ctrl K')] : null,
      co && pageName(route) ? [h('span', { class: 'sep co', 'aria-hidden': 'true' }, '/'), h('span', { class: 'crumb-page' }, pageName(route))] : null,
    ),
    h('span', { class: 'spacer' }),
    d.live ? null : h('span', { class: 'truth', tabindex: '0', title: w('truth.badgeTip'), 'aria-label': `${w('truth.badge')}. ${w('truth.badgeTip')}` }, icon('eye', 's16'), h('span', { class: 'long' }, w('truth.badge')), h('span', { class: 'short sr' }, w('truth.badgeShort'))),
    d.live && co ? mcpMark(co.id) : null,
    // the canvas has its own undo and redo beside its changes; the shell's would say it twice
    route.page === 'workflow' ? null : h('button', { type: 'button', class: 'tb-btn', id: 'undo-btn', disabled: !canUndo(), 'aria-label': canUndo() ? w('shell.undoWhat', { what: undoLabel() }) : w('shell.undo'), title: canUndo() ? w('shell.undoWhat', { what: undoLabel() }) : w('shell.undo'), onClick: doUndo }, icon('undo')),
    h('button', { type: 'button', class: 'tb-btn', 'aria-label': theme === 'dark' ? w('shell.themeToLight') : w('shell.themeToDark'), title: theme === 'dark' ? w('shell.themeToLight') : w('shell.themeToDark'), onClick: () => setUi({ theme: theme === 'dark' ? 'light' : 'dark' }) }, icon(theme === 'dark' ? 'sun' : 'moon')),
    h('button', { type: 'button', class: 'tb-btn tb-help', 'aria-label': w('shell.help'), title: w('shell.help'), 'aria-haspopup': 'dialog', onClick: (e) => openHelp(e.currentTarget) }, icon('help')),
    d.live ? h('button', { type: 'button', class: 'avatar', id: 'me', title: d.people[d.me].name, 'aria-label': d.people[d.me].name, 'aria-haspopup': 'listbox', 'aria-expanded': 'false', onClick: (e) => openMe(e.currentTarget) }, d.people[d.me].initials)
      : h('span', { class: 'avatar', title: `${d.people[d.me].name} · ${d.people[d.me].title}` }, d.people[d.me].initials),
  );
  const ub = document.getElementById('undo-btn');
  if (ub && !canUndo()) ub.setAttribute('aria-disabled', 'true');
}

// the live app: who is here, their other role, and the way out
function openMe(anchor) {
  const d = data();
  const el = pickList({ label: d.people[d.me].name, items: [{ head: `${d.people[d.me].name} · Engineering` }, d.operator ? { id: 'admin', text: 'Switch to Platform Admin', icon: 'updown' } : null, { id: 'out', text: 'Sign out', icon: 'back' }].filter(Boolean), onPick: (i) => (i.id === 'admin' ? toAdmin().catch((e) => toast(e.message)) : leave()) });
  popover(anchor, el, { align: 'right' });
  el.focusFirst();
}

function openHelp(anchor) {
  const el = h('div', { class: 'help-pop', role: 'dialog', 'aria-label': w('shell.help'), tabindex: '-1' },
    h('div', { style: { padding: '10px 12px', display: 'grid', gap: '10px', maxWidth: '380px' } },
      lockup(), h('h3', null, w('shell.help')), h('p', { class: 'small ink2' }, data().live ? 'Describe a workflow, read what the Architect proposes, and press Apply to put it in the draft. Nothing changes before that.' : w('shell.helpBody')), h('p', { class: 'small muted' }, w('shell.helpKeys')),
      data().live ? null : h('div', { class: 'help-reset' }, btn(w('shell.reset'), { kind: 'sm ghost', icon: 'reset', id: 'reset-demo', onClick: () => { closePop(); askReset(); } }))));
  popover(anchor, el, { align: 'right' });
  el.focus();
}

const askReset = () => confirmDialog({ title: w('shell.resetTitle'), body: w('shell.resetAsk'), confirm: w('shell.resetDo'), danger: true, onConfirm: () => { resetDemo(); toast(w('shell.resetDone')); go(url.projects('baan')); } });

function doUndo() {
  const label = undo();
  if (label) toast(w('shell.undone', { what: label }), { redo: doRedo });
}
function doRedo() {
  const label = redo();
  if (label) toast(w('shell.redone', { what: label }), { undo: doUndo });
}

// ---------- menu (icons in named groups; what is planned stands there with “Coming Soon” and opens nothing) ----------
const ICONS = { overview: 'overview', workflow: 'workflow', playground: 'chat', brain: 'brain', skills: 'book', testing: 'flask', runs: 'pulse', settings: 'settings', releases: 'release' };
const navWord = (id) => w(`menu.${id}`);
function navItem({ href, ic, label, on, onClick }) {
  return h('a', { class: `nav-item ${on ? 'on' : ''}`, href, 'aria-current': on ? 'page' : null, title: label, onClick }, icon(ic), h('span', { class: 'label' }, label));
}
const navSoon = (id) => h('span', { class: 'nav-item later', 'aria-disabled': 'true', 'data-soon': id, title: `${navWord(id)}: ${w('soon.tip')}` }, icon(ICONS[id]), h('span', { class: 'label' }, navWord(id)), soonTag());

// the project whose menu stands at the left. A page that belongs to no project has no menu at all
function menuProject(route) {
  const p = route.project ? data().projects[route.project] : null;
  return p && p.company === route.company ? p : null;
}

function renderNav(route) {
  const p = menuProject(route);
  $app.classList.toggle('no-menu', !p);
  $app.classList.toggle('folded', !!p && !!ui().menuFolded);
  $nav.hidden = !p;
  if (!p) { $app.classList.remove('nav-open'); clear($nav); return; }
  const company = route.company;
  const groups = ui().menuGroups ?? {};
  const close = () => $app.classList.remove('nav-open');
  const pg = (page) => url.page(company, p.id, page);
  const group = (id, title, items) => h('div', { class: `nav-group ${groups[id] === 'shut' ? 'shut' : ''}`, 'data-group': id },
    h('button', { type: 'button', class: 'nav-group-h', 'aria-expanded': groups[id] === 'shut' ? 'false' : 'true', onClick: () => setUi({ menuGroups: { ...groups, [id]: groups[id] === 'shut' ? 'open' : 'shut' } }) }, h('span', null, title), icon('chevDown', 's16')),
    h('div', { class: 'nav-items' }, items));
  const item = (i) => (i.soon ? navSoon(i.id) : navItem({
    href: i.id === 'playground' ? url.pg(company, p.id) : i.id === 'workflow' ? url.wf(company, p.id) : pg(i.id), ic: ICONS[i.id], label: navWord(i.id),
    on: (route.page === i.id || (i.id === 'overview' && route.page === 'start')), onClick: close }));
  const block = (g) => (g.id === 'top' ? g.items.map(item) : group(g.id, w(`menu.g.${g.id}`), g.items.map(item)));
  fill($nav,
    navItem({ href: url.projects(company), ic: 'projects', label: w('menu.projects'), onClick: close }),
    h('div', { class: 'nav-group' }, h('div', { class: 'nav-group-h still nav-project', title: p.name }, h('span', null, p.name)), modePill(p)),
    MENU.map(block),
    h('div', { class: 'nav-end' },
      h('button', { type: 'button', class: 'nav-item nav-help', 'aria-haspopup': 'dialog', onClick: (e) => openHelp(e.currentTarget) }, icon('help'), h('span', { class: 'label' }, w('shell.help'))),
      h('button', { type: 'button', class: 'nav-item fold-btn', title: ui().menuFolded ? w('shell.unfoldMenu') : w('shell.foldMenu'), 'aria-label': ui().menuFolded ? w('shell.unfoldMenu') : w('shell.foldMenu'), onClick: () => setUi({ menuFolded: !ui().menuFolded }) }, icon(ui().menuFolded ? 'unfold' : 'fold'), h('span', { class: 'label' }, ui().menuFolded ? w('shell.unfoldMenu') : w('shell.foldMenu'))),
    ),
  );
}

// ---------- pages ----------
function missing() {
  return h('div', { class: 'page' }, h('div', { class: 'soon' }, h('h1', { tabindex: '-1' }, w('shell.notFound')), h('p', null, h('a', { class: 'btn', href: url.projects(data().company) }, w('shell.toProjects')))));
}

function renderPage(route) {
  const d = data();
  if (route.page === 'missing' || !d.companies.some((c) => c.id === route.company)) return missing();
  if (!d.people[d.me].companies.includes(route.company)) return missing();
  if (route.project) {
    const p = d.projects[route.project];
    if (!p || p.company !== route.company) return missing(); // projects of the other company are not seen
  }
  const ctx = context(route);
  switch (route.page) {
    case 'projects': return renderList(ctx);
    case 'new': return renderNew(ctx);
    case 'overview': return renderOverview(ctx);
    case 'start': return renderThread(ctx);
    case 'settings': return renderSettings(ctx);
    case 'connect': return renderConnect(ctx);
    case 'soon': { // addresses of before: straight to what exists now
      const to = soonTarget(route.company, route.project, route.sub, route.sub === 'tools' ? 'app' : ctx.home);
      queueMicrotask(() => go(to, { replace: true })); return h('div', { class: 'page' });
    }
    case 'brain': return renderBrain(ctx);
    case 'skills': return renderSkills(ctx);
    case 'runs': return renderRuns(ctx);
    case 'app': return renderApp(ctx);
    case 'playground': return renderPlayground(ctx);
    case 'workflow': return renderWorkflow(ctx);
    case 'testing': return renderTesting(ctx) ?? missing();
    default: return missing();
  }
}

function renderDrawer(route) {
  const key = route.panel ? `${route.project}/${route.panel.kind}/${route.panel.id ?? ''}` : null;
  if (!key || !route.project || !['overview', 'start', 'settings', 'soon', 'workflow', 'testing', 'brain', 'skills', 'runs', 'app'].includes(route.page) || (route.page === 'workflow' && CANVAS_PANELS.includes(route.panel.kind))) {
    if (lastPanelKey) {
      clear($drawer);
      const back = panelOpener ? document.querySelector(panelOpener) : null;
      panelOpener = null;
      if (back) back.focus({ preventScroll: true });
    }
    lastPanelKey = null;
    return;
  }
  const ctx = context(route);
  // Back to an address of a thread that was deleted, in a project that has none now: the page without the drawer, and no new thread is made of it
  if (route.panel.kind === 'agent' && ctx.p && !threadsOf(ctx.d, ctx.p.id).length) { clear($drawer); queueMicrotask(() => go(withoutPanel(route), { replace: true })); return; }
  const act = document.activeElement;
  const drawerFocus = act && $drawer.contains(act) && act.id ? { id: act.id, sel: 'selectionStart' in act ? [act.selectionStart, act.selectionEnd] : null } : null;
  const { kind, title, body, tag, wide } = route.panel.kind === 'agent' ? agentDrawer(ctx, route.panel.id) : renderEvidence(ctx, route.panel);
  const isNew = key !== lastPanelKey;
  const scroll = $drawer.querySelector('.drawer-b')?.scrollTop ?? 0;
  const el = h('aside', { class: `drawer ${wide ? 'drawer-agent' : ''} ${isNew && !lastPanelKey ? 'enter' : ''}`, role: 'dialog', 'aria-modal': 'false', 'aria-labelledby': 'drawer-title' },
    h('div', { class: 'drawer-h' },
      h('div', { class: 'grow' }, h('div', { class: 'kind' }, kind, tag ?? null), h('h2', { id: 'drawer-title', tabindex: '-1' }, title)),
      h('button', { type: 'button', class: 'icon-btn', 'aria-label': w('ev.close'), title: `${w('ev.close')} (Esc)`, onClick: closePanel }, icon('close'))),
    h('div', { class: 'drawer-b' }, body));
  fill($drawer, el);
  if (isNew) {
    el.querySelector('#drawer-title').focus({ preventScroll: true });
  } else {
    if (!wide) el.querySelector('.drawer-b').scrollTop = scroll;
    // the drawer is drawn again on every change: the field being typed in keeps its focus and place
    if (drawerFocus) { const f = document.getElementById(drawerFocus.id); if (f) { f.focus({ preventScroll: true }); if (drawerFocus.sel && 'setSelectionRange' in f) try { f.setSelectionRange(...drawerFocus.sel); } catch { /* not text */ } } }
  }
  lastPanelKey = key;
}

// what stands where a page could not be drawn: which one, that nothing is lost, and two ways on. The reason in the words of the program stays folded
function brokenPage(route, e) {
  const back = data().companies.some((c) => c.id === route.company) && route.project ? url.page(route.company, route.project) : null;
  return h('div', { class: 'page' }, h('section', { class: 'page-broken', id: 'page-broken', role: 'alert' }, h('h1', { tabindex: '-1' }, w('er.title', { page: pageName(route) || w('er.page') })), h('p', null, w('er.body')),
    h('div', { class: 'actions' }, btn(w('er.retry'), { kind: 'primary', icon: 'reset', id: 'page-retry', onClick: retry }), back && route.page !== 'overview' ? btn(w('er.overview'), { id: 'page-overview', href: back }) : btn(w('er.projects'), { id: 'page-overview', href: url.projects(data().company) })),
    h('details', { class: 'small' }, h('summary', null, w('er.details')), h('code', null, String(e?.message ?? e)))));
}
const retry = () => { window.dispatchEvent(new Event('studio:again')); render(); };
// A redraw asked for while one is being made (a field that fires change on blur as it is taken away) waits for it to end.
let rendering = false;
let again = false;
function render() {
  if (rendering) { again = true; return; }
  rendering = true;
  try { draw(); } finally { rendering = false; }
  if (again) { again = false; queueMicrotask(render); }
}

function draw() {
  let route = parse();
  if (route.page === 'home') { go(url.projects(data().company), { replace: true }); return; }
  closePop();
  const pageKey = `${route.page}/${route.company}/${route.project ?? ''}/${route.sub ?? ''}/${route.mode ?? ''}`;
  const samePage = pageKey === lastPageKey;
  const scroll = $main.scrollTop;
  const active = document.activeElement;
  const focusId = active && $main.contains(active) ? active.id : null;
  const sel = focusId && 'selectionStart' in active ? [active.selectionStart, active.selectionEnd] : null;
  // each part by itself: a page that cannot be drawn leaves the bar, the menu and the panel at work
  drawParts([
    ['the top bar', () => renderTop(route)],
    ['the menu', () => renderNav(route)],
    ['the page', () => { const page = renderPage(route); fill($main, page); settle(page); }, (e) => { fill($main, brokenPage(route, e)); $main.scrollTop = 0; lastPageKey = pageKey; }],
    ['the panel', () => renderDrawer(route), () => { lastPanelKey = null; fill($drawer, h('aside', { class: 'drawer', role: 'dialog', 'aria-label': w('er.panel') }, h('div', { class: 'drawer-h' }, h('div', { class: 'grow' }, h('h2', { id: 'drawer-title', tabindex: '-1' }, w('er.panel'))), h('button', { type: 'button', class: 'icon-btn', 'aria-label': w('ev.close'), onClick: closePanel }, icon('close'))), h('div', { class: 'drawer-b' }, btn(w('er.retry'), { id: 'panel-retry', onClick: retry })))); }],
  ]);
  function settle(page) {
    if (samePage) {
      $main.scrollTop = scroll;
      if (focusId) {
        const el = document.getElementById(focusId);
        if (el) { el.focus({ preventScroll: true }); if (sel && 'setSelectionRange' in el) try { el.setSelectionRange(...sel); } catch { /* not a text field */ } }
      }
    } else {
      $main.scrollTop = 0;
      const kept = page.restore?.();
      if (!kept && !route.panel && lastPageKey !== null) ($main.querySelector('h1[tabindex]') ?? $main).focus({ preventScroll: true });
    }
    lastPageKey = pageKey;
  }
}

// ---------- wiring ----------
window.addEventListener('studio:redraw', () => render()); // a view's own fold or field that is not stored
window.addEventListener('hashchange', () => { prevHash = lastHash; lastHash = location.hash; render(); });
subscribe((change) => {
  if (change.type === 'ui' && change.patch && 'theme' in change.patch) applyTheme();
  render();
  if (change.undoable && change.label) toast(change.label.charAt(0).toUpperCase() + change.label.slice(1), { undo: doUndo });
});
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => { if (!ui().theme) { applyTheme(); renderTop(parse()); } });

document.addEventListener('keydown', (e) => {
  const typing = e.target.closest?.('input, textarea, select, [contenteditable]');
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
    e.preventDefault();
    const btn = $top.querySelector('.crumb-btn.pj');
    if (btn) openProjectSwitcher(btn, parse());
    return;
  }
  if ((e.metaKey || e.ctrlKey) && !e.shiftKey && e.key.toLowerCase() === 'z' && !typing) { e.preventDefault(); doUndo(); return; }
  if ((e.metaKey || e.ctrlKey) && ((e.shiftKey && e.key.toLowerCase() === 'z') || (!e.shiftKey && e.key.toLowerCase() === 'y')) && !typing) { e.preventDefault(); doRedo(); return; }
  if (e.key === 'Escape') {
    if (closePop()) { e.preventDefault(); return; }
    if (closePanel()) { e.preventDefault(); return; }
    if ($app.classList.contains('nav-open')) { $app.classList.remove('nav-open'); return; }
    // an item opened from a step's chip: Esc goes back to that step, wherever the focus is
    const r = parse();
    if (r.page === 'workflow' && r.wf?.res && r.wf.step && !e.defaultPrevented) { e.preventDefault(); go(url.wf(r.company, r.project, { fold: r.wf.fold, step: r.wf.step })); }
  }
});

render();
