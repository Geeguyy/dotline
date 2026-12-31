// Workspace Settings · MCP Connections: a person connects their own Claude Code or Codex once, in three steps. The key is shown one time, in the command they copy; nothing is written into their own programs from here.
// "Connected" is what the server saw: a program that shook hands and read something. The page asks again every few seconds while one waits.
import { h, fill } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { btn, soonTag } from '../ui/parts.js';
import { confirmDialog, toast } from '../ui/overlays.js';
import { ago, dayTime } from '../ui/format.js';
import { api } from '../live/api.js';
import { url } from '../router.js';
import '../words.engineering.js';
import { w } from '../words.js';
import { accessWords, mcpRead } from '../live/mcpMark.js';

const quote = (x) => `"${x.replace(/(["\\`])/g, '\\$1')}"`;
/** the command of the program itself (claude mcp add, codex mcp add) with the bridge of this app */
export function commandOf(client, { key, connect }) {
  return client === 'codex' ? `codex mcp add dotline --env DOTLINE_URL=${connect.url} --env DOTLINE_MCP_KEY=${key} -- node ${quote(connect.script)}`
    : `claude mcp add dotline --scope user --env DOTLINE_URL=${connect.url} --env DOTLINE_MCP_KEY=${key} -- node ${quote(connect.script)}`;
}
const TONE = { waiting: ['', 'clock'], connected: ['good', 'ok'], expired: ['', 'clock'], revoked: ['', 'stop'] }, mark = (state) => h('span', { class: `chip ${TONE[state][0]}`, 'data-state': state }, icon(TONE[state][1]), w(`mc.${state}`));
export function renderConnect({ route }) {
  const from = route.from ?? url.projects(route.company); let adding = false, seen = ''; // adding: the steps are open
  const page = h('div', { class: 'page measure mc' }), form = { client: 'claude', engineering: true, execution: false, brain: true, all: true, ids: new Set() }; let data = null, wrong = '', made = {}, busy = false; // made: the command of each program, until it is hidden: the other program is chosen without losing it
  const load = async (calm = false) => { try { data = await api('GET', '/api/my/connections'); wrong = ''; mcpRead(data); } catch (e) { wrong = e.status === 404 ? w('mc.old') : e.message; } const now = JSON.stringify([data, wrong, calm ? Math.floor(Date.now() / 60_000) : 0]); if (calm && now === seen) return; seen = now; draw(); }; // calm: nothing is drawn again for nothing
  async function make() {
    if (busy) return; busy = true; draw();
    try { const r = await api('POST', '/api/my/connections', { client: form.client, engineering: form.engineering, execution: form.execution, brain: form.brain && data.brain, projects: form.all ? 'all' : [...form.ids] }); made[form.client] = { text: commandOf(form.client, r), id: r.id }; } catch (e) { toast(e.message); }
    busy = false; await load(); document.getElementById('mc-copy')?.focus();
  }
  const step = (n, title, ...kids) => h('section', { class: 'mc-step', 'aria-labelledby': `mc-s${n}` }, h('span', { class: 'xt-n', 'aria-hidden': 'true' }, String(n)), h('div', {}, h('h3', { id: `mc-s${n}` }, title), kids));
  const choice = (type, name, id, on, set, text, sub, off = false) => h('label', { class: 'mc-pick', for: id }, h('input', { type, name, id, checked: on, disabled: off, onChange: (e) => { set(e.target.checked); draw(); } }), h('span', {}, text, sub ? h('span', { class: 'small muted' }, sub) : null));
  const tick = (key, off) => choice('checkbox', key, `mc-${key}`, form[key] && !off, (x) => { form[key] = x; }, h('b', {}, w(`mc.${key}`)), w(`mc.${key}What`), off);
  const access = (c) => { const [what, ...where] = accessWords(c).split(' · '); return [what, h('div', { class: 'small muted' }, where.join(' · '))]; };
  const revoke = (c) => confirmDialog({ title: w('mc.sure', { name: c.label }), body: w('mc.sureBody'), confirm: w('mc.revoke'), danger: true, onConfirm: async () => { try { await api('POST', `/api/my/mcp-keys/${c.id}/revoke`); for (const k of Object.keys(made)) if (made[k].id === c.id) delete made[k]; } catch (e) { toast(e.message); } await load(); } });
  const row = (c) => h('tr', { 'data-connection': c.id }, h('td', {}, h('b', {}, c.label), h('div', {}, mark(c.state), c.running ? h('span', { class: 'chip accent', 'data-running': c.running }, icon('pulse'), w('mk.runs')) : null)), h('td', {}, access(c)), h('td', {}, c.last ? [h('span', { title: dayTime(c.last.at) }, ago(c.last.at)), h('div', { class: 'small muted' }, `${c.last.tool} · ${c.last.client}`)] : h('span', { class: 'muted' }, w('mc.never'))), h('td', { class: 'nw' }, c.active ? h('span', { title: dayTime(c.active) }, ago(c.active)) : h('span', { class: 'muted' }, w('mc.never'))),
    h('td', { class: 'nw' }, c.expiresAt ? c.expiresAt.slice(0, 10) : '—'), h('td', {}, ['waiting', 'connected'].includes(c.state) ? btn(w('mc.revoke'), { kind: 'sm', onClick: () => revoke(c) }) : null));
  function draw() {
    const at = page.contains(document.activeElement) ? document.activeElement.id : null, shown = made[form.client], now = shown && data?.connections.find((c) => c.id === shown.id);
    const empty = data && !form.engineering && !form.execution && !(form.brain && data.brain), body = wrong ? h('section', { class: 'panel' }, h('p', { class: 'pad', role: 'alert' }, wrong)) : !data ? h('section', { class: 'panel' }, h('p', { class: 'pad muted', role: 'status' }, w('mc.loading'))) : [
      h('section', { class: 'panel', id: 'mc-list', 'aria-labelledby': 'mc-l' }, h('div', { class: 'panel-h' }, h('h2', { id: 'mc-l' }, w('mc.list'), h('span', { class: 'count' }, data.connections.length ? String(data.connections.length) : '')), h('span', { class: 'grow' }), adding ? null : btn(w('mk.add'), { kind: 'primary', icon: 'plus', id: 'mc-add', onClick: () => { adding = true; draw(); document.getElementById('mc-new')?.focus(); } })),
        data.connections.length ? h('table', { class: 'table' }, h('thead', {}, h('tr', {}, ['name', 'access', 'last', 'active', 'until'].map((k) => h('th', { scope: 'col' }, w(`mc.c.${k}`))), h('th', {}))), h('tbody', {}, data.connections.map(row))) : h('p', { class: 'pad muted' }, w('mc.none'))),
      adding ? h('section', { class: 'panel', 'aria-labelledby': 'mc-new' }, h('div', { class: 'panel-h' }, h('h2', { id: 'mc-new', tabindex: '-1' }, w('mk.add')), h('span', { class: 'grow' }), btn(w('mk.close'), { kind: 'sm', id: 'mc-close', onClick: () => { adding = false; draw(); document.getElementById('mc-add')?.focus(); } })),
        step(1, w('mc.s1'), h('div', { class: 'mc-two', role: 'radiogroup', 'aria-labelledby': 'mc-s1' }, [['claude', 'Claude Code'], ['codex', 'Codex']].map(([k, t]) => choice('radio', 'mc-client', `mc-${k}`, form.client === k, () => { form.client = k; }, h('b', {}, t))))),
        step(2, w('mc.s2'), h('div', { class: 'mc-list' }, tick('engineering'), tick('execution'), tick('brain', !data.brain)), h('h4', {}, w('mc.where')),
          h('div', { class: 'mc-list' }, choice('radio', 'mc-where', 'mc-every', form.all, () => { form.all = true; }, w('mc.all')), choice('radio', 'mc-where', 'mc-chosen', !form.all, () => { form.all = false; }, w('mc.some')),
            form.all ? null : h('div', { class: 'mc-ids' }, data.projects.map((p) => choice('checkbox', 'mc-p', `mc-p-${p.id}`, form.ids.has(p.id), (x) => { if (x) form.ids.add(p.id); else form.ids.delete(p.id); }, p.name)), h('p', { class: 'small muted' }, w('mc.someNote')))), h('p', { class: 'small ink2' }, w('mc.rule'))),
        step(3, w('mc.s3'), shown ? h('div', { id: 'mc-shown', class: 'mc-cmd' }, h('p', {}, w('mc.once')), h('pre', { class: 'code', tabindex: '0' }, shown.text), h('div', { class: 'actions' }, btn(w('mc.copy'), { kind: 'primary', icon: 'copy', id: 'mc-copy', onClick: async () => { try { await navigator.clipboard.writeText(shown.text); toast(w('mc.copied')); } catch { toast(w('mc.noCopy')); } } }), btn(w('mc.hide'), { id: 'mc-hide', onClick: () => { delete made[form.client]; draw(); } })), )
          : h('div', { class: 'mc-cmd' }, h('p', { class: 'muted' }, w('mc.before', { n: data.days })), btn(w('mc.make'), { kind: 'primary', id: 'mc-make', disabled: busy || empty || (!form.all && !form.ids.size && (form.engineering || form.execution)), onClick: make }))),
        step(4, w('mk.s4'), h('p', { class: shown ? '' : 'muted' }, w('mc.ask')), now ? h('p', { role: 'status', id: 'mc-now' }, mark(now.state), now.last ? h('span', { class: 'small muted' }, ` ${now.last.client} · ${now.last.tool}`) : null) : null)) : null];
    fill(page, h('div', { class: 'head' }, h('a', { class: 'icon-btn back', id: 'mc-back', href: from, 'aria-label': w(route.from ? 'mk.back' : 'ov.back'), title: w(route.from ? 'mk.back' : 'ov.back') }, icon('back')), h('div', {}, h('h1', { tabindex: '-1' }, w('mc.of')), h('p', { class: 'lead small' }, w('mc.lead')))),
      h('div', { class: 'settings-grid' }, h('nav', { class: 'subnav', 'aria-label': w('mc.of') }, h('span', { class: 'later', 'aria-disabled': 'true', title: w('soon.tip') }, w('mc.general'), soonTag()), h('a', { class: 'on', 'aria-current': 'page', href: url.connect(route.company, route.from) }, w('mc.title'))), h('div', { class: 'mc-main' }, body, h('p', { class: 'small muted' }, w('mc.apart')))));
    if (at) document.getElementById(at)?.focus({ preventScroll: true });
  }
  draw(); void load();
  let turn = 1; // every 4 seconds while a command waits to be run, else every 12
  const again = setInterval(() => { if (!page.isConnected) return clearInterval(again); if (!document.hidden && !document.querySelector('dialog[open], .pop') && !String(getSelection()) && (made[form.client] || turn++ % 3 === 0)) void load(true); }, 4000);
  return page;
}
