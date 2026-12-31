// The creation of a workflow, apart from the project it becomes: what was asked for, what the Architect does now, its questions if it has any, and nothing to press beyond that. The first draft saves itself, and Overview opens.
import { h } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { btn } from '../ui/parts.js';
import { dispatch } from '../store.js';
import { url, go } from '../router.js';
import { w } from '../words.js';
import { liveOfThread } from '../playground/engine.js';
import { answerText, errorEl, pendingEl, questionsEl } from '../playground/chat.js';
import { proposalBlock } from '../context/proposal.js';
import { askLeave, holdSetup, letSetup } from './leave.js';

const typed = {}; // project → words said another way, not sent yet (memory only)
const part = (title, xs) => (xs.length ? [h('dt', null, title), h('dd', null, xs.length === 1 ? xs[0] : h('ul', null, xs.map((x) => h('li', null, x))))] : null);
/** what the Architect made of the request, only what the server has of it */
function understood(p, it) {
  const x = it?.live?.after; if (!x) return null; const names = (xs) => (xs ?? []).map((y) => y.name).filter(Boolean), limits = (x.requirements ?? []).map((r) => (typeof r === 'string' ? r : r.text)).filter(Boolean);
  const rows = [part(w('su.goal'), [it.live.fill?.goal?.now].filter(Boolean)), part(w('su.in'), names(x.fields)), part(w('su.out'), names(x.outputs)), part(w('su.limits'), limits)].filter(Boolean);
  return rows.length ? h('section', { class: 'panel', 'aria-labelledby': 'su-u' }, h('div', { class: 'panel-h' }, h('h2', { id: 'su-u' }, w('su.understood'))), h('dl', { class: 'panel-b su-dl' }, rows)) : null;
}

export function renderSetup(ctx) {
  const { d, p, route } = ctx, here = url.page(route.company, p.id, 'start'), t = p.thread.id ? d.threads[p.thread.id] : Object.values(d.threads).find((x) => x.project === p.id && !x.deleted), items = t?.items ?? [];
  holdSetup({ hash: here, company: route.company, project: p.id });
  const asked = items.find((i) => i.type === 'msg' && i.who === d.me)?.text ?? p.live.wants ?? p.goal ?? '', busy = p.live.busy || (t && liveOfThread(t.id)) || (p.live.wants && !items.length), last = items.at(-1), it = items.findLast((i) => i.type === 'proposal' && i.state === 'open');
  const cx = { ...ctx, inputId: 'su-say', openRun: () => {} }, tell = (words) => dispatch('talk', { project: p.id, words, intent: 'propose' });
  const another = () => { const send = () => { const v = (typed[p.id] ?? '').trim(); if (!v) return document.getElementById('su-say')?.focus(); delete typed[p.id]; tell(v); };
    return h('div', { class: 'su-say' }, h('label', { for: 'su-say', class: 'small' }, w('su.say')), h('textarea', { class: 'textarea', id: 'su-say', rows: 4, value: typed[p.id] ??= asked, onInput: (e) => { typed[p.id] = e.target.value; } }), h('div', { class: 'actions' }, btn(w('su.send'), { kind: 'primary', icon: 'send', id: 'su-send', onClick: send }))); };
  let now;
  if (busy) now = pendingEl(d, p.id);
  else if (it) now = [h('p', { class: 'clash', role: 'status' }, icon('warn', 's16'), h('span', null, w('su.notSaved'), it.live.wrong?.length || !p.live.unsaved?.trim() ? null : ` ${p.live.unsaved.trim()}`)), proposalBlock(cx, it, t), h('div', null, h('a', { class: 'btn sm', id: 'su-talk', href: url.pg(route.company, p.id, t.id), onClick: (e) => { e.preventDefault(); letSetup(); go(url.pg(route.company, p.id, t.id)); } }, icon('chat', 's16'), w('su.toTalk')))];
  else if (last?.state === 'failed') now = [errorEl({ ...last.error, what: w('su.failed') }, () => dispatch('retry', { project: p.id })), h('p', { class: 'small muted' }, w('su.same'))];
  else if (last?.live?.asks) now = questionsEl(cx, last, { open: true, send: tell });
  else now = [last?.who === 'agent' && last.text ? [h('h2', null, w('su.cannot')), answerText(cx, last.text)] : null, another()];
  // the questions that were answered on the way stay in view, with their answers
  const before = items.slice(0, busy || last?.live?.asks ? undefined : 0).flatMap((i, k, all) => (i.live?.asks && all[k + 1]?.who === d.me ? [h('li', null, h('p', { class: 'small ink2' }, i.text), h('p', { class: 'text' }, all[k + 1].text))] : []));
  return h('div', { class: 'page setup-page' },
    h('div', { class: 'su-head' }, h('div', null, h('h1', { tabindex: '-1' }, w('su.title')), h('p', { class: 'ink2' }, w('su.lead'))), h('span', { class: 'grow' }), btn(w('su.cancel'), { id: 'su-cancel', onClick: () => askLeave() })),
    h('section', { class: 'panel', 'aria-labelledby': 'su-a' }, h('div', { class: 'panel-h' }, h('h2', { id: 'su-a' }, w('su.asked'))), h('div', { class: 'panel-b' }, h('p', { class: 'su-asked', tabindex: '0' }, asked))),
    before.length ? h('section', { class: 'panel' }, h('div', { class: 'panel-h' }, h('h2', null, w('tk.q.done'))), h('ol', { class: 'panel-b su-done' }, before)) : null,
    understood(p, it),
    h('section', { class: 'panel su-now', id: 'su-now', 'aria-live': 'polite' }, h('div', { class: 'panel-b' }, now)));
}
