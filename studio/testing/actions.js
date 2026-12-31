// The named actions of the external test (store.js runs them on a copy of the data). A session is a record, as a run is: none of
// them is undone, and none touches a graph, a file, a release or readiness. Rows live in d.testRuns.
import { makePin, fileSetsOf, draftVerdict } from './pins.js';
import * as S from './session.js';
import { clients } from './fixtures.js';
import { newSample } from './simulated.js';
import { outputOf } from './media.js';
import { readContext } from '../runs/manifest.js';
import { runById } from './results.js';
import { setOf, setLatest } from './sets.js';
import { evaluatorsOf } from './seed.js';
import { modeOf } from '../mode.js';
import { toolOk } from '../resources.js';
import { questionsOf, runQuestion } from './knowledgeRun.js';
import { w } from '../words.js';

const now = () => new Date().toISOString();
function log(d, run, key, vars = {}) {
  d.seq += 1;
  d.activity.push({ id: `act-${d.seq}`, project: run.project, at: now(), who: d.me, kind: 'test', text: w(key, { run: run.id, mode: w(run.mode === 'simulated' ? 'rn.mode.sample' : 'rn.mode.manual'), rev: run.pin.revision, ...vars }), ref: { kind: 'xtest', id: run.id } });
}
const none = { label: '', undo: false };

// a session is only ever found through its own project
export const sessionsOf = (d, project) => (d.testRuns ?? []).filter((r) => r.project === project && r.mode === 'manual-mcp');
export const sessionOf = (d, project, id) => sessionsOf(d, project).find((r) => r.id === id) ?? null;

function change(d, { project, id }, fn, line, vars) {
  const i = (d.testRuns ?? []).findIndex((r) => r.project === project && r.id === id);
  if (i < 0) return { error: w('xt.no.gone') };
  const out = fn(d.testRuns[i]);
  if (out.error) return { error: w(out.error) };
  d.testRuns[i] = out;
  if (line) log(d, out, line, vars);
  return none;
}

const approverOf = (r) => r.pin.graph.nodes.find((n) => r.pin.asks.some((a) => a.by === 'person' && a.step === n.id))?.who;
function each(d, project, set, when, fn, line) {
  for (const r of (d.testRuns ?? []).filter((x) => x.project === project && x.set === set && when(x))) { const out = change(d, { project, id: r.id }, fn, line); if (out.error) return out; }
  return none;
}

const mayEdit = (d, p) => !!p && !p.archived && ['owner', 'editor'].includes(p.roles?.[d.me]);
function logText(d, project, text, ref) {
  d.seq += 1;
  d.activity.push({ id: `act-${d.seq}`, project, at: now(), who: d.me, kind: 'test', text, ref });
}
const clean = (v) => ({ name: v.name.trim(), input: v.input.trim(), expected: v.expected.trim(), critical: !!v.critical, tags: v.tags ?? [], ...(v.files ? { files: v.files } : {}), ...(v.stay ? { stay: v.stay } : {}), ...(v.cut ? { cut: v.cut } : {}) });
function nextCaseId(set, p) {
  const ids = set.versions.flatMap((x) => x.cases.map((c) => c.id));
  const pre = ids[0]?.split('-')[0] ?? p.id.slice(0, 2).toUpperCase();
  return `${pre}-${String(Math.max(0, ...ids.map((x) => Number(x.split('-')[1]) || 0)) + 1).padStart(2, '0')}`;
}
export function filesFor(d, p, caseId) {
  const sets = fileSetsOf(d, p), want = setLatest(setOf(d, p))?.cases.find((c) => c.id === caseId)?.files;
  return (sets.find((s) => s.id === want) ?? sets[0])?.id;
}
// what a simulated sample still lacks: the design, the tools; a test file set fills the file slots
export function sampleLacks(d, p, { from } = {}) {
  if (from) return from.lacks.filter((l) => l.kind === 'tool').map((l) => ({ ...l, tool: from.graph.nodes.find((n) => n.id === l.node)?.tool })).filter((l) => l.tool && !toolOk(d.tools[l.tool]));
  const g = d.graphs[p.graph];
  if (!g?.nodes.length) return [{ kind: 'design', node: null, text: w('xt.no.empty') }];
  const v = draftVerdict(d, p);
  if (!v.designOk) return v.items.map((i) => ({ kind: 'design', node: i.node, text: i.text }));
  return v.lacks.filter((l) => l.kind === 'tool').map((l) => ({ ...l, tool: g.nodes.find((n) => n.id === l.node)?.tool }));
}

export const testActions = {
  xtCreate(d, { project, caseId, filesId, client }) {
    const at = now();
    const p = d.projects[project];
    if (!p || !clients[client]) return { error: w('xt.no.gone') };
    if (!modeOf(p).tests.includes('manual-mcp')) return { error: w('xt.no.app') };
    const pin = makePin(d, p, { caseId, filesId }, at);
    if (pin.error) return { error: pin.error.map((x) => w(x.key, x.vars)).join(' '), why: pin.error };
    d.testSeq = (d.testSeq ?? 0) + 1;
    const run = S.newSession({ seq: d.testSeq, pin, client, by: d.me, at });
    (d.testRuns ??= []).push(run);
    log(d, run, 'act.xt.created', { case: pin.case.id });
    return { ...none, id: run.id };
  },
  // the whole set: one session per case, bound together by the name of the first, each with its own Run ID and pin
  xtCreateAll(d, { project, client }) {
    const p = d.projects[project], cases = setLatest(setOf(d, p))?.cases ?? [];
    const ids = [];
    for (const c of cases) {
      const out = testActions.xtCreate(d, { project, caseId: c.id, filesId: filesFor(d, p, c.id), client });
      if (out.error) return out;
      ids.push(out.id);
    }
    for (const r of d.testRuns) if (ids.includes(r.id)) r.set = ids[0];
    return { ...none, ids, id: ids[0] };
  },
  xtPlayAll: (d, { project, set }) => each(d, project, set, (r) => S.can(r).play, (r) => S.play(r, 'all', now(), outputOf(d, r.pin), readContext(d, r.pin))),
  xtReviewAll: (d, { project, set }) => each(d, project, set, (r) => S.can(r).review && approverOf(r), (r) => S.review(r, { by: approverOf(r), decision: 'accepted' }, now()), 'act.xt.accepted'),
  xtClient: (d, m) => (clients[m.client] ? change(d, m, (r) => S.chooseClient(r, m.client, now())) : { error: w('xt.no.gone') }),
  xtPlay: (d, m) => change(d, m, (r) => S.play(r, m.scenario, now(), outputOf(d, r.pin), readContext(d, r.pin, m.reading), m.reading)),
  xtCancel: (d, m) => change(d, m, (r) => S.end(r, 'cancelled', now()), 'act.xt.cancelled'),
  xtRevoke: (d, m) => change(d, m, (r) => S.end(r, 'revoked', now()), 'act.xt.revoked'),
  xtRetry: (d, m) => change(d, m, (r) => S.retry(r, now()), 'act.xt.retried'),
  xtRenew: (d, m) => change(d, m, (r) => S.renew(r, now()), 'act.xt.renewed'),
  // simulated samples: one run per case. from: the run whose pinned draft is tested again; again: the run this one repeats
  stRun(d, { project, caseIds, filesId, from, again, standIn = false }) {
    const p = d.projects[project];
    if (!p) return { error: w('xt.no.gone') };
    const at = now(), made = [];
    const old = from ? runById(d, project, from) : null;
    for (const caseId of caseIds) {
      const files = caseIds.length > 1 || !filesId ? filesFor(d, p, caseId) : filesId;
      const lacks = sampleLacks(d, p, { caseId, filesId: files, from: old?.pin });
      const tools = lacks.filter((l) => l.kind === 'tool');
      if (lacks.length > tools.length || (tools.length && !standIn)) return { error: lacks.map((l) => l.text).join(' ') };
      const pin = makePin(d, p, { caseId, filesId: files, from: old?.pin }, at);
      if (pin.error) return { error: pin.error.map((x) => w(x.key, x.vars)).join(' ') };
      delete pin.example; delete pin.standIn;
      if (tools.length) pin.standIn = [...new Set(tools.map((l) => l.tool))];
      made.push(pin);
    }
    const ids = made.map((pin) => {
      d.testSeq = (d.testSeq ?? 0) + 1;
      const run = newSample(d, { id: S.runId(d.testSeq), pin, by: d.me, at, again });
      (d.testRuns ??= []).push(run);
      log(d, run, 'act.st.started', { case: pin.case.id });
      return run.id;
    });
    return { ...none, ids, id: ids[0] };
  },
  stStop: (d, m) => change(d, m, (r) => S.stop(r, now()), 'act.st.stopped'),

  // a case, written or changed: the set gets a new version, every run keeps the one it had
  caseSave(d, { project, id, value, proposal }) {
    const p = d.projects[project];
    if (!mayEdit(d, p)) return { error: w('xt.no.role') };
    if (!value.name?.trim() || !value.input?.trim() || !value.expected?.trim()) return { error: w('cs.no.fields') };
    let set = setOf(d, p);
    if (!set) set = d.tests[`t-${project}`] = { id: `t-${project}`, project, runs: [], versions: [] };
    const last = setLatest(set), cases = structuredClone(last?.cases ?? []);
    const i = id ? cases.findIndex((c) => c.id === id) : -1;
    if (id && i < 0) return { error: w('cs.no.gone') };
    const nid = id ?? nextCaseId(set, p);
    const before = i >= 0 ? cases[i] : null;
    const next = { ...before, id: nid, ...clean(value) };
    if (before && before.input !== next.input) delete next.got; // the sample output belongs to the input it was written for
    if (before && JSON.stringify(before) === JSON.stringify(next)) return { same: true };
    if (before) cases[i] = next; else cases.push(next);
    const change = before ? w(before.expected !== next.expected || JSON.stringify([before.stay, before.cut]) !== JSON.stringify([next.stay, next.cut]) ? 'cs.ch.expected' : 'cs.ch.changed', { id: nid }) : w('cs.ch.added', { id: nid });
    set.versions.push({ v: (last?.v ?? 0) + 1, at: now(), by: d.me, change, cases, ...(last?.retired ? { retired: last.retired } : {}) });
    if (proposal) d.caseProposals = (d.caseProposals ?? []).filter((x) => x.id !== proposal);
    logText(d, project, w('act.cs.saved', { change, v: set.versions.at(-1).v }), { kind: 'case', id: nid });
    return { ...none, id: nid, v: set.versions.at(-1).v };
  },
  caseDismiss(d, { project, id }) {
    d.caseProposals = (d.caseProposals ?? []).filter((x) => !(x.id === id && x.project === project));
    return none;
  },
  evalSave(d, { project, id, params, map, cases }) {
    const p = d.projects[project], e = evaluatorsOf(d, p, now()).find((x) => x.id === id);
    if (!mayEdit(d, p)) return { error: w('xt.no.role') };
    if (!e) return { error: w('ev2.gone') };
    const last = e.versions.at(-1), next = { params, map, cases: cases ?? null };
    if (JSON.stringify([last.params, last.map, last.cases]) === JSON.stringify([next.params, next.map, next.cases])) return { same: true };
    const what = [JSON.stringify(last.params) !== JSON.stringify(params) ? w('ev2.ch.params') : null, JSON.stringify(last.map) !== JSON.stringify(map) ? w('ev2.ch.map') : null, JSON.stringify(last.cases) !== JSON.stringify(next.cases) ? w('ev2.ch.cases') : null].filter(Boolean).join(', ');
    e.versions.push({ v: last.v + 1, at: now(), by: d.me, change: what, ...next, ...(last.off ? { off: true } : {}) });
    logText(d, project, w('act.ev2.saved', { name: e.name, v: last.v + 1, what }), { kind: 'evaluator', id });
    return { ...none, v: last.v + 1 };
  },
  // a knowledge test: the question is a setting, every run of it a record
  ktSave(d, { project, id, q, expect, answer = '' }) {
    const p = d.projects[project], list = questionsOf(d, p);
    if (!mayEdit(d, p)) return { error: w('rm.no.role') };
    if (!q?.trim()) return { error: w('br.no.question') };
    const nid = id ?? `Q-${String(Math.max(0, d.questionSeq?.[project] ?? 0, ...list.map((x) => Number(x.id.slice(2)))) + 1).padStart(2, '0')}`;
    if (id && !list.some((x) => x.id === id)) return { error: w('br.no.gone') };
    const next = { ...(list.find((x) => x.id === nid) ?? { id: nid, by: d.me }), q: q.trim(), expect };
    if (expect.kind === 'note') delete next.sources;
    if (answer.trim()) next.answer = answer.trim(); else delete next.answer;
    (d.brainQuestions ??= {})[project] = id ? list.map((x) => (x.id === id ? next : x)) : [...list, next];
    (d.questionSeq ??= {})[project] = Math.max(d.questionSeq?.[project] ?? 0, Number(nid.slice(2)));
    return { label: w(id ? 'undo.kt.changed' : 'undo.br.question', { id: nid }), id: nid };
  },
  ktRun(d, { project, ids }) {
    const p = d.projects[project], at = now();
    if (!mayEdit(d, p)) return { error: w('rm.no.role') };
    const made = questionsOf(d, p).filter((q) => ids.includes(q.id) && !q.retired).map((q) => { d.askSeq = (d.askSeq ?? 0) + 1; const r = runQuestion(d, p, q, { seq: d.askSeq, by: d.me, at }); (d.asks ??= []).push(r); return r.id; });
    return made.length ? { ...none, ids: made } : { error: w('br.no.gone') };
  },
  xtReview: (d, m) => change(d, m, (r) => S.review(r, { by: m.by, decision: m.decision, reason: m.reason?.trim() }, now()), m.decision === 'changes' ? 'act.xt.changes' : 'act.xt.accepted'),
};
