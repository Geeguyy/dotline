// What the pages of Project Brain, Skills and Runs share: the head with its tabs, the marks, where an item came from, a difference, a press
// that asks for a reason, and the way back to the step or run an item was opened from.
import { h } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { btn } from '../ui/parts.js';
import { toast } from '../ui/overlays.js';
import { dispatch } from '../store.js';
import { url } from '../router.js';
import { w } from '../words.js';
import { person, graphOf } from '../model.js';
import { ago, dayTime } from '../ui/format.js';
import { modeTag } from '../ui/modeTag.js';
import { lineDiff } from '../resources.js';
import { unproven } from './proposals.js';
import { inScope } from './scope.js';
import { toShown } from './links.js';

export const redraw = () => window.dispatchEvent(new Event('studio:redraw'));
export const act = (type, m) => { const out = dispatch(type, m); if (out.error) toast(out.error); return out; };
export const maker = (d, p) => !p.archived && ['owner', 'editor'].includes(p.roles?.[d.me]);

const TONE = { approved: ['ok', 'ok'], draft: ['draft', 'todo'], proposed: ['wait', 'wait'], rejected: ['close', 'todo'], revoked: ['block', 'block'], archived: ['archive', 'todo'], retired: ['archive', 'todo'], restricted: ['lock', 'todo'], missing: ['warn', 'block'] };
export const stateMark = (state, more) => h('span', { class: `st ${TONE[state]?.[1] ?? 'todo'}`, 'data-state': state }, icon(TONE[state]?.[0] ?? 'todo', 's16'), w(`br.state.${state}`), more ?? null);
export const typeWord = (it) => (it.kind === 'brain' ? w(`br.type.${it.type}`) : it.kind === 'skill' ? w('res.kind.skill') : w(`sk.type.${it.type}`));
export const scopeWord = (d, it) => { const s = it.scope ?? { level: 'platform' }; return s.level === 'platform' ? w('res.scope.platform') : s.level === 'company' ? w('res.scope.company', { name: d.companies.find((c) => c.id === s.id)?.name ?? s.id }) : w('res.scope.project', { name: d.projects[s.id]?.name ?? s.id }); };

// page: brain | skills | runs. tabs: [[id, sub]]
export function shell(ctx, { page, title, tabs, on, note, actions, body, back }) {
  const { route, p } = ctx;
  const was = document.querySelector(`.br-${page}`) ? document.activeElement?.id : null, before = !!document.querySelector(`.br-${page}`);
  const kept = Object.fromEntries([...document.querySelectorAll('.br [data-scroll]')].map((e) => [e.dataset.scroll, e.scrollTop]));
  queueMicrotask(() => { for (const e of document.querySelectorAll('.br [data-scroll]')) if (kept[e.dataset.scroll]) e.scrollTop = kept[e.dataset.scroll]; });
  const el = h('div', { class: `page tst br br-${page}` },
    h('div', { class: 'head' }, back ?? h('a', { class: 'icon-btn back', href: url.page(route.company, p.id, ctx.home), 'aria-label': w('soon.back'), title: w('soon.back') }, icon('back')), h('h1', { tabindex: '-1' }, title), modeTag(p), h('span', { class: 'grow' }), h('div', { class: 'actions' }, actions)),
    h('div', { class: 'tst-frame' }, h('div', { class: 'tst-tabs' },
      h('nav', { class: 'tabs', 'aria-label': title }, tabs.map(([id, sub]) => h('a', { class: 'tab', id: `${page}-t-${id}`, href: url.page(route.company, p.id, page, sub || undefined), 'aria-selected': id === on ? 'true' : 'false', 'aria-current': id === on ? 'page' : null }, w(`${page}.t.${id}`)))),
      h('p', { class: 'small muted' }, note)), body));
  el.restore = () => { if (!before) return false; const x = (was && document.getElementById(was)) || el.querySelector('h2[tabindex]') || el.querySelector('h1'); x.focus({ preventScroll: true }); return true; };
  return el;
}

// opened from a step or a run: the way back stands where Back stands
export function backFrom(ctx, x) {
  const { route, p, d } = ctx;
  if (x.from) { const n = graphOf(d, p).nodes.find((y) => y.id === x.from); return h('a', { class: 'btn sm', id: 'br-back', href: url.wf(route.company, p.id, { step: x.from }) }, icon('back', 's16'), w('res.back', { step: n?.name ?? x.from })); }
  if (x.run) return h('a', { class: 'btn sm', id: 'br-back', href: runUrl(ctx, x.run) }, icon('back', 's16'), w('res.back', { step: x.run }));
  return null;
}
export const runUrl = ({ d, p, route }, id) => (d.testRuns?.some((r) => r.id === id) ? url.page(route.company, p.id, 'testing', `run/${id}`) : d.asks?.some((a) => a.id === id) ? url.page(route.company, p.id, 'runs', id) : url.page(route.company, p.id, 'runs'));
export const msgUrl = ({ route, p }, s) => url.pg(route.company, p.id, s.thread, 'msg', s.msg);

// where something came from, with the way to it. A run that did not pass always says so
export function sourceEl(ctx, s, { short = false } = {}) {
  const { d, p } = ctx;
  if (!s) return h('span', { class: 'muted' }, w('br.src.none'));
  const name = person(d, s.by).name, when = s.at ? h('span', { class: 'muted', title: dayTime(s.at) }, ` · ${ago(s.at)}`) : null;
  if (s.kind === 'message') { const t = d.threads?.[s.thread]; return h('span', null, t && t.project === p.id && !t.deleted ? h('a', { href: msgUrl(ctx, s) }, w('br.src.message', { thread: t.title })) : w('br.src.messageGone'), short ? null : [`, ${name}`, when]); }
  if (s.kind === 'run') return h('span', null, h('a', { href: runUrl(ctx, s.run) }, s.run), ' ', h('span', { class: unproven(s) ? 'br-unproven' : 'muted', 'data-standing': s.standing }, w(`br.from.${s.standing}`)), short ? null : when);
  if (s.kind === 'file') return h('span', null, w('br.src.file', { file: s.file }), short ? null : [`, ${name}`, when]);
  if (s.kind === 'agent-lab') return h('span', null, w('res.src.lab'));
  return h('span', null, w('br.src.person', { who: name }), short ? null : when);
}

// a difference in lines, folded round what stayed the same
export function diffEl(from, to, id) {
  const x = lineDiff(from, to), near = (a, i) => a.slice(Math.max(0, i - 1), i + 2).some((y) => y.op !== ' ');
  if (!x.added && !x.removed) return h('p', { class: 'small muted', id }, w('br.diff.same'));
  return h('div', null, h('p', { class: 'small muted' }, w('res.diffCount', { a: x.added, r: x.removed })), h('pre', { class: 'res-diff', id }, x.lines.filter((l, i, a) => near(a, i)).map((l) => h('span', { class: `dl ${l.op === '+' ? 'add' : l.op === '-' ? 'del' : ''}` }, `${l.op} ${l.text}\n`))));
}
export const shownText = (d, p, it, text) => (it.kind === 'brain' ? toShown(text, inScope(d, p)) : text);

// a press that takes something back asks why, in place
const asking = new Map(); // key → the words typed
export function whyAsk(key, { label, ask, go, icon: ic, kind = 'sm', calm = false, id, onSend }) {
  if (!asking.has(key)) return btn(label, { kind, icon: ic, id, onClick: () => { asking.set(key, ''); redraw(); queueMicrotask(() => document.getElementById(`${id}-why`)?.focus()); } });
  const end = () => { asking.delete(key); redraw(); };
  const send = () => { const why = asking.get(key); asking.delete(key); onSend(why); };
  return h('div', { class: 'br-why' }, h('label', { for: `${id}-why` }, ask), h('input', { class: 'input sm', id: `${id}-why`, value: asking.get(key), onInput: (e) => asking.set(key, e.target.value), onKeydown: (e) => { if (e.key === 'Enter') { e.preventDefault(); send(); } if (e.key === 'Escape') { e.stopPropagation(); end(); } } }),
    h('div', { class: 'actions' }, btn(go, { kind: calm ? 'sm primary' : 'sm danger', id: `${id}-go`, onClick: send }), btn(w('shell.cancel'), { kind: 'sm ghost', onClick: end })));
}

// where an item is used, one line per place
export function usesEl(ctx, uses, id = 'br-uses') {
  const { p, route } = ctx;
  if (!uses.length) return h('p', { class: 'small muted', id }, w('br.uses.none'));
  return h('ul', { class: 'plain small', id }, uses.map((u) => h('li', null, u.step ? [u.project && u.project !== p.id ? `${u.projectName}: ${u.stepName}` : h('a', { href: url.wf(route.company, p.id, { step: u.step }) }, u.stepName), u.version != null ? h('span', { class: 'muted' }, ` v${u.version}`) : null] : u.skill ? h('a', { href: url.item(route.company, p.id, { kind: 'skill', id: u.skill }) }, u.skillName) : [w('br.uses.agent', { name: u.agentName }), h('span', { class: 'muted' }, ` v${u.version}`)])));
}
export async function readText(f) { return f.size > 200_000 ? null : f.text().catch(() => null); }
