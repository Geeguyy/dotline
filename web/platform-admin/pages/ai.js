// AI Connection: a card for each provider, what would answer each position of the active set, and the one engineer account that may use it. Every state is the server's (server/ai/connection.ts). Reading this page, and Refresh, ask no AI and open no sign-in.
import { h } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { confirmDialog, toast } from '../ui/overlays.js';
import { modelEn, nameEn, w } from '../words.js';
import { api } from '../api.js';
import { roleName, waysOn } from '../model.js';
import { at, btn, card, dialog, empty, grid, head, kv, note, select, time } from '../ui/parts.js';

export const AT = '/api/owner/ai-connection', WAITS = ['checking', 'signing_in'];
export const TONE = { connected: 'good', by_hand: 'accent', ended: 'bad', check_failed: 'bad', hand_missing: 'bad', signing_in: 'wait', disconnected: 'wait' };
// what was read last, for the page that is open. It is read again when the page opens, and soon while something goes on
let kept = { at: null, data: null, error: null }, timer = null, no = 0, code = null, busy = null;
window.addEventListener('hashchange', () => { kept = { ...kept, at: null }; code = null; });
export const why = (c) => w(`aic.why.${c}`);
export const stateWord = (x) => (x.ready ? h('span', { class: 'chip good' }, h('i', { class: 'dot', 'aria-hidden': 'true' }), w('aic.ready')) : h('span', { class: 'ink2', 'data-code': x.code }, why(x.code)));
/** the positions of the active set and what would answer each: the same table for the owner and for the engineer */
export const positionsTable = (positions) => grid(h('table', { class: 'table grid cards', id: 'ai-set' }, h('thead', null, h('tr', null, ['position', 'agent', 'model', 'provider', 'state'].map((k) => h('th', { scope: 'col' }, w(`aic.${k}`))))),
  h('tbody', null, positions.map((p) => h('tr', { 'data-position': p.position }, h('td', { class: 'c-name' }, h('strong', null, roleName(p.position))), h('td', { 'data-k': w('aic.agent') }, `${roleName(p.agent) === p.agent ? nameEn(p.agent) : roleName(p.agent)} v${p.version}`), h('td', { 'data-k': w('aic.model') }, p.model ? `${modelEn(p.model)}, ${p.effort}` : '—'), h('td', { 'data-k': w('aic.provider') }, p.providerName ?? '—'), h('td', null, stateWord(p)))))));

function read(ctx, soon = 0) {
  const mine = ++no; clearTimeout(timer);
  timer = setTimeout(async () => {
    let next; try { next = { at: ctx.d.at, data: await api('GET', AT), error: null }; } catch (e) { next = { at: ctx.d.at, data: kept.data, error: e }; }
    if (mine === no && location.hash.startsWith('#/ai')) show(ctx, next);
  }, soon);
}
function show(ctx, next) {
  const was = kept.data; kept = next;
  for (const p of next.data?.providers ?? []) if (p.state === 'connected' && was?.providers.find((x) => x.id === p.id)?.state === 'signing_in' && !p.ended) toast(w('aic.connected', { p: p.name }));
  if (JSON.stringify({ ...was, at: 0 }) !== JSON.stringify({ ...next.data, at: 0 }) || next.error || !was) ctx.redraw(); // nothing new: what somebody has open or in hand stands still
  if (next.data?.providers.some((p) => WAITS.includes(p.state))) read(ctx, 1200);
}
/** a press: its answer is the page as it is now */
async function press(ctx, path, body, said, name = path) {
  busy = name; no += 1; clearTimeout(timer); ctx.redraw();
  try { const data = await api('POST', `${AT}/${path}`, body); busy = null; kept = { at: ctx.d.at, data, error: null }; ctx.redraw(); const text = typeof said === 'function' ? said(data) : said; if (text) toast(text); } catch (e) { busy = null; ctx.redraw(); toast(e.message); }
  read(ctx, 300);
}

export function ai(ctx) {
  if (kept.at !== ctx.d.at) { kept = { ...kept, at: ctx.d.at }; read(ctx); }
  const d = kept.data, top = head(w('menu.ai'), w('aic.lead'), btn(w('aic.refresh'), { id: 'ai-refresh', disabled: Boolean(busy), onClick: () => press(ctx, 'refresh', {}, w('aic.refreshed')) }));
  if (!d) return h('div', { class: 'page pa' }, top, h('div', { class: 'panel' }, kept.error ? empty(w('shell.failed'), kept.error.message, btn(w('shell.retry'), { onClick: () => read(ctx) })) : h('p', { class: 'muted loading', role: 'status' }, w('shell.loading'))));
  return h('div', { class: 'page pa' }, top, kept.error ? note('wait', kept.error.message) : null,
    h('div', { class: 'halves ai-cards' }, d.providers.map((p) => provider(ctx, d, p))),
    h('section', { class: 'panel card ai-api' }, h('div', { class: 'card-h' }, h('div', { class: 'grow' }, h('h2', null, w('aic.api')), h('p', { class: 'sub' }, w('aic.apiSub'))), h('span', { class: 'chip' }, w('aic.soon')))),
    h('div', { class: 'two-thirds' }, card(w('aic.set'), w('aic.setSub', { n: d.set }), positionsTable(d.positions)), h('div', { class: 'stack' }, operator(ctx, d), log(d))));
}

function provider(ctx, d, p) {
  const s = p.state, b = (word, path, body, kind, said) => btn(w(`aic.${word}`), { kind, id: `${p.id}-${word}`, disabled: Boolean(busy), onClick: () => press(ctx, path, { provider: p.id, ...body }, said) });
  const opened = (x) => (x.providers.find((y) => y.id === p.id).state === 'signing_in' ? w('aic.opened', { p: p.name }) : w('aic.connected', { p: p.name }));
  const again = b('reconnect', 'connect', { again: true }, ['ended', 'other_method', 'check_failed'].includes(s) ? 'primary' : '', opened), off = btn(w('aic.disconnect'), { id: `${p.id}-disconnect`, disabled: Boolean(busy), onClick: () => confirmDialog({ title: w('aic.offTitle', { p: p.name }), body: w(`aic.offBody.${p.id}`, { dir: `ai/${p.id}` }), confirm: w('aic.disconnect'), danger: true, onConfirm: () => press(ctx, 'disconnect', { provider: p.id }, w('aic.disconnected', { p: p.name })) }) });
  const test = btn(busy === `test-${p.id}` ? w('aic.testing') : w('aic.test'), { kind: 'primary', id: `${p.id}-test`, disabled: Boolean(busy) || !p.test, title: p.test ? null : w('aic.testNone', { why: p.ready.reason ?? '' }), onClick: () => testDialog(ctx, d, p) });
  const buttons = { test, connect: b('connect', 'connect', {}, 'primary', opened), reconnect: again, disconnect: off, cancel: b('cancel', 'cancel', {}, '', w('aic.cancelled')) }, actions = waysOn(s, p.bound).map((x) => buttons[x]);
  const said = s === 'unsupported' ? w(`aic.unsupported.${p.id}`) : w(`aic.say.${s}`), open = ctx.ui[`ai-${p.id}`] === true;
  return h('section', { class: 'panel card ai-card', id: `ai-${p.id}`, 'data-state': s }, h('div', { class: 'card-h' }, h('div', { class: 'grow' }, h('h2', null, p.name), h('p', { class: 'sub' }, w(`aic.about.${p.id}`))), h('span', { class: `chip ${TONE[s] ?? ''}`, role: 'status' }, h('i', { class: 'dot', 'aria-hidden': 'true' }), w(`aic.st.${s}`))),
    h('div', { class: 'pad0 stack' }, h('p', { class: 'ink2' }, said, p.login ? [' ', w('aic.until'), ' ', time(p.login.until), '.'] : null),
      p.ended ? note('wait', w(`aic.ended.${p.ended}`)) : null, p.failed ? note('bad', h('span', null, w('aic.failedAt'), ' ', time(p.failed.at), '. ', w(`aic.failed.${p.failed.kind}`))) : null,
      kv([[w('aic.program'), p.installed === null ? w('aic.unknown') : p.installed ? w('aic.installed', { v: p.version ?? '' }).replace(/, $/, '') : w('aic.installedNo')], [w('aic.check'), p.checkedAt ? time(p.checkedAt) : p.installed === null ? w('aic.unknown') : w('aic.never')],
        ...(['connected', 'by_hand'].includes(s) ? [p.boundAt ? [w('aic.since'), time(p.boundAt)] : null, [w('aic.readyK'), p.ready.is ? w('aic.readyYes') : [w('aic.readyNo'), ' ', p.ready.code === 'no_agent_uses' ? w('aic.no_agent_uses') : why(p.ready.code)]], [w('aic.verified'), p.verified ? [w('aic.verifiedYes'), ' ', time(p.verified.at), p.verified.model ? `, ${modelEn(p.verified.model)}` : null] : w('aic.verifiedNo')]] : [])], 'tight'),
      ['connected', 'by_hand'].includes(s) ? h('details', { class: 'more', open, onToggle: (e) => { ctx.ui[`ai-${p.id}`] = e.currentTarget.open; } }, h('summary', { id: `${p.id}-more` }, w('aic.details')), kv([[w('aic.route'), w(`aic.bill.${p.id}`)], [w('aic.models'), p.models.length ? h('ul', { class: 'ai-models' }, p.models.map((m) => h('li', null, h('span', { class: 'grow' }, m.name), m.inSet ? h('span', { class: 'chip accent' }, w('aic.inSet')) : null))) : w('aic.noModels')]], 'tight'), h('p', { class: 'small muted' }, p.modelsFrom === 'app' ? w('aic.modelsApp', { at: p.modelsAsOf ?? '' }) : w('aic.modelsProgram'))) : null,
      actions.length ? h('div', { class: 'actions' }, actions) : null));
}
/** said before the press: one real call, whose, which model, what is sent */
function testDialog(ctx, d, p) {
  let model = p.test.model;
  const models = p.models.filter((m) => m.canTest), pick = h('span', { class: 'sel' }, select('test-model', model, models.map((m) => [m.id, `${m.name}, medium`]), (v) => { model = v; }, { 'aria-label': w('aic.testModel') }));
  const { close } = dialog({ title: w('aic.testTitle', { p: p.name }), draw: (shut) => ({ body: [h('p', { class: 'ink2' }, w('aic.testBody')), kv([[w('aic.provider'), p.name], [w('aic.testModel'), pick], [w('aic.route'), w(`aic.bill.${p.id}`)], [w('aic.testLeft'), p.calls.given === null ? w('aic.testNoLimit') : w('aic.testLeftN', { n: p.calls.left, of: p.calls.given, p: p.name })], [w('aic.testWhat'), w('aic.testSays')]], 'tight')],
    actions: [btn(w('shell.cancel'), { id: 'test-no', 'data-first': '', onClick: () => shut() }), btn(w('aic.testGo'), { kind: 'primary', id: 'test-go', onClick: () => { close(); press(ctx, 'test', { provider: p.id, model }, (x) => w(x.answered ? 'aic.testOk' : 'aic.testNo'), `test-${p.id}`); } })] }) });
}

/** the page for the engineer, at the other name of this machine: a browser keeps the two sign-ins apart */
const otherHost = () => `${location.protocol}//${location.hostname === 'localhost' ? '127.0.0.1' : 'localhost'}:${location.port}/platform-admin/operator.html`;
function operator(ctx, d) {
  const o = d.operator, j = o.joined;
  const make = async () => { try { code = await api('POST', `${AT}/code`, {}); ctx.redraw(); document.getElementById('op-code')?.focus(); read(ctx, 0); wait(ctx); } catch (e) { toast(e.message); } };
  if (j) code = null;
  return card(w('aic.op'), w('aic.opSub'), h('div', { class: 'pad0 stack', id: 'ai-operator' }, !o.on ? h('p', { class: 'ink2' }, w('aic.opOff'))
    : j ? [h('p', null, h('strong', null, w('aic.opJoined', { name: j.name, company: nameEn(j.company) })), h('span', { class: 'sub' }, ' ', w('aic.opSince'), ' ', time(j.at))), j.works ? null : note('wait', w('aic.opNoWork')), h('div', { class: 'actions' }, btn(w('aic.opEnd'), { id: 'op-end', onClick: () => confirmDialog({ title: w('aic.opEnd'), body: w('aic.opEndAsk'), confirm: w('aic.opEnd'), danger: true, onConfirm: () => press(ctx, 'end', {}, w('aic.opEnded')) }) }))]
      : [code && code.until > new Date().toISOString() ? [h('p', { class: 'ink2' }, w('aic.opCode')), h('p', { class: 'ai-code', id: 'op-code', tabindex: '-1' }, code.code)] : h('p', { class: 'ink2' }, o.code ? w('aic.opWait', { at: at(o.code.until) }) : w('aic.opNone')),
        h('div', { class: 'actions' }, btn(w('aic.opMake'), { id: 'op-make', onClick: make }), h('a', { class: 'btn', href: otherHost(), target: '_blank', rel: 'noopener', id: 'op-open', title: w('aic.opWhereSub') }, w('aic.opWhere')))],
  h('p', { class: 'small muted' }, w('aic.opProof'))));
}
/** while a code waits, the page looks whether it was used */
function wait(ctx) { if (!code || code.until <= new Date().toISOString() || !location.hash.startsWith('#/ai')) return; setTimeout(() => { if (!code) return; if (!busy) read(ctx, 0); wait(ctx); }, 3000); }
const log = (d) => card(w('aic.log'), null, d.events.length ? h('ul', { class: 'lines', id: 'ai-log' }, d.events.slice(0, 6).map((e) => h('li', null, h('span', { class: 'when muted' }, time(e.at)), h('span', { class: 'grow' }, `${w(`aic.ev.${e.what}`)}${e.provider ? `, ${d.providers.find((p) => p.id === e.provider).name}` : ''}: ${w(e.ok ? 'aic.evOk' : 'aic.evNo')}`)))) : h('p', { class: 'pad0 muted' }, w('aic.logNone')));
