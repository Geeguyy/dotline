// Runtime Health: one card on Overview, a row for each part and the newest error last. The states and numbers are the server's (appAgents/health.ts); here they only get words, times and a place to go. It is read by itself, apart from the rest of the page,
// so a reading that fails or grows old turns every row Unknown and never leaves an old colour standing.
import { h } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { w } from '../words.js';
import { context, roleName, runAgent, url } from '../model.js';
import { at, btn, card, strip, time, took } from '../ui/parts.js';
import { labAnswers, labChip } from './lab.js';

export const EVERY_MS = 60_000, OLD_MS = 150_000;
const LOOK = { healthy: ['ok', 'good'], degraded: ['warn', 'wait'], offline: ['fail', 'bad'], unknown: ['help', ''] };
const state = (s) => h('span', { class: `chip ${LOOK[s][1]}` }, icon(LOOK[s][0], 's16'), w(`health.${s}`));
const go = (href, text, id) => h('a', { class: 'h-go', href, id }, text);
const when = (word, iso) => (iso ? [word, ' ', time(iso)] : null);
const known = (word, k) => h('span', { class: 'h-k' }, `${word}: `, h('strong', null, w(`health.${k.is}`)), k.at && k.is !== 'unknown' ? [', ', time(k.at)] : k.at ? [', ', w('health.lastYes'), ' ', time(k.at)] : null);
const who = (x) => `${runAgent(x)} v${x.version}`;

/** what the card may say now: the reading, or null when it failed or is too old to speak for this moment */
export const current = (s, now = Date.now()) => (s?.data && !s.error && now - Date.parse(s.data.at) < OLD_MS ? s.data : null);

function labRow({ lab }) {
  const cut = !['healthy'].includes(lab.state), first = ['never', 'not_connected'].includes(lab.why);
  return [w('health.lab'), lab.state, [w(`health.l_${lab.why}`, { c: lab.contract }), cut ? ` ${w('health.goOn')}` : null], [lab.checkedAt ? h('div', null, when(w('health.asked'), lab.checkedAt)) : null, h('div', null, when(w('health.lastSync'), lab.okAt) ?? w('health.noSync'))], go('#/lab', w(first ? 'health.connect' : 'health.openLab'), 'h-lab')];
}
/** the providers that are connected, from the same record as AI Connection. A sign-in is one fact, a real answer another */
const PROVIDER_ROUTE = { 'claude-local': 'claude', 'codex-local': 'codex' };
const joined = (p) => h('span', { class: 'h-k', id: `h-ai-${p.id}` }, h('strong', null, `${p.name} · ${w(p.state === 'connected' ? 'health.connected' : 'health.byHand')}`), `, ${w(`aic.bill.${PROVIDER_ROUTE[p.route]}`)}, `, p.verifiedAt ? [w('health.real'), ' ', time(p.verifiedAt)] : w('health.noReal'));
function aiRow({ ai }) {
  const none = ['none', 'checking'].includes(ai.why), open = go('#/ai', w('health.openAi'), 'h-ai');
  if (none) return [w('health.ai'), h('span', { class: 'chip' }, w(ai.why === 'none' ? 'health.aiNone' : 'aic.st.checking')), w(ai.why === 'none' ? 'health.aiNoneDo' : 'health.a_checking'), null, open];
  if (ai.providers?.length) {
    const own = ai.providers.some((p) => p.state === 'connected'), mend = own && ['signin', 'failed', 'timeout'].includes(ai.why) ? `health.b_${ai.why}` : ['never', 'old', 'ok'].includes(ai.why) ? null : `health.a_${ai.why}`;
    return [w('health.ai'), ai.state === 'unknown' ? h('span', { class: 'chip' }, icon('help', 's16'), w('health.notVerified')) : ai.state, [h('span', { class: 'h-ks' }, ai.providers.map(joined)), mend ? h('span', { class: 'h-mend' }, w(mend, { at: at(ai.answerAt) })) : null],
      when(w('health.lastAnswer'), ai.answerAt) ?? w('health.noAnswer'), ai.run ? go(url.run(ai.run), w('health.trace'), 'h-ai') : open];
  }
  return [w('health.ai'), ai.state, [h('span', { class: 'h-ks' }, known(w('health.configured'), ai.configured), known(w('health.signedIn'), ai.signedIn), known(w('health.reachable'), ai.reachable)), ai.state === 'healthy' ? null : h('span', { class: 'h-mend' }, w(`health.a_${ai.why}`, { at: at(ai.answerAt) }))],
    when(w('health.lastAnswer'), ai.answerAt) ?? w('health.noAnswer'), ai.run ? go(url.run(ai.run), w('health.trace'), 'h-ai') : null];
}
function setRow({ set }) {
  const bad = set.bad[0];
  return [w('health.set'), set.state, set.version === null ? w('health.s_unread') : [w('health.s_ok', { n: set.version, a: set.agents }), bad ? ` ${set.bad.map((b) => w(`health.s_${b.why}`, { who: `${roleName(b.role) === b.role ? runAgent(b) : roleName(b.role)} v${b.version}` })).join(' ')}` : null],
    set.version === null ? null : when(w('health.since'), set.at) ?? w('ov.setFirst'), go(url.map(bad?.role), w('ov.nNoneDo'), 'h-set')];
}
function runsRow({ runs, days }) {
  const n = runs.counts, other = [[runs.simulated, 'simulated'], [runs.recorded, 'recorded']].filter(([x]) => x), first = runs.failing[0];
  const said = runs.why === 'unread' ? w('health.r_unread') : !n ? w('health.r_none', { days }) : [w('health.r_counts', n), runs.median === null ? null : `. ${w('health.r_took', { m: took(runs.median), s: took(runs.slowest), n: n.done })}`, runs.why === 'only_stopped' ? ` ${w('health.r_only_stopped')}` : first ? ` ${w('health.r_failing', { who: runs.failing.map(who).join(', ') })}` : null];
  return [w('health.runs'), runs.state, [said, runs.running ? ` ${w('health.r_running', { n: runs.running })}` : null, other.length ? h('span', { class: 'h-other' }, w('health.r_other', { x: other.map(([x, k]) => `${x} ${w(`ev.${k}`).toLowerCase()}`).join(', ') })) : null], w('health.range', { days }), first ? go(url.run(first.run), w('health.trace'), 'h-runs') : go('#/runs', w('health.allRuns'), 'h-runs')];
}
function errorRow({ error: e }) {
  const plain = (word) => h('span', { class: 'chip' }, word);
  if (!e) return [w('health.error'), plain(w('health.e_noneWord')), w('health.e_none'), null, null];
  if (e.of === 'unread') return [w('health.error'), state('unknown'), w('health.e_unread'), null, null];
  if (e.of !== 'run') return [w('health.error'), h('span', { class: 'chip bad' }, icon('fail', 's16'), w('health.e_now')), w(`health.e_${e.of}`), e.at ? time(e.at) : null, e.run ? go(url.run(e.run), w('health.trace'), 'h-err') : null];
  const step = !e.step ? w('health.e_run', { who: who(e) }) : e.step.agent ? w('health.e_agent', { who: who(e), step: who(e.step) }) : w('health.e_step', { who: who(e), step: w(`runs.ty.${e.step.kind}`).toLowerCase() });
  return [w('health.error'), e.againAt ? h('span', { class: 'chip good' }, icon('ok', 's16'), w('health.e_over')) : h('span', { class: 'chip bad' }, icon('fail', 's16'), w('runs.res.failed')), [step, e.why ? ` ${w(`health.f_${e.why}`)}` : null, e.againAt ? [` ${w('health.e_again')} `, time(e.againAt), '.'] : null], time(e.at), go(url.run(e.run), w('health.trace'), 'h-err')];
}
const line = ([name, s, what, at2, action], cls = '') => h('li', { class: cls }, h('strong', { class: 'h-n' }, name), h('span', { class: 'h-s' }, typeof s === 'string' ? state(s) : s), h('span', { class: 'h-w' }, what), h('span', { class: 'h-at' }, at2), h('span', { class: 'h-do' }, action));

/** s: { data, error, busy } of app.js. read: reads it again */
export function healthCard(s, read) {
  const d = current(s), side = d ? h('span', { class: 'sub', id: 'h-at' }, w('health.checked'), ' ', time(d.at)) : null, shell = (sub, rows, right) => card(w('health.title'), sub, h('ul', { class: 'health' }, rows), { id: 'health', side: right });
  if (d) return shell(null, [labRow, aiRow, setRow, runsRow].map((f) => line(f(d))).concat(line(errorRow(d), 'h-err')), side);
  const first = !s?.data && !s?.error, why = first ? w('shell.loading') : s.data ? h('span', null, w('health.lastRead'), ' ', time(s.data.at)) : w('health.neverRead');
  return shell(null, ['lab', 'ai', 'set', 'runs'].map((k) => line([w(`health.${k}`), 'unknown', why, null, null])), first ? null : h('span', { class: 'actions' }, h('span', { class: 'sub', role: 'status' }, w('health.failed')), btn(w('shell.retry'), { kind: 'sm', id: 'h-retry', onClick: read })));
}
/** puts the new reading in place of the old card, the strip on top and the word beside Lab Connection, and nothing else, so that a page somebody reads or types in stands still */
export function redrawHealth(s, read, d) {
  const lab = current(s)?.lab, top = document.querySelector('main .strip'), chip = document.getElementById('lab-now'), says = document.getElementById('lab-answers');
  if (d && top && !top.contains(document.activeElement)) top.replaceWith(strip(context(d, at, Date.now(), lab)));
  if (d && chip) chip.replaceWith(labChip(d.link.link, lab));
  if (d && says) says.replaceWith(labAnswers(d.link.link, lab));
  const was = document.getElementById('health');
  if (!was) return;
  const id = was.contains(document.activeElement) ? document.activeElement.id : null;
  was.replaceWith(healthCard(s, read));
  if (id) (document.getElementById(id) ?? document.querySelector('main h1'))?.focus({ preventScroll: true });
}
