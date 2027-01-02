// The workflow canvas (p13B): the whole graph left to right on a dotted ground, the Add palette at the left, zoom, fit and
// tidy at the bottom left, the minimap at the bottom right, the inspector at the right only while something is chosen, and
// undo, redo, the draft's state and Run sample at the top. Every edit is one store action (workflow/actions.js); pan and zoom
// are the person's view, kept per project without a redraw. Narrow screens get the same steps as an ordered list.
import { draftBase, saveButton, versionHead, versionPage } from '../live/versions.js';
import { h, fill, clear } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { popover, pickList, closePop, toast } from '../ui/overlays.js';
import { paintSaved } from '../ui/saved.js';
import { dispatch, data, ui, setUi, undo, redo, canUndo, canRedo, history, writeSilent } from '../store.js';
import { url, go } from '../router.js';
import { w } from '../words.js';
import { graphOf, validate, canEdit, person, firstOf } from '../model.js';
import { ago } from '../ui/format.js';
import * as G from './graph.js';
import { layout, freePlace, nearPlace, M, dragCurve, drawnPaths, nameLines, nodeSize } from './layout.js';
import { paletteEl, startPaletteDrag } from './palette.js';
import { inspectorEl, deleteFlow, setMultiAccess } from './inspector.js';
import { problemsPop, changesPanel, proposalBar, openProposal, validatePanel } from './panels.js';
import { proposedGraph } from '../context/propose.js';
import { modeTag } from '../ui/modeTag.js';
import { modeOf } from '../mode.js';
import { capabilitiesOf } from '../testing/capabilities.js';
import { fileSetsOf } from '../testing/files.js';
import { checkWorkflow, verdictWords } from './validate.js';
import { listOf } from './fill.js';
import { standOf, standWords } from './stand.js';
import { atRun } from './lacks.js';
import { stepCheckedBy } from '../live/checkedBy.js';
import { executorOf, toolOk } from '../resources.js';
// the sample run (sample.js, runner.js) belongs to Testing & evaluation: the canvas runs nothing
import { vflow } from '../ui/vflow.js';
import { openAgent } from '../context/open.js';
import { aiBtn } from '../ui/parts.js';

export const CANVAS_PANELS = ['problems', 'changes', 'validate'];
const views = {}; // project → { x, y, z, auto }
const multi = {}; // project → Set of chosen ids besides the one in the address
let clip = null; // copied steps (this tab only)
let spaceDown = false;
let lastStage = null;
let lastStagePid = null;
let resizeWatch = null;
const near = {}; // project → the step chosen when Add was pressed (the palette lets it go): the new step stands beside it
const lastPut = {}; // project → the step or frame put down last
const lastSel = {}; // project → the step chosen at the last drawing
const lastPr = {}; // project → the proposal last brought into sight

const Z_MIN = 0.25, Z_MAX = 2, FAR = 0.6;
setMultiAccess((pid) => multi[pid]);
const narrow = () => window.innerWidth < 720;

// ---------- what the page needs every time ----------
function model(ctx) {
  const { d, p, route } = ctx;
  const g = graphOf(d, p);
  const dir = ui().cv?.dir === 'tb' ? 'tb' : 'lr';
  const fold = new Set(route.wf?.fold ?? []);
  const check = checkWorkflow(d, p);
  const issues = validate(d, p);
  const pr = openProposal(d, p);
  const shown = pr && !pr.hidden ? proposedGraph(g, pr.item) : null;
  const L = layout(shown?.graph ?? g, { dir, folded: fold });
  // the draft's changes marked on the canvas while the list of them is open
  let marks = null;
  if (route.panel?.kind === 'changes' && ui().cv?.marks !== false) {
    const df = G.diff(draftBase(d, p, g).graph, g);
    marks = Object.fromEntries([...df.added.map((x) => [x.id, 'add']), ...df.changed.map((x) => [x.id, 'change'])]);
  }
  // what each step lacks, in the Overview's words: its problems, and a file input whose file is not attached
  const lacks = [];
  // only the file step itself says the file is missing; a step that reads it waits for it
  const fileStep = (slot) => g.nodes.find((n) => n.type === 'file' && n.file === slot);
  if (d.live) lacks.push(...issues.filter((i) => i.node && !atRun(i)));
  else for (const i of issues) if (i.node) lacks.push(i.kind === 'file' && fileStep(i.slot) && fileStep(i.slot).id !== i.node ? { ...i, kind: 'waitFile', file: fileStep(i.slot).name } : { ...i });
  const contract = modeOf(p).contract, tests = contract && fileSetsOf(d, p).length > 0;
  if (!d.live) for (const n of g.nodes) if (n.type === 'file' && n.file && !p.files?.[n.file] && !tests) lacks.push({ node: n.id, text: w('ev.file.missing'), kind: 'file', slot: n.file });
  // what is known of each capability, and the files a test brings its own of
  const caps = Object.fromEntries((contract ? capabilitiesOf(d, p, g) : []).map((c) => [c.step, c]));
  const soft = new Set(tests ? g.nodes.filter((n) => n.type === 'file' && n.file && !p.files?.[n.file]).map((n) => n.id) : []);
  return { live: d.live === true, list: d.live ? listOf(d, p) : null, stand: d.live ? standOf(p.live?.lacks, g, p.live?.files) : null, ran: route.wf?.from ?? null, caps, soft, contract, g, dir, fold, check, issues, lacks, L, pr, shown, marks, editable: canEdit(d, p) };
}

// the state each step shows, live: what it lacks, else ready
function stepState(m, id) {
  const probs = m.lacks.filter((i) => i.node === id);
  if (m.list && probs.length) {
    const own = probs.find((r) => m.list.hot.has(r.id)) ?? probs.find((r) => r.group !== 'connect'), hot = own && m.list.hot.has(own.id);
    return { tone: hot ? 'block' : 'lack', icon: hot ? 'block' : 'todo', word: w(own ? `wf.st.${own.words ? 'words' : own.kind}` : m.stand.cannot.some((i) => i.step === id) ? 'st.node' : 'wf.st.notConnected'), why: probs.map((i) => i.text).join(' '), problem: Boolean(own) };
  }
  if (probs.length) {
    const own = probs.find((i) => i.kind !== 'waitFile');
    if (!own) return { tone: 'stale', icon: 'clock', word: w('wf.st.waitFile', { file: probs[0].file }), why: probs.map((i) => i.text).join(' '), problem: true, waits: true };
    return { tone: 'block', icon: 'block', word: w(`wf.st.${own.words ? 'words' : own.kind}`), why: probs.map((i) => i.text).join(' '), problem: true };
  }
  if (m.stand?.run.some((i) => i.halts && i.step === id)) return { tone: 'lack', icon: 'todo', word: w('st.nodeTool') };
  const cap = m.caps[id];
  if (cap) return { ...({ unchecked: { tone: 'stale', icon: 'todo' }, available: { tone: 'stale', icon: 'link' }, unavailable: { tone: 'block', icon: 'block' }, received: { tone: 'ready', icon: 'ok' } })[cap.state], word: w(`cap.${cap.state}`), why: cap.name };
  if (m.soft.has(id)) return { tone: 'stale', icon: 'attach', word: w('wf.st.fileSoft') };
  if (m.live && G.nodeOf(m.g, id)?.type === 'branch') return { tone: 'ready', icon: 'todo', word: w('wf.st.notConnected'), why: w('wf.st.notConnectedWhy') };
  return { tone: 'ready', quiet: m.live, icon: m.live ? 'todo' : 'ok', word: w(m.ran ? 'wf.st.readyDesign' : 'wf.st.ready') };
}

// the one line of what matters for each kind of step
function detailOf(d, p, n) {
  const g = graphOf(d, p);
  if (n.type === 'file') { const f = n.file ? p.files?.[n.file] : null; return f ? f.name : w(p.live ? 'ar.atRun' : 'wf.d.fileMissing'); }
  if (n.type === 'tool') { const t = d.tools[n.tool]; return t ? (toolOk(t) ? (t.version ? `${t.name} ${t.version}` : t.name) : `${t.name} · ${w(t.candidate?.state === 'approved' ? 'wf.d.toolReview' : 'wf.d.toolProposed')}`) : w('wf.d.noTool'); }
  if (n.type === 'human') return n.who ? w('wf.d.approves', { name: firstOf(person(d, n.who).name) }) : w('wf.d.noApprover');
  // who does an agent step, as the inspector says it: never as if Touchstone itself did the work
  if (n.type === 'check' && n.raw && stepCheckedBy(n)) return stepCheckedBy(n);
  if (['agent', 'capability', 'check'].includes(n.type)) return w(modeOf(p).contract ? `res.ct.${executorOf(n)}` : `res.exShort.${executorOf(n)}`);
  if (n.type === 'branch') { const b = G.bindings(g, n)[0]; return w('wf.d.on', { what: G.typeWord(b?.input.type ?? 'any') }); }
  if (n.type === 'input') return w('wf.d.gives', { what: G.typeWord(G.outputOf(n)?.type ?? 'any') });
  const reads = (n.uses ?? []).map((s) => g.nodes.find((x) => x.file === s)?.name).filter(Boolean);
  if (reads.length) return w('wf.d.reads', { what: reads.join(', ') });
  return n.purpose || w('wf.d.noPurpose');
}

// ---------- the page ----------
/** the canvas of a saved version: drawn as the draft is, with nothing to press that changes it */
function savedStage(ctx, g, marks) {
  const { d, p, route } = ctx, id = `${p.id}@${route.wf.version}`, p2 = { ...p, id, archived: true, live: { ...p.live, lacks: [] } }, c2 = { ...ctx, p: p2, d: { ...d, graphs: { ...d.graphs, [p.graph]: { ...graphOf(d, p), ...g } }, projects: { ...d.projects, [id]: p2 } }, route: { ...route, panel: null } }, m = { ...model(c2), marks, editable: false };
  multi[id] ??= new Set(); const stage = stageEl(c2, m, route.wf.step);
  queueMicrotask(() => { if (!stage.isConnected) return; applyView(id, stage); if (!views[id]) fitIfNew(c2, m, stage); drawMini(c2, m, stage); });
  return stage;
}
export function renderWorkflow(ctx) {
  const { d, p, route } = ctx;
  if (d.live && route.wf?.version) { lastStage = null; return versionPage(ctx, (g, marks) => savedStage(ctx, g, marks)); }
  const m = model(ctx);
  const sel = route.wf?.step ?? route.wf?.frame ?? null;
  multi[p.id] ??= new Set();
  if (!sel) multi[p.id].clear(); // nothing chosen in the address: nothing chosen besides it either
  const isNarrow = narrow();
  const page = h('div', { class: `page wfp ${isNarrow ? 'as-list' : ''} ${route.panel?.kind === 'agent' ? 'with-drawer' : ''}`, onKeydown: (e) => {
    // Esc closes what is chosen, from the inspector too (a form inside it cancels first)
    if (e.key !== 'Escape' || e.defaultPrevented || e.target.closest('input, textarea, select, form')) return;
    if (route.wf?.res && route.wf.step) { e.preventDefault(); go(url.wf(route.company, p.id, { fold: route.wf.fold, step: route.wf.step })); return; }
    if (route.wf?.step || route.wf?.frame || route.wf?.edge) { e.preventDefault(); multi[p.id]?.clear(); go(url.wf(route.company, p.id, { fold: route.wf.fold })); }
  } });
  const head = headEl(ctx, m);
  if (isNarrow) {
    // the report of Validate and the list of changes open over the list, as a step does
    const over = route.panel && CANVAS_PANELS.includes(route.panel.kind) ? sidePanel(ctx, m).firstChild : null;
    fill(page, head, listEl(ctx, m, sel), over ? h('div', { class: 'wf-sheet', id: 'wf-side' }, over) : sel ? h('div', { class: 'wf-sheet' }, inspectorEl(ctx, m, sel, helpers(ctx, m))) : null);
    return page;
  }
  // opening the canvas (not a redraw of it): a view the canvas made is made again for the room there is now
  const opening = !(lastStage?.isConnected && lastStagePid === p.id);
  if (opening && views[p.id]?.auto) delete views[p.id];
  const stage = stageEl(ctx, m, sel);
  lastStagePid = p.id;
  // the inspector stands beside the canvas on a wide screen, over it on a narrow one (CSS decides by width)
  const side = route.panel && CANVAS_PANELS.includes(route.panel.kind) ? sidePanel(ctx, m) : sel && !route.panel ? h('aside', { class: 'wf-insp', id: 'wf-insp', 'aria-label': w('wf.inspector') }, inspectorEl(ctx, m, sel, helpers(ctx, m))) : null;
  fill(page, head, h('div', { class: `wf-body ${side ? 'with-side' : ''}` }, stage, side));
  page.restore = () => { fitIfNew(ctx, m, stage); return focusAfterOpen(route); };
  // a redraw of the same page keeps its view; a new one fits the graph first
  queueMicrotask(() => {
    if (!stage.isConnected) return;
    applyView(p.id, stage);
    if (!views[p.id]) fitIfNew(ctx, m, stage);
    // a step chosen from the list of problems or from Find comes into sight; so does a step just chosen that the panel now hides
    const c = views[p.id]?.center ?? (sel && sel !== lastSel[p.id] ? sel : null);
    lastSel[p.id] = sel;
    if (c) { if (views[p.id]) delete views[p.id].center; bringIntoView(ctx, m, c, stage); }
    // a proposal that has just come shows its ghost steps in sight
    if (m.pr && lastPr[p.id] !== m.pr.item.id) {
      lastPr[p.id] = m.pr.item.id;
      if (views[p.id]?.auto) fit(ctx, m, stage); // the whole workflow with what is proposed, when it can still be read so
      if (!views[p.id]?.auto || views[p.id].z < FAR) showAll(ctx, m, Object.keys(m.shown?.marks ?? {}).filter((k) => k !== 'lines'), stage);
    }
    drawMini(ctx, m, stage);
    if (views[p.id]?.auto && !views[p.id].area) views[p.id].area = areaKey(stage);
    refitIfAuto(ctx, m, stage);
    resizeWatch?.disconnect();
    resizeWatch = new ResizeObserver(() => refitIfAuto(ctx, m, stage));
    resizeWatch.observe(stage);
  });
  return page;
}

function focusAfterOpen(route) {
  const id = route.wf?.step ?? route.wf?.frame;
  const el = id ? document.getElementById(`wfn-${id}`) ?? document.getElementById(`wff-${id}`) : null;
  if (el) { el.focus({ preventScroll: true }); return true; }
  return false;
}

// ---------- head: back, name, problems, find | undo, redo, the draft's state, Ask agent, Run sample ----------
function headEl(ctx, m) {
  const { d, p, route } = ctx;
  const base = draftBase(d, p, m.g), diff = G.diff(base.graph, m.g);
  const hist = history(6);
  const findIn = h('input', { class: 'input wf-find', id: 'wf-find', type: 'search', placeholder: w('wf.find'), 'aria-label': w('wf.find'), autocomplete: 'off',
    onKeydown: (e) => {
      if (e.key === 'Enter' || e.key === 'ArrowDown') { e.preventDefault(); openFind(ctx, m, e.currentTarget); }
      if (e.key === 'Escape') { e.currentTarget.value = ''; e.currentTarget.blur(); }
    },
    onInput: (e) => { if (e.currentTarget.value.trim()) openFind(ctx, m, e.currentTarget, true); else closePop(); } });
  const savedWhen = m.g.savedAt ? ago(m.g.savedAt) : null;
  return h('div', { class: 'wf-head' },
    h('a', { class: 'icon-btn back', href: url.page(route.company, p.id), 'aria-label': w('wf.back'), title: w('wf.back') }, icon('back')),
    h('h1', { tabindex: '-1' }, h('button', { type: 'button', class: 'title-btn', title: p.name, 'aria-haspopup': 'listbox', 'aria-expanded': 'false', 'aria-label': `${p.name}. ${w('shell.switchProject')}`, onClick: (e) => ctx.switchProject(e.currentTarget) }, h('span', { class: 't' }, p.name), icon('chevDown', 's20'))),
    modeTag(p), m.live ? versionHead(ctx) : null,
    // the two verdicts, live, by the same check as Validate workflow and in its words; each counts causes
    // in the live app one number, the one every page has; press for the list
    m.list ? h('button', { type: 'button', class: `wf-probs ${m.list.hot.size ? 'bad' : 'calm'}`, id: 'wf-problems', 'data-fill': m.list.fill.length, 'data-cannot': m.stand.cannot.length, 'aria-haspopup': 'listbox', 'aria-expanded': 'false', title: w('st.tip'), onClick: (e) => problemsPop(ctx, m, e.currentTarget, (id) => chooseAndShow(ctx, m, id)) },
      icon(m.list.hot.size ? 'block' : 'todo', 's16'), h('span', { class: 't' }, standWords(m.stand, !m.g.nodes.length)), m.stand.design.length + m.stand.cannot.length + m.stand.later.length + m.stand.run.length ? icon('chevDown', 's16') : null) : null,
    m.g.nodes.length && !m.list ? h('button', { type: 'button', class: `wf-design ${m.check.designOk ? 'ok' : 'bad'}`, id: 'wf-design', 'aria-haspopup': 'dialog', title: w('wf.dz.tip'),
      onClick: (e) => { const dd = data(); dispatch('wfValidate', { project: p.id, result: checkWorkflow(dd, dd.projects[p.id]) }); ctx.open({ kind: 'validate' }, e.currentTarget); } },
      icon(m.check.designOk ? 'ok' : 'block', 's16'), verdictWords(m.check).design) : null,
    m.g.nodes.length && !m.list ? h('button', { type: 'button', class: `wf-probs ${m.check.readyOk ? 'ok' : 'bad'}`, id: 'wf-problems', 'aria-haspopup': 'listbox', 'aria-expanded': 'false', title: m.check.readyOk ? verdictWords(m.check).run : `${verdictWords(m.check).run}. ${w('wf.dz.runTip')}`,
      onClick: (e) => problemsPop(ctx, m, e.currentTarget, (id) => chooseAndShow(ctx, m, id)) },
    icon(m.check.readyOk ? (m.live ? 'todo' : 'ok') : 'warn', 's16'), h('span', { class: 't' }, m.contract && m.check.readyOk ? w('wf.vd.mcpReady') : verdictWords(m.check).run), m.check.readyOk ? null : icon('chevDown', 's16')) : null,
    h('div', { class: 'wf-findbox' }, icon('search', 's16'), findIn),
    h('span', { class: 'grow' }),
    h('div', { class: 'wf-hist', role: 'group', 'aria-label': w('wf.history') },
      h('button', { type: 'button', class: 'icon-btn', id: 'wf-undo', disabled: !canUndo(), 'aria-label': canUndo() ? w('shell.undoWhat', { what: hist.past[0] }) : w('shell.undo'), title: canUndo() ? w('shell.undoWhat', { what: hist.past[0] }) : w('shell.undo'), onClick: () => { const l = undo(); if (l) toast(w('shell.undone', { what: l })); } }, icon('undo')),
      h('button', { type: 'button', class: 'icon-btn', id: 'wf-redo', disabled: !canRedo(), 'aria-label': canRedo() ? w('wf.redoWhat', { what: hist.future[0] }) : w('shell.redo'), title: canRedo() ? w('wf.redoWhat', { what: hist.future[0] }) : w('shell.redo'), onClick: () => { const l = redo(); if (l) toast(w('shell.redone', { what: l })); } }, icon('redo')),
      h('button', { type: 'button', class: 'icon-btn sm', id: 'wf-hist', 'aria-haspopup': 'listbox', 'aria-expanded': 'false', 'aria-label': w('wf.historyOpen'), title: w('wf.historyOpen'), disabled: !hist.past.length && !hist.future.length, onClick: (e) => histPop(e.currentTarget) }, icon('chevDown', 's16'))),
    paintSaved(h('button', { type: 'button', class: 'wf-saved', id: 'wf-changes', 'aria-haspopup': 'dialog', onClick: (e) => ctx.open({ kind: 'changes' }, e.currentTarget) },
      h('span', { class: 'st ok' }), h('span', { class: 'when' }),
      base.same ? h('span', { class: 'n', 'data-same': base.same }, w('vr.same', { v: base.same })) : diff.count ? h('span', { class: 'n' }, base.says ? base.says(diff.count) : diff.count === 1 ? w('wf.changeOne') : w('wf.changes', { n: diff.count })) : diff.lines ? h('span', { class: 'n' }, w(diff.lines === 1 ? 'wf.ch.onlyLineOne' : 'wf.ch.onlyLines', { n: diff.lines })) : null), m.g.saving ?? null, savedWhen ? w('wf.savedWhen', { when: savedWhen }) : w('wf.savedDraft'), base.kind === 'version' ? w('wf.changesTip') : m.live ? w('vr.sinceTip') : undefined),
    aiBtn(h('span', { class: 'lbl' }, w('ov.ask')), { id: 'wf-ask', 'aria-haspopup': 'dialog', 'aria-label': w('ov.ask'), title: w('wf.askTip'), onClick: (e) => askAgent(ctx, m, e.currentTarget) }),
    h('span', { class: 'wf-acts' }, m.live ? saveButton(ctx) : null,
    // the one solid button: check the draft, by code, and open its report beside the canvas
    m.g.nodes.length || m.live ? h('button', { type: 'button', class: 'btn primary', id: 'wf-validate', 'aria-haspopup': 'dialog', 'aria-label': w('wf.vd.run'), title: `${w('wf.vd.run')}. ${w('wf.vd.tip')}`,
      onClick: (e) => { { const dd = data(); dispatch('wfValidate', { project: p.id, result: checkWorkflow(dd, dd.projects[p.id]) }); } ctx.open({ kind: 'validate' }, e.currentTarget); } }, icon('check', 's16'), w('wf.check')) : null));
}

function histPop(anchor) {
  const hs = history(8);
  const items = [
    ...(hs.past.length ? [{ head: w('wf.historyPast') }] : []), ...hs.past.map((t, i) => ({ id: `u${i}`, text: t, icon: 'undo', sub: i === 0 ? w('wf.historyNext') : null, n: i + 1, kind: 'u' })),
    ...(hs.future.length ? [{ head: w('wf.historyFuture') }] : []), ...hs.future.map((t, i) => ({ id: `r${i}`, text: t, icon: 'next', n: i + 1, kind: 'r' })),
  ];
  const el = pickList({ label: w('wf.history'), items, onPick: (it) => { for (let k = 0; k < it.n; k++) (it.kind === 'u' ? undo : redo)(); } });
  popover(anchor, el, { align: 'right' });
  el.focusFirst();
}

function openFind(ctx, m, input, keepFocus = false) {
  const q = input.value.trim().toLowerCase();
  const all = [...m.g.nodes.map((n) => ({ id: n.id, text: n.name, sub: ctx.d.nodeTypes[n.type]?.word, icon: ctx.d.nodeTypes[n.type]?.icon })), ...m.g.groups.map((x) => ({ id: x.id, text: x.label, sub: x.kind === 'loop' ? w('wf.loop.word') : w('wf.phase.word'), icon: x.kind === 'loop' ? 'loop' : 'workflow' }))];
  const items = all.filter((i) => !q || i.text.toLowerCase().includes(q));
  const el = pickList({ label: w('wf.find'), items, empty: () => w('wf.findNone', { q }), onPick: (it) => { input.value = ''; chooseAndShow(ctx, m, it.id); } });
  popover(input, el);
  if (!keepFocus) el.focusFirst(); else input.focus();
}

// choose a step (or frame) and bring it into view; a folded frame around it opens
export function chooseAndShow(ctx, m, id) {
  const { route, p } = ctx;
  const g = m.g;
  const fold = (route.wf?.fold ?? []).filter((f) => f !== G.loopOf(g, id)?.id && f !== G.phaseOf(g, G.unitOf(g, id))?.id);
  const isGroup = !!G.groupOf(g, id);
  multi[p.id]?.clear();
  views[p.id] = { ...(views[p.id] ?? {}), center: id };
  go(url.wf(route.company, p.id, { fold, ...(isGroup ? { frame: id } : { step: id }) }));
}

// The agent beside the canvas. For chosen steps: ask, propose changes, or open the Playground; the steps stand in the composer either way.
function askAgent(ctx, m, anchor, ids = null) {
  if (!ids) { openAgent(ctx, { anchor }); return; }
  const refs = ids.map((id) => ({ kind: 'node', id })), one = ids.length === 1;
  const el = pickList({ label: w('ctx.step.menu'), wrap: true, items: [
    { id: 'ask', text: w(one ? 'ctx.step.ask' : 'ctx.step.askThese'), sub: w('ctx.i.ask.tip'), icon: 'chat' },
    m.editable ? { id: 'propose', text: w('ctx.i.propose'), sub: w('ctx.i.propose.tip'), icon: 'draft' } : null,
    { id: 'page', text: w('pg.openInPg'), icon: 'columns' },
  ].filter(Boolean), onPick: (it) => openAgent(ctx, { intent: it.id === 'propose' ? 'propose' : 'ask', refs, anchor, place: it.id === 'page' ? 'page' : 'drawer' }) });
  popover(anchor, el);
  el.focusFirst();
}

// ---------- the stage: ground, frames, lines, steps, and what floats over them ----------
function stageEl(ctx, m, sel) {
  const { d, p, route } = ctx;
  const chosen = new Set([...(multi[p.id] ?? []), ...(sel ? [sel] : [])]);
  const L = m.L;
  const world = h('div', { class: 'wf-world', id: 'wf-world' });
  const svg = h('svg:svg', { class: 'wf-lines', width: L.bounds.x + L.bounds.w + 200, height: L.bounds.y + L.bounds.h + 200, 'aria-hidden': 'true' });
  const frames = h('div', { class: 'wf-frames' });
  const nodes = h('div', { class: 'wf-nodes' });
  const plus = h('div', { class: 'wf-plusses' });
  const gShown = m.shown?.graph ?? m.g;
  const ghost = m.shown ? m.shown.marks : {};

  // frames: phases quiet, loops with their settings
  for (const f of L.frames) frames.append(frameEl(ctx, m, f, chosen, ghost));
  // lines
  for (const l of L.lines) {
    const notTaken = false, lit = false; // lit and faded lines belong to the runs of Testing & evaluation
    const isSel = route.wf?.edge && l.edge === route.wf.edge;
    const gh = l.edge && ghost.lines?.[l.edge];
    const cls = `wl k-${l.kind} ${l.branch ? 'branch' : ''} ${lit ? 'lit' : ''}  ${isSel ? 'sel' : ''} ${gh ? `ghost ${gh}` : ''}`;
    svg.append(h('svg:path', { class: cls, d: l.d, 'data-line': l.id }));
    if (l.edge && !l.synthetic && l.kind !== 'data') svg.append(h('svg:path', { class: 'wl-hit', d: l.d, 'data-hit': l.edge }));
    const fnodeL = l.label ? G.nodeOf(gShown, l.from) : null;
    // every path says its name on its line, the default too (its row says it is the default)
    if (l.label && fnodeL?.type === 'branch') {
      const pt = labelPoint(l);
      const isDef = G.defaultPath(fnodeL)?.label === l.label;
      const t = h('svg:text', { class: `wl-label ${isDef ? 'def' : ''} ${notTaken ? 'faded' : ''} ${lit ? 'lit' : ''}`, x: pt.x, y: pt.y }, l.label);
      svg.append(t);
    }
    // a plus on every line that may take a step; a chosen line shows its delete instead
    if (l.edge && !l.synthetic && l.kind !== 'data' && m.editable && !m.shown) {
      const e = m.g.edges.find((x) => x.id === l.edge);
      const a = G.nameOf(m.g, e.from), b = G.nameOf(m.g, e.to);
      if (isSel) {
        plus.append(h('button', { type: 'button', class: 'wf-x', style: pos(l.mid), id: `wfx-${l.edge}`, 'aria-label': w('wf.lineDelete', { a, b }), title: w('wf.lineDelete', { a, b }), onClick: () => { dispatch('wfDisconnect', { project: p.id, edge: l.edge }); go(url.wf(route.company, p.id, { fold: route.wf.fold })); } }, icon('close', 's16')));
        const end = l.pts?.at(-1);
        if (end) plus.append(h('span', { class: 'wf-end', style: pos(end), 'data-end': l.edge, title: w('wf.lineEndTip') }));
      } else {
        plus.append(h('button', { type: 'button', class: 'wf-plus', style: pos(l.mid), id: `wfp-${l.edge}`, 'data-edge': l.edge, 'aria-label': w('wf.plusAria', { a, b }), title: w('wf.plusAria', { a, b }),
          onClick: (ev) => openInsert(ctx, m, l.edge, ev.currentTarget) }, icon('plus', 's16')));
      }
    }
  }
  // steps
  for (const [id, b] of Object.entries(L.boxes)) {
    const n = G.nodeOf(gShown, id);
    if (!n) continue;
    nodes.append(nodeEl(ctx, m, n, b, chosen, ghost[id]));
  }
  const empty = !gShown.nodes.length && !gShown.groups.length ? h('div', { class: 'wf-empty' },
    h('h2', null, w('wf.empty.title')), h('p', { class: 'ink2' }, w('wf.empty.body')),
    m.editable ? h('button', { type: 'button', class: 'btn primary', id: 'wf-first', onClick: (e) => { setUi({ cv: { ...ui().cv, palette: 'open' } }); queueMicrotask(() => document.getElementById('pal-q')?.focus()); } }, icon('plus', 's16'), w('wf.empty.add')) : null) : null;
  fill(world, frames, svg, nodes, plus); // frames under the lines, so a press on a line inside a frame reaches the line
  const zoomBar = zoomEl(ctx, m);
  const mini = h('div', { class: 'wf-mini', id: 'wf-mini', 'aria-label': w('wf.mini'), role: 'img' }, h('canvas', { width: 200, height: 130 }), h('div', { class: 'wf-mini-v' }));
  const atPlus = m.editable && ui().cv?.insert?.project === ctx.p.id ? ui().cv.insert : null;
  const palOpen = !atPlus && paletteShown(sel, route.panel?.kind === 'agent');
  const stage = h('div', { class: `wf-stage ${m.dir} ${palOpen ? 'pal-open' : ''} ${sel || route.panel ? 'side-open' : ''}`, id: 'wf-stage', tabindex: '-1', 'aria-label': w('wf.stage') },
    h('div', { class: 'wf-ground' }),
    world,
    empty,
    m.pr && route.panel?.kind !== 'agent' ? proposalBar(ctx, m) : null, // beside the agent's drawer, the drawer has Apply and Decline
    m.editable ? paletteEl(ctx, m, helpers(ctx, m), palOpen) : null,
    atPlus ? paletteEl(ctx, m, helpers(ctx, m), true, atPlus) : null,
    zoomBar, mini,
    h('div', { class: 'wf-callout', id: 'wf-callout', role: 'alert', hidden: true }),
    h('div', { class: 'sr', 'aria-live': 'polite', id: 'wf-live' }),
  );
  wire(ctx, m, stage, world);
  lastStage = stage;
  return stage;
}

function sidePanel(ctx, m) {
  const k = ctx.route.panel.kind;
  const body = k === 'changes' ? changesPanel(ctx, m) : k === 'validate' ? validatePanel(ctx, m, helpers(ctx, m)) : null;
  return h('aside', { class: 'wf-insp wide', id: 'wf-side', 'aria-label': w(`wf.panel.${k}`) }, body);
}

const pos = (pt) => ({ left: `${pt.x}px`, top: `${pt.y}px` });
function labelPoint(l) {
  const a = l.pts?.[0] ?? { x: 0, y: 0 };
  const b = l.pts?.[1] ?? a;
  // just after the line leaves its step, above it
  return { x: a.x + Math.min(14, (b.x - a.x) * 0.3 || 14), y: a.y - 6 };
}

// ---------- one step ----------
function nodeEl(ctx, m, n, b, chosen, gh) {
  const { d, p } = ctx;
  const t = d.nodeTypes[n.type] ?? { word: n.type, icon: 'todo' };
  const st = gh === 'add' ? { tone: 'ghost', icon: 'diff', word: w('wf.ghost.add') } : gh === 'change' ? { tone: 'ghost', icon: 'diff', word: w('wf.ghost.change') } : stepState(m, n.id);
  const isSel = chosen.has(n.id);
  const prev = G.prevOf(m.g, n.id).map((x) => G.nameOf(m.g, x)), next = G.nextOf(m.g, n.id).map((x) => G.nameOf(m.g, x));
  const lp = G.loopOf(m.g, n.id);
  const aria = [`${n.name}, ${t.word}`, st.quiet ? null : st.word, st.why, prev.length ? w('wf.sr.after', { names: prev.join(', ') }) : w('wf.sr.first'), next.length ? w('wf.sr.before', { names: next.join(', ') }) : w('wf.sr.last'), lp ? w('wf.sr.inLoop', { loop: lp.label }) : null].filter(Boolean).join('. ');
  const paths = drawnPaths(n);
  const mark = !gh && m.marks ? m.marks[n.id] : null, detail = detailOf(d, p, n);
  const el = h('div', {
    class: `wfn t-${n.type} tone-${st.tone} ${isSel ? 'sel' : ''} ${gh ? `ghost g-${gh}` : ''} ${mark ? `mark-${mark}` : ''}`,
    id: `wfn-${n.id}`, 'data-node': n.id, tabindex: '0', role: 'button', 'aria-pressed': isSel ? 'true' : 'false', 'aria-label': aria,
    style: { left: `${b.x}px`, top: `${b.y}px`, width: `${b.w}px`, height: `${b.h}px` },
  },
  // a state that says something takes the room of the kind's word (the icon and the tooltip keep the kind): no two texts touch
  h('div', { class: `wfn-top ${st.tone === 'ready' || st.tone === 'ok' ? '' : 'st-on'}` }, h('span', { class: 'ty', title: t.word }, icon(t.icon, 's16'), h('span', null, t.word)),
    st.quiet ? null : h('span', { class: `wst ${st.tone}`, title: st.why ?? null }, icon(st.icon, 's16'), h('span', null, st.word))),
  mark ? h('span', { class: `wfn-mark ${mark}` }, w(`wf.mark.${mark}`)) : null,
  h('div', { class: 'wfn-name', title: n.name, style: { height: `${nameLines(n, b.w) * M.nameLine}px` } }, n.name),
  h('div', { class: 'wfn-detail', title: [...new Set([detail, n.purpose])].filter((x) => typeof x === 'string' && x).join('\n') }, detail),
  paths.length ? h('ul', { class: 'wfn-paths' }, paths.map((c) => h('li', { class: c.when === 'default' ? 'def' : '', 'data-path': c.label },
    h('b', null, c.label), h('span', null, c.when === 'default' ? w('wf.path.defaultShort') : G.whenText(c))))) : null,
  // ports: where lines start and end; a Condition has one per named path
  G.inputsOf(n).length ? h('span', { class: 'port in', 'data-port': 'in', 'data-node': n.id, title: w('wf.portIn', { what: G.inputsOf(n).map((i) => G.typeWord(i.type)).join(', ') }) }) : null,
  // a Condition has one port per path, in the order of its rows (the default first); other steps one out port
  G.outputOf(n) && !paths.length ? h('span', { class: 'port out', 'data-port': 'out', 'data-node': n.id, title: w('wf.portOut', { what: G.typeWord(G.outputOf(n).type) }) }) : null,
  paths.map((c, i) => h('span', { class: `port out path ${c.when === 'default' ? 'def' : ''}`, 'data-port': 'out', 'data-path': c.label, 'data-node': n.id, title: w('wf.portPath', { path: c.label }), style: portStyle(n, b, c, i, m.dir) })),
  isSel && m.editable && !m.shown && chosen.size === 1 ? stepTools(ctx, m, n) : null);
  return el;
}
function portStyle(n, b, c, i, dir) {
  const paths = drawnPaths(n);
  const resH = 0;
  if (dir === 'tb') return { left: `${(b.w * (i + 1)) / (paths.length + 1)}px`, top: `${b.h}px` };
  const pathTop = b.h - M.pad - paths.length * M.path - resH - (b.h - M.pad - paths.length * M.path - resH < 60 ? 0 : 0);
  // rows sit at the end of the step, above the result block when there is one
  return { top: `${pathTopOf(n, b) + i * M.path + M.path / 2}px` };
}
function pathTopOf(n, b) {
  return M.pad + M.typeRow + M.gap + nameLines(n, b.w) * M.nameLine + 4 + M.detail + M.gap;
}
const ms = (v) => (v < 1000 ? `${v} ms` : `${(v / 1000).toFixed(1)} s`);

// the step's own controls, on the step (p13A, p25B)
function stepTools(ctx, m, n) {
  const { p, route } = ctx;
  const b = (ic, label, fn, id) => h('button', { type: 'button', class: 'icon-btn sm', id, 'aria-label': label, title: label, onClick: (e) => { e.stopPropagation(); fn(e.currentTarget); } }, icon(ic, 's16'));
  return h('div', { class: 'wfn-tools', role: 'toolbar', 'aria-label': w('wf.stepTools', { step: n.name }) },
    b('draft', w('wf.edit'), () => go(url.wf(route.company, p.id, { fold: route.wf.fold, step: n.id, edit: true })), 'wft-edit'),
    b('copy', w('wf.duplicate'), () => duplicate(ctx, m, [n.id]), 'wft-dup'),
    b('ai', w('wf.askStep'), (el) => askAgent(ctx, m, el, [n.id]), 'wft-ask'),
    b('trash', w('wf.delete'), () => deleteFlow(ctx, m, [n.id]), 'wft-del'));
}

// ---------- frames ----------
function frameEl(ctx, m, f, chosen, ghost) {
  const { route, p } = ctx;
  const gr = G.groupOf(m.shown?.graph ?? m.g, f.group ?? f.id);
  const isSel = chosen.has(f.id);
  const toggle = () => {
    const fold = new Set(route.wf?.fold ?? []);
    const id = f.group ?? f.id;
    if (fold.has(id)) fold.delete(id); else fold.add(id);
    go(url.wf(route.company, p.id, { ...route.wf, fold: [...fold] }));
  };
  const foldBtn = h('button', { type: 'button', class: 'icon-btn sm wff-fold', id: `wffold-${f.id}`, 'aria-expanded': f.folded ? 'false' : 'true', 'aria-label': f.folded ? w('wf.unfold', { name: f.label }) : w('wf.fold', { name: f.label }), title: f.folded ? w('wf.unfold', { name: f.label }) : w('wf.fold', { name: f.label }), onClick: (e) => { e.stopPropagation(); toggle(); } }, icon(f.folded ? 'chevRight' : 'chevDown', 's16'));
  const style = { left: `${f.x}px`, top: `${f.y}px`, width: `${f.w}px`, height: `${f.h}px` };
  if (f.kind === 'phase') {
    if (f.folded) return foldedBox(ctx, m, f, gr, foldBtn, style, isSel);
    return h('div', { class: `wff phase ${isSel ? 'sel' : ''}`, style, 'data-frame': f.id, 'data-group': f.group },
      h('div', { class: 'wff-h', id: `wff-${f.id}`, tabindex: '0', role: 'button', 'aria-label': w('wf.sr.phase', { name: f.label, n: f.members.length }), 'data-frame-head': f.group }, foldBtn, h('span', { class: 'nm', title: f.label }, f.continued ? w('wf.phase.continued', { name: f.label }) : f.label)));
  }
  // a loop
  if (f.folded) return foldedBox(ctx, m, f, gr, foldBtn, style, isSel);
  const st = stepState(m, f.id);
  const over = gr.over ? G.nameOf(m.g, gr.over) : null;
  const set = [over ? w('wf.loop.over', { step: over }) : w('wf.loop.overNone'), gr.limit?.maxItems ? w('wf.loop.max', { n: gr.limit.maxItems }) : w('wf.loop.noMax'), w('wf.loop.retries', { n: gr.limit?.retries ?? 0 }), w(`wf.loop.fail.${gr.onFail ?? 'stop'}`)];
  const g2 = ghost[f.id];
  // top to bottom the frame's in-port stands above its first step (as the lines are drawn)
  const firstIn = m.dir === 'tb' ? gr.nodes.map((x) => m.L.boxes[x]).filter(Boolean).sort((a, b) => a.y - b.y || a.x - b.x)[0] : null;
  if (firstIn) style['--inx'] = `${firstIn.x + firstIn.w / 2 - f.x}px`;
  return h('div', { class: `wff loop tone-${st.tone} ${isSel ? 'sel' : ''} ${f.empty ? 'empty' : ''} ${g2 ? `ghost g-${g2}` : ''}`, style, 'data-frame': f.id, 'data-group': f.id },
    h('div', { class: 'wff-h', id: `wff-${f.id}`, tabindex: '0', role: 'button', 'aria-pressed': isSel ? 'true' : 'false', 'data-frame-head': f.id,
      'aria-label': `${w('wf.loop.word')}: ${f.label}. ${set.join(', ')}. ${st.word}${st.why ? `. ${st.why}` : ''}` },
    foldBtn, h('span', { class: 'lp' }, icon('loop', 's16')),
    h('span', { class: 'nm', title: f.label }, f.label),
    st.tone === 'ready' ? null : h('span', { class: `wst ${st.tone}`, title: st.why ?? null }, icon(st.icon, 's16'), h('span', null, st.word)),
    h('span', { class: 'grow' }),
    h('span', { class: 'wff-collect' }, w('wf.loop.collect', { what: gr.collect || w('wf.loop.collectDefault') }))),
    h('div', { class: 'wff-set' }, set.join(' · ')),
    f.empty && m.editable ? h('button', { type: 'button', class: 'btn sm wff-add', id: `wffadd-${f.id}`, onClick: (e) => openInsert(ctx, m, null, e.currentTarget, { loop: f.id }) }, icon('plus', 's16'), w('wf.loop.addFirst')) : null,
    h('span', { class: 'port in', 'data-port': 'in', 'data-node': f.id, title: w('wf.loop.portIn') }),
    h('span', { class: 'port out', 'data-port': 'out', 'data-node': f.id, title: w('wf.loop.portOut') }));
}
function foldedBox(ctx, m, f, gr, foldBtn, style, isSel) {
  const ids = f.kind === 'loop' ? gr.nodes : gr.nodes.flatMap((x) => (G.isLoopId(m.g, x) ? [x, ...G.groupOf(m.g, x).nodes] : [x]));
  const states = ids.map((id) => stepState(m, id));
  const rank = ['block', 'fail', 'lack', 'stale', 'run', 'ok', 'ready', 'skip'];
  const worst = states.sort((a, b) => rank.indexOf(a.tone) - rank.indexOf(b.tone))[0] ?? { tone: 'ready', icon: m.live ? 'todo' : 'ok', word: w(m.ran ? 'wf.st.readyDesign' : 'wf.st.ready') };
  const nBad = states.filter((s) => s.tone === worst.tone).length;
  return h('div', { class: `wff folded ${f.kind} tone-${worst.tone} ${isSel ? 'sel' : ''}`, style, 'data-frame': f.id, 'data-group': f.group ?? f.id },
    h('div', { class: 'wff-h', id: `wff-${f.id}`, tabindex: '0', role: 'button', 'data-frame-head': f.group ?? f.id, 'aria-label': w('wf.sr.folded', { name: f.label, n: ids.length, state: worst.word }) },
      foldBtn, f.kind === 'loop' ? h('span', { class: 'lp' }, icon('loop', 's16')) : null, h('span', { class: 'nm', title: f.label }, f.label)),
    h('div', { class: 'wff-fsum' }, h('span', null, w('vf.steps', { n: ids.filter((x) => G.nodeOf(m.g, x)).length })),
      worst.quiet ? null : h('span', { class: `wst ${worst.tone}`, title: worst.why ?? null }, icon(worst.icon, 's16'), h('span', null, worst.tone === 'block' && nBad > 1 ? w('wf.foldWorst', { word: worst.word, n: nBad }) : worst.word))),
    h('span', { class: 'port in', 'data-port': 'in', 'data-node': f.group ?? f.id }),
    h('span', { class: 'port out', 'data-port': 'out', 'data-node': f.group ?? f.id }));
}

// ---------- zoom, fit, tidy (bottom left) ----------
function zoomEl(ctx, m) {
  const { p } = ctx;
  const v = views[p.id];
  const pct = Math.round((v?.z ?? 1) * 100);
  const dir = m.dir;
  return h('div', { class: 'wf-zoom', role: 'toolbar', 'aria-label': w('wf.zoomBar') },
    h('button', { type: 'button', class: 'icon-btn', id: 'wf-zout', 'aria-label': w('wf.zoomOut'), title: w('wf.zoomOut'), onClick: () => zoomBy(p.id, 1 / 1.2) }, icon('minus')),
    h('button', { type: 'button', class: 'wf-pct', id: 'wf-z100', 'aria-label': w('wf.zoom100'), title: w('wf.zoom100'), onClick: () => zoomTo(p.id, 1) }, `${pct} %`),
    h('button', { type: 'button', class: 'icon-btn', id: 'wf-zin', 'aria-label': w('wf.zoomIn'), title: w('wf.zoomIn'), onClick: () => zoomBy(p.id, 1.2) }, icon('plus')),
    h('span', { class: 'sep' }),
    h('button', { type: 'button', class: 'icon-btn', id: 'wf-fit', 'aria-label': w('wf.fit'), title: w('wf.fit'), onClick: () => { const vs = { ...(ui().cv?.views ?? {}) }; delete vs[ctx.p.id]; setUi({ cv: { ...ui().cv, views: vs } }, { silent: true }); fit(ctx, m); } }, icon('fit')),
    h('button', { type: 'button', class: 'btn sm ghost', id: 'wf-tidy', 'aria-haspopup': 'listbox', 'aria-expanded': 'false', title: w('wf.tidyTip'), onClick: (e) => tidyPop(ctx, m, e.currentTarget) }, icon('tidy', 's16'), w('wf.tidy'), icon('chevDown', 's16')));
}
function tidyPop(ctx, m, anchor) {
  const { p } = ctx;
  const pinned = m.g.nodes.filter((n) => n.pos).length + m.g.groups.filter((x) => x.pos).length;
  const items = [
    { id: 'tidy', text: w('wf.tidyNow'), sub: pinned ? w('wf.tidyPinned', { n: pinned }) : w('wf.tidyNone'), icon: 'tidy' },
    { sep: true },
    { id: 'lr', text: w('wf.dir.lr'), icon: 'next', on: m.dir === 'lr' },
    { id: 'tb', text: w('wf.dir.tb'), icon: 'chevDown', on: m.dir === 'tb' },
  ];
  const el = pickList({ label: w('wf.tidy'), items, onPick: (it) => {
    // after Tidy or a turn of direction the view fits the graph anew
    const fresh = () => { delete views[p.id]; const vs = { ...(ui().cv?.views ?? {}) }; delete vs[p.id]; return vs; };
    if (it.id === 'tidy') { const vs = fresh(); setUi({ cv: { ...ui().cv, views: vs } }, { silent: true }); if (pinned) dispatch('wfTidy', { project: p.id }); else window.dispatchEvent(new Event('studio:redraw')); }
    else { const vs = fresh(); setUi({ cv: { ...ui().cv, dir: it.id, views: vs } }); }
  } });
  popover(anchor, el);
  el.focusFirst();
}

// ---------- the view: pan and zoom without drawing the page again ----------
function stageRect(stage = lastStage) { return stage?.getBoundingClientRect() ?? { width: 1000, height: 700, left: 0, top: 0 }; }
function applyView(pid, stage = lastStage) {
  const v = views[pid];
  if (!v || !stage) return;
  const world = stage.querySelector('.wf-world');
  world.style.transform = `translate(${v.x}px, ${v.y}px) scale(${v.z})`;
  stage.classList.toggle('far', v.z < FAR);
  const ground = stage.querySelector('.wf-ground');
  const s = 20 * v.z;
  ground.style.backgroundSize = `${s}px ${s}px`;
  ground.style.backgroundPosition = `${v.x % s}px ${v.y % s}px`;
  const pct = stage.querySelector('#wf-z100');
  if (pct) pct.textContent = `${Math.round(v.z * 100)} %`;
  // the map shows only while part of the graph is out of sight: at the first view everything is there already
  const mb = stage._mini?.b;
  if (mb) {
    const r = stageRect(stage);
    const all = mb.x * v.z + v.x >= -4 && mb.y * v.z + v.y >= -4 && (mb.x + mb.w) * v.z + v.x <= r.width + 4 && (mb.y + mb.h) * v.z + v.y <= r.height + 4;
    stage.classList.toggle('mini-off', all);
  }
  moveMiniView(pid, stage);
}
let saveTimer = null;
function keepView(pid) {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => { const v = views[pid]; if (v && !v.auto) setUi({ cv: { ...ui().cv, views: { ...(ui().cv?.views ?? {}), [pid]: { x: v.x, y: v.y, z: v.z, chosen: true } } } }, { silent: true }); }, 200);
}
// a view a person made (pan, zoom, the map, Fit) is kept, also after a reload; one the canvas made for them (fit, bring into view) is not
function setView(pid, v, stage, chosen = true) {
  views[pid] = { ...views[pid], ...v, auto: chosen ? false : (views[pid]?.auto ?? true) };
  applyView(pid, stage);
  if (chosen) keepView(pid);
}
function zoomAt(pid, factor, cx, cy) {
  const v = views[pid];
  if (!v) return;
  const z = Math.min(Z_MAX, Math.max(Z_MIN, v.z * factor));
  const k = z / v.z;
  setView(pid, { z, x: cx - (cx - v.x) * k, y: cy - (cy - v.y) * k });
}
function zoomBy(pid, f) { const r = stageRect(); zoomAt(pid, f, r.width / 2, r.height / 2); }
function zoomTo(pid, z) { const v = views[pid]; if (v) zoomBy(pid, z / v.z); }

// the space the graph may use: the stage, less the palette, the proposal's bar and the panel at the right
function freeArea(stage) {
  const r = stageRect(stage);
  const pal = stage.querySelector('.wf-pal');
  const left = pal ? pal.getBoundingClientRect().right - r.left + 8 : 16;
  const top = (stage.querySelector('.wf-bar')?.getBoundingClientRect().bottom ?? r.top) - r.top + 8;
  // beside the canvas the panel has already made the stage narrower; over it, it takes its part here
  const insp = document.querySelector('.wf-body > .wf-insp'), right = insp && getComputedStyle(insp).position === 'absolute' ? insp.getBoundingClientRect().left - r.left : r.width;
  return { x: left, y: Math.max(12, top), w: right - left - 16, h: r.height - Math.max(12, top) - 44 };
}
function fit(ctx, m, stage = lastStage) {
  const { p } = ctx;
  const a = freeArea(stage);
  const b = m.L.bounds;
  const z = Math.min(1, Math.max(Z_MIN, Math.min(a.w / b.w, a.h / b.h)));
  views[p.id] = { x: a.x + (a.w - b.w * z) / 2 - b.x * z, y: a.y + Math.max(0, (a.h - b.h * z) / 2) - b.y * z, z, auto: true, area: areaKey(stage) };
  applyView(p.id, stage);
}
const areaKey = (stage) => { const a = freeArea(stage); return `${Math.round(a.x)},${Math.round(a.y)},${Math.round(a.w)},${Math.round(a.h)}`; };
// a view the canvas made fits again whenever the free canvas changed (a resize, a drawer or panel closed, the palette opened);
// with a step chosen, the step is brought into sight instead, so choosing does not shrink the graph
// it fits again when the room grew or changed shape (a resize, a drawer or panel closed); when a panel or drawer opens the view
// stays as it is (no shrinking), except that no step may stand under the open palette
function refitIfAuto(ctx, m, stage) {
  const v = views[ctx.p.id];
  if (!v?.auto || !stage?.isConnected || v.area === areaKey(stage)) return;
  const [x0, y0, w0, h0] = (v.area ?? '0,0,0,0').split(',').map(Number);
  const a = freeArea(stage);
  const shrank = a.w < w0 - 1 || a.h < h0 - 1;
  const sel = ctx.route.wf?.step ?? ctx.route.wf?.frame;
  if (shrank) {
    const pal = stage.querySelector('.wf-pal:not(.folded)')?.getBoundingClientRect();
    const under = pal && [...stage.querySelectorAll('.wfn')].some((n) => { const r = n.getBoundingClientRect(); return r.left < pal.right && r.right > pal.left && r.top < pal.bottom && r.bottom > pal.top; });
    if (sel) { v.area = areaKey(stage); bringIntoView(ctx, m, sel, stage); } else if (under) fit(ctx, m, stage); // a panel beside a chosen step: the zoom stays, the step stays in sight
    drawMini(ctx, m, stage);
    return;
  }
  if (sel) { v.area = areaKey(stage); bringIntoView(ctx, m, sel, stage); return; }
  fit(ctx, m, stage);
  drawMini(ctx, m, stage);
}
function fitIfNew(ctx, m, stage) {
  const { p } = ctx;
  const saved = ui().cv?.views?.[p.id];
  if (!views[p.id] && saved?.chosen) views[p.id] = { x: saved.x, y: saved.y, z: saved.z, auto: false };
  if (!views[p.id]) fit(ctx, m, stage);
  applyView(p.id, stage);
  const c = views[p.id]?.center ?? ctx.route.wf?.step ?? ctx.route.wf?.frame;
  if (c) { if (views[p.id]) delete views[p.id].center; bringIntoView(ctx, m, c, stage); }
  drawMini(ctx, m, stage);
}
// a chosen step out of sight (or under a panel) is brought into the free part of the view
function bringIntoView(ctx, m, id, stage) {
  const b = m.L.boxes[id] ?? m.L.frames.find((f) => f.id === id);
  if (!b) return;
  const v = views[ctx.p.id];
  const a = freeArea(stage);
  const right = a.x + a.w;
  const sx = b.x * v.z + v.x, sy = b.y * v.z + v.y, sw = b.w * v.z, sh = b.h * v.z;
  let dx = 0, dy = 0;
  if (sx < a.x) dx = a.x - sx + 24; else if (sx + sw > right) dx = right - (sx + sw) - 24;
  if (sy < a.y + 40) dy = a.y + 40 - sy + 8; else if (sy + sh > a.y + a.h) dy = a.y + a.h - (sy + sh) - 24; // room for the step's own controls above it
  if (dx || dy) setView(ctx.p.id, { x: v.x + dx, y: v.y + dy }, stage, false);
}

// several steps into the free part of the view together (the steps of a proposal): centred, smaller only if they do not fit
function showAll(ctx, m, ids, stage) {
  const bs = ids.map((id) => m.L.boxes[id] ?? m.L.frames.find((f) => f.id === id)).filter(Boolean);
  if (!bs.length) return;
  const v = views[ctx.p.id];
  if (!v) return;
  const a = freeArea(stage);
  const x = Math.min(...bs.map((b) => b.x)) - 60, y = Math.min(...bs.map((b) => b.y)) - 60;
  const x2 = Math.max(...bs.map((b) => b.x + b.w)) + 60, y2 = Math.max(...bs.map((b) => b.y + b.h)) + 60;
  const z = Math.min(v.z, Math.max(0.5, Math.min(a.w / (x2 - x), a.h / (y2 - y))));
  setView(ctx.p.id, { z, x: a.x + (a.w - (x2 - x) * z) / 2 - x * z, y: a.y + (a.h - (y2 - y) * z) / 2 - y * z }, stage, false);
}

// ---------- minimap: the whole graph small; a press or a drag moves the view there ----------
function drawMini(ctx, m, stage) {
  const c = stage.querySelector('.wf-mini canvas');
  if (!c) return;
  const b = m.L.bounds;
  const k = Math.min(c.width / b.w, c.height / b.h);
  const cx = c.getContext('2d');
  const css = getComputedStyle(document.documentElement);
  cx.clearRect(0, 0, c.width, c.height);
  cx.fillStyle = css.getPropertyValue('--line');
  for (const f of m.L.frames) cx.fillRect((f.x - b.x) * k, (f.y - b.y) * k, f.w * k, Math.max(2, f.h * k));
  cx.fillStyle = css.getPropertyValue('--edge');
  for (const [id, x] of Object.entries(m.L.boxes)) { if (G.isLoopId(m.g, id)) continue; const tone = stepState(m, id).tone; cx.fillStyle = tone === 'block' || tone === 'fail' ? css.getPropertyValue('--bad') : css.getPropertyValue('--edge'); cx.fillRect((x.x - b.x) * k, (x.y - b.y) * k, Math.max(3, x.w * k), Math.max(2, x.h * k)); }
  stage.querySelector('.wf-mini').dataset.k = String(k);
  stage._mini = { k, b };
  applyView(ctx.p.id, stage);
}
function moveMiniView(pid, stage) {
  const mini = stage?._mini;
  const v = views[pid];
  const box = stage?.querySelector('.wf-mini-v');
  if (!mini || !v || !box) return;
  const r = stageRect(stage);
  const x = (-v.x / v.z - mini.b.x) * mini.k, y = (-v.y / v.z - mini.b.y) * mini.k;
  Object.assign(box.style, { left: `${x}px`, top: `${y}px`, width: `${(r.width / v.z) * mini.k}px`, height: `${(r.height / v.z) * mini.k}px` });
}

// ---------- the list at 390 ----------
function listEl(ctx, m, sel) {
  const { d, p, route } = ctx;
  const flags = {};
  for (const i of m.lacks) flags[i.node] = flags[i.node] ? `${flags[i.node]} ${i.text}` : i.text;
  const folded = Object.fromEntries(m.g.groups.map((x) => [x.id, (route.wf?.fold ?? []).includes(x.id)]));
  return h('div', { class: 'wf-list' },
    h('p', { class: 'small muted wf-list-note' }, icon('workflow', 's16'), w('wf.narrow')),
    m.g.nodes.length ? vflow(m.g, d.nodeTypes, { flags, calm: m.list?.calm, selected: sel, folded, onFold: (id, shut) => { const f = new Set(route.wf?.fold ?? []); if (shut) f.add(id); else f.delete(id); go(url.wf(route.company, p.id, { ...route.wf, fold: [...f] })); }, onPick: (n) => go(url.wf(route.company, p.id, { fold: route.wf?.fold, step: n.id })), foldable: true }) : h('p', { class: 'muted' }, w('wf.empty.body')));
}

// ---------- the palette's insert, duplicate, paste: shared with the inspector and the keyboard ----------
export function paletteOpen() {
  const s = ui().cv?.palette;
  if (s === 'open') return true;
  if (s === 'folded') return false;
  return window.innerWidth >= 1700; // folded by default where it would cover the graph
}
// below 1700 px the palette and the inspector do not stand open together (the graph would have no room), and beside the agent's
// drawer it does not stand open at all: it folds, and stays folded until the person opens it again (it never comes back by itself)
export function paletteShown(sel, drawer = false) {
  if (!paletteOpen()) return false;
  if (drawer || (sel && window.innerWidth < 1700)) { queueMicrotask(() => { if (ui().cv?.palette !== 'folded') setUi({ cv: { ...ui().cv, palette: 'folded' } }, { silent: true }); }); return false; }
  return true;
}
// a plus opens the palette beside itself (the Add button keeps its own place); served or closed, it goes away
function openInsert(ctx, m, edge, anchor, opts = {}) {
  const sr = stageRect(lastStage), r = anchor?.getBoundingClientRect();
  const at = r ? { x: Math.round(r.right - sr.left + 10), y: Math.round(r.top + r.height / 2 - sr.top) } : null;
  setUi({ cv: { ...ui().cv, insert: edge ? { edge, project: ctx.p.id, at } : opts.loop ? { loop: opts.loop, project: ctx.p.id, at } : null } });
  queueMicrotask(() => document.getElementById('pal-q')?.focus());
}
// what stands on the canvas (a frame, folded or not, is one thing), without the frames named in but
const takenOf = (L, g, but = []) => [...Object.entries(L.boxes).filter(([id]) => G.nodeOf(g, id)).map(([, b]) => b), ...L.frames.filter((f) => !but.includes(f.id))];
// the part of the canvas that is seen, beside the palette and beside the panel that a chosen step opens
function seenArea(ctx) {
  const v = views[ctx.p.id] ?? { x: 0, y: 0, z: 1 }, a = freeArea(lastStage), r = stageRect(lastStage), insp = document.querySelector('.wf-insp'), over = window.innerWidth < 1200;
  const right = Math.min(a.x + a.w, r.width - (insp && !over ? 0 : over ? 384 : 392) - 16), at = (x, y) => ({ x: (x - v.x) / v.z, y: (y - v.y) / v.z }), from = at(a.x + 8, a.y + 48);
  return { ...from, right: at(right, 0).x, bottom: at(0, a.y + a.h).y };
}
// where a new step goes: to the right of the chosen one, or of the last one put down, and never over another; in an empty canvas at the top left of what is seen
function placeOf(ctx, m, spec) {
  const g = structuredClone(m.g), out = G.addNode(g, spec, { at: { x: 0, y: 0 } }, ctx.d.tools); if (out.error) return { x: 80, y: 80 };
  const id = out.node ?? out.group, L = layout(g, { dir: m.dir, folded: m.fold }), boxOf = (x) => L.boxes[x] ?? L.frames.find((f) => f.id === x), mine = boxOf(id), area = seenArea(ctx);
  const before = [ctx.route.wf?.step ?? ctx.route.wf?.frame, near[ctx.p.id], lastPut[ctx.p.id]].find((x) => x && x !== id && boxOf(x)), taken = takenOf(L, g, [id]).filter((b) => b !== mine);
  const by = boxOf(before) ?? taken.toSorted((a, b) => (a.y - b.y) || (a.x - b.x)).at(-1), spot = freePlace(taken, mine, by ? { x: by.x + by.w + M.colGap, y: by.y } : area, area);
  return { x: spot.x - mine.x, y: spot.y - mine.y };
}
// a step of the size w × h in a loop makes its frame grow: says whether the frame, grown to hold it at (x, y), still covers nothing outside
function frameHolds(L, g, loop, size) {
  const f = L.frames.find((q) => q.id === loop.id), but = [loop.id, G.phaseOf(g, loop.id)?.id], others = [...Object.entries(L.boxes).filter(([id]) => G.nodeOf(g, id) && !loop.nodes.includes(id)).map(([, b]) => b), ...L.frames.filter((q) => !but.includes(q.id))];
  return (x, y) => { const x1 = Math.min(f.x, x - M.framePad), y1 = Math.min(f.y, y - M.frameHead), x2 = Math.max(f.x + f.w, x + size.w + M.framePad + 26), y2 = Math.max(f.y + f.h, y + size.h + M.framePad); return !others.some((b) => b.x < x2 && x1 < b.x + b.w && b.y < y2 && y1 < b.y + b.h); };
}
// where copies go together: near the first place, over nothing. boxes: the places of the steps copied, in the size of their copies
const copyBox = (n, at) => ({ x: at?.x ?? 0, y: at?.y ?? 0, ...nodeSize({ ...n, name: w('wf.copyName', { name: n.name }) }) });
function placeOfAll(ctx, m, boxes, start, loop = null) {
  const x = Math.min(...boxes.map((b) => b.x)), y = Math.min(...boxes.map((b) => b.y)), size = { w: Math.max(...boxes.map((b) => b.x + b.w)) - x, h: Math.max(...boxes.map((b) => b.y + b.h)) - y };
  return loop ? nearPlace(takenOf(m.L, m.g, [loop.id, G.phaseOf(m.g, loop.id)?.id]), size, start(x, y), frameHolds(m.L, m.g, loop, size)) : freePlace(takenOf(m.L, m.g), size, start(x, y), seenArea(ctx));
}
// a step put on a line goes where the tidy layout has it; when a step placed by hand stands there, to the nearest free place between the two
function placeOnLine(ctx, m, edge, spec) {
  const g = structuredClone(m.g), e = g.edges.find((q) => q.id === edge), out = G.insertOnEdge(g, edge, spec, ctx.d.tools); if (!e || out.error) return null;
  const id = out.node ?? out.group, L = layout(g, { dir: m.dir, folded: m.fold }), boxOf = (q) => L.boxes[q] ?? L.frames.find((f) => f.id === q), mine = boxOf(id), loop = out.node ? G.loopOf(g, id) : null; if (!mine) return null;
  const taken = takenOf(L, g, [id, loop?.id, G.phaseOf(g, loop?.id ?? id)?.id]).filter((b) => b !== mine), holds = loop ? frameHolds(L, g, loop, mine) : () => true;
  if (!taken.some((b) => b.x < mine.x + mine.w && mine.x < b.x + b.w && b.y < mine.y + mine.h && mine.y < b.y + b.h) && holds(mine.x, mine.y)) return null;
  const a = boxOf(e.from), b = boxOf(e.to); if (!a || !b) return null;
  return nearPlace(taken, mine, { x: (a.x + a.w + b.x - mine.w) / 2, y: (a.y + b.y) / 2 }, holds);
}
function duplicate(ctx, m, ids) {
  const boxes = ids.filter((id) => m.L.boxes[id]).map((id) => copyBox(G.nodeOf(m.g, id), m.L.boxes[id])), x = Math.min(...boxes.map((b) => b.x)), y = Math.min(...boxes.map((b) => b.y));
  const to = boxes.length ? placeOfAll(ctx, m, boxes, () => ({ x: x + 32, y: y + 150 }), ids.length === 1 ? G.loopOf(m.g, ids[0]) : null) : { x, y }; // graph.js puts a copy 32 and 150 from what it is told
  const places = Object.fromEntries(ids.map((id) => [id, m.L.boxes[id]]).filter(([, b]) => b).map(([id, b]) => [id, { ...b, x: b.x + to.x - x - 32, y: b.y + to.y - y - 150 }]));
  const out = dispatch('wfDuplicate', { project: ctx.p.id, ids, places });
  if (out.nodes?.length) { lastPut[ctx.p.id] = out.nodes.at(-1); go(url.wf(ctx.route.company, ctx.p.id, { fold: ctx.route.wf.fold, step: out.nodes[0] })); }
}
function copySel(ctx, m, ids) {
  const c = G.copyOf(m.g, ids);
  for (const n of c.nodes) { const b = m.L.boxes[n.id]; if (b) n.pos = { x: b.x, y: b.y }; }
  clip = c;
  say(w('wf.copied', { n: c.nodes.length }));
}
function pasteHere(ctx, m) {
  if (!clip) { say(w('wf.no.clip')); return; }
  const v = views[ctx.p.id];
  const a = freeArea(lastStage);
  const mid = v ? { x: (a.x + a.w / 2 - v.x) / v.z - 100, y: (a.y + a.h / 2 - v.y) / v.z - 40 } : null, at = mid && clip.nodes.length ? placeOfAll(ctx, m, clip.nodes.map((n) => copyBox(n, n.pos)), () => mid) : null;
  const out = dispatch('wfPaste', { project: ctx.p.id, clip, at });
  if (out.error) { say(out.error); return; }
  multi[ctx.p.id] = new Set(out.nodes.slice(1)); lastPut[ctx.p.id] = out.nodes.at(-1);
  go(url.wf(ctx.route.company, ctx.p.id, { fold: ctx.route.wf.fold, step: out.nodes[0] }));
}
function say(text) { const el = document.getElementById('wf-live'); if (el) el.textContent = text; toast(text); }

export function helpers(ctx, m) {
  return {
    choose: (id) => chooseAndShow(ctx, m, id),
    duplicate: (ids) => duplicate(ctx, m, ids),
    copy: (ids) => copySel(ctx, m, ids),
    paste: () => pasteHere(ctx, m),
    ask: (anchor, scope) => askAgent(ctx, m, anchor, scope),
    placeOf: (spec) => placeOf(ctx, m, spec),
    placeOnLine: (edge, spec) => placeOnLine(ctx, m, edge, spec),
    put: (id) => { lastPut[ctx.p.id] = id; near[ctx.p.id] = null; },
    beside: (id) => { near[ctx.p.id] = id ?? null; },
    toWorld: (cx, cy) => toWorld(ctx.p.id, cx, cy),
    multi: () => multi[ctx.p.id] ?? new Set(),
    callout: (text, x, y) => callout(text, x, y),
    say,
  };
}
function toWorld(pid, clientX, clientY) {
  const r = stageRect();
  const v = views[pid] ?? { x: 0, y: 0, z: 1 };
  return { x: (clientX - r.left - v.x) / v.z, y: (clientY - r.top - v.y) / v.z };
}
// a refusal said where the person let go, and to the screen reader
function callout(text, clientX, clientY) {
  const el = document.getElementById('wf-callout');
  if (!el) return;
  const r = stageRect();
  fill(el, icon('block', 's16'), h('span', null, text));
  el.hidden = false;
  el.style.left = `${Math.max(8, Math.min(r.width - 340, clientX - r.left + 12))}px`;
  el.style.top = `${Math.max(8, Math.min(r.height - 80, clientY - r.top + 14))}px`;
  clearTimeout(callout.t);
  callout.t = setTimeout(() => { el.hidden = true; }, 6000);
}

// ---------- pointer and keys ----------
function wire(ctx, m, stage, world) {
  const { p, route } = ctx;
  const pid = p.id;
  let gesture = null;

  const nodeAt = (x, y) => {
    const els = document.elementsFromPoint(x, y);
    const port = els.find((e) => e.classList?.contains('port'));
    const node = els.find((e) => e.classList?.contains('wfn'));
    const frame = els.find((e) => e.classList?.contains('wff') && e.classList.contains('loop'));
    const hit = els.find((e) => e.dataset?.hit);
    return { port, node, frame, hit, els };
  };

  stage.addEventListener('wheel', (e) => {
    if (e.target.closest('.wf-pal, .wf-insp, .wf-mini, .wf-zoom')) return;
    e.preventDefault();
    const r = stageRect(stage);
    const mouseWheel = e.deltaMode === 1 || (Math.abs(e.deltaY) >= 40 && e.deltaX === 0 && Number.isInteger(e.deltaY));
    if (e.ctrlKey || e.metaKey || mouseWheel) zoomAt(pid, Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0015)), e.clientX - r.left, e.clientY - r.top);
    else { const v = views[pid]; setView(pid, { x: v.x - e.deltaX, y: v.y - e.deltaY }, stage); }
  }, { passive: false });

  stage.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 && e.button !== 1) return;
    // a press anywhere outside the palette a plus opened closes it (another plus opens its own)
    if (ui().cv?.insert && !e.target.closest('.wf-pal.at-plus, .wf-plus')) setUi({ cv: { ...ui().cv, insert: null } });
    if (e.target.closest('.wf-pal, .wf-insp, .wf-zoom, .wf-head, .wf-bar, .wf-callout, button, input, select, textarea, a')) {
      if (e.target.closest('.wf-mini')) return;
      if (!e.target.closest('.wfn-tools, .wff-fold')) return;
      return;
    }
    if (e.target.closest('.wf-mini')) { miniDrag(e); return; }
    const v = views[pid];
    if (!v) return;
    e.preventDefault(); // a drag on the canvas never selects the page's text
    const start = { x: e.clientX, y: e.clientY };
    const portEl = e.target.closest('.port');
    const endEl = e.target.closest('.wf-end');
    const nodeEl = e.target.closest('.wfn');
    const headEl = e.target.closest('[data-frame-head]');
    const hitEl = e.target.closest('[data-hit]');
    if ((spaceDown || e.button === 1) && !portEl) gesture = { kind: 'pan', start, v0: { ...v } };
    else if (endEl && m.editable) gesture = { kind: 'line', edge: endEl.dataset.end, from: m.g.edges.find((x) => x.id === endEl.dataset.end)?.from, start };
    else if (portEl && m.editable && !m.shown) gesture = { kind: 'line', from: portEl.dataset.port === 'out' ? portEl.dataset.node : null, to: portEl.dataset.port === 'in' ? portEl.dataset.node : null, path: portEl.dataset.path ?? null, start };
    else if (nodeEl) gesture = { kind: 'node', id: nodeEl.dataset.node, start, moved: false, shift: e.shiftKey };
    else if (headEl && !e.shiftKey) gesture = { kind: 'frame', id: headEl.dataset.frameHead, start, moved: false };
    else if (hitEl) gesture = { kind: 'linepick', edge: hitEl.dataset.hit, start };
    else if (e.shiftKey) gesture = { kind: 'box', start };
    else gesture = { kind: 'pan', start, v0: { ...v }, click: true };
    // the press does not move focus by itself (no text selection): the keys go to the step pressed, or to the canvas
    (nodeEl ?? headEl ?? stage).focus({ preventScroll: true });
    gesture.pointer = e.pointerId;
    try { stage.setPointerCapture?.(e.pointerId); } catch { /* a pointer the browser does not know: no capture */ }
    if (gesture.kind === 'line') startLine(gesture);
  });
  stage.addEventListener('pointermove', (e) => {
    if (!gesture || e.pointerId !== gesture.pointer) return;
    const dx = e.clientX - gesture.start.x, dy = e.clientY - gesture.start.y;
    const far = Math.hypot(dx, dy) > 4;
    if (gesture.kind === 'pan') { if (far) gesture.click = false; setView(pid, { x: gesture.v0.x + dx, y: gesture.v0.y + dy }, stage); return; }
    if (gesture.kind === 'line') { moveLine(gesture, e); return; }
    if ((gesture.kind === 'node' || gesture.kind === 'frame') && m.editable && !m.shown) { if (far || gesture.moved) dragMove(gesture, dx, dy, e); return; }
    if (gesture.kind === 'box') { drawBox(gesture, e); }
  });
  const end = (e) => {
    if (!gesture || e.pointerId !== gesture.pointer) return;
    const g0 = gesture;
    gesture = null;
    if (g0.kind === 'pan') { if (g0.click) clickEmpty(); return; }
    if (g0.kind === 'line') { endLine(g0, e); return; }
    if (g0.kind === 'node' || g0.kind === 'frame') { if (g0.moved) endMove(g0, e); else clickThing(g0); return; }
    if (g0.kind === 'linepick') { go(url.wf(route.company, pid, { fold: route.wf.fold, edge: g0.edge })); return; }
    if (g0.kind === 'box') endBox(g0);
  };
  stage.addEventListener('pointerup', end);
  stage.addEventListener('pointercancel', (e) => { if (gesture?.kind === 'line') cleanLine(gesture); if (gesture?.kind === 'box') gesture.box?.remove(); gesture = null; applyView(pid, stage); });

  function clickEmpty() {
    multi[pid]?.clear();
    if (route.wf?.step || route.wf?.frame || route.wf?.edge) go(url.wf(route.company, pid, { fold: route.wf.fold }));
  }
  function clickThing(g0) {
    const id = g0.id;
    if (g0.shift) {
      const s = multi[pid];
      const primary = route.wf?.step ?? route.wf?.frame;
      if (id === primary) { const rest = [...s]; s.clear(); go(url.wf(route.company, pid, { fold: route.wf.fold, ...(rest[0] ? stepOrFrame(rest[0]) : {}) })); rest.slice(1).forEach((x) => s.add(x)); return; }
      if (s.has(id)) s.delete(id); else if (primary) s.add(id);
      if (!primary) go(url.wf(route.company, pid, { fold: route.wf.fold, ...stepOrFrame(id) })); else window.dispatchEvent(new Event('studio:redraw'));
      return;
    }
    multi[pid]?.clear();
    go(url.wf(route.company, pid, { fold: route.wf.fold, ...stepOrFrame(id) }));
  }
  const stepOrFrame = (id) => (G.groupOf(m.g, id) ? { frame: id } : { step: id });

  // --- moving steps (several at once; a frame drags all of its steps) ---
  function dragMove(g0, dx, dy) {
    const v = views[pid];
    if (!g0.moved) {
      g0.moved = true;
      const chosen = new Set([...(multi[pid] ?? []), route.wf?.step, route.wf?.frame].filter(Boolean));
      let ids;
      if (g0.kind === 'frame') {
        const gr = G.groupOf(m.g, g0.id);
        ids = gr.nodes.flatMap((x) => (G.isLoopId(m.g, x) ? G.groupOf(m.g, x).nodes : [x])).filter((x) => m.L.boxes[x]);
        g0.frames = [g0.id, ...gr.nodes.filter((x) => G.isLoopId(m.g, x))];
        if (!ids.length && G.isLoopId(m.g, g0.id)) g0.loopOnly = true;
      } else ids = chosen.has(g0.id) ? [...chosen].filter((x) => m.L.boxes[x] && !G.groupOf(m.g, x)) : [g0.id];
      g0.ids = ids;
      g0.from = Object.fromEntries(ids.map((x) => [x, { ...m.L.boxes[x] }]));
      g0.els = Object.fromEntries(ids.map((x) => [x, document.getElementById(`wfn-${x}`)]));
      stage.classList.add('dragging');
    }
    const wx = dx / v.z, wy = dy / v.z;
    g0.delta = { x: wx, y: wy };
    for (const x of g0.ids) { const el = g0.els[x]; if (el) el.style.transform = `translate(${wx}px, ${wy}px)`; }
    // lines touching the moved steps follow, frames around them grow and shrink
    redrawLinesLive(g0);
    for (const fid of g0.frames ?? []) { const el = stage.querySelector(`[data-frame="${CSS.escape(fid)}"]`); if (el) el.style.transform = `translate(${wx}px, ${wy}px)`; }
    if (g0.kind === 'node') followFrames(g0);
  }
  function boxNow(g0, id) { const b = m.L.boxes[id]; if (!b) return null; return g0.ids?.includes(id) ? { ...b, x: b.x + g0.delta.x, y: b.y + g0.delta.y } : b; }
  function redrawLinesLive(g0) {
    const moved = new Set(g0.ids);
    for (const l of m.L.lines) {
      if (!moved.has(l.from) && !moved.has(l.to)) continue;
      const path = world.querySelector(`[data-line="${CSS.escape(l.id)}"]`);
      const a = l.pts[0], b = l.pts.at(-1);
      const da = moved.has(l.from) || (G.isLoopId(m.g, l.from) && g0.frames?.includes(l.from)) ? g0.delta : { x: 0, y: 0 };
      const db = moved.has(l.to) || (G.isLoopId(m.g, l.to) && g0.frames?.includes(l.to)) ? g0.delta : { x: 0, y: 0 };
      const dpath = dragCurve({ x: a.x + da.x, y: a.y + da.y }, { x: b.x + db.x, y: b.y + db.y }, m.dir);
      path?.setAttribute('d', dpath);
      world.querySelector(`[data-hit="${CSS.escape(l.edge ?? '')}"]`)?.setAttribute('d', dpath);
      const pl = world.querySelector(`#wfp-${CSS.escape(l.edge ?? '')}`);
      if (pl) pl.hidden = true;
    }
  }
  function followFrames(g0) {
    for (const f of m.L.frames) {
      if (f.folded) continue;
      const ms = f.kind === 'loop' ? f.members.filter((x) => m.L.boxes[x]) : f.members.flatMap((x) => (G.isLoopId(m.g, x) ? [x] : [x])).filter((x) => m.L.boxes[x]);
      if (!ms.some((x) => g0.ids.includes(x))) continue;
      // a step dragged out past the frame as it stood leaves the loop when it is let go: the frame stops following it
      const out = f.kind === 'loop' ? ms.filter((x) => g0.ids.includes(x) && !insideRect(f, centerOf(boxNow(g0, x)), LEAVE)) : [];
      const bs = ms.filter((x) => !out.includes(x)).map((x) => boxNow(g0, x)).filter(Boolean);
      const el = stage.querySelector(`[data-frame="${CSS.escape(f.id)}"]`);
      el?.classList.toggle('leaving', out.length > 0);
      if (!bs.length) continue;
      if (!el || !bs.length) continue;
      const head = f.kind === 'loop' ? M.frameHead : M.phaseTop;
      const pad = f.kind === 'loop' ? M.framePad : M.phasePad;
      const x = Math.min(...bs.map((b) => b.x)) - pad, y = Math.min(...bs.map((b) => b.y)) - head;
      const x2 = Math.max(...bs.map((b) => b.x + b.w)) + pad + (f.kind === 'loop' ? 26 : 0), y2 = Math.max(...bs.map((b) => b.y + b.h)) + pad;
      Object.assign(el.style, { left: `${x}px`, top: `${y}px`, width: `${Math.max(f.kind === 'loop' ? M.frameMinW : 0, x2 - x)}px`, height: `${y2 - y}px` });
    }
  }
  function endMove(g0, e) {
    stage.classList.remove('dragging');
    const moves = g0.ids.map((x) => ({ id: x, x: g0.from[x].x + g0.delta.x, y: g0.from[x].y + g0.delta.y }));
    const loops = [];
    if (g0.kind === 'frame' && G.isLoopId(m.g, g0.id) && g0.loopOnly) {
      const f = m.L.frames.find((x) => x.id === g0.id);
      moves.push({ id: g0.id, x: f.x + g0.delta.x, y: f.y + g0.delta.y });
    }
    if (g0.kind === 'node') {
      // dropped into a loop's frame, or out of the one it was in
      for (const id of g0.ids) {
        const b = boxNow(g0, id);
        const cx = b.x + b.w / 2, cy = b.y + Math.min(b.h / 2, 40);
        const was = G.loopOf(m.g, id)?.id ?? null;
        // into a frame it is dropped in; out of its own only when let go past the frame as it stood before the drag
        const inside = m.L.frames.find((f) => f.kind === 'loop' && !f.folded && insideRect(f, { x: cx, y: cy }, f.id === was ? LEAVE : 0));
        const now = inside?.id ?? null;
        if (now !== was) loops.push({ id, loop: now });
      }
    }
    const out = dispatch('wfMove', { project: pid, moves, loops });
    if (out.error) { callout(out.error, e.clientX, e.clientY); window.dispatchEvent(new Event('studio:redraw')); }
  }
  const LEAVE = 80; // how far past its frame a step must be let go to leave its loop (a small move never takes it out)
  const insideRect = (f, pt, m0 = 0) => pt.x > f.x - m0 && pt.x < f.x + f.w + m0 && pt.y > f.y - m0 && pt.y < f.y + f.h + m0;
  const centerOf = (b) => ({ x: b.x + b.w / 2, y: b.y + Math.min(b.h / 2, 40) });

  // --- drawing a line from a port, or moving the end of a chosen line ---
  function startLine(g0) {
    const svg = world.querySelector('.wf-lines');
    g0.temp = h('svg:path', { class: 'wl temp' });
    svg.append(g0.temp);
    const anchorId = g0.from ?? g0.to;
    const portEl = stage.querySelector(g0.path ? `.port.out.path[data-node="${CSS.escape(anchorId)}"][data-path="${CSS.escape(g0.path)}"]` : `.port.${g0.from ? 'out' : 'in'}[data-node="${CSS.escape(anchorId)}"]`);
    if (g0.edge) {
      const l = m.L.lines.find((x) => x.edge === g0.edge);
      g0.anchor = l?.pts[0];
    } else if (portEl) {
      const r = portEl.getBoundingClientRect();
      g0.anchor = toWorld(pid, r.left + r.width / 2, r.top + r.height / 2);
    }
    stage.classList.add('drawing');
  }
  function moveLine(g0, e) {
    const pt = toWorld(pid, e.clientX, e.clientY);
    if (!g0.anchor) return;
    g0.temp.setAttribute('d', g0.from || g0.edge ? dragCurve(g0.anchor, pt, m.dir) : dragCurve(pt, g0.anchor, m.dir));
    const t = nodeAt(e.clientX, e.clientY);
    stage.querySelectorAll('.drop-ok, .drop-no').forEach((x) => x.classList.remove('drop-ok', 'drop-no'));
    const target = t.node ?? t.frame;
    if (target) target.classList.add(g0.from || g0.edge ? 'drop-ok' : 'drop-ok');
  }
  function cleanLine(g0) { g0.temp?.remove(); stage.classList.remove('drawing'); stage.querySelectorAll('.drop-ok, .drop-no').forEach((x) => x.classList.remove('drop-ok', 'drop-no')); }
  function endLine(g0, e) {
    cleanLine(g0);
    const t = nodeAt(e.clientX, e.clientY);
    const targetId = t.node?.dataset.node ?? t.frame?.dataset.frame ?? null;
    if (Math.hypot(e.clientX - g0.start.x, e.clientY - g0.start.y) < 6) {
      // a press on a port without a drag: choose the step
      if (!g0.edge && (g0.from || g0.to)) { const id = g0.from ?? g0.to; go(url.wf(route.company, pid, { fold: route.wf.fold, ...stepOrFrame(id) })); }
      return;
    }
    if (!targetId) { if (g0.edge) callout(w('wf.no.dropNowhere'), e.clientX, e.clientY); return; }
    // an output dropped on an output, or an input on an input
    if (t.port && !g0.edge) {
      const kind = t.port.dataset.port;
      if (g0.from && kind === 'out' && t.port.dataset.node !== g0.from) { callout(w('wf.no.outToOut'), e.clientX, e.clientY); return; }
      if (g0.to && kind === 'in' && t.port.dataset.node !== g0.to) { callout(w('wf.no.inToIn'), e.clientX, e.clientY); return; }
    }
    let out;
    if (g0.edge) out = dispatch('wfReconnect', { project: pid, edge: g0.edge, to: targetId });
    else if (g0.from) out = dispatch('wfConnect', { project: pid, from: g0.from, to: targetId, label: g0.path ?? undefined });
    else out = dispatch('wfConnect', { project: pid, from: targetId, to: g0.to });
    if (out.error) callout(out.error, e.clientX, e.clientY);
    else say(out.label.charAt(0).toUpperCase() + out.label.slice(1));
  }

  // --- choosing by a box (Shift + drag on the ground) ---
  function drawBox(g0, e) {
    const r = stageRect(stage);
    if (!g0.box) { g0.box = h('div', { class: 'wf-box' }); stage.append(g0.box); }
    const x = Math.min(g0.start.x, e.clientX) - r.left, y = Math.min(g0.start.y, e.clientY) - r.top;
    Object.assign(g0.box.style, { left: `${x}px`, top: `${y}px`, width: `${Math.abs(e.clientX - g0.start.x)}px`, height: `${Math.abs(e.clientY - g0.start.y)}px` });
    g0.end = { x: e.clientX, y: e.clientY };
  }
  function endBox(g0) {
    g0.box?.remove();
    if (!g0.end) return;
    const a = toWorld(pid, Math.min(g0.start.x, g0.end.x), Math.min(g0.start.y, g0.end.y));
    const b = toWorld(pid, Math.max(g0.start.x, g0.end.x), Math.max(g0.start.y, g0.end.y));
    const ids = Object.entries(m.L.boxes).filter(([id, x]) => !G.groupOf(m.g, id) && x.x < b.x && x.x + x.w > a.x && x.y < b.y && x.y + x.h > a.y).map(([id]) => id);
    if (!ids.length) return;
    multi[pid] = new Set(ids.slice(1));
    say(w('wf.chosenN', { n: ids.length }));
    go(url.wf(route.company, pid, { fold: route.wf.fold, step: ids[0] }));
  }

  function miniDrag(e) {
    const mini = stage._mini;
    const el = stage.querySelector('.wf-mini');
    if (!mini) return;
    const moveTo = (ev) => {
      const r = el.getBoundingClientRect();
      const wx = (ev.clientX - r.left) / mini.k + mini.b.x, wy = (ev.clientY - r.top) / mini.k + mini.b.y;
      const v = views[pid];
      const sr = stageRect(stage);
      setView(pid, { x: sr.width / 2 - wx * v.z, y: sr.height / 2 - wy * v.z }, stage);
    };
    moveTo(e);
    const mv = (ev) => moveTo(ev);
    const up = () => { window.removeEventListener('pointermove', mv); window.removeEventListener('pointerup', up); };
    window.addEventListener('pointermove', mv);
    window.addEventListener('pointerup', up);
  }

  // palette drags land here (palette.js starts them)
  stage.addEventListener('studio:palette-drop', (e) => {
    const { spec, clientX, clientY } = e.detail;
    const t = nodeAt(clientX, clientY);
    const edge = t.hit?.dataset.hit ?? t.els.find((x) => x.dataset?.edge)?.dataset.edge;
    let out;
    if (edge) out = dispatch('wfInsert', { project: pid, edge, spec, at: placeOnLine(ctx, m, edge, spec) });
    else {
      const at = toWorld(pid, clientX, clientY);
      const loop = t.frame?.dataset.frame ?? null;
      out = dispatch('wfAdd', { project: pid, spec, at: { x: at.x - 90, y: at.y - 30 }, loop });
    }
    if (out.error) callout(out.error, clientX, clientY);
    else if (out.node || out.group) { setUi({ cv: { ...ui().cv, insert: null } }, { silent: true }); go(url.wf(route.company, pid, { fold: route.wf.fold, ...(out.group ? { frame: out.group, edit: true } : { step: out.node }) })); }
  });

  // keys on the canvas: arrows walk along the lines, Enter opens, Delete, copy, paste, duplicate, choose all, Alt+arrows move
  stage.addEventListener('keydown', (e) => {
    if (e.target.closest('input, textarea, select, .wf-insp, .wf-pal')) return;
    const id = e.target.closest('.wfn')?.dataset.node ?? e.target.closest('[data-frame-head]')?.dataset.frameHead ?? null;
    const mod = e.metaKey || e.ctrlKey;
    const chosen = [...new Set([...(multi[pid] ?? []), route.wf?.step, route.wf?.frame].filter(Boolean))];
    if (e.key === 'Enter' && id) { e.preventDefault(); go(url.wf(route.company, pid, { fold: route.wf.fold, ...stepOrFrame(id) })); return; }
    if ((e.key === 'Delete' || e.key === 'Backspace') && m.editable) {
      if (route.wf?.edge) { e.preventDefault(); dispatch('wfDisconnect', { project: pid, edge: route.wf.edge }); go(url.wf(route.company, pid, { fold: route.wf.fold })); return; }
      const ids = chosen.length ? chosen : id ? [id] : [];
      if (ids.length) { e.preventDefault(); deleteFlow(ctx, m, ids); }
      return;
    }
    if (mod && e.key.toLowerCase() === 'c') { const ids = chosen.length ? chosen : id ? [id] : []; if (ids.length) { e.preventDefault(); copySel(ctx, m, ids.filter((x) => G.nodeOf(m.g, x))); } return; }
    if (mod && e.key.toLowerCase() === 'v' && m.editable) { e.preventDefault(); pasteHere(ctx, m); return; }
    if (mod && e.key.toLowerCase() === 'd' && m.editable) { const ids = chosen.length ? chosen : id ? [id] : []; if (ids.length) { e.preventDefault(); duplicate(ctx, m, ids.filter((x) => G.nodeOf(m.g, x))); } return; }
    if (mod && e.key.toLowerCase() === 'a') { e.preventDefault(); const ids = m.g.nodes.map((n) => n.id).filter((x) => m.L.boxes[x]); multi[pid] = new Set(ids.slice(1)); say(w('wf.chosenN', { n: ids.length })); go(url.wf(route.company, pid, { fold: route.wf.fold, step: ids[0] })); return; }
    if (e.key === 'Escape') { if (route.wf?.res && route.wf.step) { e.preventDefault(); e.stopPropagation(); go(url.wf(route.company, pid, { fold: route.wf.fold, step: route.wf.step })); return; } if (route.wf?.step || route.wf?.frame || route.wf?.edge) { e.preventDefault(); e.stopPropagation(); multi[pid]?.clear(); go(url.wf(route.company, pid, { fold: route.wf.fold })); } return; }
    if (!id || !['ArrowRight', 'ArrowLeft', 'ArrowUp', 'ArrowDown'].includes(e.key)) return;
    e.preventDefault();
    if (e.altKey && m.editable && G.nodeOf(m.g, id)) {
      const b = m.L.boxes[id];
      const step = e.shiftKey ? 80 : 20;
      const d0 = { ArrowRight: [step, 0], ArrowLeft: [-step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key];
      dispatch('wfMove', { project: pid, moves: [{ id, x: b.x + d0[0], y: b.y + d0[1] }] });
      return;
    }
    const target = walk(m, id, e.key);
    if (target) { const el = document.getElementById(`wfn-${target}`) ?? document.getElementById(`wff-${target}`); el?.focus(); }
  });
  document.addEventListener('keydown', spaceKey);
  document.addEventListener('keyup', spaceKey);
}
function spaceKey(e) {
  if (e.key !== ' ' || e.target.closest?.('input, textarea, select, button, [role="button"]')) return;
  spaceDown = e.type === 'keydown';
  lastStage?.classList.toggle('panning', spaceDown);
  if (spaceDown) e.preventDefault();
}
// along the lines: right goes on, left goes back, up and down move between the steps beside it
function walk(m, id, key) {
  const g = m.g;
  const flowOut = G.nextOf(g, id), flowIn = G.prevOf(g, id);
  const lp = G.loopOf(g, id);
  if (key === (m.dir === 'tb' ? 'ArrowDown' : 'ArrowRight')) return flowOut[0] ?? (lp ? G.nextOf(g, lp.id)[0] : null) ?? (G.isLoopId(g, id) ? G.groupOf(g, id).nodes[0] : null);
  if (key === (m.dir === 'tb' ? 'ArrowUp' : 'ArrowLeft')) return flowIn[0] ?? (lp ? lp.id : null);
  // siblings: the other steps that come from the same step, then the steps of the same column
  const parent = flowIn[0];
  const sibs = parent ? G.nextOf(g, parent) : [];
  const col = Object.entries(m.L.boxes).filter(([x, b]) => !G.groupOf(g, x) && Math.abs(b.x - m.L.boxes[id]?.x) < 4).sort((a, b) => a[1].y - b[1].y).map(([x]) => x);
  const list = sibs.length > 1 ? sibs : col;
  const i = list.indexOf(id);
  const fwd = key === (m.dir === 'tb' ? 'ArrowRight' : 'ArrowDown');
  return list[(i + (fwd ? 1 : -1) + list.length) % list.length] ?? null;
}
export { startPaletteDrag };
