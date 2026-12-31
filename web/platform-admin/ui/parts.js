// Small parts used on more than one page: buttons, states, results, times, a dialog that keeps the focus.
import { h, fill } from './dom.js';
import { icon } from './icons.js';
import { howMany, w } from '../words.js';
import { ranHere, runAgent, url } from '../model.js';

export function btn(label, { kind = '', icon: ic, onClick, href, ...rest } = {}) {
  const kids = [ic ? icon(ic, 's16') : null, label];
  if (href) return h('a', { class: `btn ${kind}`, href, ...rest }, kids);
  return h('button', { type: 'button', class: `btn ${kind}`, onClick, ...rest }, kids);
}
const LOOK = { inuse: ['ok', 'good'], imported: ['attach', 'accent'], shelf: ['archive', ''], available: ['attach', 'accent'], unapproved: ['draft', ''], withdrawn: ['undo', 'bad'], unfit: ['block', 'bad'], connected: ['ok', 'good'], stale: ['clock', 'wait'], not_connected: ['link', 'wait'], unauthorized: ['lock', 'bad'], unreachable: ['fail', 'bad'], contract_mismatch: ['block', 'bad'], bad_data: ['block', 'bad'], done: ['ok', 'good'], failed: ['fail', 'bad'], running: ['clock', 'wait'], refused: ['block', 'bad'], skipped: ['minus', ''], activated: ['release', 'good'], back: ['undo', 'wait'], imported2: ['attach', 'accent'], stopped: ['stop', 'bad'], resumed: ['ok', ''], connect: ['ok', 'good'], replace: ['lock', 'accent'], switch: ['link', 'accent'], forget: ['link', 'wait'] };
/** one state, one word, one look: a dot and the word on a light tint */
export const chip = (state, word, title) => h('span', { class: `chip ${(LOOK[state] ?? ['', ''])[1]}`, title }, h('i', { class: 'dot', 'aria-hidden': 'true' }), word);
export const stateChip = (s) => chip(s, w(`state.${s}`), w(`stateTip.${s}`));
/** who answered, always named: real, recorded, simulated, made up */
export const kindTag = (kind) => (kind === 'none' ? null : h('span', { class: `tag ${kind === 'real' ? 'real' : ['code', 'unknown'].includes(kind) ? 'plain' : ''}`, title: w(`evTip.${kind}`) }, w(`ev.${kind}`)));
export const result = (e) => (e.kind === 'none' ? h('span', { class: 'muted' }, e.text) : h('span', { class: 'result' }, h('span', { class: 'num' }, e.text), kindTag(e.kind)));
export const kv = (rows, cls = '') => h('dl', { class: `kv ${cls}` }, rows.filter(Boolean).map(([k, v]) => [h('dt', null, k), h('dd', null, v ?? '—')]));
export const mono = (x) => h('code', { class: 'mono' }, x);

const day = (d) => d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }), clock = (d) => d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
export const at = (iso) => { if (!iso) return w('link.never'); const d = new Date(iso); return d.toDateString() === new Date().toDateString() ? clock(d) : `${day(d)}, ${clock(d)}`; };
export const time = (iso) => h('time', { datetime: iso, title: new Date(iso).toLocaleString('en-GB'), class: 'nowrap' }, at(iso));
/** with seconds, for one run */
export const timeS = (iso) => h('time', { datetime: iso, title: new Date(iso).toLocaleString('en-GB'), class: 'nowrap' }, `${day(new Date(iso))}, ${new Date(iso).toLocaleTimeString('en-GB')}`);
/** when it was last used, as closely as the server says it (model.js usedAt); null: still being read */
export const lastUsed = (u) => (u === null ? '…' : u.at ? time(u.at) : u.day ? h('time', { datetime: u.day, class: 'nowrap', title: w('use.dayTip') }, day(new Date(`${u.day}T12:00`))) : u.within ? w('use.within', { n: u.within }) : h('span', { class: 'muted' }, u.none ? w('use.none', { n: u.none }) : w('use.noRun')));
/** what ran in this app of one version, in words, and never a number of the Lab (model.js ranHere). A version from a Lab that has not run yet links to what the Lab proved */
export function ranWords(ctx, r) {
  const x = ranHere(ctx.runs, r), grey = (t) => h('span', { class: 'muted' }, t);
  if (!x) return grey(ctx.runsError ? w('here.unread') : '…');
  if (x.absent) return grey(w('here.absent'));
  if (!x.ran) return h('span', { class: 'ran-no' }, w(x.cut ? 'here.noneCut' : 'here.none'), r.src === 'lab' ? [' ', h('a', { href: url.agent(r, r.version, '&t=evidence') }, w('here.seeLab'))] : null);
  return x.n ? h('span', null, h('a', { href: `#/runs?agent=${encodeURIComponent(r.agent)}` }, howMany(x.n, 'run')), ` ${w('here.ofV', { v: r.version, real: x.real })} `, x.last.at ? time(x.last.at) : lastUsed(x.last)) : h('span', null, `${w('here.called')} `, lastUsed(x.last));
}
/** the versions that work and have not run here, one line each over a list of runs of other versions */
export const notRunNotes = (rows, runs) => rows.map((r) => { const others = ranHere(runs, r).others.map((o) => `v${o.version}`).join(', '); return note('wait', h('span', null, h('strong', null, w(r.approval?.scope === 'release' ? 'here.active' : 'here.activeTest', { who: `${runAgent(r)} v${r.version}` })), ' ', others ? `${w('here.below', { v: others })} ` : null, h('a', { href: url.agent(r, r.version, '&t=evidence') }, w('here.seeLab')))); });
export const dayOf = (iso) => day(new Date(`${iso}T12:00`));
export const took = (ms) => (ms === null || ms === undefined ? '—' : ms < 1000 ? `${ms} ms` : ms < 60_000 ? `${(ms / 1000).toFixed(1)} s` : `${Math.floor(ms / 60_000)} min ${Math.round((ms % 60_000) / 1000)} s`);

export const note = (tone, text, ...more) => h('div', { class: `note ${tone}`, role: tone === 'bad' ? 'alert' : null }, icon(tone === 'bad' ? 'warn' : tone === 'good' ? 'ok' : tone === 'wait' ? 'warn' : 'eye', 's16'), h('div', { class: 'grow' }, text), more);
export const empty = (title, sub, action) => h('div', { class: 'empty' }, h('strong', null, title), sub ? h('p', { class: 'small muted' }, sub) : null, action);
let again = null;
export const onRefresh = (f) => { again = f; };
/** the head of a page: title and state at the left, the command bar at the right with refresh as its last icon */
export const head = (title, lead, actions, extra) => h('div', { class: 'pa-head' }, h('div', { class: 'grow' }, h('div', { class: 'head' }, h('h1', { tabindex: '-1' }, title), extra), lead ? h('p', { class: 'lead' }, lead) : null), h('div', { class: 'actions' }, actions, again ? h('button', { type: 'button', class: 'btn sq', id: 'refresh', title: w('shell.refresh'), 'aria-label': w('shell.refresh'), onClick: (e) => { e.currentTarget.disabled = true; again(); } }, icon('reset', 's16')) : null));
/** the thin row under the head: what is true now. items: [tone, text, href] */
/** the name of a group over its rows in a table */
export const groupRow = (cols, name, n) => h('tr', { class: 'grp' }, h('th', { colspan: String(cols), scope: 'colgroup' }, name, ' ', h('span', { class: 'muted num' }, String(n))));
export const strip = (items) => h('div', { class: 'strip' }, items.map(([tone, text, href, title]) => h('a', { href, title }, h('i', { class: `dot ${tone}`, 'aria-hidden': 'true' }), h('span', null, text))));
/** a card with its title, one grey line and what stands at the right */
export const card = (title, sub, kids, { side, cls = '', ...more } = {}) => h('section', { class: `panel card ${cls}`, ...more }, h('div', { class: 'card-h' }, h('div', { class: 'grow' }, h('h2', null, title), sub ? h('p', { class: 'sub' }, sub) : null), side), kids);
/** a ring of counts: [[class, number]]; total in the middle */
export function ring(parts, total, label) {
  const R = 42, C = 2 * Math.PI * R; let at0 = 0;
  return h('svg:svg', { class: 'ring', viewBox: '0 0 110 110', role: 'img', 'aria-label': `${total} ${label}` }, h('svg:circle', { cx: 55, cy: 55, r: R, class: 'r0' }), parts.filter(([, n]) => n).map(([c, n]) => { const len = (n / total) * C, el = h('svg:circle', { cx: 55, cy: 55, r: R, class: `rs ${c}`, 'stroke-dasharray': `${Math.max(1, len - 1.5)} ${C}`, 'stroke-dashoffset': String(-at0), transform: 'rotate(-90 55 55)' }); at0 += len; return el; }), h('svg:text', { x: 55, y: 57, class: 'rn' }, String(total)), h('svg:text', { x: 55, y: 71, class: 'rl' }, label));
}
export const bar = (n, of, cls) => h('svg:svg', { class: 'bar', viewBox: '0 0 100 6', preserveAspectRatio: 'none', 'aria-hidden': 'true' }, h('svg:rect', { width: 100, height: 6, class: 'r0' }), n ? h('svg:rect', { width: String((n / of) * 100), height: 6, class: `rs ${cls}` }) : null);
/** text cut to one line; the whole of it on hover */
export const cut = (text, cls = '') => h('span', { class: `cut ${cls}`, title: text }, text);
/** where one is, with the way back */
export const crumbs = (up, here) => h('nav', { class: 'crumb2', 'aria-label': w('shell.where') }, up.map(([t, href]) => [h('a', { href }, t), icon('chevRight', 's16')]), h('span', { 'aria-current': 'page' }, here));
/** tabs that are addresses: [[id, href, word, chosen]] */
export const linkTabs = (label, tabs) => h('nav', { class: 'tabs flat', 'aria-label': label }, tabs.map(([id, href, t, on]) => h('a', { class: `tab ${on ? 'on' : ''}`, href, id: `tab-${id}`, 'aria-current': on ? 'page' : null }, t)));
/** a grid that scrolls inside its card, its head standing still */
export const grid = (table, cls = '') => h('div', { class: `table-wrap gridbox ${cls}`, tabindex: '0', role: 'region', 'aria-label': w('shell.table') }, table);
export const copyBtn = (text, what) => h('button', { type: 'button', class: 'icon-btn', 'aria-label': `${w('shell.copy')}: ${what}`, title: w('shell.copy'), onClick: async (e) => { const b = e.currentTarget; try { await navigator.clipboard.writeText(text); fill(b, icon('ok', 's16')); b.title = w('shell.copied'); } catch { b.title = w('shell.noCopy'); } } }, icon('copy', 's16'));
export const select = (id, value, options, onChange, more = {}) => h('select', { class: 'select', id, onChange: (e) => onChange(e.target.value), ...more }, options.map(([v, t, off]) => h('option', { value: v, selected: String(v) === String(value ?? ''), disabled: off }, t)));

/** a dialog over the page. draw(close) gives { body, actions }; the focus stays inside and goes back where it was */
export function dialog({ title, wide = false, draw }) {
  const back = document.activeElement?.id, host = document.getElementById('layer');
  const close = () => { scrim.remove(); document.removeEventListener('keydown', keys, true); (back && document.getElementById(back) ? document.getElementById(back) : document.querySelector('main h1'))?.focus({ preventScroll: true }); };
  const box = h('div', { class: `dialog ${wide ? 'wide' : ''}`, role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'dlg-t' });
  const scrim = h('div', { class: 'scrim', onPointerdown: (e) => { if (e.target === scrim) close(); } }, box);
  const again = (next) => { const id = document.activeElement?.id, p = (next ?? draw)(close, again); fill(box, h('h2', { id: 'dlg-t', tabindex: '-1' }, p.title ?? title), h('div', { class: 'dlg-b' }, p.body), h('div', { class: 'actions' }, p.actions)); (box.querySelector('[data-first]') || (id && box.querySelector(`#${CSS.escape(id)}`)) || box.querySelector('#dlg-t')).focus({ preventScroll: true }); };
  function keys(e) {
    if (e.key === 'Escape') { e.stopPropagation(); close(); return; }
    if (e.key !== 'Tab') return;
    const f = [...box.querySelectorAll('button:not([disabled]), a[href], input, select, summary')], i = f.indexOf(document.activeElement);
    if (e.shiftKey ? i <= 0 : i === f.length - 1) { e.preventDefault(); f.at(e.shiftKey ? -1 : 0)?.focus(); }
  }
  host.append(scrim); document.addEventListener('keydown', keys, true); again();
  return { close, again };
}
