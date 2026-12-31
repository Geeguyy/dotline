// A proposed change as a person reads it: every step, line, rule and binding it touches, before and after, and one Apply for exactly this one.
// When Apply is refused the reason stands in its place, with the way to a proposal on today's draft.
import '../words.engineering.js';
import '../words.remember.js';
import { h } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { btn } from '../ui/parts.js';
import { dayTime } from '../ui/format.js';
import { dispatch } from '../store.js';
import { url } from '../router.js';
import { person, canEdit } from '../model.js';
import { applyGate } from './gate.js';
import { proposeAgain } from '../playground/engine.js';
import { lineDiff } from '../resources.js';
import { w } from '../words.js';
import { liveAsk, liveMore, saidOf, traceLine } from '../live/thread.js';
import { fillEl, inParts, youEl } from '../live/parts.js';
import { canTry, cardLines } from './talk.js';
import { fillIt } from '../workflow/fill.js';
import { cardRows } from '../workflow/card.js';
import { atRun } from '../workflow/lacks.js';
import { detailsEl } from '../playground/chat.js';
import { liveOfThread } from '../playground/engine.js';

const SIGN = { add: '+', change: '~', remove: '−' };
const part = (cls, word, xs) => (xs.length ? h('div', { class: `ba ${cls}` }, h('span', { class: 'k' }, w(word)), h('div', null, xs.map((x) => h('p', null, x)))) : null);
const field = (f) => {
  const many = ['rules', 'brain', 'evidence'].includes(f.k), was = many ? f.was.filter((x) => !f.now.includes(x)) : f.was, now = many ? f.now.filter((x) => !f.was.includes(x)) : f.now;
  return h('div', { class: 'ch-f', 'data-field': f.k }, h('span', { class: 'f' }, w(`ctx.f.${f.k}`)), h('div', { class: 'ba-w' }, part('was', 'ctx.pr.before', was), part('now', was.length ? 'ctx.pr.after' : 'ctx.pr.added', now)));
};
export function applyButton(ctx, thread, it, { id, via = null } = {}) {
  const gate = applyGate(ctx.d, ctx.p, it);
  if (gate.key === 'role') return { gate, el: null };
  if (!gate.ok) return { gate, el: gate.again && (it.from || it.live) ? btn(w('ctx.pr.again'), { kind: 'sm', icon: 'reset', id: `${id}-again`, onClick: () => proposeAgain(thread, it) }) : null };
  const skill = it.target === 'skill';
  return { gate, el: btn(w(skill ? 'ctx.pr.addDraft' : it.live ? 'pr.apply' : 'pg.pr.apply'), { kind: 'sm primary', icon: 'check', id, onClick: () => dispatch(skill ? 'ctxSkillDraft' : 'pgApply', { thread, item: it.id, via }) }) };
}
const DONE = { applied: ['ok', 'ok'], undone: ['undo', 'todo'], declined: ['block', 'todo'], outdated: ['later', 'todo'] };
/** a proposal of the live app: the few lines a person decides by. Once decided it folds to what became of it, and the newest applied one has one thing to do next. Everything else stands under Details */
function liveCard(ctx, it, t) {
  const { d, p, route } = ctx, x = it.live, open = it.state === 'open', undone = x.state === 'undone', state = undone ? 'undone' : it.state, edit = canEdit(d, p), busy = !!liveOfThread(t.id), lines = cardLines(it), steps = it.view?.steps ?? [];
  const { gate, el } = open ? applyButton(ctx, t.id, it, { id: `apply-${it.id}`, via: route.page === 'workflow' ? 'canvas' : null }) : {}, left = open ? (x.fill?.left ?? []).filter((r) => !atRun(r) && !x.fill.approve.includes(r.step)) : [];
  const newest = state === 'applied' && !d.projects[p.id].live.setup && t.items.findLast((i) => i.type === 'proposal' && i.live?.state === 'applied')?.id === it.id, trying = newest && canTry(d, p), asks = cardRows(p.live?.lacks), row = asks[0] ?? (p.live?.lacks ?? []).find((r) => r.stops === 'design');
  const next = !newest ? null : asks.length && edit ? btn(w(asks.length === 1 ? 'oc.next1' : 'oc.nextN', { n: asks.length }), { kind: 'sm primary', id: `next-${it.id}`, onClick: () => fillIt(route.company, p, row) }) : trying ? h('a', { class: 'btn sm primary', id: `next-${it.id}`, href: url.page(route.company, p.id, 'testing', 'new') }, icon('flask', 's16'), w('pr.try')) : route.page === 'workflow' ? (row ? btn(w('pr.fill'), { kind: 'sm primary', id: `next-${it.id}`, onClick: () => fillIt(route.company, p, row) }) : null) : h('a', { class: 'btn sm primary', id: `next-${it.id}`, href: url.wf(route.company, p.id) }, icon('workflow', 's16'), w('pr.open'));
  const more = detailsEl(it.id, x.fill ? inParts(it, changesEl(it, steps)) : changesEl(it, steps), liveMore(it), open ? null : h('p', { class: 'small decided' }, saidOf(it, (at) => dayTime(at))), traceLine(x));
  return h('section', { class: `proposal tk-card ${it.state} ${open ? '' : 'folded'}`, 'data-item': it.id, 'data-kind': 'change', id: `item-${it.id}`, 'aria-labelledby': `pr-t-${it.id}`, tabindex: '-1' },
    open ? h('div', { class: 'tk-kind small' }, icon('diff', 's16'), w('pr.kind'), h('span', { class: 'st wait', 'data-pending': '' }, w('pr.pending'))) : h('div', { class: `st ${DONE[state]?.[1] ?? 'todo'} small`, 'data-state': state }, icon(DONE[state]?.[0] ?? 'todo', 's16'), w(state === 'applied' && x.auto ? 'pr.saved' : `pr.${state}`)),
    h('h3', { id: `pr-t-${it.id}` }, it.title), it.live?.via ? h('p', { class: 'small muted', 'data-via': '' }, w('ru.proposal', { via: it.live.via })) : null,
    open || state === 'applied' ? h('ul', { class: 'tk-lines' }, lines.map((l) => h('li', null, l))) : null,
    open ? fillEl(it) : null, open && gate?.ok ? youEl(it) : null, liveAsk(it, open),
    left.length ? h('p', { class: 'small ink2' }, w('pr.after', { what: left.length > 1 ? w('pr.afterMore', { what: left[0].text.replace(/\.$/, ''), n: left.length - 1 }) : left[0].text })) : null,
    open && gate && !gate.ok ? h('p', { class: 'clash small', id: `gate-${it.id}`, role: 'status' }, icon('warn', 's16'), h('span', null, gate.why)) : null,
    h('div', { class: 'actions' }, open ? el : next,
      open && edit ? btn(w('pg.pr.decline'), { kind: 'sm', id: `decline-${it.id}`, disabled: busy, onClick: () => dispatch('pgDeclineChange', { thread: t.id, item: it.id }) }) : null,
      state === 'applied' && edit && x.canUndo ? btn(w('pg.pr.undo'), { kind: 'sm ghost', icon: 'undo', id: `unapply-${it.id}`, disabled: busy, onClick: () => dispatch('pgUnapply', { thread: t.id, item: it.id }) }) : null),
    more);
}
export function proposalBlock(ctx, it, t) {
  if (it.live) return liveCard(ctx, it, t);
  const { d, p, route } = ctx, open = it.state === 'open', skill = it.target === 'skill', count = (op) => it.changes.filter((c) => c.op === op).length;
  const ev = d.agentRuns.find((r) => r.id === it.run)?.events.find((e) => e.kind === 'patch'), { gate, el } = open ? applyButton(ctx, t.id, it, { id: `apply-${it.id}`, via: route.page === 'workflow' ? 'canvas' : null }) : {};
  const steps = it.view?.steps ?? it.changes.map((c) => ({ op: c.op, id: c.id ?? c.node.id, name: c.node?.name ?? c.from.name, fields: [] }));
  return h('section', { class: `proposal ${it.state}`, 'data-item': it.id, id: `item-${it.id}`, 'aria-labelledby': `pr-t-${it.id}`, tabindex: '-1' },
    h('div', { class: 'need-h' }, h('span', { class: `st ${it.state === 'applied' ? 'ok' : open ? 'wait' : 'todo'}` }, icon(it.state === 'applied' ? 'ok' : 'diff', 's16'), w(it.state === 'outdated' ? 'ctx.pr.outdated' : skill && it.state === 'applied' ? 'ctx.pr.inLibrary' : `pg.pr.state.${it.state}`)),
      h('h3', { id: `pr-t-${it.id}` }, it.title), it.live?.via ? h('p', { class: 'small muted', 'data-via': '' }, w('ru.proposal', { via: it.live.via })) : null),
    h('div', { class: 'small muted' }, skill ? w(it.skill.base ? 'ctx.pr.skillFrom' : 'ctx.pr.skillNew', { v: it.skill.base }) : `${w('pg.pr.counts', { a: count('add'), c: count('change'), r: count('remove') })}${it.base ? ` · ${w('ctx.pr.madeOn', { rev: it.base })}` : ''}`),
    skill ? skillBody(it) : changesEl(it, steps),
    open && gate && !gate.ok ? h('p', { class: 'clash small', id: `gate-${it.id}`, role: 'status' }, icon('warn', 's16'), h('span', null, gate.why)) : null,
    h('div', { class: 'actions' },
      open ? el : null,
      open && canEdit(d, p) ? btn(w('pg.pr.decline'), { kind: 'sm ghost', id: `decline-${it.id}`, onClick: () => dispatch('pgDeclineChange', { thread: t.id, item: it.id }) }) : null,
      ev && ctx.openEvent ? btn(w('pg.pr.diff'), { kind: 'sm', icon: 'diff', id: `diff-${it.id}`, onClick: () => ctx.openEvent(ev.id) }) : null,
      it.state === 'applied' ? [
        canEdit(d, p) ? btn(w('pg.pr.undo'), { kind: 'sm', icon: 'undo', id: `unapply-${it.id}`, onClick: () => { const r = dispatch(skill ? 'ctxSkillUndraft' : 'pgUnapply', { thread: t.id, item: it.id }); if (r?.error) sayUnder(it.id, r.error); } }) : null,
        skill ? h('a', { class: 'btn sm ghost', id: `open-skill-${it.id}`, href: url.item(route.company, p.id, { kind: 'skill', id: it.madeId ?? it.skill.id }) }, w('ctx.pr.openSkill')) : h('a', { class: 'btn sm ghost', href: url.page(route.company, p.id) }, icon('overview', 's16'), w('pg.pr.toOverview')),
      ] : null),
    h('p', { class: 'small clash', id: `undo-no-${it.id}`, role: 'alert', hidden: true }),
    it.state === 'applied' ? h('p', { class: 'small decided' }, skill ? w('ctx.pr.bySkill', { name: person(d, it.appliedBy).name, when: dayTime(it.appliedAt) }) : w('pg.pr.byA', { name: person(d, it.appliedBy).name, when: dayTime(it.appliedAt) })) : null,
    it.state === 'declined' ? h('p', { class: 'small decided' }, w('pg.pr.byD', { name: person(d, it.decidedBy).name, when: dayTime(it.decidedAt) })) : null,
    it.state === 'outdated' ? h('p', { class: 'small decided' }, w('ctx.pr.outdatedWhy')) : null,
    open && it.undoneAt ? h('p', { class: 'small decided' }, w('pg.pr.undone', { name: person(d, it.undoneBy).name, when: dayTime(it.undoneAt) })) : null);
}
const changesEl = (it, steps) => (steps.length || it.view?.lines.length ? h('ul', { class: 'changes' }, steps.map((s) => h('li', { class: `ch ${s.op}` }, h('span', { class: 'op' }, SIGN[s.op]), h('div', null, h('b', null, s.name), ' ', h('span', { class: 'muted' }, w(`ctx.op.${s.op}`)), s.fields.map(field)))),
      (it.view?.lines ?? []).map((l) => h('li', { class: `ch line ${l.op}` }, h('span', { class: 'op' }, SIGN[l.op]), h('div', null, w(l.op === 'add' ? 'ctx.pr.lineAdd' : 'ctx.pr.lineRemove', { from: l.from, to: l.to }), l.label ? ` (${l.label})` : '')))) : null);
const sayUnder = (id, text) => { const el = document.getElementById(`undo-no-${id}`); if (el) { el.textContent = text; el.hidden = false; } };
function skillBody(it) {
  if (!it.skill.base) return h('pre', { class: 'code prose skill-pr' }, it.skill.content);
  const rows = lineDiff(it.skill.was, it.skill.content).lines.filter((r) => r.op !== ' ');
  return h('ul', { class: 'changes' }, rows.map((r) => { const add = r.op === '+'; return h('li', { class: `ch ${add ? 'add' : 'remove'}` }, h('span', { class: 'op' }, add ? '+' : '−'), h('div', null, r.text)); }));
}
