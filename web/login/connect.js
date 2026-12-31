// The last step of setup: the person's own Claude or Codex, or neither for now. It is the AI Connection of Platform Admin in short: the same addresses, words and states, all of them the server's (server/ai/connection.ts). Opening it asks no AI and opens no sign-in.
import { fill, h } from '/platform-admin/ui/dom.js';
import { icon } from '/platform-admin/ui/icons.js';
import { btn, note, time } from '/platform-admin/ui/parts.js';
import { api, signedIn, whenSignedOut } from '/platform-admin/api.js';
import { waysOn } from '/platform-admin/model.js';
import { AT, TONE, WAITS } from '/platform-admin/pages/ai.js';
import { w } from '/platform-admin/words.js';
import { away, enter, top } from './parts.js';

const main = document.getElementById('main'), said = h('p', { class: 'sr', role: 'status' }), GUIDE = { claude: 'https://code.claude.com/docs/en/setup', codex: 'https://developers.openai.com/codex/cli' };
const list = h('div', { class: 'ai-list' }), foot = h('div', { class: 'ai-foot' }), joined = (p) => ['connected', 'by_hand'].includes(p.state);
let me = null, data = null, busy = false, error = null, timer = null, no = 0, pressed = null;

function took(next) {
  for (const p of next.providers) { const was = data?.providers.find((x) => x.id === p.id)?.state; if (was && was !== p.state) fill(said, `${p.name}: ${w(`aic.st.${p.state}`)}`); }
  const same = !error && JSON.stringify({ ...data, at: 0 }) === JSON.stringify({ ...next, at: 0 });
  data = next; error = null; if (!same) draw(); // nothing new: what somebody has in hand stands still
}
function read(soon = 0) {
  const mine = ++no; clearTimeout(timer);
  timer = setTimeout(async () => { try { const next = await api('GET', AT); if (mine === no) took(next); } catch (e) { if (mine === no) { error = { text: e.message }; draw(); } } if (mine === no && data?.providers.some((p) => WAITS.includes(p.state))) read(1200); }, soon);
}
async function press(id, path, body) {
  busy = true; pressed = `ai-${id}`; no += 1; clearTimeout(timer); error = null; draw();
  try { const next = await api('POST', `${AT}/${path}`, body); busy = false; data = { ...data, at: null }; took(next); } catch (e) { busy = false; error = { id, text: e.message }; draw(); }
  if (!error) read(300);
}
function provider(p) {
  const s = p.state, act = (word, path, more = {}, kind = data.providers.some(joined) ? '' : 'primary') => btn(w(`aic.${word}`), { kind, id: `${p.id}-${word}`, disabled: busy, 'aria-label': `${w(`aic.${word}`)}, ${p.name}`, onClick: () => press(p.id, path, { provider: p.id, ...more }) });
  const buttons = { connect: () => act('connect', 'connect'), reconnect: () => act('reconnect', 'connect', { again: true }), cancel: () => act('cancel', 'cancel', {}, '') }, ways = joined(p) ? [] : waysOn(s, p.bound).filter((x) => buttons[x]).map((x) => buttons[x]());
  if (['not_installed', 'check_failed', 'hand_missing'].includes(s)) ways.push(btn(w('aic.refresh'), { id: `${p.id}-refresh`, disabled: busy, onClick: () => press(p.id, 'refresh', {}) }));
  return h('section', { class: 'ai-one', id: `ai-${p.id}`, 'data-state': s, 'aria-labelledby': `ai-${p.id}-h` }, h('div', { class: 'ai-h' }, h('h2', { id: `ai-${p.id}-h` }, p.name), h('span', { class: `chip ${TONE[s] ?? ''}` }, h('i', { class: 'dot', 'aria-hidden': 'true' }), w(`aic.st.${s}`))),
    h('p', { class: 'sub' }, w(`aic.about.${p.id}`)), h('p', { class: 'ink2' }, s === 'unsupported' ? w(`aic.unsupported.${p.id}`) : w(`aic.say.${s}`), s === 'not_installed' ? [' ', h('a', { href: GUIDE[p.id], target: '_blank', rel: 'noopener noreferrer' }, `How to install ${p.name}`)] : null, p.login ? [' ', w('aic.until'), ' ', time(p.login.until), '.'] : null),
    p.ended ? note('wait', w(`aic.ended.${p.ended}`)) : null, error?.id === p.id ? note('bad', error.text) : null, ways.length ? h('div', { class: 'actions' }, ways) : null);
}
function draw() {
  const had = document.activeElement, title = main.querySelector('h1'), held = list.contains(had) ? had.closest('.ai-one')?.id : had === title || had === document.body ? pressed : null, id = had?.id, some = data?.providers.some(joined);
  fill(list, data ? data.providers.map(provider) : error ? null : h('p', { class: 'muted loading', role: 'status' }, w('shell.loading')), error && !error.id ? [note('bad', error.text), btn(w('shell.retry'), { id: 'ai-again', onClick: () => read() })] : null);
  fill(foot, some ? null : h('p', { class: 'help' }, 'You can do this later in Platform Admin, AI Connection.'), h('button', { type: 'button', class: `btn go ${some ? 'primary' : ''}`, id: 'door-go', onClick: () => enter(me) }, some ? 'Enter dotline' : 'Skip for now'));
  // the button that was pressed may be gone or closed now: the focus stays with its provider, else it goes to the way on
  if (held || id === 'door-go') { const free = (x) => (x && x !== title && !x.disabled ? x : null); (free(document.getElementById(id)) ?? document.getElementById(held)?.querySelector('button:not([disabled])') ?? (busy ? title : document.getElementById('door-go'))).focus({ preventScroll: true }); }
  if (!busy) pressed = null;
}
async function open() {
  try { me = await api('GET', '/api/me'); } catch (e) { if (e.status !== 401) away(e, open); return; }
  if (me.role !== 'owner') { await enter(me).catch(() => location.replace('/login')); return; }
  signedIn(me.id); document.title = 'dotline · Connect your AI';
  fill(main, h('section', { class: 'door wide' }, top('Connect your AI', 'dotline works with your own Claude or Codex. One is enough.', 4), list, foot, said));
  draw(); main.querySelector('h1').focus(); read();
}
whenSignedOut(() => location.replace('/login'));
open();
