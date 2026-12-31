// The named actions of the Agent Playground (store.js runs them on a copy of the data). Messages, runs and decisions are records:
// they are written and never undone. Deleting a thread and applying a change to the draft can be taken back (they carry their inverse).
import { w } from '../words.js';
import { ctxActions, restStep } from '../context/actions.js';
import { notSendable, whyNot } from '../context/refs.js';
import { applyChanges } from '../context/propose.js';
import { applyGate } from '../context/gate.js';
import { revisionOf } from '../testing/pins.js';

const now = () => new Date().toISOString();
const th = (d, id) => d.threads[id];
const runOf = (d, id) => d.agentRuns.find((r) => r.id === id);
const itemOf = (t, id) => t.items.find((i) => i.id === id);
function log(d, project, kind, text, ref) {
  d.seq += 1;
  d.activity.push({ id: `act-${d.seq}`, project, at: now(), who: d.me, kind, text, ref });
  return `act-${d.seq}`;
}
const titleFrom = (text) => {
  const words = text.replace(/\s+/g, ' ').trim().split(' ');
  const t = words.slice(0, 7).join(' ');
  return (t.length > 56 ? `${t.slice(0, 55)}…` : t) + (words.length > 7 && t.length <= 56 ? '…' : '');
};

export const pgActions = {
  ...ctxActions,
  pgNew(d, { project, id }) {
    d.threads[id] = { id, project, title: w('pg.newTitle'), titled: false, createdAt: now(), createdBy: d.me, updatedAt: now(), setup: null, draft: '', attach: [], items: [], deleted: false };
    return { label: '', undo: false };
  },
  pgRename(d, { thread, title }) {
    Object.assign(th(d, thread), { title, titled: true });
    return { label: '', undo: false };
  },
  pgDelete(d, { thread }) {
    const t = th(d, thread);
    Object.assign(t, { deleted: true, deletedAt: now(), deletedBy: d.me });
    return { label: w('undo.pgDeleted', { name: t.title }), inverse: { type: 'pgRestore', payload: { thread } } };
  },
  pgRestore(d, { thread }) {
    Object.assign(th(d, thread), { deleted: false, deletedAt: null, deletedBy: null });
    return { label: '', undo: false };
  },
  pgDraft(d, { thread, text }) {
    const t = th(d, thread);
    t.draft = text;
    const p = d.projects[t.project];
    if (p?.thread?.id === thread) p.thread.reply = text; // the start page shows the same unsent words
    return { label: '', undo: false };
  },
  pgAttach(d, { thread, file }) {
    th(d, thread).attach.push(file);
    return { label: '', undo: false };
  },
  pgUnattach(d, { thread, index }) {
    th(d, thread).attach.splice(index, 1);
    return { label: '', undo: false };
  },
  pgSetup(d, { thread, patch }) {
    const t = th(d, thread);
    t.setup = { ...(t.setup ?? {}), ...patch };
    return { label: '', undo: false };
  },
  pgSetupReset(d, { thread, part }) {
    const t = th(d, thread);
    if (!t.setup) return { label: '', undo: false };
    if (part) { delete t.setup[part]; if (part === 'version') delete t.setup.budget; if (!Object.keys(t.setup).length) t.setup = null; } else t.setup = null;
    return { label: '', undo: false };
  },

  // the person's message, the agent's answer that is about to come and its run row, in one step
  pgSend(d, { thread, user, agent, run, editOf }) {
    const t = th(d, thread);
    const off = notSendable(d, d.projects[t.project], user.refs); // what may not be read is never sent as if it were read
    if (off.length) return { error: whyNot(off[0]), label: '', undo: false };
    if (editOf) {
      const old = itemOf(t, editOf);
      old.superseded = user.id;
      for (const i of t.items) if (i.replyTo === editOf) i.superseded = user.id;
      user.edits = editOf;
    }
    t.items.push({ ...user, type: 'msg' }, { ...agent, type: 'msg', replyTo: user.id });
    if (!editOf) { t.draft = ''; t.attach = []; if (t.refs) t.refs = t.refs.filter((r) => r.kind === 'node'); t.task = null; } // the steps stay, for the next question
    if (!t.titled && t.items.filter((i) => i.type === 'msg' && i.who !== 'agent').length === 1) t.title = titleFrom(user.text);
    t.updatedAt = user.at;
    d.agentRuns.push(run);
    const p = d.projects[t.project];
    if (p?.thread?.id === thread) p.thread.reply = '';
    return { label: '', undo: false };
  },
  pgEvent(d, { run, ev }) {
    runOf(d, run).events.push(ev);
    return { label: '', undo: false };
  },
  pgEventEnd(d, { run, ev, patch }) {
    const e = runOf(d, run).events.find((x) => x.id === ev);
    if (e) Object.assign(e, patch);
    return { label: '', undo: false };
  },
  pgItem(d, { thread, item }) {
    const t = th(d, thread);
    if (['proposal', 'need'].includes(item.type) && (item.mode === 'ask' || runOf(d, item.run)?.mode === 'ask')) return { error: w('ctx.gate.ask'), label: '', undo: false };
    t.items.push(item);
    t.updatedAt = item.at;
    return { label: '', undo: false };
  },
  pgEnd(d, { thread, run, msg, state, error, text, suggest, ask, offer }) {
    const r = runOf(d, run);
    Object.assign(r, { state, error: error ?? null, endedAt: state === 'waiting' ? null : now() });
    const t = th(d, thread);
    const m = itemOf(t, msg);
    if (m) Object.assign(m, { state: state === 'waiting' ? 'done' : state, text: text ?? m.text, suggest: suggest ?? m.suggest ?? null, ask: ask ?? m.ask ?? null, offer: offer ?? m.offer ?? null, error: error ?? null });
    t.updatedAt = now();
    return { label: '', undo: false };
  },
  // a run that was still going when the page was left: it is marked stopped, and what came is kept
  pgInterrupted(d, { runs }) {
    for (const id of runs) {
      const r = runOf(d, id);
      if (!r) continue;
      r.state = 'stopped'; r.endedAt = now(); r.error = { kind: 'interrupted', what: w('pg.interrupted'), why: w('pg.interruptedWhy'), todo: w('pg.tryAgainTodo') };
      for (const e of r.events) if (e.state === 'running') e.state = 'stopped';
      const t = th(d, r.thread);
      const m = t?.items.find((i) => i.run === id && i.type === 'msg');
      if (m) Object.assign(m, { state: 'stopped', error: r.error });
    }
    return { label: '', undo: false };
  },

  // Approve or Decline a step that needs the person (a tool job's approval): written down with who and when
  pgDecide(d, { thread, item, decision }) {
    const t = th(d, thread);
    const it = itemOf(t, item);
    if (runOf(d, it.run)?.mode === 'ask') return { error: w('ctx.gate.ask'), label: '', undo: false };
    Object.assign(it, { state: decision, decidedBy: d.me, decidedAt: now() });
    const r = runOf(d, it.run);
    if (r) {
      const e = [...r.events].reverse().find((x) => x.kind === 'approval');
      if (e) Object.assign(e, { state: decision, decidedBy: d.me, decidedAt: it.decidedAt });
      r.state = 'done'; r.endedAt = it.decidedAt;
    }
    // the candidate's state is written on the tool so the Overview can say it; the tool stays unregistered (status unchanged)
    if (d.tools[it.tool]) d.tools[it.tool].candidate = { state: decision, by: d.me, at: it.decidedAt, thread, item, builtBy: 'Tool Builder 1.4' };
    const tool = d.tools[it.tool]?.name ?? it.tool;
    log(d, t.project, 'tool', w(decision === 'approved' ? 'act.pgApproved' : 'act.pgDeclined', { tool }), { kind: 'pgthread', id: thread, item });
    t.updatedAt = now();
    return { label: '', undo: false };
  },
  // Apply exactly this proposal to the draft graph (context/gate.js says whether it may); Undo (here or in the toast) puts the graph back
  pgApply(d, { thread, item, via = null }) {
    const t = th(d, thread), it = itemOf(t, item), p = d.projects[t.project], g = d.graphs[p.graph];
    const gate = applyGate(d, p, runOf(d, it.run)?.mode === 'ask' ? { ...it, mode: 'ask' } : it);
    if (!gate.ok || it.target) return { error: gate.why ?? w('ctx.gate.state'), label: '', undo: false };
    it.before = structuredClone({ nodes: g.nodes, edges: g.edges, groups: g.groups });
    applyChanges(g, it, { tools: d.tools });
    Object.assign(it, { state: 'applied', appliedBy: d.me, appliedAt: now(), appliedRev: revisionOf(g) });
    restStep(d, t, p);
    it.actId = log(d, t.project, 'change', w(via === 'canvas' ? 'act.pgAppliedCanvas' : 'act.pgApplied', { title: it.title }), { kind: 'pgthread', id: thread, item });
    return { label: w('undo.pgApplied', { title: it.title }), inverse: { type: 'pgUnapply', payload: { thread, item } } };
  },
  pgUnapply(d, { thread, item }) {
    const t = th(d, thread), it = itemOf(t, item), p = d.projects[t.project], g = d.graphs[p.graph];
    if (it.state !== 'applied' || !it.before) return { same: true, label: '', undo: false };
    // work done after Apply is not thrown away with it
    if (it.appliedRev && revisionOf(g) !== it.appliedRev) return { error: w('ctx.gate.undo'), label: '', undo: false };
    Object.assign(g, structuredClone(it.before));
    d.activity = d.activity.filter((a) => a.id !== it.actId);
    Object.assign(it, { state: 'open', undoneBy: d.me, undoneAt: now(), before: null, actId: null, appliedAt: null, appliedBy: null, appliedRev: null });
    restStep(d, t, p);
    return { label: w('undo.pgApplied', { title: it.title }), undo: false };
  },
  pgDeclineChange(d, { thread, item }) {
    Object.assign(itemOf(th(d, thread), item), { state: 'declined', decidedBy: d.me, decidedAt: now() });
    return { label: '', undo: false };
  },

  // Compare: the two setups, the words, and both answers with their runs; kept with the thread
  pgCompare(d, { thread, compare }) {
    th(d, thread).compare = compare;
    return { label: '', undo: false };
  },
  pgRunsAdd(d, { runs }) {
    d.agentRuns.push(...runs);
    return { label: '', undo: false };
  },
};
