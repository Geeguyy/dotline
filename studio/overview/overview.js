// Overview of one project, the same places for a blank, a half and a full one. Main column: the next action with what else to fill beside it,
// four numbers, the workflow map, one chart. At the side: the goal, the pinned context and recent activity. Each fact is said once; its words are in the panel it opens.
import { h, fill } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { stateChip, avatar, sample, btn, aiBtn } from '../ui/parts.js';
import { popover, pickList } from '../ui/overlays.js';
import { vflow, FOLD_FROM } from '../ui/vflow.js';
import { dotChart, srTable } from '../ui/chart.js';
import { ago, day, dayTime, dur } from '../ui/format.js';
import { dispatch, ui, setUi } from '../store.js';
import { onUnsaved } from '../ui/typed.js';
import { url, nextUrl, go } from '../router.js';
import '../words.engineering.js';
import { draftSays, newestOf } from '../live/versions.js';
import { w } from '../words.js';
import { madeOf } from '../context/talk.js';
import { assess, graphOf, person, firstOf, myRole, canEdit, activityOf, lastActivity } from '../model.js';
import { openAgent } from '../context/open.js';
import { modeTag } from '../ui/modeTag.js';
import { agentNote } from '../live/agentParts.js';
import { addsStep, addStep, fillIt, fillWords, listOf, runEl, runOf } from '../workflow/fill.js';
import { askCard } from '../workflow/cardView.js';
import { byHand } from '../workflow/lacks.js';
import { contextRows, dotsOf, dotWords, lacksAt, mapRows, numbersOf } from './numbers.js';
import { stateMark } from '../brain/parts.js';
import { checkWorkflow, verdictWords } from '../workflow/validate.js';

const goalSent = {}, goalWhy = {}; // a goal the server refused is in its form again, with the reason
onUnsaved(['editGoal'], ({ project, why }) => { goalDraft[project] ??= goalSent[project]; goalWhy[project] = why; });
const goalDraft = {}; // project id → text being edited (survives a redraw, not a reload)
const goalOpen = {};  // project id → the whole goal is shown
let actFilter = 'all';
let actOpen = 5;

export function renderOverview(ctx) {
  const { d, p, route } = ctx;
  if (p.live?.setup) { queueMicrotask(() => go(url.page(route.company, p.id, 'start'), { replace: true })); return h('div', { class: 'page ov' }); } // there is no project to look at yet
  const a = assess(d, p);
  const g = graphOf(d, p);
  const sel = route.panel?.kind === 'step' ? route.panel.id : null;
  // two columns from 1200 px; narrower, one column: the side comes after the main one
  return h('div', { class: 'page ov' },
    head(ctx, a),
    meta(ctx),
    made(ctx),
    h('div', { class: 'ov-cols' },
      h('div', { class: 'ov-main' }, decide(ctx, a, canEdit(d, p)), numbers(ctx), workflow(ctx, g, sel), chart(ctx)),
      h('div', { class: 'ov-side' }, goal(ctx, canEdit(d, p)), context(ctx, g), activity(ctx))));
}

// a word that shows more on hover and on focus, and keeps it out of the first look
function hint(id, text) {
  return h('span', { class: 'hint', role: 'tooltip', id }, text);
}
const firstName = (d, id) => (id === d.me ? w('shell.youCap') : id === 'agent' ? 'Agent' : firstOf(person(d, id).name));
const whoShort = (d, id) => (id ? h('span', { class: 'who' }, avatar(d, id, 'sm'), firstName(d, id)) : null);

// ---------- head: back, title with switcher, state, three actions and More ----------
function head(ctx, a) {
  const { route, p } = ctx;
  const more = h('button', { type: 'button', class: 'btn icon-only', id: 'ov-more', 'aria-label': w('ov.more'), title: w('ov.more'), 'aria-haspopup': 'listbox', 'aria-expanded': 'false', onClick: (e) => {
    const items = [
      p.thread ? { id: 'thread', text: w('ov.thread'), icon: 'chat' } : null,
      { id: 'switch', text: w('shell.switchProject'), icon: 'updown' },
      { sep: true },
      { id: 'archive', text: w('ov.archive'), icon: 'archive' },
    ].filter(Boolean);
    const el = pickList({ label: w('ov.more'), items, onPick: (i) => {
      if (i.id === 'thread') go(url.page(route.company, p.id, 'start'));
      if (i.id === 'switch') ctx.switchProject(document.querySelector('.head .title-btn'));
      if (i.id === 'archive') go(url.page(route.company, p.id, 'settings', 'archive'));
    } });
    popover(e.currentTarget, el, { align: 'right' }); el.focusFirst();
  } }, icon('more'));
  return h('div', { class: 'head' },
    h('a', { class: 'icon-btn back', href: url.projects(route.company), 'aria-label': w('ov.back'), title: w('ov.back') }, icon('back')),
    h('h1', { tabindex: '-1' }, h('button', { type: 'button', class: 'title-btn', 'aria-haspopup': 'listbox', 'aria-expanded': 'false', 'aria-label': `${p.name}. ${w('shell.switchProject')}`, onClick: (e) => ctx.switchProject(e.currentTarget) }, p.name, icon('chevDown', 's20'))),
    stateChip(a.state, a.fill ? fillWords(a.fill) : null), modeTag(p),
    h('span', { class: 'grow' }),
    h('div', { class: 'actions' },
      aiBtn(w('ov.ask'), { solid: true, id: 'ask-agent', 'aria-haspopup': 'dialog', title: w('ov.askTip'), onClick: (e) => openAgent(ctx, { anchor: e.currentTarget }) }),
      p.live?.versions ? h('a', { class: 'btn', id: 'ov-use', href: url.connect(route.company) }, icon('link', 's16'), w('mc.use')) : null,
      h('a', { class: 'btn', href: url.page(route.company, p.id, 'settings') }, icon('settings', 's16'), w('ov.settings')),
      more));
}

// ---------- what a creation came to: one line, once, until it is closed or the workflow is tested ----------
function made(ctx) {
  const { d, p } = ctx, m = madeOf(d, p); if (!m || ui().madeSeen?.[p.id] === m.id) return null;
  return h('section', { class: 'panel ov-made', id: 'ov-made', role: 'status' }, h('span', { class: 'st ok' }, icon('ok')), h('div', null, h('b', null, w('su.made')), h('p', { class: 'ink2' }, m.line)), h('span', { class: 'grow' }),
    h('button', { type: 'button', class: 'icon-btn', id: 'ov-made-x', 'aria-label': w('su.close'), title: w('su.close'), onClick: () => setUi({ madeSeen: { ...(ui().madeSeen ?? {}), [p.id]: m.id } }) }, icon('close', 's16')));
}

// ---------- one quiet line of facts: owner, role, version, agent, last activity ----------
function meta(ctx) {
  const { d, p } = ctx;
  const ag = d.agents[p.agent];
  const saved = newestOf(p), version = saved ? h('a', { href: url.wf(ctx.route.company, p.id, { version: String(saved.n) }), title: saved.note }, saved.name) : p.activeVersion ? w('ov.version.active', { v: p.activeVersion }) : p.versions.length ? w('ov.version.saved', { v: p.versions.at(-1).id }) : w('ov.version.none');
  const item = (k, v, id, more) => h('span', { class: 'mi', id }, h('span', { class: 'k' }, k), v, more);
  return h('div', { class: 'meta-line' }, h('div', { class: 'facts-line' },
    item(w('ov.fact.owner'), whoShort(d, p.owner), 'mi-owner'),
    item(w('ov.fact.role'), w(`role.${myRole(d, p)}`), 'mi-role'),
    item(w('ov.fact.version'), version, 'mi-version', saved ? h('span', { class: 'muted' }, ` · ${w('vr.draft')} ${draftSays(p)}${p.live.version ? ` · ${w('vr.released', { v: p.live.version.id })}` : ''}`) : null),
    item(w('ov.fact.agent'), h('span', { title: ag.stand?.why ?? `${ag.name} ${ag.version} · ${ag.from}` }, `${ag.name} ${ag.version}`), 'mi-agent', ag.stand ? agentNote(d) : null),
    item(w('ov.fact.activity'), h('span', { title: day(lastActivity(d, p)) }, ago(lastActivity(d, p))), 'mi-activity')));
}

// ---------- what the steps work from: its state, a newer approved version, and the step where to change it ----------
function context(ctx, g) {
  const { d, p, route } = ctx, c = contextRows(d, p, g);
  if (!c) return null;
  const at = (x) => url.wf(route.company, p.id, { step: x.steps[0].step });
  const now = (x) => (x.state !== 'approved' ? h('a', { class: 'ov-ctx-m', href: at(x) }, stateMark(x.state)) : x.newer ? h('a', { class: 'small ov-ctx-m', href: at(x), title: w('next.contextOpen') }, w('ov.ctx.newer', { v: x.newer })) : h('span', { class: 'small muted' }, w('ov.ctx.ok')));
  return h('section', { class: 'panel', id: 'ov-ctx', 'aria-labelledby': 'ov-ctx-t' },
    h('div', { class: 'panel-h' }, h('h2', { id: 'ov-ctx-t' }, w('ov.ctx.h')), c.rows.length ? h('span', { class: 'count' }, String(c.rows.length)) : null),
    h('div', { class: 'panel-b' }, c.why ? h('p', { class: 'small muted' }, w(`ov.ctx.${c.why}`)) : h('ul', { class: 'ov-ctx' }, c.rows.map((x) => h('li', { 'data-ctx': x.key }, icon(x.ref.kind === 'brain' ? 'brain' : 'book', 's16'),
      h('div', null, x.name ? h('a', { href: url.item(route.company, p.id, x.ref) }, `${x.name} v${x.ref.version}`) : stateMark(x.state), h('span', { class: 'sub muted' }, x.steps.map((s) => s.stepName).join(', '))), now(x))))));
}

// ---------- goal, whole up to three lines, then More; Edit, Save, Cancel ----------
function goal(ctx, editable) {
  const { p } = ctx;
  const sec = h('section', { class: 'panel goal-panel', id: 'goal-panel', 'aria-labelledby': 'goal-t' });
  let error = goalWhy[p.id] ?? null;
  const draw = (focus) => {
    const editing = p.id in goalDraft;
    const open = !!goalOpen[p.id];
    const text = h('p', { class: `goal-text ${open ? 'open' : ''}`, id: 'goal-text', tabindex: '-1' }, h('span', { class: p.goal ? 't' : 't muted' }, p.goal || w('ov.goal.none')));
    const more = h('button', { type: 'button', class: 'link-btn small goal-more', id: 'goal-more', hidden: true, 'aria-expanded': open ? 'true' : 'false', 'aria-controls': 'goal-text',
      onClick: () => { goalOpen[p.id] = !open; draw(); document.getElementById('goal-more')?.focus(); } }, open ? w('ov.goal.less') : w('ov.goal.more'));
    fill(sec,
      h('div', { class: 'panel-h' }, h('h2', { id: 'goal-t' }, w('ov.goal')), h('span', { class: 'grow' }),
        !editing && editable ? btn(w('ov.goal.edit'), { kind: 'sm', icon: 'draft', id: 'goal-edit-btn', 'aria-label': w('ov.goal.editAria'), onClick: () => { goalDraft[p.id] = p.goal; error = null; draw(true); } }) : null),
      h('div', { class: 'panel-b' }, editing ? editor() : [text, more],
        !editable && !editing ? h('p', { class: 'small muted', style: { marginTop: '8px' } }, p.archived ? w('next.archivedWhy') : w('ov.goal.readonly')) : null));
    // "More" only when three lines do not hold the whole goal
    if (!editing) requestAnimationFrame(() => { if (open || text.scrollHeight > text.clientHeight + 1) more.hidden = false; });
    if (focus) sec.querySelector(editing ? 'textarea' : '#goal-edit-btn')?.focus();
  };
  const editor = () => {
    const count = h('span', { class: 'tiny muted' }, w('ov.goal.count', { n: goalDraft[p.id].length }));
    const ta = h('textarea', { class: 'textarea', id: 'goal-input', rows: 4, 'aria-label': w('ov.goal'), 'aria-invalid': error ? 'true' : 'false', 'aria-describedby': error ? 'goal-err' : null, value: goalDraft[p.id],
      onInput: (e) => { goalDraft[p.id] = e.target.value; count.textContent = w('ov.goal.count', { n: e.target.value.length }); },
      onKeydown: (e) => { if (e.key === 'Escape') { e.stopPropagation(); cancel(); } if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) save(); } });
    const cancel = () => { delete goalDraft[p.id]; delete goalWhy[p.id]; error = null; draw(true); };
    const save = () => {
      const t = goalDraft[p.id].trim();
      if (t.length < 10) { error = w('ov.goal.err'); draw(); sec.querySelector('textarea').focus(); return; }
      if (t.length > 600) { error = w('ov.goal.errLong'); draw(); sec.querySelector('textarea').focus(); return; }
      goalSent[p.id] = goalDraft[p.id]; delete goalDraft[p.id]; delete goalWhy[p.id];
      if (t !== p.goal) dispatch('editGoal', { project: p.id, goal: t }); else draw(true);
    };
    return h('div', { class: `goal-edit field ${error ? 'bad' : ''}` }, ta,
      error ? h('div', { class: 'err', id: 'goal-err', role: 'alert' }, icon('warn'), error) : null,
      h('div', { class: 'foot' }, count, h('span', { class: 'grow' }), btn(w('ov.goal.cancel'), { kind: 'sm', onClick: cancel }), btn(w('ov.goal.save'), { kind: 'sm', onClick: save })));
  };
  draw();
  return sec;
}

// ---------- the decision: next action, and beside it what blocks it or what else is to fill. Nothing else to fill: the next action stands alone ----------
function decide(ctx, a, editable) {
  const { d, p } = ctx;
  const card = d.live && editable && a.state !== 'decide' && !p.archived ? askCard(ctx) : null; if (card) return card; // the questions are the next action
  const beside = side(ctx, a);
  return h('section', { class: `panel decide ${beside ? '' : 'alone'}`, 'aria-label': w('ov.decide') }, nextAction(ctx, a, editable), beside);
}

function nextAction(ctx, a, editable) {
  const { d, p, route } = ctx;
  const n = a.next;
  const act = n.action;
  const fileInput = h('input', { type: 'file', hidden: true, onChange: (e) => { const f = e.target.files[0]; if (f) dispatch('attachFile', { project: p.id, slot: act.slot, name: f.name, size: f.size }); } });
  let primary;
  if (act.kind === 'attach') {
    primary = act.sample
      ? [btn(act.label, { kind: 'primary', icon: 'attach', id: 'next-do', onClick: () => dispatch('attachFile', { project: p.id, slot: act.slot, name: act.sample.name, size: act.sample.size }), disabled: !editable }),
        btn(w('ov.next.choose'), { 'data-attach': '', icon: 'upload', onClick: () => fileInput.click(), disabled: !editable }), fileInput]
      : [btn(act.label, { 'data-attach': '', kind: 'primary', icon: 'upload', id: 'next-do', onClick: () => fileInput.click(), disabled: !editable }), fileInput];
  } else if (act.kind === 'begin') {
    const own = { id: 'next-hand', disabled: !editable, onClick: () => addStep(route.company, p, null) };
    primary = [btn(act.label, { kind: 'primary', icon: 'chat', id: 'next-do', 'aria-haspopup': 'dialog', disabled: !editable, onClick: (e) => openAgent(ctx, { intent: 'propose', anchor: e.currentTarget }) }),
      window.innerWidth < 720 ? h('p', { class: 'small muted' }, w('lk.wide')) : btn(w('next.firstStep'), own)];
  } else if (act.kind === 'fill') primary = btn(act.label, { kind: 'primary', id: 'next-do', disabled: !editable, onClick: () => fillIt(route.company, p, act.row) });
  else if (act.kind === 'evidence') primary = btn(act.label, { kind: 'primary', icon: 'next', id: 'next-do', onClick: (e) => ctx.open(act.ref, e.currentTarget) });
  else if (act.kind === 'remind') primary = btn(act.label, { kind: 'primary', icon: 'bell', id: 'next-do', onClick: () => dispatch('remind', { project: p.id }) });
  else if (act.kind === 'restore') primary = btn(act.label, { kind: 'primary', icon: 'archive', id: 'next-do', onClick: () => dispatch('restore', { project: p.id }) });
  else if (act.kind !== 'none') primary = h('a', { class: 'btn primary', id: 'next-do', href: nextUrl(route.company, p, act, ctx.home) }, icon({ thread: 'chat', item: 'book', canvas: 'workflow' }[act.kind] ?? 'flask', 's16'), act.label);
  const second = n.second ? btn(n.second.label, { kind: 'ghost', onClick: (e) => ctx.open(n.second.ref, e.currentTarget) })
    : n.stops ? btn(w('nx.stopSee'), { kind: primary ? 'ghost' : '', id: 'ov-lacks', onClick: (e) => ctx.open({ kind: 'validation' }, e.currentTarget) }) : null;
  return h('section', { class: 'next', 'aria-labelledby': 'next-t' },
    h('div', { class: 'k' }, w('ov.next')),
    h('h2', { id: 'next-t' }, n.title),
    h('p', { class: 'why' }, h('span', { class: 't', title: n.why }, n.why), n.who ? h('span', { class: 'by' }, whoShort(d, n.who)) : null),
    primary || second ? h('div', { class: 'actions' }, primary, second) : null);
}

function side(ctx, a) {
  const { d, p } = ctx;
  const s = a.side;
  const row = ({ ic, tone, text, who: person_, sub, ref, id, why, initials }) => {
    const hid = why ? `${id}-why` : null;
    const kids = [h('span', { class: `st ${tone}` }, icon(ic)), h('span', { class: 'what' }, text), sub ? h('span', { class: 'sub' }, sub) : null, initials && person_ ? h('span', { class: 'who' }, avatar(d, person_, 'sm')) : whoShort(d, person_), h('span', { class: 'chev' }, icon('chevRight', 's16')), why ? hint(hid, why) : null];
    return h('button', { type: 'button', class: `side-row ${tone}`, id, 'aria-describedby': hid, onClick: (e) => ctx.open(ref, e.currentTarget) }, kids);
  };
  let title, count, rows;
  if (s.kind === 'lacks') return lacksEl(ctx, a);
  if (s.kind === 'blockers') {
    title = w('side.blockers'); count = String(s.items.length);
    rows = s.items.map((c) => row({ ic: 'block', tone: 'block', text: c.short, who: c.who, ref: c.ref, id: `chk-${c.id}`, why: c.why }));
  } else if (s.kind === 'waiting') {
    const ap = s.approval;
    title = w('side.waiting');
    rows = [row({ ic: 'wait', tone: 'wait', text: w('side.waitingItem', { v: ap.version }), sub: ap.remindedAt ? w('side.reminded', { when: ago(ap.remindedAt) }) : w('side.asked', { when: ago(ap.requestedAt) }), who: ap.reviewer, ref: { kind: 'approval' }, id: 'side-approval' })];
  } else if (s.kind === 'health') {
    title = w('side.health');
    rows = [row({ ic: 'rocket', tone: 'ok', text: w('side.liveOn', { v: s.live.version, target: s.live.target }), sub: w('side.since', { when: ago(s.live.at) }), who: s.live.by, initials: true, ref: { kind: 'version', id: s.live.version }, id: 'side-live' }),
      s.last ? row({ ic: s.last.status === 'failed' ? 'fail' : 'ok', tone: s.last.status === 'failed' ? 'block' : 'ok', text: w('side.lastRun', { when: ago(s.last.startedAt) }), sub: w(`run.${s.last.status}`), ref: { kind: 'run', id: s.last.id }, id: 'side-last-run' }) : null];
  } else {
    title = w('side.clear');
    rows = !graphOf(d, p).nodes.length ? [h('p', { class: 'small muted', id: 'side-nosteps' }, w('side.noSteps'))] : [row({ ic: s.issues.length ? 'warn' : 'ok', tone: s.issues.length ? 'wait' : 'ok', text: s.issues.length ? w('side.valSome', { n: s.issues.length }) : w('side.valOk'), ref: { kind: 'validation' }, id: 'side-validation' })];
  }
  return h('section', { class: 'side', 'aria-labelledby': 'side-t' },
    h('h2', { id: 'side-t' }, title, count ? h('span', { class: 'count' }, count) : null),
    h('div', { class: 'side-rows' }, rows));
}

// what else the project lacks: the first rows of the one list after the one the next action is about. A row is one press; the whole list opens beside
const SHOWN = 3;
function lacksEl(ctx, a) {
  const { d, p, route } = ctx, l = listOf(d, p), first = a.next.action.row?.id, all = [...l.fill, ...l.also], rest = all.sort((x, y) => l.hot.has(y.id) - l.hot.has(x.id)).filter((r) => r.id !== first), rows = rest.slice(0, SHOWN), run = runEl(ctx, runOf(ctx), 'ov-run', true);
  const row = (r, k) => {
    const hot = l.hot.has(r.id), kids = [h('span', { class: `st ${hot ? 'block' : 'todo'}` }, icon(hot ? 'block' : 'todo')), h('span', { class: 'what' }, r.text)], on = { 'data-row': r.id, id: `ov-fill-${k}` };
    if (addsStep(r) && window.innerWidth < 720) return h('div', { class: 'side-row quiet still', ...on, title: w('lk.wide') }, kids);
    return h('button', { type: 'button', class: 'side-row quiet', ...on, title: w(byHand(r)), onClick: () => fillIt(route.company, p, r) }, kids, h('span', { class: 'chev' }, icon('chevRight', 's16')));
  };
  const more = all.length > (first ? 1 : 0) + rows.length ? w('lk.all', { n: all.length }) : null;
  if (!rows.length && !run) return null;
  return h('section', { class: 'side', 'aria-labelledby': 'side-t' },
    h('h2', { id: 'side-t', 'data-fill': l.fill.length }, w(rows.length ? 'lk.restT' : 'ar.h')),
    rows.length ? h('div', { class: 'side-rows' }, rows.map(row)) : null,
    more ? h('div', null, h('button', { type: 'button', class: 'link-btn small', id: 'ov-lacks', onClick: (e) => ctx.open({ kind: 'validation' }, e.currentTarget) }, more)) : null,
    run ? h('div', { class: 'side-run', id: 'ov-run' }, rows.length ? h('h3', null, w('ar.h')) : null, run) : null);
}

// ---------- four numbers in one line ----------
function numbers(ctx) {
  return h('dl', { class: 'panel numbers', id: 'ov-numbers', 'aria-label': w('ov.ops') }, numbersOf(ctx.d, ctx.p).map((n) => h('div', { class: 'num', 'data-num': n.id },
    h('dt', null, n.name), h('dd', null, h('b', null, n.value), h('span', { class: 'small muted' }, n.sub), n.apart ? h('span', { class: 'small muted', 'data-apart': '' }, n.apart) : null))));
}

// ---------- the workflow map: every step in the order it runs, filled or what it lacks; a press opens the step ----------
function workflow(ctx, g, sel) {
  const { d, p, route } = ctx, at = lacksAt(d, p), rows = Object.fromEntries(mapRows(d, p, at).map((r) => [r.id, r]));
  const chosen = ui().wfFold?.[p.id] ?? {}, foldable = g.nodes.length >= FOLD_FROM && g.groups.length > 0; // every step is shown until a person folds a group
  const anyOpen = g.groups.some((x) => !chosen[x.id]);
  const setFold = (patch) => setUi({ wfFold: { ...(ui().wfFold ?? {}), [p.id]: { ...chosen, ...patch } } });
  const say = (id) => { const r = rows[id] ?? { filled: !at[id], lacks: at[id]?.text, hot: at[id]?.hot }; return h('span', { class: `say ${r.hot ? 'hot' : ''}`, 'data-filled': r.filled ? 'yes' : 'no' }, icon(r.filled ? 'ok' : r.hot ? 'warn' : 'todo', 's16'), r.filled ? w('ov.map.filled') : r.lacks); };
  return h('section', { class: 'panel wf', id: 'ov-map', 'aria-labelledby': 'graph-t' },
    h('div', { class: 'panel-h' }, h('h2', { id: 'graph-t' }, w('ov.map')), h('span', { class: 'grow' }),
      foldable ? h('button', { type: 'button', class: 'link-btn small', id: 'wf-fold-all', onClick: () => setFold(Object.fromEntries(g.groups.map((x) => [x.id, anyOpen]))) }, anyOpen ? w('vf.foldAll') : w('vf.openAll')) : null,
      h('a', { class: 'btn sm', id: 'open-canvas', href: url.wf(route.company, p.id, sel ? { step: sel } : {}) }, icon('workflow', 's16'), w('ov.canvas'))),
    g.nodes.length
      ? h('div', { class: 'wf-b' }, vflow(g, d.nodeTypes, { flags: Object.fromEntries(Object.entries(at).map(([id, x]) => [id, x.text])), calm: (id) => !at[id]?.hot, say, selected: sel, folded: chosen, onFold: (id, shut) => setFold({ [id]: shut }), onPick: (n, el) => ctx.open({ kind: 'step', id: n.id }, el) }))
      : h('div', { class: 'panel-b' }, h('p', { class: 'muted' }, w('ov.map.empty'))));
}

// ---------- one chart: a dot for each test or run ----------
const chartPanel = (id, title, line, ...kids) => h('section', { class: 'panel cpanel', id, 'aria-labelledby': `${id}-t` }, h('div', { class: 'panel-h' }, h('h2', { id: `${id}-t` }, title), line), kids);
function chart(ctx) {
  const { d, p } = ctx, { dots, of } = dotsOf(d, p);
  if (!dots.length) return chartPanel('ch-ran', w('ov.ran'), null, h('div', { class: 'panel-b' }, h('p', { class: 'muted' }, w('ov.ran.none'))));
  const mark = (ok) => h('span', null, h('span', { class: `sw dot ${ok ? 'ok' : 'bad'}` }), w(ok ? 'ov.dot.ok' : 'ov.dot.bad'));
  return chartPanel('ch-ran', w('ov.ran'), [h('span', { class: 'count' }, of > dots.length ? w('ov.ran.newest', { n: dots.length, of }) : String(of)), d.live ? null : sample(), h('span', { class: 'grow' }), h('span', { class: 'legend' }, mark(true), mark(false))],
    dotChart(dots.map((r) => ({ key: `ran-${r.id}`, id: r.id, label: day(r.at), ms: r.ms, ok: r.ok, tip: dotWords(r) })), { label: w('ov.ran.aria', { n: dots.length }), onPick: (it, el) => ctx.open(d.live ? { kind: 'ran', id: it.id } : { kind: 'run', id: it.id }, el) }),
    srTable(w('ov.ran'), ['kind', 'when', 'took', 'result'].map((k) => w(`ov.ran.${k}`)), dots.map((r) => [w(r.kind === 'test' ? 'ov.dot.test' : 'ov.dot.run', { v: r.version }), dayTime(r.at), dur(r.ms), w(r.ok ? 'ov.dot.ok' : 'ov.dot.bad')]), 'data-ran'));
}

// ---------- recent activity: five lines, a filter, and all of it one press away ----------
function activity(ctx) {
  const { d, p, route } = ctx;
  const all = activityOf(d, p);
  const kinds = ['all', ...['change', 'file', 'test', 'approval', 'run', 'tool'].filter((k) => all.some((x) => x.kind === k))];
  if (!kinds.includes(actFilter)) actFilter = 'all';
  const sec = h('section', { class: 'panel act-panel', 'aria-labelledby': 'act-t' });
  const draw = () => {
    const list = actFilter === 'all' ? all : all.filter((x) => x.kind === actFilter);
    const shown = list.slice(0, actOpen);
    fill(sec,
      h('div', { class: 'panel-h' }, h('h2', { id: 'act-t' }, w('ov.activity'), h('span', { class: 'count' }, String(all.length))), h('span', { class: 'grow' }),
        h('div', { class: 'seg', role: 'group', 'aria-label': w('ov.activity.filter') },
          kinds.map((k) => h('button', { type: 'button', 'aria-pressed': actFilter === k ? 'true' : 'false', onClick: () => { actFilter = k; actOpen = 5; draw(); sec.querySelector('[aria-pressed="true"]')?.focus(); } }, w(`ov.activity.${k}`))))),
      h('div', { class: 'rows' },
        shown.length ? shown.map((x) => {
          const inner = [avatar(d, x.who, 'sm'), h('span', { class: 'txt' }, x.text), h('span', { class: 'kind' }, `${person(d, x.who).name} · ${w(`ov.activity.${x.kind}`)}`), h('span', { class: 'when', title: day(x.at) }, ago(x.at))];
          const ref = x.ref;
          if (ref.kind === 'thread') return h('a', { class: 'row-btn act', href: url.page(route.company, p.id, 'start') }, inner);
          if (ref.kind === 'pgthread') return h('a', { class: 'row-btn act', href: url.pg(route.company, p.id, ref.id, 'msg', ref.item) }, inner);
          if (ref.kind === 'settings') return h('a', { class: 'row-btn act', href: url.page(route.company, p.id, 'settings') }, inner);
          if (ref.kind === 'goal') return h('button', { type: 'button', class: 'row-btn act', onClick: () => document.getElementById('goal-text')?.focus() }, inner);
          return h('button', { type: 'button', class: 'row-btn act', id: `row-${x.id}`, onClick: (e) => ctx.open(ref, e.currentTarget) }, inner);
        }) : h('div', { class: 'empty small' }, w('ov.activity.none'))),
      list.length > shown.length ? h('div', { class: 'more-row' }, h('button', { type: 'button', class: 'link-btn small', id: 'act-all', onClick: () => { actOpen = list.length; draw(); } }, w('ov.activity.all2', { n: list.length }))) : null);
  };
  draw();
  return sec;
}
