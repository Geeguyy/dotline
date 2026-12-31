// Validate workflow: a check by code, no AI, in two verdicts that never merge. Design: can this workflow be right as drawn?
// Ready to run: is everything it needs there today? The Overview, the canvas's marks and the report all read this one function,
// so the same fact is said in the same words everywhere. No DOM here.
import { w } from '../words.js';
import * as G from './graph.js';
import { modeOf } from '../mode.js';
import { serverCheck } from '../live/check.js';
import { isWork, checksOf, evidenceOf, coverageOf } from './contract.js';
import { fileSetsOf } from '../testing/files.js';
import { capabilitiesOf } from '../testing/capabilities.js';
import { problemsOf } from '../skills/bind.js';
import { refsOf, resolve, refText, bindingsOf, executorOf, toolOk } from '../resources.js';

/** a goal is written when it says something: the one rule of it, for the list and the station of the Overview */
export const goalWritten = (p) => (p.goal ?? '').trim().length >= 10;
const item = (kind, node, text, extra = {}) => ({ kind, node, text, ...extra });

export function checkWorkflow(d, p) {
  const g = d.graphs[p.graph] ?? { nodes: [], edges: [], groups: [] };
  const design = [], ready = [];
  const mode = modeOf(p);
  // a soft item is said, but stops nothing
  const check = (list, id, items) => list.push({ id, title: w(`vd.${id}`), ok: !items.some((i) => !i.soft), items });
  const nodes = g.nodes;

  // ---------- design ----------
  // every step can be reached from a start, and leads to an output
  const edges = g.edges;
  const members = (id) => (G.isLoopId(g, id) ? G.groupOf(g, id).nodes : []);
  const fwd = (id) => [...edges.filter((e) => e.from === id).map((e) => e.to), ...(G.loopOf(g, id) ? [G.loopOf(g, id).id] : []), ...members(id)];
  const back = (id) => [...edges.filter((e) => e.to === id).map((e) => e.from), ...(G.loopOf(g, id) ? edges.filter((e) => e.to === G.loopOf(g, id).id || members(G.loopOf(g, id).id).includes(e.to)).map((e) => e.from) : []), ...members(id)];
  const walk = (starts, next) => { const seen = new Set(starts); const st = [...starts]; while (st.length) for (const t of next(st.pop())) if (!seen.has(t)) { seen.add(t); st.push(t); } return seen; };
  const starts = nodes.filter((n) => !G.inputsOf(n).length).map((n) => n.id);
  const outs = nodes.filter((n) => n.type === 'output').map((n) => n.id);
  const reached = walk(starts, fwd);
  const leads = walk(outs, back);
  // only the cause is named: the first step that cannot be reached on its way (the steps after it follow from it), and the
  // last step of a way that leads nowhere; a step whose input has no source is named by the inputs check instead
  const unboundAt = new Set(G.graphProblems(g).filter((x) => x.kind === 'unbound').map((x) => x.node));
  const ids = new Set(nodes.map((n) => n.id));
  const known = (id) => ids.has(id) || G.isLoopId(g, id);
  const lost = (id) => known(id) && !reached.has(id);
  const dead = (id) => known(id) && reached.has(id) && outs.length > 0 && !leads.has(id);
  const reach = [];
  const covered = new Set();
  const name = (kind, n, many) => {
    const next = kind === 'unreached' ? (x) => fwd(x).filter(lost) : (x) => back(x).filter(dead);
    const span = walk([n.id], next);
    span.forEach((x) => covered.add(x));
    const k = [...span].filter((x) => x !== n.id && ids.has(x) && !unboundAt.has(x)).length;
    if (kind === 'unreached' && unboundAt.has(n.id)) return; // the inputs check says it, in its words
    reach.push(item(kind, n.id, w(`val.${kind}${k && many ? (k === 1 ? 'N1' : 'N') : ''}`, { step: n.name, n: k })));
  };
  // first the causes: a way's first step that cannot be reached, a way's last step that leads nowhere
  // a step that gives what an input without a source takes, and goes nowhere, is the other end of one missing line:
  // the inputs check names it once, with where the line could come from
  const loose = G.graphProblems(g).filter((x) => x.kind === 'unbound').map((x) => ({ ...x, type: G.inputsOf(G.nodeOf(g, x.node)).find((i) => i.name === x.input)?.type }));
  const otherEnd = (n) => !edges.some((e) => e.from === n.id) && loose.find((u) => u.node !== n.id && G.compatible(G.outputOf(n)?.type, u.type));
  for (const n of nodes) {
    if (lost(n.id) && !back(n.id).some(lost)) name('unreached', n, true);
    else if (dead(n.id) && !fwd(n.id).some(dead)) { const u = otherEnd(n); if (u) { walk([n.id], (x) => back(x).filter(dead)).forEach((x) => covered.add(x)); (u.from ??= []).push(n.name); } else name('deadEnd', n, true); }
  }
  // then what has no such cause, as a circle of steps that nothing leads into
  for (const n of nodes) if (!covered.has(n.id) && (lost(n.id) || dead(n.id))) name(lost(n.id) ? 'unreached' : 'deadEnd', n, true);
  check(design, 'reach', reach);

  // every step says what it does: a step without a purpose cannot be checked by anyone, nor done by an agent
  check(design, 'purpose', nodes.filter((n) => !String(n.purpose ?? '').trim()).map((n) => item('noPurpose', n.id, w('val.noPurpose', { step: n.name }))));

  // inputs bound, and every line's types fit
  const inputs = loose.map(({ type, from, ...x }) => (from?.length ? { ...x, text: w('val.unboundFrom', { step: G.nodeOf(g, x.node).name, input: x.input, from: from.join(', ') }) } : x));
  for (const e of edges) {
    if (G.isLoopId(g, e.to)) continue;
    const to = G.nodeOf(g, e.to);
    if (to && G.inputsOf(to).length && !G.inputFed(g, e)) inputs.push(item('type', to.id, w('val.type', { a: G.nameOf(g, e.from), b: to.name, gives: G.typeWord(G.edgeOut(g, e.from)?.type) }), { from: e.from }));
  }
  check(design, 'inputs', inputs);

  // no circle outside a loop
  const circle = [];
  const ue = G.flowEdges(g).map((e) => ({ from: G.unitOf(g, e.from), to: G.unitOf(g, e.to) })).filter((e) => e.from !== e.to);
  const units = [...new Set(ue.flatMap((e) => [e.from, e.to]))];
  const state = {};
  const dfs = (u) => { state[u] = 1; for (const e of ue.filter((x) => x.from === u)) { if (state[e.to] === 1) circle.push(item('circle', e.to, w('val.circle', { step: G.nameOf(g, e.to) }))); else if (!state[e.to]) dfs(e.to); } state[u] = 2; };
  for (const u of units) if (!state[u]) dfs(u);
  check(design, 'circle', circle);

  // loops: what they go through, a limit, an end
  const loops = G.graphProblems(g).filter((x) => x.kind === 'loopOver' || x.kind === 'loopLimit');
  for (const gr of g.groups.filter((x) => x.kind === 'loop' && !x.nodes.length)) loops.push(item('loopEmpty', gr.id, w('val.loopEmpty', { loop: gr.label })));
  check(design, 'loops', loops);

  // conditions: a default, and fields that exist
  const conds = [];
  for (const n of nodes.filter((x) => x.type === 'branch')) {
    if (!G.defaultPath(n)) conds.push(item('noDefault', n.id, w('val.noDefault', { step: n.name })));
    const b = G.bindings(g, n)[0];
    const lp = G.loopOf(g, n.id);
    const src = b?.from[0] ? (lp && b.from[0] === lp.over ? G.itemOf(G.edgeOut(g, b.from[0])?.type) : G.edgeOut(g, b.from[0])?.type) : b?.byLoop ? G.itemOf(G.edgeOut(g, G.groupOf(g, b.byLoop).over)?.type) : null;
    const fields = G.fieldsOf(src).map((f) => f.name);
    for (const c of G.pathsOf(n).filter((x) => x.when !== 'default')) {
      const field = c.field ?? G.parseWhen(c.when)?.field;
      if (!field) conds.push(item('pathRule', n.id, w('val.pathRule', { step: n.name, path: c.label }), { path: c.label }));
      else if (fields.length && !fields.includes(field)) conds.push(item('noField', n.id, w('val.noField', { step: n.name, path: c.label, field, what: G.typeWord(src) }), { path: c.label }));
    }
  }
  check(design, 'conditions', conds);

  // the output contract: at least one output, and it takes what is given to it
  const output = [];
  if (nodes.length && !outs.length) output.push(item('noOutput', null, w('val.noOutput')));
  check(design, 'output', output);

  // each tool step names a tool that has a spec (a proposed tool with a spec is a matter of running, not of design)
  const spec = [];
  for (const n of nodes.filter((x) => x.type === 'tool')) {
    const t = bindingsOf(d, n).tools[0];
    const tool = t ? d.tools[t.id] : null;
    if (!tool) spec.push(item('toolMissing', n.id, w('val.toolMissing', { step: n.name })));
    else if (!tool.io) spec.push(item('toolNoSpec', n.id, w('val.toolNoSpec', { step: n.name, tool: tool.name })));
  }
  if (mode.tools) check(design, 'toolspec', spec);

  // the contract: a step the client does says what evidence it owes; a Touchstone check has rules, and evidence to read; a rule of the
  // Skill that must never be broken has a check
  if (mode.contract) {
    const ev = nodes.filter((n) => isWork(n) && !evidenceOf(n).some((e) => e.required)).map((n) => item('noEvidence', n.id, w('val.noEvidence', { step: n.name })));
    for (const n of nodes.filter((x) => x.type === 'capability' && !String(x.capability ?? '').trim())) ev.push(item('noCapability', n.id, w('val.noCapability', { step: n.name })));
    for (const n of nodes.filter((x) => x.type === 'check' && !checksOf(x).length)) ev.push(item('noCheck', n.id, w('val.noCheck', { step: n.name })));
    check(design, 'evidence', ev);
    check(design, 'rules', coverageOf(d, p, g).filter((r) => r.critical && !r.check).map((r) => item('noRuleCheck', null, w('val.noRuleCheck', { rule: r.text }), { rule: r.text })));
  }

  // every skill, Brain and tool reference resolves at its version
  const refs = [];
  for (const n of nodes) for (const r of refsOf(d, n)) { const res = resolve(d, r, { project: p.id }); if (!res.ok) refs.push(item('ref', n.id, w('val.ref', { step: n.name, ref: refText(r) }), { ref: r })); }
  check(design, 'refs', refs);

  // ---------- ready to run ----------
  const files = [];
  const slots = Object.entries(p.files ?? {});
  for (const [slot, file] of slots) {
    if (file) continue;
    const fnode = nodes.find((n) => n.file === slot);
    const readers = nodes.filter((n) => n.uses?.includes(slot) || edges.some((e) => e.from === fnode?.id && e.to === n.id && e.kind !== 'data'));
    if (!fnode && !readers.length) continue;
    // one missing file is one thing left, however many steps read it; each reader is named in the Overview's words
    // a manual test may bring its own files: then a file that is not attached stops nothing
    const soft = mode.contract && fileSetsOf(d, p).length > 0;
    files.push(item('file', readers[0]?.id ?? fnode?.id, w(soft ? 'vd.fileSoft' : 'vd.fileLeft', { file: fnode?.name ?? slot, steps: readers.map((r) => r.name).join(', ') }), { slot, ...(soft ? { soft } : {}), readers: readers.map((r) => ({ node: r.id, text: w('val.file', { step: r.name, file: fnode?.name ?? slot }) })) }));
  }
  check(ready, 'files', files);
  // a Skill or note that a step holds and may not use today, with its mend; one the step can do without stops nothing
  const pins = nodes.flatMap((n) => problemsOf(d, p, n)).filter((x) => !['missing', 'noSection'].includes(x.state));
  check(ready, 'context', pins.map((x) => item('context', x.step, w(x.name ? 'val.context' : 'val.contextNoName', { step: x.stepName, name: x.name, v: x.ref.version, why: w(`bd.${x.state}`) }), { pin: x, ...(x.optional ? { soft: true } : {}) })));
  const tools = [];
  const seenTools = new Set();
  for (const n of nodes) for (const r of bindingsOf(d, n).tools) {
    const t = d.tools[r.id];
    if (!t || toolOk(t) || seenTools.has(t.id)) continue;
    seenTools.add(t.id);
    tools.push(item('tool', n.id, w('val.tool', { step: n.name, tool: t.name }), { tool: t.id }));
  }
  if (mode.tools) check(ready, 'tools', tools);
  // what the client says it can do is asked of it at the start of a test; not knowing yet stops nothing
  if (mode.contract) check(ready, 'capabilities', capabilitiesOf(d, p, g).filter((c) => ['unchecked', 'unavailable'].includes(c.state)).map((c) => item('capability', c.step, w(`vd.cap.${c.state}`, { step: c.stepName, what: c.name, run: c.run }), { soft: true, state: c.state })));
  const exec = nodes.filter((n) => !executorOf(n)).map((n) => item('noExecutor', n.id, w('val.noExecutor', { step: n.name })));
  check(ready, 'executor', exec);
  const appr = nodes.filter((n) => n.type === 'human' && !n.who).map((n) => item('noApprover', n.id, w('val.noApprover', { step: n.name })));
  check(ready, 'approver', appr);

  if (d.live) serverCheck(d, p, design, ready);
  const designItems = design.flatMap((c) => c.items).filter((i) => !i.soft);
  const all = ready.flatMap((c) => c.items), readyItems = all.filter((i) => !i.soft);
  return { design, ready, designOk: !designItems.length, readyOk: !readyItems.length, designLeft: designItems.length, readyLeft: readyItems.length, notes: all.filter((i) => i.soft), mode: mode.id, sig: signatureOf(d, p) };
}

// what a check read, so a report can say "changed since": the draft without the places of its steps, the files and the tools' state
export function signatureOf(d, p) {
  const g = d.graphs[p.graph] ?? { nodes: [], edges: [], groups: [] };
  const strip = { nodes: g.nodes.map(({ pos, x, y, ...n }) => n), edges: g.edges, groups: g.groups.map(({ pos, ...x }) => x) };
  const files = Object.fromEntries(Object.entries(p.files ?? {}).map(([k, v]) => [k, v?.name ?? null]));
  const tools = Object.fromEntries(Object.values(d.tools ?? {}).map((t) => [t.id, t.status]));
  const pins = g.nodes.flatMap((n) => problemsOf(d, p, n).map((x) => [refText(x.ref), x.state]));
  return G.hash(JSON.stringify([strip, files, tools, ...(pins.length ? [pins] : [])]));
}

// the issues the Overview and the canvas's marks read: each step's problems in the Overview's words (files and tools first, as before)
export function issuesOf(d, p, res = checkWorkflow(d, p)) {
  const out = [];
  for (const c of res.ready.filter((x) => x.id === 'files')) for (const i of c.items.filter((x) => !x.soft)) for (const r of i.readers) out.push({ kind: 'file', node: r.node, slot: i.slot, text: r.text });
  for (const c of res.ready.filter((x) => x.id === 'tools')) out.push(...c.items.filter((x) => !x.soft));
  for (const c of res.ready.filter((x) => x.id === 'context')) out.push(...c.items.filter((x) => !x.soft));
  for (const c of res.design) out.push(...c.items.filter((x) => !x.soft));
  for (const c of res.ready.filter((x) => x.id === 'executor' || x.id === 'approver')) out.push(...c.items.filter((x) => !x.soft));
  return out;
}

// the two verdicts in the same words wherever they are shown (the canvas head, the report, the Overview): each counts causes,
// so one missing file is one, however many steps wait for it
export function verdictWords(r) {
  const open = (r.notes ?? []).filter((i) => i.kind === 'capability').length;
  const mcp = () => (r.readyOk ? w(open ? (open === 1 ? 'wf.vd.mcpAsk1' : 'wf.vd.mcpAsk') : 'wf.vd.mcpReady', { n: open }) : w(r.readyLeft === 1 ? 'wf.vd.mcpBadOne' : 'wf.vd.mcpBad', { n: r.readyLeft }));
  return {
    design: r.designOk ? w('wf.dz.ok') : r.designLeft === 1 ? w('wf.dz.badOne') : w('wf.dz.bad', { n: r.designLeft }),
    run: r.mode === 'workflow' ? mcp() : r.readyOk ? w('wf.vd.readyAll') : w(r.readyLeft === 1 ? 'wf.vd.readyBadOne' : 'wf.vd.readyBad', { n: r.readyLeft }),
  };
}
