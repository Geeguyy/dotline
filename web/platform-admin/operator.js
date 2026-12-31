// The test page of RUNTIME-CONTRACT.md: the engineer types the code of the owner here, and sees what would answer them. It uses only the three addresses of the contract, until Engineering has a place of its own for them.
import { fill, h } from './ui/dom.js';
import { icon, mark } from './ui/icons.js';
import { api, signedIn } from './api.js';
import { positionsTable } from './pages/ai.js';
import { btn, card, note } from './ui/parts.js';
import { w } from './words.js';

const main = document.getElementById('main'), S = { me: null, options: null, now: null, error: null, joined: false };
const err = (text) => note('bad', text);
async function enter(me) { S.me = me; S.error = null; S.now = null; signedIn(me.id); await look(); }
async function look() { if (S.me.role === 'builder') try { S.now = await api('GET', '/api/ai/runtime'); S.why = null; } catch (e) { S.now = null; S.why = e.message; } draw(); }
async function leave() { await api('POST', '/api/logout', {}).catch(() => {}); signedIn(null); S.me = null; S.now = null; S.joined = false; draw(); }
const failed = (e) => { S.error = e.message; draw(); };

function signIn() {
  const user = h('input', { class: 'input', id: 'op-user', autocomplete: 'username' }), pass = h('input', { class: 'input', id: 'op-pass', type: 'password', autocomplete: 'current-password' });
  return card(w('aic.eng.title'), w('aic.eng.signIn'), h('div', { class: 'pad0 stack' }, S.error ? err(S.error) : null,
    S.options?.trial ? h('div', { class: 'actions' }, S.options.accounts.filter((a) => a.role === 'builder').map((a) => btn(w('aic.eng.trial', { name: a.displayName }), { id: `as-${a.username}`, onClick: () => api('POST', '/api/login/trial', { username: a.username }).then(enter, failed) }))) : null,
    h('form', { class: 'stack', onSubmit: (e) => { e.preventDefault(); api('POST', '/api/login', { username: user.value, password: pass.value }).then(enter, failed); } }, h('div', { class: 'field' }, h('label', { for: 'op-user' }, w('sign.user')), user), h('div', { class: 'field' }, h('label', { for: 'op-pass' }, w('sign.pass')), pass), h('div', { class: 'actions' }, h('button', { type: 'submit', class: 'btn' }, w('sign.go'))))));
}
function join() {
  const code = h('input', { class: 'input', id: 'op-code', autocomplete: 'off', spellcheck: 'false', 'aria-describedby': 'op-code-h' });
  return card(w('aic.eng.code'), S.why, h('form', { class: 'pad0 stack', onSubmit: (e) => { e.preventDefault(); api('POST', '/api/ai/operator', { code: code.value }).then((x) => { S.now = x; S.error = null; S.joined = true; draw(); }, failed); } }, S.error ? err(S.error) : null,
    h('div', { class: 'field' }, h('label', { for: 'op-code' }, w('aic.eng.code')), code, h('span', { class: 'help', id: 'op-code-h' }, w('aic.eng.codeHelp'))), h('div', { class: 'actions' }, h('button', { type: 'submit', class: 'btn primary', id: 'op-join' }, w('aic.eng.join')))));
}
function draw() {
  fill(main, h('div', { class: 'page pa op-page' }, h('div', { class: 'pa-head' }, h('div', { class: 'grow' }, h('div', { class: 'head op-head' }, mark(), h('h1', { tabindex: '-1' }, w('aic.eng.title'))), h('p', { class: 'lead' }, w('aic.eng.lead')))),
    S.me ? h('p', { class: 'ink2 op-who' }, icon('person', 's16'), `${w('aic.eng.who')} ${S.me.displayName}`, btn(w('aic.eng.other'), { kind: 'sm', id: 'op-leave', onClick: leave })) : null,
    !S.me ? signIn() : S.me.role !== 'builder' ? note('wait', w('aic.eng.only')) : S.now ? [S.joined ? note('good', w('aic.eng.joined')) : null, card(w('aic.set'), w('aic.setSub', { n: S.now.set }), positionsTable(S.now.positions), { side: btn(w('aic.refresh'), { kind: 'sm', id: 'op-refresh', onClick: look }) })] : join()));
}
try { S.options = await api('GET', '/api/login/options'); } catch (e) { S.error = e.message; }
try { await enter(await api('GET', '/api/me')); } catch { S.me = null; draw(); }
