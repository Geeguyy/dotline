// What floats over the canvas besides the palette and the inspector: the list of problems (the Overview's words), the draft's
// changes since the last saved version and the agent's proposal, shown
// on the canvas as ghost steps and lines before Apply.
import { coverageEl } from './coverage.js';
import { h } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { btn, soonBtn } from '../ui/parts.js';
import { pickList, popover, toast } from '../ui/overlays.js';
import { dispatch, ui, setUi, data } from '../store.js';
import { url, go } from '../router.js';
import '../words.engineering.js';
import { w } from '../words.js';
import { dayTime } from '../ui/format.js';
import * as G from './graph.js';
import { applyButton } from '../context/proposal.js';
import { youOf } from '../live/parts.js';
import { draftBase, versionsOf } from '../live/versions.js';
import { signatureOf, checkWorkflow } from './validate.js';
import { fillIt, rowsEl, runEl } from './fill.js';
import { mcpOn } from '../live/mcpMark.js';
import { issueEl } from './fixBtn.js';
import { standWords } from './stand.js';
import { person } from '../model.js';

// ---------- problems ----------
export function problemsPop(ctx, m, anchor, choose) {
  if (m.list) {
    const x = m.stand, item = (i) => ({ id: i.id, i, text: i.why, icon: i.row && m.list.hot.has(i.row.id) ? 'block' : 'todo', sub: i.name }), part = (t, rows) => (rows.length ? [{ head: w(t) }, ...rows.map(item)] : []);
    const items = [...part('st.designNo', x.design), ...part('st.cannotT', x.cannot), ...part('st.laterT', x.later), ...part('ar.h', x.run.filter((i) => i.way !== 'connect' || mcpOn() === false))]; if (!items.length) { toast(w('st.canT')); return; }
    // words that wait and an open field lead to where they are settled; what a step cannot do here leads to the step, where the agent is asked
    const el = pickList({ label: standWords(x, !m.g.nodes.length), wrap: true, items, onPick: ({ i }) => (i.way === 'connect' ? go(url.connect(ctx.route.company)) : i.way && i.step ? choose(i.step) : i.fix === 'agent' && i.step && !i.row?.open?.field ? choose(i.step) : i.row ? fillIt(ctx.route.company, ctx.p, i.row) : choose(i.step)) });
    popover(anchor, el); el.focusFirst(); return;
  }
  // one line per cause, as the report says it: a missing file goes to its file step, whoever waits for it
  const probs = m.check.ready.filter((c) => !c.ok).flatMap((c) => c.items).map((i) => ({ ...i, node: (i.slot && m.g.nodes.find((n) => n.file === i.slot)?.id) || i.node }));
  if (!probs.length) { toast(w('wf.probsNone')); return; }
  const el = pickList({ label: w('wf.probsTitle'), items: probs.map((i, k) => ({ id: `${i.node}~${k}`, node: i.node, text: i.text, icon: 'block', sub: G.nameOf(m.g, i.node) })), onPick: (it) => choose(it.node) });
  popover(anchor, el);
  el.focusFirst();
}

// ---------- the draft: what differs from the last saved version ----------
export function changesPanel(ctx, m) {
  const { d, p, route } = ctx;
  const base = draftBase(d, p, m.g);
  const df = G.diff(base?.graph, m.g);
  const since = base?.kind === 'version' ? w(base.label?.startsWith('V') ? 'vr.sinceV' : 'wf.ch.sinceVersion', { v: base.label }) : base?.kind === 'agent' ? w('wf.ch.sinceAgent') : w('wf.ch.sinceBlank');
  const show = ui().cv?.marks !== false;
  const list = (title, items, ic, cls) => (items.length ? h('section', { class: `ins-sec ch ${cls}` }, h('h3', null, title, h('span', { class: 'count' }, String(items.length))),
    h('ul', null, items.map((x) => h('li', null, h('span', { class: `op ${cls}` }, icon(ic, 's16')),
      x.id && G.nodeOf(m.g, x.id) || x.id && G.groupOf(m.g, x.id) ? h('button', { type: 'button', class: 'link-btn', onClick: () => go(url.wf(route.company, p.id, { fold: route.wf.fold, ...(G.groupOf(m.g, x.id) ? { frame: x.id } : { step: x.id }) })) }, x.name) : h('span', null, x.name ?? `${x.fromName} → ${x.toName}`),
      x.what ? h('span', { class: 'muted' }, ` · ${x.what.map((k) => w(`wf.field.${k}`)).join(', ')}`) : null,
      x.was && x.was !== x.name ? h('span', { class: 'muted' }, ` · ${w('wf.ch.was', { name: x.was })}`) : null)))) : null);
  const lineName = (e) => `${G.nameOf(m.g, e.from)} → ${G.nameOf(m.g, e.to)}${e.label ? ` (${e.label})` : ''}`;
  return h('div', { class: 'ins', 'data-ins': 'changes' },
    h('div', { class: 'ins-h' }, h('div', { class: 'grow' }, h('div', { class: 'kind' }, icon('diff', 's16'), h('span', null, w('wf.ch.kind'))), h('h2', { id: 'ins-title', tabindex: '-1' }, base.same ? w('vr.same', { v: base.same }) : base.says && df.count ? base.says(df.count) : df.count === 1 ? w('wf.changeOne') : df.count ? w('wf.changes', { n: df.count }) : df.lines ? w(df.lines === 1 ? 'wf.ch.onlyLineOne' : 'wf.ch.onlyLines', { n: df.lines }) : w('wf.ch.none'))),
      h('a', { class: 'icon-btn', id: 'ins-close', href: url.wf(route.company, p.id, { ...route.wf }), 'aria-label': w('wf.ins.close') }, icon('close'))),
    m.g.saving?.state === 'bad' ? h('div', { class: 'err', role: 'alert', id: 'ch-bad' }, icon('warn'), `${w('wf.notSaved')}: ${m.g.saving.why}`) : null,
    h('p', { class: 'small ink2' }, since, ' ', m.g.savedAt ? w('wf.ch.kept', { when: dayTime(m.g.savedAt) }) : w('wf.ch.keptAlways')),
    df.count || df.lines ? h('label', { class: 'check small' }, h('input', { type: 'checkbox', id: 'ch-marks', checked: show, onChange: (e) => setUi({ cv: { ...ui().cv, marks: e.target.checked } }) }), w('wf.ch.marks')) : null,
    list(w('wf.ch.added'), df.added, 'plus', 'add'),
    list(w('wf.ch.changed'), df.changed, 'draft', 'change'),
    list(w('wf.ch.removed'), df.removed, 'trash', 'remove'),
    df.linesAdded.length || df.linesRemoved.length ? h('section', { class: 'ins-sec ch' }, h('h3', null, w('wf.ch.lines')),
      h('ul', null, df.linesAdded.map((e) => h('li', null, h('span', { class: 'op add' }, icon('plus', 's16')), lineName(e))), df.linesRemoved.map((e) => h('li', null, h('span', { class: 'op remove' }, icon('close', 's16')), `${e.fromName} → ${e.toName}${e.label ? ` (${e.label})` : ''}`)))) : null,
    p.live && versionsOf(p) ? null : h('div', { class: 'ins-later' }, h('p', { class: 'small muted' }, w('wf.ch.saveLater')),
      soonBtn(w('wf.ch.save'), { icon: 'release', kind: 'sm', id: 'ch-save' })));
}

// ---------- the agent's proposal ----------
export function openProposal(d, p) {
  let found = null;
  for (const t of Object.values(d.threads ?? {})) {
    if (t.project !== p.id || t.deleted) continue;
    for (const it of t.items) if (it.type === 'proposal' && it.state === 'open' && !it.target) if (!found || it.at > found.item.at || !found.item.at) found = { thread: t.id, item: it };
  }
  return found;
}
export function proposalBar(ctx, m) {
  const { d, p, route } = ctx;
  const { thread, item } = m.pr;
  const count = (op) => item.changes.filter((c) => c.op === op).length;
  const { gate, el } = applyButton(ctx, thread, item, { id: 'pr-apply', via: 'canvas' }), via = item.live?.via, counts = ['add', 'change', 'remove'].filter((op) => count(op)).map((op) => w(`wf.pr.${op}`, { n: count(op) }));
  return h('div', { class: 'wf-bar proposal', role: 'region', 'aria-label': via ? w('wf.pr.viaRegion', { via }) : w('wf.pr.region'), id: 'wf-prbar' },
    h('span', { class: 'st wait' }, icon('diff', 's16')),
    h('span', { class: 't', title: item.title }, h('b', null, via ? w('wf.pr.via', { via }) : w('wf.pr.says')), ' ', item.title),
    counts.length ? h('span', { class: 'muted small wf-pr-n' }, counts.join(' · ')) : null,
    item.live && youOf(item.live).length ? h('b', { class: 'small wf-pr-n', id: 'pr-you' }, w('wf.pr.you')) : h('span', { class: 'muted small wf-pr-why' }, w('wf.pr.dashed')),
    gate.ok ? null : h('span', { class: 'clash small', id: 'wf-clash' }, icon('warn', 's16'), gate.why),
    h('div', { class: 'wf-pr-do' }, m.editable ? el : null,
    m.editable ? btn(w('pg.pr.decline'), { kind: 'sm', id: 'pr-decline', onClick: () => dispatch('pgDeclineChange', { thread, item: item.id }) }) : null,
    btn(w('wf.pr.thread'), { kind: 'sm ghost', id: 'pr-thread', onClick: (e) => ctx.open({ kind: 'agent', id: thread }, e.currentTarget) })));
}

// ---------- the report of Validate workflow: two verdicts that never merge ----------
export function validatePanel(ctx, m, H) {
  const { d, p, route } = ctx;
  const rec = d.validations?.[p.id];
  const close = h('a', { class: 'icon-btn', id: 'ins-close', href: url.wf(route.company, p.id, { ...route.wf }), 'aria-label': w('wf.ins.close') }, icon('close'));
  const headEl = h('div', { class: 'ins-h' }, h('div', { class: 'grow' }, h('div', { class: 'kind' }, icon('check', 's16'), h('span', null, w('wf.vd.kind'))), h('h2', { id: 'ins-title', tabindex: '-1' }, w('wf.vd.title'))), close);
  if (!rec) return h('div', { class: 'ins', 'data-ins': 'validate' }, headEl, h('p', { class: 'small ink2' }, w('wf.vd.none')));
  if (m.list) return h('div', { class: 'ins', 'data-ins': 'validate' }, headEl, liveReport(ctx, m, rec));
  const r = rec.result;
  const stale = rec.sig !== signatureOf(d, p);
  const again = () => { dispatch('wfValidate', { project: p.id, result: checkWorkflowFresh(p.id) }); };
  const verdict = (ok, okWord, badOne, bad, n) => h('span', { class: `st ${ok ? 'ok' : 'block'}` }, icon(ok ? 'ok' : 'block', 's16'), ok ? okWord : n === 1 ? badOne : w(bad, { n }));
  const part = (key, checks, ok, n, okWord, badOne, bad) => {
    const failed = checks.filter((c) => !c.ok), notes = checks.filter((c) => c.ok && c.items.length);
    const passed = checks.filter((c) => c.ok && !c.items.length);
    return h('section', { class: `ins-sec vd ${key}`, 'data-verdict': key },
      h('h3', null, w(key === 'ready' && r.mode === 'workflow' ? 'wf.vd.mcp' : `wf.vd.${key}`), verdict(ok, okWord, w(badOne), bad, n)),
      failed.length ? h('ul', { class: 'ins-lacks' }, failed.flatMap((c) => c.items.map((i, k) => h('li', { 'data-check': c.id }, h('span', { class: 'st block' }, icon('block', 's16')),
        h('div', null, h('p', null, i.text),
          i.node ? btn(w('wf.vd.go'), { kind: 'sm', id: `vd-go-${key}-${c.id}-${k}`, onClick: () => H.choose((i.slot && m.g.nodes.find((n) => n.file === i.slot)?.id) || i.node) }) : null))))) : null,
      // said, but stops nothing
      notes.length ? h('ul', { class: 'ins-lacks' }, notes.flatMap((c) => c.items.map((i) => h('li', { 'data-note': c.id }, h('span', { class: 'st wait' }, icon(i.state === 'unavailable' ? 'warn' : 'wait', 's16')), h('p', null, i.text))))) : null,
      h('details', { class: 'vd-passed' }, h('summary', null, w('wf.vd.passed', { n: passed.length, of: checks.length })),
        h('ul', null, passed.map((c) => h('li', null, h('span', { class: 'st ok' }, icon('ok', 's16')), c.title)))));
  };
  const lacking = r.ready.flatMap((c) => c.items.filter((i) => !i.soft).map((i) => (i.kind === 'file' ? G.nameOf(m.g, m.g.nodes.find((n) => n.file === i.slot)?.id ?? i.node) : i.kind === 'tool' ? d.tools[i.tool]?.name : G.nameOf(m.g, i.node))));
  return h('div', { class: 'ins', 'data-ins': 'validate' }, headEl,
    h('p', { class: 'small muted' }, w('wf.vd.when', { when: dayTime(rec.at), who: person(d, rec.by).name })),
    stale ? h('div', { class: 'vd-stale small', id: 'vd-stale', role: 'status' }, icon('clock', 's16'), h('span', null, w('wf.vd.stale')), btn(w('wf.vd.again'), { kind: 'sm', id: 'vd-again', onClick: again })) : null,
    part('design', r.design, r.designOk, r.designLeft, w('wf.vd.designOk'), 'wf.vd.designBadOne', 'wf.vd.designBad'),
    coverageEl(ctx, { id: 'vd-cov' }),
    part('ready', r.ready, r.readyOk, r.readyLeft, w('wf.vd.readyOk'), 'wf.vd.readyBadOne', 'wf.vd.readyBad'),
    h('div', { class: 'ins-later' },
      h('p', { class: 'small ink2', id: 'vd-testing-why' }, !r.designOk ? w(r.designLeft === 1 ? 'wf.vd.testingBadOne' : 'wf.vd.testingBad', { n: r.designLeft }) : r.readyOk ? w(r.mode === 'workflow' ? 'wf.vd.testingMcp' : 'wf.vd.testingOk') : w('wf.vd.testingLacks', { what: lacking.join(', ') })),
      r.designOk ? h('a', { class: 'btn', id: 'vd-testing', href: r.mode === 'app' ? url.page(route.company, p.id, 'testing') : url.xt(route.company, p.id) }, icon('flask', 's16'), w(r.mode === 'workflow' ? 'xt.start' : 'wf.vd.testing'))
        : h('button', { type: 'button', class: 'btn', id: 'vd-testing', disabled: true, 'aria-describedby': 'vd-testing-why' }, icon('flask', 's16'), w('wf.vd.testing'))));
}
// the report in the live app, in two parts that never merge: whether the design is whole, and what keeps it from running. Each issue stands once, with its step, its reason and the one way out
function liveReport(ctx, m, rec) {
  const { d, p, route } = ctx, l = m.list, { design, cannot, later } = m.stand, run = runEl(ctx, m.stand.run, 'vd-run'), halts = m.stand.run.some((i) => i.halts), passed = m.check.design.filter((c) => !c.items.length), stale = rec.sig !== signatureOf(d, p);
  const part = (key, tone, ic, title, n, ...kids) => h('section', { class: 'ins-sec', 'data-part': key }, h('h3', null, h('span', { class: `st ${tone}` }, icon(ic, 's16'), title), n ? h('span', { class: 'count' }, String(n)) : null), kids);
  const fields = (rows, front) => rowsEl(ctx, l, rows.map((i) => i.row), front);
  return [h('p', { class: 'small muted' }, w('wf.vd.when', { when: dayTime(rec.at), who: person(d, rec.by).name })),
    stale ? h('div', { class: 'vd-stale small', id: 'vd-stale', role: 'status' }, icon('clock', 's16'), h('span', null, w('wf.vd.stale')), btn(w('wf.vd.again'), { kind: 'sm', id: 'vd-again', onClick: () => dispatch('wfValidate', { project: p.id }) })) : null,
    !m.g.nodes.length ? part('design', 'todo', 'todo', w('st.empty'), 0) : design.length ? part('design', 'wait', 'warn', w('st.designNo'), design.length, fields(design, 'vd-design')) : part('design', 'ok', 'ok', w('st.designOk'), 0, h('p', { class: 'small ink2' }, w('st.designOkWhy'))),
    cannot.length ? part('cannot', 'wait', 'block', w('st.cannotT'), cannot.length, h('ul', { class: 'ins-lacks' }, cannot.map((i, k) => issueEl(ctx, i, { id: `vd-${k}` })))) : design.length || halts || !m.g.nodes.length ? null : part('cannot', 'todo', 'todo', w('st.canT'), 0, h('p', { class: 'small ink2' }, w('st.canWhy')), h('a', { class: 'btn', id: 'vd-testing', href: url.page(route.company, p.id, 'testing') }, icon('flask', 's16'), w('st.toTests'))),
    run ? part('run', 'todo', 'todo', w('ar.h'), 0, h('p', { class: 'small ink2' }, w('ar.lead')), run) : null,
    later.length ? part('later', 'todo', 'todo', w('st.laterT'), later.length, fields(later, 'vd-later')) : null,
    coverageEl(ctx, { id: 'vd-cov' }),
    h('details', { class: 'vd-passed' }, h('summary', null, w('st.passed', { n: passed.length })), h('ul', null, passed.map((c) => h('li', null, h('span', { class: 'st ok' }, icon('ok', 's16')), c.title))))];
}
const checkWorkflowFresh = (pid) => { const dd = data(); return checkWorkflow(dd, dd.projects[pid]); };
