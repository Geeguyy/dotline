// The named actions of the workflow canvas (store.js runs them on a copy of the data). Each edit of a graph returns
// { label, graph, actId }: the store keeps the graph before and after it, so Undo and Redo give it back byte for byte, also after
// a reload. A structural edit writes one activity line (the Overview's Recent activity reads it); a move or Tidy writes none.
import * as G from './graph.js';
import { io, loops, toolIo } from '../fixtures/io.js';
import { graphs as fixtureGraphs } from '../fixtures/graphs.js';
import { bindings, seedSkills, seedBrain, completeTools } from '../fixtures/resources.js';
import { addFact, skillFromFile } from '../resources.js';
import { seedTesting } from '../testing/seed.js';
import { modeOf } from '../mode.js';
import { completeBrain } from '../brain/upgrade.js';
import { replaceIn } from '../skills/bind.js';
import { w } from '../words.js';

const now = () => new Date().toISOString();
function log(d, project, text, ref) {
  d.seq += 1;
  const id = `act-${d.seq}`;
  d.activity.push({ id, project, at: now(), who: d.me, kind: 'change', text, ref });
  return id;
}
const gOf = (d, project) => d.graphs[d.projects[project].graph];

// one edit: run the pure operation on the project's graph, keep its time, write its line
function edit(d, project, fn, ref) {
  const g = gOf(d, project);
  if (!g) return { error: w('wf.no.gone') };
  const out = fn(g);
  if (!out || out.error) return { error: out?.error ?? w('wf.no.gone'), label: '', undo: false };
  if (out.same) return { same: true, label: '', undo: false };
  g.savedAt = now();
  g.savedBy = d.me;
  const actId = out.act ? log(d, project, out.act, ref?.(out) ?? { kind: 'canvas' }) : null; // every line opens something: its step, or the canvas
  return { ...out, graph: g.id, actId };
}
const stepRef = (id) => (id ? { kind: 'step', id } : null);

export const wfActions = {
  wfInsert(d, { project, edge, spec, at = null }) {
    return edit(d, project, (g) => { const o = G.insertOnEdge(g, edge, spec, d.tools), made = at && !o.error ? G.nodeOf(g, o.node) ?? G.groupOf(g, o.group) : null; if (made) made.pos = { ...at }; return o; }, (o) => stepRef(o.node));
  },
  wfAdd(d, { project, spec, at, loop }) {
    return edit(d, project, (g) => G.addNode(g, spec, { at, loop }, d.tools), (o) => stepRef(o.node));
  },
  wfConnect(d, { project, from, to, label }) {
    return edit(d, project, (g) => G.connect(g, from, to, { label }), () => stepRef(d.graphs[d.projects[project].graph].nodes.find((n) => n.id === to)?.id));
  },
  wfReconnect(d, { project, edge, from, to }) {
    return edit(d, project, (g) => G.reconnect(g, edge, { from, to }), () => stepRef(to ?? from));
  },
  wfDisconnect(d, { project, edge }) {
    return edit(d, project, (g) => G.disconnect(g, edge));
  },
  // a drag: where the steps now stand, and the loops they were dropped into or out of, as one change
  wfMove(d, { project, moves, loops: into = [] }) {
    return edit(d, project, (g) => {
      const out = G.move(g, moves);
      const acts = [];
      for (const { id, loop } of into) {
        const r = G.setLoop(g, id, loop);
        if (r.error) return r;
        if (!r.same) { acts.push(r.act); out.label = r.label; }
      }
      out.act = acts.length ? acts.join(' ') : null;
      return out;
    });
  },
  wfSetLoop(d, { project, id, loop }) {
    return edit(d, project, (g) => G.setLoop(g, id, loop), () => stepRef(id));
  },
  wfDelete(d, { project, ids, join }) {
    return edit(d, project, (g) => G.remove(g, ids, { join }));
  },
  wfPaste(d, { project, clip, at }) {
    return edit(d, project, (g) => G.paste(g, clip, { at }), (o) => stepRef(o.nodes?.[0]));
  },
  wfDuplicate(d, { project, ids, places }) {
    return edit(d, project, (g) => G.duplicate(g, ids, places), (o) => stepRef(o.nodes?.[0]));
  },
  wfEdit(d, { project, id, patch }) {
    return edit(d, project, (g) => G.editStep(g, id, patch, d.tools), () => stepRef(id));
  },
  wfLoop(d, { project, id, patch }) {
    return edit(d, project, (g) => G.editLoop(g, id, patch));
  },
  // steps: the ticked ones that hold the same version; they move together, as one change
  wfReplaceRef(d, { project, step, from, toVersion, steps = [step] }) {
    const it = d[{ tool: 'tools', skill: 'skills', brain: 'brain' }[from.kind]]?.[from.id];
    if (from.kind !== 'tool') { const r = replaceIn(d, d.projects[project], gOf(d, project), from, toVersion, steps); if (r.error) return { error: w(r.error), undo: false, label: '' }; }
    const name = it?.name ?? from.id;
    return edit(d, project, (g) => { let out; for (const id of steps) { out = G.replaceRef(g, id, from, toVersion, name); if (out.error) return out; } return steps.length > 1 ? { label: w('undo.wf.replaceN', { name, v: toVersion, n: steps.length }), act: w('act.wf.replaceN', { name, from: from.version, to: toVersion, n: steps.length }) } : out; }, () => stepRef(steps[0] ?? step));
  },
  // Ask for a tool: it enters the registry at once as proposed, with its spec, and the step is bound to it. One change, undone as one.
  wfAskTool(d, { project, step, tool }) {
    const g = gOf(d, project);
    const n = g?.nodes.find((x) => x.id === step);
    if (!n || !modeOf(d.projects[project]).tools) return { error: w('wf.no.gone'), undo: false, label: '' };
    if (!tool.name?.trim()) return { error: w('wf.ask.noName'), undo: false, label: '' };
    let id = tool.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 30) || 'tool';
    while (d.tools[id]) id += '-2';
    const io = { in: tool.inputs.map((x) => ({ name: x, type: 'any', required: true })), out: tool.outputs.length ? { name: tool.outputs.join(', '), type: 'any' } : null };
    d.tools[id] = { id, kind: 'tool', name: tool.name.trim(), status: 'proposed', version: null, owner: null, proposedBy: d.people[d.me]?.name, proposedIn: project, proposedAt: now(), reviewer: null,
      purpose: tool.purpose.trim(), permissions: tool.permissions.trim(), io, scope: { level: 'company', id: d.projects[project].company }, source: { kind: 'step', project, step, by: d.me, at: now() }, versions: [] };
    if (g.version !== 'draft') { g.baseVersion = g.version; g.version = 'draft'; }
    n.tools = [...(n.tools ?? []), { kind: 'tool', id, version: null }];
    if (n.type === 'tool' && !n.tool) n.tool = id;
    g.savedAt = now();
    log(d, project, w('act.wf.askTool', { tool: d.tools[id].name, step: n.name }), stepRef(step));
    return { label: w('undo.wf.askTool', { tool: d.tools[id].name }), tool: id };
  },
  wfRename(d, { project, id, label }) {
    return edit(d, project, (g) => G.renameGroup(g, id, label));
  },
  wfTidy(d, { project }) {
    return edit(d, project, (g) => { const r = G.tidy(g); return r.had ? r : { same: true }; });
  },

  // sample runs are records: kept, never undone
  wfRunStart(d, { run }) {
    d.wfRuns ??= [];
    d.wfRuns.push(run);
    if (d.wfRuns.length > 30) d.wfRuns.splice(0, d.wfRuns.length - 30);
    return { label: '', undo: false };
  },
  wfRunEnd(d, { id, state, upTo }) {
    const r = d.wfRuns?.find((x) => x.id === id);
    if (r) Object.assign(r, { state, upTo: upTo ?? r.upTo, endedAt: now() });
    return { label: '', undo: false };
  },
  // a report of Validate workflow is a record of the draft it checked (kept, never undone)
  wfValidate(d, { project, result }) {
    d.validations ??= {};
    d.validations[project] = { at: now(), by: d.me, sig: result.sig, result };
    return { label: '', undo: false };
  },
  wfRunHide(d, { id }) {
    const r = d.wfRuns?.find((x) => x.id === id);
    if (r) r.hidden = true;
    return { label: '', undo: false };
  },
  // a run that was still playing when the page was left is stopped where it was
  wfRunInterrupted(d, { ids }) {
    for (const r of d.wfRuns ?? []) if (ids.includes(r.id)) Object.assign(r, { state: 'stopped', endedAt: now(), interrupted: true });
    return { label: '', undo: false };
  },
};

// ---------- the graphs of the fixture, made complete; and old saved data made the same ----------
// the bindings of the fixture's steps (fixtures/resources.js); a tool step's tool stays mirrored in node.tool
// once per graph: a binding a person took away is not put back on the next load
function bindNodes(gid, g, d, key = gid) {
  if (d?.bound?.[key]) return;
  for (const n of g.nodes ?? []) {
    const b = bindings[gid]?.[n.id];
    if (b) for (const [k, v] of Object.entries(b)) if (n[k] === undefined) n[k] = structuredClone(v);
    if (n.type === 'tool' && Array.isArray(n.tools)) n.tool = n.tools[0]?.id ?? n.tool;
  }
  if (d) (d.bound ??= {})[key] = true;
}
export function completeGraph(gid, g, d, key) {
  for (const [lid, set] of Object.entries(loops[gid] ?? {})) {
    const gr = g.groups?.find((x) => x.id === lid);
    if (!gr) continue;
    for (const [k, v] of Object.entries(set)) if (gr[k] === undefined) gr[k] = v;
  }
  G.upgradeGraph(g, io[gid] ?? {});
  bindNodes(gid, g, d, key);
  return g;
}
// the version a draft is compared with: the saved version the fixture graph is, or the agent's first draft when nothing is saved
export function baseOf(gid, g) {
  const saved = g.version && g.version !== 'draft';
  return { label: saved ? g.version : null, kind: saved ? 'version' : 'agent', graph: structuredClone({ nodes: g.nodes, edges: g.edges, groups: g.groups }) };
}
export function upgradeData(d) {
  // saved before the one catalogue: skills of the agents, the project's skill text, the Playground's facts move under it
  const at = (rel) => { const m = /^d-(\d+)$/.exec(rel); return new Date(Date.now() - (m ? Number(m[1]) : 0) * 86_400_000).toISOString(); };
  if (!d.skills) { seedSkills(d, at); delete d.agentSkills; }
  if (!d.brain) {
    const facts = d.facts ?? {};
    seedBrain(d, at);
    for (const [pid, list] of Object.entries(facts)) for (const f of list) addFact(d, pid, f);
    delete d.facts;
  }
  for (const p of Object.values(d.projects ?? {})) {
    const t = p.thread;
    if (t?.skillText && !t.skillRef) { t.skillRef = p.id === 'video' ? 'skill:video-wording-cleanup@1' : skillFromFile(d, { id: `${p.id}-skill`, project: p.id, name: t.skill?.name || t.skillName, fileName: t.skillName, text: t.skillText, by: p.owner, at: t.started }); delete t.skillText; }
  }
  if (Object.values(d.tools ?? {}).some((t) => !t.versions)) completeTools(d, at);
  completeBrain(d); // approvals of versions, tags, the attached files as items, the Brain's test questions
  for (const [gid, g] of Object.entries(d.graphs ?? {})) completeGraph(gid, g, d);
  for (const [id, t] of Object.entries(d.tools ?? {})) if (!t.io && toolIo[id]) t.io = structuredClone(toolIo[id]);
  if (!d.graphBase) {
    d.graphBase = {};
    for (const [gid, g0] of Object.entries(fixtureGraphs)) d.graphBase[gid] = baseOf(gid, completeGraph(gid, structuredClone(g0)));
  }
  // what a draft is compared with is upgraded the same way, or an untouched draft would count the upgrade as its changes
  for (const [gid, base] of Object.entries(d.graphBase)) if (base?.graph?.nodes?.length) completeGraph(gid, base.graph, d, `base:${gid}`);
  // a draft nobody touched follows the fixture when the fixture grew (Lab Result Summary got its Output step on 29 Dec)
  for (const [gid, g0] of Object.entries(fixtureGraphs)) {
    const g = d.graphs?.[gid], base = d.graphBase[gid];
    if (!g || !base?.graph) continue;
    const ids = (x) => x.nodes.map((n) => n.id).sort().join();
    if (ids(g) === ids(g0)) continue;
    const fresh = completeGraph(gid, structuredClone(g0));
    // untouched: the saved draft is the fixture less what the fixture gained since (nothing changed, nothing taken away)
    const df = G.diff(g, fresh);
    if (df.changed.length || df.removed.length || df.linesRemoved.length || G.diff(base.graph, g).changed.length) continue;
    Object.assign(g, { nodes: fresh.nodes, edges: fresh.edges, groups: fresh.groups });
    d.graphBase[gid] = baseOf(gid, fresh);
  }
  for (const [gid, g] of Object.entries(d.graphs ?? {})) if (!d.graphBase[gid]) d.graphBase[gid] = { label: null, kind: 'blank', graph: { nodes: [], edges: [], groups: [] } };
  d.wfRuns ??= [];
  const now = Date.now();
  seedTesting(d, (rel) => { const m = /^([dh])-(\d+)$/.exec(rel); return new Date(now - Number(m[2]) * (m[1] === 'd' ? 86_400_000 : 3_600_000)).toISOString(); });
  return d;
}
