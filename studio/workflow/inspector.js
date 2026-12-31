// The inspector at the right of the canvas, only while something is chosen. A press only looks: purpose, inputs and outputs with
// their type and source, tool and version, condition, retries and limits, and what the step lacks with how to mend it.
// Edit step is its own press, with Save and Cancel; only the chosen step changes. A For each and a Condition are edited here too.
import { stepTest } from '../live/evaluation.js';
import { addStep, rowEl, runEl } from './fill.js';
import { issueEl } from './fixBtn.js';
import { answersRead } from '../live/map.js';
import { h, fill } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { btn, aiBtn } from '../ui/parts.js';
import { dispatch, ui } from '../store.js';
import { asSent, typed, onUnsaved } from '../ui/typed.js';
import { url, go } from '../router.js';
import { w } from '../words.js';
import { person, canEdit } from '../model.js';
import { size } from '../ui/format.js';
import * as G from './graph.js';
import { drawnPaths } from './layout.js';
import { bindingsLook, resPanel, askToolForm, bindingsEdit } from './bindings.js';
import * as R from '../resources.js';
import { modeOf } from '../mode.js';
import { mergeChecks, mergeEvidence, isWork, checkText } from './contract.js';
import { mendEl } from '../testing/preflight.js';
import { contractLook, contractDraft, contractEdit, fromRun } from './contractView.js';

const local = { asking: null, replacing: null }; // a step whose Ask for a tool is open · the reference whose difference is shown

// a save the server refused: what was typed is in the form again, on the newest step, with the reason
const sent = {};
onUnsaved(['wfEdit', 'wfLoop', 'wfRename'], ({ type, project, payload, why, open }) => {
  const key = `${project}/${payload.id}`; if (!sent[key]) return;
  drafts[key] = sent[key]; errors[key] = why; delete sent[key]; open(type === 'wfEdit' ? { step: payload.id, edit: true } : { frame: payload.id, edit: true });
});
const drafts = {}; // `${project}/${id}` → the fields being edited (kept through a redraw, not a reload)
const errors = {};
const sec = (title, ...kids) => h('section', { class: 'ins-sec' }, title ? h('h3', null, title) : null, ...kids);
const kv = (pairs) => h('dl', { class: 'kv' }, pairs.filter(Boolean).flatMap(([k, v]) => [h('dt', null, k), h('dd', null, v)]));

export function inspectorEl(ctx, m, sel, H0) {
  const redraw = () => window.dispatchEvent(new Event('studio:redraw'));
  const H = { ...H0, askTool: (id) => { local.asking = `${ctx.p.id}/${id}`; redraw(); queueMicrotask(() => document.getElementById('ask-name')?.focus()); },
    replacing: (v) => { if (v === undefined) return local.replacing; local.replacing = v; redraw(); return v; } };
  if (local.replacing && !ctx.route.wf?.res) local.replacing = null;
  const n0 = G.nodeOf(m.g, sel);
  if (n0 && local.asking === `${ctx.p.id}/${n0.id}`) return askToolForm(ctx, m, n0, () => { local.asking = null; redraw(); });
  if (n0 && ctx.route.wf?.res) return resPanel(ctx, m, n0, ctx.route.wf.res, H);
  const chosen = [...new Set([sel, ...H.multi()])].filter((x) => G.nodeOf(m.g, x) || G.groupOf(m.g, x));
  if (chosen.length > 1) return multiEl(ctx, m, chosen, H);
  const n = G.nodeOf(m.g, sel);
  if (n) return ctx.route.wf?.edit && m.editable ? stepEdit(ctx, m, n, H) : stepLook(ctx, m, n, H);
  const gr = G.groupOf(m.g, sel);
  if (gr?.kind === 'loop') return ctx.route.wf?.edit && m.editable ? loopEdit(ctx, m, gr, H) : loopLook(ctx, m, gr, H);
  if (gr?.kind === 'phase') return ctx.route.wf?.edit && m.editable ? phaseEdit(ctx, m, gr) : phaseLook(ctx, m, gr);
  return h('div', { class: 'ins' }, head(ctx, m, { ic: 'warn', kind: w('wf.ins.gone'), title: w('wf.ins.goneTitle') }), h('p', { class: 'muted' }, w('wf.ins.goneBody')));
}

// a long text of a person: its first lines, and all of it at a press, as it was written
const opened = new Set();
function longText(text, key) {
  const p = h('p', { class: 'ins-text' }, text); if (text.length <= 150 && text.split('\n').length <= 3) return p;
  const b = h('button', { type: 'button', class: 'link-btn small', id: `ins-all-${key.replace('/', '-')}`, onClick: () => { if (!opened.delete(key)) opened.add(key); draw(); } });
  const draw = () => { const on = opened.has(key); p.classList.toggle('short', !on); b.textContent = w(on ? 'nx.less' : 'nx.all'); b.setAttribute('aria-expanded', String(on)); };
  draw(); return h('div', { class: 'ins-long' }, p, b);
}

const closeTo = (ctx) => url.wf(ctx.route.company, ctx.p.id, { fold: ctx.route.wf?.fold });
function head(ctx, m, { ic, kind, title, state, more }) {
  return h('div', { class: 'ins-h' },
    h('div', { class: 'grow' }, h('div', { class: 'kind' }, icon(ic, 's16'), h('span', null, kind), state ?? null), h('h2', { id: 'ins-title', tabindex: '-1' }, title)),
    more ?? null,
    h('a', { class: 'icon-btn', id: 'ins-close', href: closeTo(ctx), 'aria-label': w('wf.ins.close'), title: `${w('wf.ins.close')} (Esc)` }, icon('close')));
}

// ---------- a step, looked at ----------
function stepLook(ctx, m, n, H) {
  const { d, p, route } = ctx;
  const t = d.nodeTypes[n.type];
  const contract = modeOf(p).contract;
  const g = m.g;
  const probs = m.lacks.filter((i) => i.node === n.id), cannot = m.stand?.cannot.filter((i) => i.step === n.id) ?? [], held = new Set(cannot.map((i) => i.id));
  const binds = G.bindings(g, n), answered = m.live ? answersRead(n.raw) : [];
  const out = G.outputOf(n);
  // where its output goes; a Condition says it per path, and an open path of a loop's step ends the round
  const goes = n.type === 'branch'
    ? drawnPaths(n).map((c) => { const e = g.edges.find((x) => x.from === n.id && x.label === c.label); return `${c.label}: ${e ? G.nameOf(g, e.to) : G.loopOf(g, n.id) ? w('wf.ins.toCollect', { loop: G.loopOf(g, n.id).label }) : w('wf.ins.nowhere')}`; })
    : G.nextOf(g, n.id).map((x) => G.nameOf(g, x));
  const lp = G.loopOf(g, n.id);
  const tool = n.tool ? d.tools[n.tool] : null;
  const slot = n.file;
  const file = slot ? p.files?.[slot] : null;
  const editBtn = m.editable ? h('a', { class: 'btn', id: 'ins-edit', href: url.wf(route.company, p.id, { fold: route.wf.fold, step: n.id, from: route.wf.from, edit: true }) }, icon('draft', 's16'), w('wf.edit')) : null;
  return h('div', { class: `ins ${m.list?.calm(n.id) ? 'calm' : ''}`, 'data-ins': n.id },
    head(ctx, m, { ic: t.icon, kind: t.word, title: n.name, state: ctx.d.live ? stepTest(ctx, n) : null, more: m.editable ? h('button', { type: 'button', class: 'icon-btn', id: 'ins-more', 'aria-label': w('wf.ins.more'), title: w('wf.ins.more'), 'aria-haspopup': 'listbox', 'aria-expanded': 'false', onClick: (e) => moreMenu(ctx, m, n, H, e.currentTarget) }, icon('more')) : null }),
    h('div', { class: 'ins-actions' }, editBtn,
      m.editable ? aiBtn(w('ctx.step.menu'), { id: 'ins-ask', 'aria-haspopup': 'listbox', onClick: (e) => H.ask(e.currentTarget, [n.id]) }) : null),
    sec(w('wf.ins.purpose'), n.purpose ? longText(n.purpose, `purpose/${n.id}`) : h('p', { class: 'muted' }, w('wf.ins.noPurpose')), h('p', { class: 'small muted' }, t.does)),
    contract ? fromRun(ctx, n) : null,
    cannot.length ? sec(w('st.node'), h('ul', { class: 'ins-lacks', id: 'ins-cannot' }, cannot.map((i, k) => issueEl(ctx, i, { id: `ins-cannot-${k}`, here: true })))) : null,
    probs.some((i) => !held.has(i.id)) ? sec(w('wf.ins.lacks'), h('ul', { class: 'ins-lacks' }, probs.filter((i) => !held.has(i.id)).map((i, k) => (m.list ? rowEl(ctx, m.list, i, { id: `ins-fill-${k}`, control: mendOf(ctx, m, n, i, H) }) : h('li', null, h('span', { class: 'st block' }, icon('block', 's16')), h('div', null, h('p', null, i.text), mendOf(ctx, m, n, i, H))))))) : null,
    m.stand?.run.some((i) => i.step === n.id) ? sec(w('ar.h'), runEl(ctx, m.stand.run.filter((i) => i.step === n.id), 'ins-run')) : null,
    contract ? contractLook(ctx, m, n) : bindingsLook(ctx, m, n, H, 'executor'),
    sec(w('wf.ins.io'),
      h('table', { class: 'ins-io' },
        h('thead', null, h('tr', null, h('th', null, w('wf.ins.in')), h('th', null, w('wf.ins.type')), h('th', null, w('wf.ins.source')))),
        h('tbody', null, binds.length ? binds.map((b) => h('tr', null, h('td', null, b.input.name, b.input.required ? null : h('span', { class: 'muted' }, ` · ${w('wf.ins.optional')}`)), h('td', null, G.typeWord(b.input.type)),
          h('td', null, b.from.length ? b.from.map((x) => (lp && x === lp.over ? w('wf.ins.byLoopOf', { loop: lp.label, step: G.nameOf(g, x) }) : answered.includes(x) ? w('st.answerOf', { step: G.nameOf(g, x) }) : G.nameOf(g, x))).join(', ') : b.byLoop ? w('wf.ins.byLoop', { loop: G.groupOf(g, b.byLoop).label }) : h('span', { class: 'st block' }, icon('warn', 's16'), w('wf.ins.noSource'))))) : h('tr', null, h('td', { colspan: 3, class: 'muted' }, w('wf.ins.noInputs'))))),
      out ? h('p', { class: 'small ins-out' }, h('b', null, w('wf.ins.out')), ` ${G.typeWord(out.type).includes(out.name) ? G.typeWord(out.type) : `${out.name} (${G.typeWord(out.type)})`} → `, goes.length ? goes.join(', ') : h('span', { class: 'muted' }, lp ? w('wf.ins.toCollect', { loop: lp.label }) : w('wf.ins.nowhere'))) : h('p', { class: 'small muted' }, w('wf.ins.noOut'))),
    bindingsLook(ctx, m, n, H, 'rest'),
    kvBlock(ctx, m, n, tool, file, slot, lp),
    m.live ? null : h('div', { class: 'ins-later' }, h('p', { class: 'small muted' }, w('wf.ins.later')),
      h('a', { class: 'btn sm', id: 'ins-test', href: url.page(route.company, p.id, 'testing') }, icon('flask', 's16'), w('wf.ins.test'), h('span', { class: 'tag plain' }, w('wf.ins.testLater')))));
}

function kvBlock(ctx, m, n, tool, file, slot, lp) {
  const { d, p } = ctx;
  const g = m.g;
  const rows = [
    n.type === 'file' ? [w('wf.ins.file'), file ? `${file.name} · ${size(file.size)}` : h('span', { class: 'st block' }, icon('warn', 's16'), w('ev.file.missing'))] : null,
    (n.uses ?? []).length ? [w('wf.ins.reads'), (n.uses ?? []).map((s) => `${g.nodes.find((x) => x.file === s)?.name ?? s}: ${p.files?.[s]?.name ?? w('ev.file.missing')}`).join(' · ')] : null,
    n.instructions ? [w('wf.ins.instructions'), longText(n.instructions, `instructions/${n.id}`)] : null,
    n.type === 'branch' ? [w('wf.ins.paths'), h('div', { class: 'ins-paths' }, drawnPaths(n).map((c) => h('div', null, h('b', null, c.label), h('span', { class: 'muted' }, ` · ${c.when === 'default' ? w('wf.path.default') : G.whenText(c)}`))))] : null,
    n.type === 'branch' && m.live ? [w('wf.live.run'), w('wf.st.notConnected')] : null,
    n.type === 'human' ? [w('wf.ins.approver'), n.who ? person(d, n.who).name : h('span', { class: 'st block' }, icon('warn', 's16'), w('wf.d.noApprover'))] : null,
    n.deliver ? [w('wf.ins.deliver'), n.deliver] : null,
    lp ? [w('wf.ins.loop'), h('button', { type: 'button', class: 'link-btn', id: 'ins-loop', onClick: () => go(url.wf(ctx.route.company, p.id, { fold: ctx.route.wf.fold, frame: lp.id })) }, lp.label)] : null,
    lp ? [w('wf.ins.loopLimits'), w('ev.step.limitVal', { max: lp.limit?.maxItems ?? '—', retries: lp.limit?.retries ?? 0 })] : null,
    modeOf(p).contract ? null : [w('wf.ins.retries'), n.retries != null ? w('wf.ins.retriesN', { n: n.retries }) : lp ? w('wf.ins.retriesLoop') : w('wf.ins.retriesNone')],
    [w('wf.ins.timeout'), n.timeoutS ? w('wf.ins.timeoutS', { n: n.timeoutS }) : w('wf.ins.timeoutNone')],
  ];
  return sec(w('wf.ins.settings'), kv(rows));
}

// how to mend what a step lacks, at the place it is said
function mendOf(ctx, m, n, i, H) {
  const { d, p } = ctx;
  if (!m.editable) return null;
  if (m.live && ['file', 'tool'].includes(i.kind)) return null; // not connected: there is nothing to press
  if (i.kind === 'file' || i.kind === 'waitFile') { // a step that waits for a file can attach it from here too
    const input = h('input', { type: 'file', hidden: true, onChange: (e) => { const f = e.target.files[0]; if (f) dispatch('attachFile', { project: p.id, slot: i.slot, name: f.name, size: f.size }); } });
    const sample = p.sample?.slot === i.slot ? p.sample : null;
    return h('div', { class: 'actions' }, sample ? btn(w('ev.file.sample'), { kind: 'sm', icon: 'attach', id: `mend-${n.id}-sample`, onClick: () => dispatch('attachFile', { project: p.id, slot: i.slot, name: sample.name, size: sample.size }) }) : null,
      btn(w('ev.file.choose'), { 'data-attach': '', kind: 'sm', icon: 'upload', onClick: () => input.click() }), input);
  }
  if (i.kind === 'context') return mendEl(ctx, i.pin, `mend-${n.id}-pin`);
  if (i.kind === 'tool') return h('div', { class: 'actions' }, btn(w('next.toolOpen'), { kind: 'sm', icon: 'tool', id: `mend-${n.id}-tool`, onClick: (e) => ctx.open({ kind: 'tool', id: i.tool }, e.currentTarget) }),
    aiBtn(w('wf.mend.askOther'), { kind: 'sm', id: `mend-${n.id}-ask`, onClick: (e) => H.ask(e.currentTarget, [n.id]) }));
  if (m.live && i.kind === 'deadEnd') {
    const to = [...m.g.nodes.map((x) => x.id), ...m.g.groups.filter((x) => x.kind === 'loop').map((x) => x.id)].filter((x) => x !== n.id && G.canConnect(m.g, n.id, x).ok); if (!to.length) return null;
    const sel = h('select', { class: 'input sm', id: `mend-${n.id}-to`, 'aria-label': w('lk.goesTo') }, to.map((x) => h('option', { value: x }, G.nameOf(m.g, x))));
    return h('div', { class: 'actions' }, sel, btn(w('wf.mend.connect'), { kind: 'sm', icon: 'link', id: `mend-${n.id}-go`, onClick: () => { const out = dispatch('wfConnect', { project: p.id, from: n.id, to: sel.value }); if (out.error) H.say(out.error); } }));
  }
  if (i.kind === 'unbound') {
    const cands = [...m.g.nodes.map((x) => x.id), ...m.g.groups.filter((x) => x.kind === 'loop').map((x) => x.id)].filter((x) => x !== n.id && G.canConnect(m.g, x, n.id).ok);
    if (!cands.length) return [h('p', { class: 'small muted' }, w('wf.mend.noFeed')), m.live && window.innerWidth >= 720 ? btn(w('lk.addInput'), { kind: 'sm', icon: 'plus', id: `mend-${n.id}-add`, onClick: () => addStep(ctx.route.company, p, 'input') }) : null];
    const sel = h('select', { class: 'input sm', id: `mend-${n.id}-from`, 'aria-label': w('wf.mend.from', { input: i.input }) }, cands.map((x) => h('option', { value: x }, G.nameOf(m.g, x))));
    return h('div', { class: 'actions' }, sel, btn(w('wf.mend.connect'), { kind: 'sm', icon: 'link', id: `mend-${n.id}-connect`, onClick: () => { const out = dispatch('wfConnect', { project: p.id, from: sel.value, to: n.id }); if (out.error) H.say(out.error); } }),
      h('span', { class: 'tiny muted' }, w('wf.mend.orDraw')));
  }
  return null;
}

function moreMenu(ctx, m, n, H, anchor) {
  import('../ui/overlays.js').then(({ pickList, popover }) => {
    const lp = G.loopOf(m.g, n.id);
    const loops = m.g.groups.filter((x) => x.kind === 'loop' && x.id !== lp?.id);
    const items = [
      { id: 'dup', text: w('wf.duplicate'), icon: 'copy' },
      { id: 'copy', text: w('wf.copy'), icon: 'copy', sub: w('wf.copyKey') },
      { id: 'connect', text: w('wf.connectTo'), icon: 'link' },
      lp ? { id: 'out', text: w('wf.takeOut', { loop: lp.label }), icon: 'loop' } : null,
      ...loops.map((x) => ({ id: `in:${x.id}`, text: w('wf.putIn', { loop: x.label }), icon: 'loop' })),
      { sep: true },
      { id: 'del', text: w('wf.delete'), icon: 'trash' },
    ].filter(Boolean);
    const el = pickList({ label: w('wf.ins.more'), items, onPick: (it) => {
      if (it.id === 'dup') H.duplicate([n.id]);
      if (it.id === 'copy') H.copy([n.id]);
      if (it.id === 'del') deleteFlow(ctx, m, [n.id]);
      if (it.id === 'out') dispatch('wfSetLoop', { project: ctx.p.id, id: n.id, loop: null });
      if (it.id.startsWith('in:')) dispatch('wfSetLoop', { project: ctx.p.id, id: n.id, loop: it.id.slice(3) });
      if (it.id === 'connect') connectMenu(ctx, m, n, H, anchor);
    } });
    popover(anchor, el, { align: 'right' });
    el.focusFirst();
  });
}
// a line without a mouse: choose the step it goes to; a refused one says why
function connectMenu(ctx, m, n, H, anchor) {
  import('../ui/overlays.js').then(({ pickList, popover }) => {
    const all = [...m.g.nodes.filter((x) => x.id !== n.id).map((x) => ({ id: x.id, text: x.name })), ...m.g.groups.filter((x) => x.kind === 'loop').map((x) => ({ id: x.id, text: x.label }))];
    const items = all.map((x) => { const ok = G.canConnect(m.g, n.id, x.id); return { ...x, icon: ok.ok ? 'link' : 'block', sub: ok.ok ? null : ok.why }; });
    const el = pickList({ label: w('wf.connectTo'), search: true, placeholder: w('wf.find'), items, empty: () => w('wf.findNone', { q: '' }), onPick: (it) => { const out = dispatch('wfConnect', { project: ctx.p.id, from: n.id, to: it.id }); if (out.error) H.say(out.error); } });
    popover(anchor, el, { align: 'right' });
    el.focusFirst();
  });
}

// ---------- a step, edited: name, purpose, the settings of its kind, retries, time limit ----------
function stepEdit(ctx, m, n, H) {
  const { d, p, route } = ctx;
  const key = `${p.id}/${n.id}`;
  const t = d.nodeTypes[n.type];
  const f = typed(drafts, key, { executor: R.executorOf(n), skill: n.skill ? structuredClone(n.skill) : null, brain: structuredClone(n.brain ?? []), tools: structuredClone(R.toolsOf(ctx.d, n)), checks: (n.checks ?? []).filter((c) => !c.exact).map(checkText).join('\n'), ...(modeOf(p).contract ? { contract: contractDraft(n, m.g, p) } : {}), name: n.name, purpose: n.purpose ?? '', retries: n.retries ?? '', timeoutS: n.timeoutS ?? '', tool: n.tool ?? '', who: n.who ?? '', file: n.file ?? '', instructions: n.instructions ?? '', deliver: n.deliver ?? '', conditions: structuredClone(n.conditions ?? []).map((c) => ({ ...(c.when === 'default' ? {} : { op: 'gt' }), ...c, ...(c.when !== 'default' && !c.field ? G.parseWhen(c.when) ?? {} : {}), was: c.label })) });
  const err = errors[key];
  const set = (k) => (e) => { f[k] = e.target.value; };
  const field = (id, label, control, help) => h('div', { class: 'field' }, h('label', { for: id }, label), control, help ? h('div', { class: 'help' }, help) : null);
  const contract = modeOf(p).contract, k = f.contract;
  if (k) k.executor = f.executor;
  const cancel = () => { delete drafts[key]; delete errors[key]; go(url.wf(route.company, p.id, { fold: route.wf.fold, step: n.id, from: route.wf.from })); };
  const save = () => {
    const patch = { name: f.name, purpose: f.purpose.trim(), retries: f.retries === '' ? null : Number(f.retries), timeoutS: f.timeoutS === '' ? null : Number(f.timeoutS),
      executor: f.executor, skill: f.skill, brain: f.brain.length ? f.brain : null, checks: [...(n.checks ?? []).filter((c) => c.exact), ...f.checks.split('\n').map((x) => x.trim()).filter(Boolean)] };
    if (contract) {
      const work = isWork({ ...n, executor: f.executor });
      const was = { constraints: n.constraints ?? null, capability: n.capability ?? null };
      Object.assign(patch, { checks: mergeChecks(n, k.rows), evidence: mergeEvidence(n, k.evidence), onMissing: k.onMissing === 'stop' && !n.onMissing ? null : k.onMissing });
      if (work) Object.assign(patch, { constraints: k.constraints.trim() || (was.constraints === null ? null : ''), capability: k.capability.trim() || (was.capability === null ? null : ''), onFail: k.onFail === 'stop' && !n.onFail ? null : k.onFail });
      if (!patch.evidence.length && !n.evidence) patch.evidence = null;
      if (n.type === 'check') patch.reads = k.reads;
      if (k.onFail === 'retry' && !patch.retries) patch.retries = 1;
    }
    if (!patch.checks.length) patch.checks = null;
    if (n.type !== 'tool' && !contract) patch.tools = f.tools.length ? f.tools : (n.tools ? [] : null);
    if (n.type === 'tool') patch.tool = f.tool || null;
    if (n.type === 'human') patch.who = f.who || null;
    if (n.type === 'file') patch.file = f.file || null;
    if (n.type === 'agent' || (contract && n.type === 'capability')) patch.instructions = f.instructions.trim() || null;
    if (n.type === 'output') patch.deliver = f.deliver.trim() || null;
    if (n.type === 'branch') {
      patch.conditions = f.conditions.map((c) => (c.when === 'default' ? { label: c.label.trim(), when: 'default' } : m.live && !c.field && !String(c.value ?? '').trim() ? { label: c.label.trim(), when: c.when ?? '' } : G.conditionOf(c)));
      if (m.live) patch.unfinished = true;
      patch.renames = Object.fromEntries(f.conditions.filter((c) => c.was && c.was !== c.label.trim()).map((c) => [c.was, c.label.trim()]));
    }
    if (n.type === 'branch') { const e2 = G.conditionsError(patch.conditions, patch.unfinished); if (e2) { errors[key] = e2; window.dispatchEvent(new Event('studio:redraw')); return; } }
    sent[key] = asSent(f);
    const out = dispatch('wfEdit', { project: p.id, id: n.id, patch });
    if (out.error) { errors[key] = out.error; window.dispatchEvent(new Event('studio:redraw')); return; }
    delete drafts[key]; delete errors[key];
    go(url.wf(route.company, p.id, { fold: route.wf.fold, step: n.id, from: route.wf.from }));
  };
  const typeFields = [];
  if (n.type === 'tool') typeFields.push(field('ed-tool', w('wf.ins.tool'), h('select', { class: 'input', id: 'ed-tool', onChange: set('tool') }, h('option', { value: '' }, w('wf.ed.noTool')), Object.values(d.tools).map((x) => h('option', { value: x.id, selected: f.tool === x.id }, `${x.name} · ${x.stands ? x.stands : x.status === 'approved' ? x.version : w('wf.pal.notRegistered')}`)))));
  if (n.type === 'human') {
    const people = Object.keys(p.roles ?? {});
    typeFields.push(field('ed-who', w('wf.ins.approver'), h('select', { class: 'input', id: 'ed-who', onChange: set('who') }, h('option', { value: '' }, w('wf.ed.noOne')), people.map((x) => h('option', { value: x, selected: f.who === x }, `${person(d, x).name} · ${w(`role.${p.roles[x]}`)}`)))));
  }
  if (n.type === 'file') typeFields.push(field('ed-file', w('wf.ins.file'), h('select', { class: 'input', id: 'ed-file', onChange: set('file') }, h('option', { value: '' }, w('wf.ed.noFile')), Object.keys(p.files ?? {}).map((s) => h('option', { value: s, selected: f.file === s }, `${m.g.nodes.find((x) => x.file === s)?.name ?? s}${p.files[s] ? ` · ${p.files[s].name}` : ` · ${w('ev.file.missing')}`}`)))));
  if (n.type === 'agent' || (contract && n.type === 'capability')) typeFields.push(field('ed-ins', w('wf.ins.instructions'), h('textarea', { class: 'textarea', id: 'ed-ins', rows: 3, value: f.instructions, onInput: set('instructions') }), w('wf.ed.insHelp')));
  if (n.type === 'output') typeFields.push(field('ed-deliver', w('wf.ins.deliver'), h('input', { class: 'input', id: 'ed-deliver', value: f.deliver, onInput: set('deliver') })));
  if (n.type === 'code') typeFields.push(h('p', { class: 'small muted' }, w('wf.ed.codeLater')));
  if (n.type === 'branch') typeFields.push(pathsEditor(ctx, m, n, f, key));
  return h('form', { class: 'ins editing', 'data-ins': n.id, onSubmit: (e) => { e.preventDefault(); save(); }, onKeydown: (e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); cancel(); } } },
    head(ctx, m, { ic: t.icon, kind: w('wf.ed.kind', { type: t.word }), title: n.name }),
    h('p', { class: 'small muted' }, w('wf.ed.only')),
    err ? h('div', { class: 'err', role: 'alert', id: 'ed-err' }, icon('warn'), err) : null,
    field('ed-name', w('wf.ed.name'), h('input', { class: 'input', id: 'ed-name', value: f.name, onInput: set('name'), 'aria-required': 'true', maxlength: 80 })),
    field('ed-purpose', w('wf.ins.purpose'), h('textarea', { class: 'textarea', id: 'ed-purpose', rows: 3, value: f.purpose, onInput: set('purpose') })),
    contract ? fromRun(ctx, n) : null,
    typeFields,
    contract ? contractEdit(ctx, m, n, k, () => window.dispatchEvent(new Event('studio:redraw'))) : null,
    bindingsEdit(ctx, f, n, () => window.dispatchEvent(new Event('studio:redraw'))),
    h('div', { class: 'ed-row' },
      field('ed-retries', w('wf.ins.retries'), h('input', { class: 'input', id: 'ed-retries', type: 'number', min: 0, max: 5, value: f.retries, onInput: set('retries'), placeholder: '0' })),
      field('ed-timeout', w('wf.ed.timeout'), h('input', { class: 'input', id: 'ed-timeout', type: 'number', min: 1, max: 3600, value: f.timeoutS, onInput: set('timeoutS'), placeholder: w('wf.ed.timeoutPh') }))),
    h('div', { class: 'ins-foot' }, h('button', { type: 'button', class: 'btn', id: 'ed-cancel', onClick: cancel }, w('shell.cancel')), h('button', { type: 'submit', class: 'btn primary', id: 'ed-save' }, w('wf.ed.save'))));
}

// a Condition's paths: each named, each written from fields that exist; the default is always there
function pathsEditor(ctx, m, n, f, key) {
  const inType = G.bindings(m.g, n)[0]?.input.type;
  // the fields of what comes in: the step before, or the loop's item for the first step of a loop
  const srcType = (() => {
    const b = G.bindings(m.g, n)[0];
    const from = b?.from[0];
    if (from) { const lp = G.loopOf(m.g, n.id); const t = G.edgeOut(m.g, from)?.type; return lp && from === lp.over ? G.itemOf(t) : t; }
    if (b?.byLoop) return G.itemOf(G.edgeOut(m.g, G.groupOf(m.g, b.byLoop).over)?.type);
    return inType;
  })();
  const fields = G.fieldsOf(srcType && srcType !== 'any' ? srcType : inType);
  const redraw = () => window.dispatchEvent(new Event('studio:redraw'));
  const rows = f.conditions.map((c, i) => {
    if (c.when === 'default') return h('li', { class: 'pe def' }, h('label', { class: 'sr', for: `pe-l-${i}` }, w('wf.ed.pathName')), h('input', { class: 'input sm', id: `pe-l-${i}`, value: c.label, onInput: (e) => { c.label = e.target.value; } }), h('span', { class: 'small muted' }, w('wf.ed.defaultAlways')));
    return h('li', { class: 'pe' },
      h('label', { class: 'sr', for: `pe-l-${i}` }, w('wf.ed.pathName')),
      h('input', { class: 'input sm', id: `pe-l-${i}`, value: c.label, placeholder: w('wf.ed.pathName'), onInput: (e) => { c.label = e.target.value; } }),
      h('span', { class: 'small muted' }, w('wf.ed.when')),
      fields.length ? h('select', { class: 'input sm', id: `pe-f-${i}`, 'aria-label': w('wf.ed.field'), onChange: (e) => { c.field = e.target.value; } }, h('option', { value: '' }, w('wf.ed.field')), fields.map((x) => h('option', { value: x.name, selected: c.field === x.name }, x.name)))
        : h('input', { class: 'input sm', id: `pe-f-${i}`, 'aria-label': w('wf.ed.field'), value: c.field ?? '', placeholder: w('wf.ed.field'), onInput: (e) => { c.field = e.target.value; } }),
      h('select', { class: 'input sm', id: `pe-o-${i}`, 'aria-label': w('wf.ed.op'), onChange: (e) => { c.op = e.target.value; } }, Object.entries(G.OPS).map(([k, o]) => h('option', { value: k, selected: c.op === k }, o.word))),
      h('input', { class: 'input sm', id: `pe-v-${i}`, 'aria-label': w('wf.ed.value'), value: c.value ?? '', placeholder: w('wf.ed.value'), onInput: (e) => { c.value = e.target.value; } }),
      h('button', { type: 'button', class: 'icon-btn sm', id: `pe-x-${i}`, 'aria-label': w('wf.ed.pathRemove', { path: c.label }), title: w('wf.ed.pathRemove', { path: c.label }), onClick: () => { f.conditions.splice(i, 1); redraw(); } }, icon('close', 's16')));
  });
  return h('div', { class: 'field' }, h('span', { class: 'lab' }, w('wf.ins.paths')),
    fields.length ? null : h('p', { class: 'small muted' }, w('wf.ed.noFields')),
    h('ul', { class: 'pe-list' }, rows),
    h('button', { type: 'button', class: 'btn sm', id: 'pe-add', onClick: () => { const def = f.conditions.findIndex((c) => c.when === 'default'); f.conditions.splice(def < 0 ? f.conditions.length : def, 0, { label: w('wf.ed.newPath', { n: f.conditions.length }), field: fields[0]?.name ?? '', op: 'gt', value: '', when: '' }); redraw(); queueMicrotask(() => document.getElementById(`pe-l-${def < 0 ? f.conditions.length - 1 : def}`)?.focus()); } }, icon('plus', 's16'), w('wf.ed.pathAdd')));
}

// ---------- a For each ----------
function loopLook(ctx, m, gr, H) {
  const { p, route } = ctx;
  const g = m.g;
  const probs = m.lacks.filter((i) => i.node === gr.id);
  const steps = gr.nodes.map((id) => G.nodeOf(g, id)).filter(Boolean);
  const outside = g.nodes.filter((n) => !G.loopOf(g, n.id));
  const pick = h('select', { class: 'input sm', id: 'loop-put', 'aria-label': w('wf.loop.putLabel') }, outside.map((n) => h('option', { value: n.id }, n.name)));
  return h('div', { class: `ins ${m.list?.calm(gr.id) ? 'calm' : ''}`, 'data-ins': gr.id },
    head(ctx, m, { ic: 'loop', kind: w('wf.loop.word'), title: gr.label }),
    h('div', { class: 'ins-actions' }, m.editable ? h('a', { class: 'btn', id: 'ins-edit', href: url.wf(route.company, p.id, { fold: route.wf.fold, frame: gr.id, edit: true }) }, icon('draft', 's16'), w('wf.loop.edit')) : null,
      m.editable ? aiBtn(w('ctx.step.menu'), { id: 'ins-ask', 'aria-haspopup': 'listbox', onClick: (e) => H.ask(e.currentTarget, [gr.id]) }) : null,
      m.editable ? btn(w('wf.delete'), { icon: 'trash', kind: 'ghost', id: 'ins-del', onClick: () => deleteFlow(ctx, m, [gr.id]) }) : null),
    m.stand?.cannot.some((i) => i.step === gr.id) ? sec(w('st.node'), h('ul', { class: 'ins-lacks', id: 'ins-cannot' }, m.stand.cannot.filter((i) => i.step === gr.id).map((i, k) => issueEl(ctx, i, { id: `ins-cannot-${k}`, here: true })))) : null,
    probs.length ? sec(w('wf.ins.lacks'), h('ul', { class: 'ins-lacks' }, probs.map((i, k) => (m.list ? rowEl(ctx, m.list, i, { id: `ins-fill-${k}` }) : h('li', null, h('span', { class: 'st block' }, icon('block', 's16')), h('div', null, h('p', null, i.text), m.editable ? h('a', { class: 'btn sm', href: url.wf(route.company, p.id, { fold: route.wf.fold, frame: gr.id, edit: true }) }, w('wf.loop.setIt')) : null)))))) : null,
    sec(w('wf.loop.settings'), kv([
      [w('wf.loop.overK'), gr.over ? `${G.nameOf(g, gr.over)} · ${G.typeWord(G.edgeOut(g, gr.over)?.type)}` : h('span', { class: 'st block' }, icon('warn', 's16'), w('wf.loop.overNone'))],
      [w('wf.loop.itemK'), gr.over ? G.typeWord(G.itemOf(G.edgeOut(g, gr.over)?.type)) : '—'],
      [w('wf.loop.maxK'), gr.limit?.maxItems ? String(gr.limit.maxItems) : h('span', { class: 'st block' }, icon('warn', 's16'), w('wf.loop.noMax'))],
      [w('wf.loop.retriesK'), String(gr.limit?.retries ?? 0)],
      [w('wf.loop.stopK'), gr.stop ? G.whenText(gr.stop) : w('wf.loop.stopNone')],
      [w('wf.loop.failK'), w(`wf.loop.failLong.${gr.onFail ?? 'stop'}`)],
      [w('wf.loop.collectK'), gr.collect || w('wf.loop.collectDefault')],
      m.live ? [w('wf.live.run'), w('wf.st.notConnected')] : null,
    ])),
    sec(w('wf.loop.steps', { n: steps.length }),
      steps.length ? h('ul', { class: 'ins-steps' }, steps.map((n) => h('li', null, h('button', { type: 'button', class: 'link-btn', onClick: () => H.choose(n.id) }, n.name),
        m.editable ? h('button', { type: 'button', class: 'btn sm ghost', id: `loop-out-${n.id}`, onClick: () => dispatch('wfSetLoop', { project: p.id, id: n.id, loop: null }) }, w('wf.loop.takeOut')) : null))) : h('p', { class: 'small muted' }, w('wf.loop.noSteps')),
      m.editable && outside.length ? h('div', { class: 'actions' }, pick, btn(w('wf.loop.putIn'), { kind: 'sm', id: 'loop-put-btn', onClick: () => { const out = dispatch('wfSetLoop', { project: p.id, id: pick.value, loop: gr.id }); if (out.error) H.say(out.error); } }), h('span', { class: 'tiny muted' }, w('wf.loop.putHelp'))) : null));
}

function loopEdit(ctx, m, gr, H) {
  const { p, route } = ctx;
  const key = `${p.id}/${gr.id}`;
  const g = m.g;
  const f = typed(drafts, key, { label: gr.label, over: gr.over ?? '', maxItems: gr.limit?.maxItems ?? '', retries: gr.limit?.retries ?? 0, stopOn: !!gr.stop, stop: gr.stop ? { ...gr.stop, ...(gr.stop.field ? {} : G.parseWhen(gr.stop.when) ?? {}) } : { field: '', op: 'gt', value: '' }, onFail: gr.onFail ?? 'stop', collect: gr.collect ?? '' });
  const err = errors[key];
  const set = (k) => (e) => { f[k] = e.target.value; };
  const field = (id, label, control, help) => h('div', { class: 'field' }, h('label', { for: id }, label), control, help ? h('div', { class: 'help' }, help) : null);
  // what it may go through: a step that gives a list, not inside this loop. In the live app no step says yet what sort of thing it gives, so each one that hands something on is offered, as editLoop takes it
  const lists = g.nodes.filter((n) => !gr.nodes.includes(n.id) && (G.isList(G.outputOf(n)?.type) || (m.live && G.outputOf(n)?.type === 'any')));
  const itemType = f.over ? G.itemOf(G.edgeOut(g, f.over)?.type) : null;
  const itemFields = G.fieldsOf(itemType);
  const cancel = () => { delete drafts[key]; delete errors[key]; go(url.wf(route.company, p.id, { fold: route.wf.fold, frame: gr.id })); };
  const save = () => {
    const max = f.maxItems === '' ? null : Number(f.maxItems);
    const patch = { label: f.label, over: f.over || null, limit: { maxItems: max, retries: Number(f.retries) }, onFail: f.onFail, collect: f.collect.trim(), stop: f.stopOn && f.stop.field && String(f.stop.value).trim() !== '' ? G.conditionOf({ label: 'stop', ...f.stop }) : null, ...(m.live ? { unfinished: true } : {}) };
    if (f.stopOn && !patch.stop) { errors[key] = w('wf.loop.stopIncomplete'); window.dispatchEvent(new Event('studio:redraw')); return; }
    sent[key] = asSent(f);
    const out = dispatch('wfLoop', { project: p.id, id: gr.id, patch });
    if (out.error) { errors[key] = out.error; window.dispatchEvent(new Event('studio:redraw')); queueMicrotask(() => document.getElementById(out.error === w('wf.loop.noLimit') ? 'lp-max' : 'lp-name')?.focus()); return; }
    delete drafts[key]; delete errors[key];
    go(url.wf(route.company, p.id, { fold: route.wf.fold, frame: gr.id }));
  };
  const redraw = () => window.dispatchEvent(new Event('studio:redraw'));
  return h('form', { class: 'ins editing', 'data-ins': gr.id, onSubmit: (e) => { e.preventDefault(); save(); }, onKeydown: (e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); cancel(); } } },
    head(ctx, m, { ic: 'loop', kind: w('wf.loop.editKind'), title: gr.label }),
    err ? h('div', { class: 'err', role: 'alert', id: 'lp-err' }, icon('warn'), err) : null,
    field('lp-name', w('wf.ed.name'), h('input', { class: 'input', id: 'lp-name', value: f.label, onInput: set('label') })),
    field('lp-over', w('wf.loop.overK'), h('select', { class: 'input', id: 'lp-over', onChange: (e) => { f.over = e.target.value; redraw(); } }, h('option', { value: '' }, w('wf.loop.overChoose')), lists.map((n) => h('option', { value: n.id, selected: f.over === n.id }, `${n.name} · ${G.typeWord(G.outputOf(n).type)}`))), lists.length ? w('wf.loop.overHelp') : w('wf.loop.overNoList')),
    h('div', { class: 'ed-row' },
      field('lp-max', w('wf.loop.maxK'), h('input', { class: 'input', id: 'lp-max', type: 'number', min: 1, max: 10000, value: f.maxItems, onInput: set('maxItems'), 'aria-required': 'true', 'aria-invalid': err === w('wf.loop.noLimit') ? 'true' : null, 'aria-describedby': err ? 'lp-err' : null }), w('wf.loop.maxHelp')),
      field('lp-retries', w('wf.loop.retriesK'), h('input', { class: 'input', id: 'lp-retries', type: 'number', min: 0, max: 5, value: f.retries, onInput: set('retries') }))),
    h('div', { class: 'field' }, h('span', { class: 'lab' }, w('wf.loop.stopK')),
      h('label', { class: 'check' }, h('input', { type: 'checkbox', id: 'lp-stop-on', checked: f.stopOn, onChange: (e) => { f.stopOn = e.target.checked; redraw(); } }), w('wf.loop.stopOn')),
      f.stopOn ? h('div', { class: 'pe' },
        itemFields.length ? h('select', { class: 'input sm', id: 'lp-stop-f', 'aria-label': w('wf.ed.field'), onChange: (e) => { f.stop.field = e.target.value; } }, h('option', { value: '' }, w('wf.ed.field')), itemFields.map((x) => h('option', { value: x.name, selected: f.stop.field === x.name }, x.name))) : h('input', { class: 'input sm', id: 'lp-stop-f', 'aria-label': w('wf.ed.field'), value: f.stop.field, onInput: (e) => { f.stop.field = e.target.value; } }),
        h('select', { class: 'input sm', id: 'lp-stop-o', 'aria-label': w('wf.ed.op'), onChange: (e) => { f.stop.op = e.target.value; } }, Object.entries(G.OPS).map(([k, o]) => h('option', { value: k, selected: f.stop.op === k }, o.word))),
        h('input', { class: 'input sm', id: 'lp-stop-v', 'aria-label': w('wf.ed.value'), value: f.stop.value ?? '', onInput: (e) => { f.stop.value = e.target.value; } })) : null),
    h('fieldset', { class: 'field' }, h('legend', { class: 'lab' }, w('wf.loop.failK')),
      ['stop', 'skip'].map((k) => h('label', { class: 'check' }, h('input', { type: 'radio', name: 'lp-fail', id: `lp-fail-${k}`, value: k, checked: f.onFail === k, onChange: () => { f.onFail = k; } }), w(`wf.loop.failLong.${k}`)))),
    field('lp-collect', w('wf.loop.collectK'), h('input', { class: 'input', id: 'lp-collect', value: f.collect, placeholder: w('wf.loop.collectDefault'), onInput: set('collect') })),
    h('div', { class: 'ins-foot' }, h('button', { type: 'button', class: 'btn', id: 'lp-cancel', onClick: cancel }, w('shell.cancel')), h('button', { type: 'submit', class: 'btn primary', id: 'lp-save' }, w('wf.ed.save'))));
}

// ---------- a phase: a named stretch of the flow ----------
function phaseLook(ctx, m, gr) {
  const { p, route } = ctx;
  const ids = gr.nodes;
  return h('div', { class: 'ins', 'data-ins': gr.id },
    head(ctx, m, { ic: 'workflow', kind: w('wf.phase.word'), title: gr.label }),
    m.editable ? h('div', { class: 'ins-actions' }, h('a', { class: 'btn', id: 'ins-edit', href: url.wf(route.company, p.id, { fold: route.wf.fold, frame: gr.id, edit: true }) }, icon('draft', 's16'), w('wf.phase.rename'))) : null,
    sec(w('wf.phase.steps', { n: ids.length }), h('ul', { class: 'ins-steps' }, ids.map((id) => h('li', null, G.nameOf(m.g, id))))),
    h('p', { class: 'small muted' }, w('wf.phase.what')));
}
function phaseEdit(ctx, m, gr) {
  const { p, route } = ctx;
  const key = `${p.id}/${gr.id}`;
  const f = typed(drafts, key, { label: gr.label }), err = errors[key];
  const back = () => { delete drafts[key]; delete errors[key]; go(url.wf(route.company, p.id, { fold: route.wf.fold, frame: gr.id })); };
  return h('form', { class: 'ins editing', onSubmit: (e) => { e.preventDefault(); sent[key] = asSent(f); const out = dispatch('wfRename', { project: p.id, id: gr.id, label: f.label }); if (!out.error) back(); } },
    head(ctx, m, { ic: 'workflow', kind: w('wf.phase.word'), title: gr.label }),
    err ? h('div', { class: 'err', role: 'alert', id: 'ph-err' }, icon('warn'), err) : null,
    h('div', { class: 'field' }, h('label', { for: 'ph-name' }, w('wf.ed.name')), h('input', { class: 'input', id: 'ph-name', value: f.label, onInput: (e) => { f.label = e.target.value; } })),
    h('div', { class: 'ins-foot' }, h('button', { type: 'button', class: 'btn', onClick: back }, w('shell.cancel')), h('button', { type: 'submit', class: 'btn primary', id: 'ph-save' }, w('wf.ed.save'))));
}

// ---------- several chosen ----------
function multiEl(ctx, m, ids, H) {
  const { route, p } = ctx;
  const steps = ids.filter((x) => G.nodeOf(m.g, x));
  return h('div', { class: 'ins' },
    h('div', { class: 'ins-h' }, h('div', { class: 'grow' }, h('div', { class: 'kind' }, icon('columns', 's16'), h('span', null, w('wf.multi.kind'))), h('h2', { id: 'ins-title', tabindex: '-1' }, w('wf.chosenN', { n: ids.length }))),
      h('a', { class: 'icon-btn', id: 'ins-close', href: url.wf(route.company, p.id, { fold: route.wf.fold }), 'aria-label': w('wf.ins.close'), onClick: () => H.multi().clear() }, icon('close'))),
    h('ul', { class: 'ins-steps' }, ids.map((x) => h('li', null, G.nameOf(m.g, x)))),
    m.editable ? h('div', { class: 'actions' },
      btn(w('wf.duplicate'), { icon: 'copy', id: 'multi-dup', onClick: () => H.duplicate(steps) }),
      btn(w('wf.copy'), { icon: 'copy', id: 'multi-copy', onClick: () => H.copy(steps) }),
      aiBtn(w('ctx.step.menu'), { id: 'multi-ask', 'aria-haspopup': 'listbox', onClick: (e) => H.ask(e.currentTarget, ids) }),
      btn(w('wf.delete'), { icon: 'trash', kind: 'ghost', id: 'multi-del', onClick: () => deleteFlow(ctx, m, ids) })) : null,
    h('p', { class: 'small muted' }, w('wf.multi.help')));
}

// ---------- delete: asks when others depend on it, names them, joins the two sides or leaves them open ----------
export function deleteFlow(ctx, m, ids) {
  const { p, route } = ctx;
  const g = m.g;
  const all = ids.flatMap((x) => (G.isLoopId(g, x) ? [x, ...G.groupOf(g, x).nodes] : [x]));
  const deps = G.dependents(g, all).map((x) => G.nameOf(g, x));
  const before = [...new Set(G.flowEdges(g).filter((e) => all.includes(e.to) && !all.includes(e.from)).map((e) => G.nameOf(g, e.from)))];
  const done = (join) => {
    const out = dispatch('wfDelete', { project: p.id, ids, join });
    if (!out.error) { H0.multi(p.id)?.clear(); go(url.wf(route.company, p.id, { fold: route.wf.fold })); }
  };
  if (!deps.length) { done(false); return; }
  import('../ui/overlays.js').then(() => {
    const layer = document.getElementById('layer');
    const back = document.activeElement;
    const close = () => { scrim.remove(); back?.focus?.({ preventScroll: true }); };
    const names = ids.map((x) => G.nameOf(g, x)).join(', ');
    const canJoin = before.length > 0;
    const joinBtn = h('button', { type: 'button', class: 'btn primary', id: 'del-join', disabled: !canJoin, onClick: () => { close(); done(true); } }, w('wf.del.join', { a: before.join(', ') || '—', b: deps.join(', ') }));
    const openBtn = h('button', { type: 'button', class: 'btn danger', id: 'del-open', onClick: () => { close(); done(false); } }, w('wf.del.open'));
    const cancel = h('button', { type: 'button', class: 'btn', id: 'del-cancel', onClick: close }, w('shell.cancel'));
    const dlg = h('div', { class: 'dialog', role: 'alertdialog', 'aria-modal': 'true', 'aria-labelledby': 'del-t', 'aria-describedby': 'del-b',
      onKeydown: (e) => { if (e.key === 'Escape') { e.stopPropagation(); close(); } if (e.key === 'Tab') { const f = [cancel, openBtn, joinBtn].filter((b) => !b.disabled); const i = f.indexOf(document.activeElement); if (e.shiftKey && i <= 0) { f.at(-1).focus(); e.preventDefault(); } else if (!e.shiftKey && i === f.length - 1) { f[0].focus(); e.preventDefault(); } } } },
    h('h2', { id: 'del-t' }, w('wf.del.title', { names })),
    h('p', { id: 'del-b', class: 'ink2' }, w('wf.del.body', { deps: deps.join(', ') })),
    h('ul', { class: 'del-choices small' }, h('li', null, h('b', null, w('wf.del.joinShort')), ' ', canJoin ? w('wf.del.joinWhat', { a: before.join(', '), b: deps.join(', ') }) : w('wf.del.joinNone')), h('li', null, h('b', null, w('wf.del.openShort')), ' ', w('wf.del.openWhat', { b: deps.join(', ') }))),
    h('div', { class: 'actions' }, cancel, openBtn, joinBtn));
    const scrim = h('div', { class: 'scrim', onPointerdown: (e) => { if (e.target === scrim) close(); } }, dlg);
    layer.append(scrim);
    (canJoin ? joinBtn : openBtn).focus();
  });
}
// the canvas's chosen steps, reachable here without a loop of imports
const H0 = { multi: () => null };
export function setMultiAccess(fn) { H0.multi = fn; }
