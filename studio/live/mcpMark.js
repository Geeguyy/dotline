// MCP in the head of every page of a workspace: how this person's own connections stand, as the server has them from the rows of their calls. Nothing is guessed here and no AI is asked. It asks again calmly while the page
// is looked at, so a call shows without a reload. A connection is connected when a call with a key that is still good was answered; that a program is configured says nothing.
import { h } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { closePop, popover } from '../ui/overlays.js';
import { ago, dayTime } from '../ui/format.js';
import { url } from '../router.js';
import '../words.engineering.js';
import { w } from '../words.js';
import { api } from './api.js';

const EVERY = 12_000; let data = null, bad = false, asked = 0, asking = false, timer = null;
/** one word for all of them. null: not read yet */
export function standOfMcp(x, failed = false) {
  if (!x) return failed ? { key: 'unread', n: 0 } : null; const of = (s) => x.connections.filter((c) => c.state === s).length, n = of('connected'); if (x.running) return { key: 'running', n: x.running };
  return n ? { key: 'connected', n } : of('waiting') ? { key: 'waiting', n: 0 } : !x.connections.length ? { key: 'none', n: 0 } : { key: x.connections[0].state, n: 0 }; // none is open: how the newest of them ended
}
/** whether the person's own AI is connected. null: not read yet */
export const mcpOn = () => { const s = standOfMcp(data, bad); return !s || s.key === 'unread' ? null : ['connected', 'running'].includes(s.key); };
export const mcpWords = (s) => (s ? w(`mk.${s.key}`, { n: s.n }) : w('mk.reading'));
const DOT = { connected: 'good', running: 'accent', expired: 'wait', revoked: 'wait', unread: 'wait' };
function paint() { const s = standOfMcp(data, bad), el = document.getElementById('mcp-mark'); if (!el) return; el.dataset.state = s?.key ?? 'reading'; el.querySelector('.mk-t').textContent = mcpWords(s); el.querySelector('.mk-d').className = `mk-d ${DOT[s?.key] ?? ''}`; el.title = `MCP · ${mcpWords(s)}`; }
async function read() {
  if (asking) return; asking = true; const was = mcpOn();
  try { data = await api('GET', '/api/my/connections'); bad = false; } catch { bad = true; data = null; } finally { asking = false; asked = Date.now(); } // what was read before is no word about now
  paint(); arm(); if (was !== mcpOn()) window.dispatchEvent(new Event('studio:load')); // a page that says “not connected” is drawn again
}
function arm() { clearTimeout(timer); timer = setTimeout(() => { if (!document.getElementById('mcp-mark')) return; if (document.hidden) arm(); else void read(); }, EVERY); }
if (typeof document !== 'undefined') document.addEventListener('visibilitychange', () => { if (!document.hidden && document.getElementById('mcp-mark') && Date.now() - asked > 2000) void read(); });
/** the page of the connections read them just now */
export function mcpRead(x) { data = x; bad = false; asked = Date.now(); paint(); arm(); }

export const accessWords = (c) => [[c.engineering && w('mc.engineering'), c.execution && w('mc.execution'), c.brain && w('mc.brain')].filter(Boolean).join(', '), c.every ? w('mc.all') : c.projects.map((p) => p.name).join(', ')].filter(Boolean).join(' · ');
function open(anchor, company) {
  const all = data?.connections ?? [], live = all.filter((c) => ['connected', 'waiting'].includes(c.state)), rows = (live.length ? live : all.slice(0, 1)).slice(0, 4), here = location.hash.startsWith('#/c/') && !/^#\/c\/[^/]+\/connect/.test(location.hash) ? location.hash : null;
  popover(anchor, h('div', { class: 'mk-pop', role: 'dialog', 'aria-label': w('mc.title'), tabindex: '-1' }, h('h3', null, w('mc.title')), bad ? h('p', { role: 'alert' }, w('mk.unreadWhy')) : null,
    rows.map((c) => h('section', { 'data-connection': c.id }, h('div', { class: 'mk-h' }, h('b', null, c.label), h('span', { class: `chip ${c.state === 'connected' ? 'good' : ''}` }, w(`mc.${c.state}`))), h('dl', { class: 'cs-kv' }, [['client', c.last?.client ?? w('mk.noClient')], ['access', accessWords(c)], ['last', c.last ? h('span', { title: dayTime(c.last.at) }, `${ago(c.last.at)} · ${c.last.tool}`) : w('mc.never')]].map(([k, v]) => [h('dt', null, w(k === 'client' ? 'mk.client' : `mc.c.${k}`)), h('dd', null, v)])))),
    !bad && data && !all.length ? h('p', { class: 'ink2' }, w('mk.noneWhy')) : null, live.length > 4 ? h('p', { class: 'small muted' }, w('mk.more', { n: live.length - 4 })) : null,
    h('a', { class: 'btn sm', id: 'mcp-manage', href: url.connect(company, here), onClick: () => closePop() }, w('mk.manage'))), { align: 'right' }).focus?.({ preventScroll: true });
}
export function mcpMark(company) {
  const s = standOfMcp(data, bad); if (Date.now() - asked > EVERY) queueMicrotask(() => void read()); else arm();
  return h('button', { type: 'button', class: 'mk', id: 'mcp-mark', 'data-state': s?.key ?? 'reading', 'aria-haspopup': 'dialog', 'aria-expanded': 'false', title: `MCP · ${mcpWords(s)}`, onClick: (e) => open(e.currentTarget, company) }, h('span', { class: `mk-d ${DOT[s?.key] ?? ''}`, 'aria-hidden': 'true' }), h('span', { class: 'mk-l' }, 'MCP'), h('span', { class: 'mk-s', 'aria-hidden': 'true' }, '·'), h('span', { class: 'mk-t' }, mcpWords(s)));
}
