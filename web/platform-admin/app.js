// The shell: who is here, the bar, the menu, the page of the address. Everything a page shows comes from readAll (api.js); a press reads it all again.
import { h, fill } from './ui/dom.js';
import { icon, mark, word } from './ui/icons.js';
import { closePop, toast } from './ui/overlays.js';
import { api, readAll, readRuns, signedIn, whenSignedOut } from './api.js';
import { peopleOf, registryRows, slimTeam, teamInUse } from './model.js';
import { ROLES, w } from './words.js';
import { at, btn, empty, note, onRefresh } from './ui/parts.js';
import { overview } from './pages/overview.js';
import { current, EVERY_MS, redrawHealth } from './pages/health.js';
import { readHealth } from './api.js';
import { mapPage } from './pages/map.js';
import { registry } from './pages/registry.js';
import { lab } from './pages/lab.js';
import { ai } from './pages/ai.js';
import { runs } from './pages/runs.js';
import { settings } from './pages/settings.js';
import { signIn } from './pages/signin.js';

const $ = (id) => document.getElementById(id), $app = $('app'), KEY = 'dotline.platform-admin.', OLDER = 'touchstone.platform-admin.'; // OLDER: what was kept before the app had its name of now
const store = { get: (k) => { try { return JSON.parse(localStorage.getItem(KEY + k) ?? localStorage.getItem(OLDER + k)); } catch { return null; } }, set: (k, v) => { try { localStorage.setItem(KEY + k, typeof v === 'string' ? v : JSON.stringify(v)); } catch { /* storage is off */ } } };
const MENU = [['agents', [['overview', 'overview'], ['map', 'workflow'], ['registry', 'archive']]], ['source', [['lab', 'link'], ['ai', 'brain']]], ['records', [['runs', 'pulse']]], ['platform', [['settings', 'settings']]]];
const PAGES = { overview, map: mapPage, registry, lab, ai, runs, settings };
const S = { me: null, options: null, d: null, error: null, busy: false, runs: null, runsError: null, health: null, notOwner: null, ui: {} };

function parse() {
  const [p, search = ''] = location.hash.replace(/^#\/?/, '').split('?'), parts = p.split('/').filter(Boolean).map((x) => { try { return decodeURIComponent(x); } catch { return x; } });
  return { page: parts[0] ?? 'overview', parts: parts.slice(1), q: Object.fromEntries(new URLSearchParams(search)) };
}
const go = (hash, { replace = false } = {}) => { if (location.hash === hash) render(); else if (replace) location.replace(hash); else location.hash = hash; };

// ---------- reading ----------
function took(d) {
  S.d = d; S.error = null;
  if (!d.map.draft) store.set('team', slimTeam(d.map));
  const now = teamInUse(d.map, store.get('team')); d.team = now.positions; d.unsure = now.unsure; d.rows = registryRows(d.link, d.team); d.people = peopleOf(d.uses, d.map, S.me);
}
async function refresh() { S.busy = true; try { took(await readAll()); } catch (e) { S.error = e; } S.busy = false; render(); }
async function loadRuns() { if (!S.d) return; const agents = [...new Set([...Object.keys(ROLES).filter((r) => !r.startsWith('slot:')), ...S.d.rows.filter((r) => r.here).map((r) => r.agent)])]; try { S.runs = await readRuns(agents); S.runsError = null; } catch (e) { S.runsError = e; } render(); }
/** the health reading comes by itself: on the pages that say how the Lab is (Overview, Agent Map, Lab Connection), when one opens, every minute while the tab is seen, and when it is seen again. An answer that comes after a later question is dropped */
let healthNo = 0;
async function loadHealth() { if (!S.me || !['overview', 'map', 'lab'].includes(parse().page)) return; const no = ++healthNo; let next; try { next = { data: await readHealth(), error: null }; } catch (e) { next = { data: S.health?.data ?? null, error: e }; } if (no !== healthNo || !S.me) return; S.health = next; redrawHealth(S.health, loadHealth, S.d); }
/** a press: asks the server, reads everything again, says what happened. The error goes to whoever pressed */
async function press(method, path, body, said) { const r = await api(method, path, body); try { took(await readAll()); } catch (e) { S.error = e; } S.health = null; render(); loadHealth(); /* the reading from before the press does not speak for now */ const text = typeof said === 'function' ? said(r, S.d) : said; if (text) toast(text); return r; }
/** a press whose refusal is told in a toast, and changes nothing */
const tryPress = (...a) => press(...a).catch((e) => { toast(e.message); render(); });

// ---------- bar and menu ----------
function theme(to) { if (to) { document.documentElement.setAttribute('data-theme', to); try { localStorage.setItem(`${KEY}theme`, to); } catch { /* storage is off */ } } return document.documentElement.getAttribute('data-theme'); }
function drawTop(route) {
  const dark = theme() === 'dark', name = w(`menu.${PAGES[route.page] ? route.page : 'overview'}`), full = S.me?.displayName ?? '';
  fill($('topbar'),
    S.me ? h('button', { type: 'button', class: 'tb-btn menu-toggle', id: 'menu-btn', 'aria-label': w('shell.menu'), 'aria-expanded': $app.classList.contains('nav-open') ? 'true' : 'false', onClick: () => { $app.classList.toggle('nav-open'); drawTop(parse()); if ($app.classList.contains('nav-open')) $('nav').querySelector('a')?.focus(); } }, icon('menu')) : null,
    h('a', { class: 'brand', href: '#/overview' }, mark(), word()),
    h('div', { class: 'crumbs' }, h('span', { class: 'sep', 'aria-hidden': 'true' }, '/'), h('span', { class: `crumb-area ${S.me ? '' : 'last'}` }, w('app.area')), S.me ? [h('span', { class: 'sep co', 'aria-hidden': 'true' }, '/'), h('span', { class: 'crumb-page' }, name)] : null),
    h('span', { class: 'spacer' }),
    h('button', { type: 'button', class: 'tb-btn', id: 'theme-btn', 'aria-label': w(dark ? 'shell.toLight' : 'shell.toDark'), title: w(dark ? 'shell.toLight' : 'shell.toDark'), onClick: () => { theme(dark ? 'light' : 'dark'); render(); } }, icon(dark ? 'sun' : 'moon')),
    S.me ? h('a', { class: 'avatar', href: '#/settings', title: full, 'aria-label': full }, full.split(/\s+/).map((x) => x[0]).slice(0, 2).join('')) : null);
}
function drawNav(route) {
  const item = (page, ic) => h('a', { class: `nav-item ${route.page === page ? 'on' : ''}`, href: `#/${page}`, title: w(`menu.${page}`), 'aria-current': route.page === page ? 'page' : null, onClick: () => $app.classList.remove('nav-open') }, icon(ic), h('span', { class: 'label' }, w(`menu.${page}`)), page === 'map' && S.d?.map.draft ? h('span', { class: 'cp' }, 'Draft') : null);
  const folded = store.get('folded') === true;
  $app.classList.toggle('folded', folded); $app.classList.toggle('out', !S.me);
  fill($('nav'), S.me ? [MENU.map(([g, items]) => h('div', { class: 'nav-g' }, h('div', { class: 'nav-gh' }, h('span', null, w(`group.${g}`))), items.map(([p, ic]) => item(p, ic)))), h('div', { class: 'nav-end' }, S.me.operator ? h('button', { type: 'button', class: 'nav-item', id: 'to-engineering', title: w('shell.toEngineering'), onClick: toEngineering }, icon('workflow'), h('span', { class: 'label' }, w('shell.toEngineering'))) : null, h('button', { type: 'button', class: 'nav-item fold-btn', id: 'fold-btn', title: w(folded ? 'shell.unfold' : 'shell.fold'), 'aria-label': w(folded ? 'shell.unfold' : 'shell.fold'), onClick: () => { store.set('folded', !folded); render(); } }, icon(folded ? 'unfold' : 'fold'), h('span', { class: 'label' }, w('shell.fold'))))] : null);
}

// ---------- the page ----------
const loading = () => h('div', { class: 'page', 'aria-busy': 'true' }, h('p', { class: 'muted loading', role: 'status' }, w('shell.loading')));
const failed = (e, again) => h('div', { class: 'page' }, h('div', { class: 'panel' }, empty(w('shell.failed'), e.message, btn(w('shell.retry'), { kind: 'primary', icon: 'reset', id: 'retry', onClick: again }))));
function pageOf(route) {
  if (S.booting) return loading();
  if (!S.me) return S.error?.away ? failed(S.error, boot) : signIn({ options: S.options, notOwner: S.notOwner, operator: S.other, enter });
  if (!S.d) return S.error ? failed(S.error, () => { S.error = null; render(); refresh(); }) : loading();
  const draw = PAGES[route.page];
  if (!draw) return h('div', { class: 'page' }, h('div', { class: 'panel' }, empty(w('shell.missing'), null, btn(w('shell.toOverview'), { href: '#/overview' }))));
  const ctx = { route, d: S.d, me: S.me, runs: S.runs, runsError: S.runsError, ui: S.ui, health: S.health, lab: current(S.health)?.lab, loadHealth, loadRuns, press, tryPress, refresh, go, redraw: render, theme, leave, at };
  const el = draw(ctx);
  if (S.error) el.prepend(note('wait', w('shell.stale', { at: at(S.d.at), why: S.error.message }), btn(w('shell.retry'), { kind: 'sm', id: 'retry', onClick: refresh })));
  return el;
}
let last = null;
function render() {
  const route = parse(), key = `${route.page}/${route.parts.join('/')}`, main = $('main'), act = document.activeElement, keep = act && act !== document.body && !$('layer').contains(act) ? { id: act.id, sel: act.type === 'text' || act.type === 'search' ? [act.selectionStart, act.selectionEnd] : null } : null, top = main.scrollTop;
  closePop(); drawTop(route); drawNav(route);
  document.title = `${S.me ? `${w(`menu.${PAGES[route.page] ? route.page : 'overview'}`)} · ` : ''}dotline ${w('app.area')}`;
  fill(main, pageOf(route));
  main.querySelector('[data-after]')?.dispatchEvent(new Event('after'));
  if (key === last) { main.scrollTop = top; const el = keep?.id ? $(keep.id) : null; if (el) { el.focus({ preventScroll: true }); if (keep.sel) try { el.setSelectionRange(...keep.sel); } catch { /* not a text field */ } } }
  else { main.scrollTop = 0; if (last !== null) (main.querySelector('h1') ?? main).focus({ preventScroll: true }); }
  if (S.d) last = key;
}

// ---------- in and out ----------
// asked who is here only when somebody signed in before: else the first page would begin with a refusal
async function boot() {
  S.booting = !S.d; S.error = null; render();
  try { S.options = await api('GET', '/api/login/options'); if (!store.get('in') && !S.options.gated) { S.booting = false; S.me = null; render(); return; } await enter(await api('GET', '/api/me')); } catch (e) { S.booting = false; S.error = e.away ? e : null; S.me = null; render(); }
}
async function enter(me) { S.booting = false; if (me.role !== 'owner') { S.notOwner = me.displayName; S.other = me.operator === true; S.me = null; render(); return; } S.me = me; S.notOwner = null; S.other = false; S.d = null; store.set('in', true); signedIn(me.id); render(); loadHealth(); await refresh(); loadRuns(); }
/** the operator's other role: the same session, the page of Engineering */
const toEngineering = () => api('POST', '/api/session/role', { role: 'engineer' }).then(() => { signedIn(null); location.href = '/studio/'; }, (e) => toast(e.message));
async function leave() { await api('POST', '/api/logout', {}).catch(() => {}); signedIn(null); store.set('in', false); if (S.options?.gated) { location.href = '/login'; return; } S.me = null; S.d = null; S.runs = null; S.health = null; last = null; go('#/overview'); }
whenSignedOut(() => { signedIn(null); store.set('in', false); if (S.me && S.options?.gated) { location.reload(); return; } /* the server leads to the sign-in page */ if (S.me) { S.me = null; S.d = null; S.health = null; render(); } });
window.addEventListener('hashchange', () => { S.health = null; render(); loadHealth(); }); // coming back from another page, where something may have been pressed: the reading from before does not speak for now
setInterval(() => { if (!document.hidden) loadHealth(); }, EVERY_MS);
document.addEventListener('visibilitychange', () => { if (document.hidden) return; redrawHealth(S.health, loadHealth, S.d); loadHealth(); });
document.addEventListener('keydown', (e) => { if (e.key !== 'Escape' || e.defaultPrevented) return; if (closePop()) return; if ($app.classList.contains('nav-open')) { $app.classList.remove('nav-open'); drawTop(parse()); $('menu-btn')?.focus(); return; } const r = parse(); if (r.page === 'map' && r.q.at && !document.querySelector('.scrim')) { const id = `pos-${r.q.at}`; go('#/map'); (document.getElementById(id) ?? document.getElementById(`row-${r.q.at}`))?.focus(); } });
onRefresh(() => { if (S.d) { refresh(); loadRuns(); loadHealth(); } });
boot();
