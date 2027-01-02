// One state for the whole preview, kept in localStorage under one versioned key.
// state.data: the demo world (projects, graphs, tests, runs, activity). Every change is a named action; most can be undone.
// state.ui: how the person looks at it (theme, folded menu, place in the list). Not undoable.
import { seed, DATA_VERSION } from './fixtures/index.js';
import { w } from './words.js';
import { pgActions } from './playground/actions.js';
import { wfActions, upgradeData } from './workflow/actions.js';
import { skillFromFile, parseRef } from './resources.js';
import { DEFAULT_MODE, MODES } from './mode.js';
import { draftFromSkill } from './start/draft.js';
import { testActions } from './testing/actions.js';
import { brainActions } from './brain/actions.js';
import { attachToSlot } from './skills/files.js';
import { evaluatorsOf } from './testing/seed.js';
import { readKept } from './before.js';

export const KEY = `dotline.studio-preview.v${DATA_VERSION}`;
const UNDO_DEPTH = 20;
const GRAPH_DEPTH = 60; // edits of a graph keep only the graph before and after, so many more of them fit

const freshUi = () => ({ theme: null, menuFolded: false, list: { q: '', state: 'active', sort: 'urgency', focus: null, scroll: 0 }, menuGroups: {}, pg: { panel: true, tab: 'setup', threadsFolded: false, last: {} }, cv: { dir: 'lr', palette: null, views: {} } });

// what was saved with the made-up companies and person of before gets the neutral names; ids and everything else stay
const NAMES = [['Baan Lamai Living', 'Demo Workspace'], ['Rimnam Clinic', 'Demo Workspace B'], ['Arisa Kittipong', 'Demo User'], ['"initials":"AK"', '"initials":"DU"'],
  ['Home furniture, Bangkok · 3 teams use dotline', 'Video, shop and support workflows'], ['Outpatient clinic group, Chiang Mai', 'Reminders and result summaries'],
  ['Baan Lamai voice for replies', 'Voice for replies'], ['Rimnam patient privacy rules', 'Patient privacy rules']];
export const neutral = (raw) => NAMES.reduce((s, [a, b]) => s.replaceAll(a, b), raw);

function load() {
  try {
    const raw = readKept(KEY);
    if (!raw) return null;
    const s = JSON.parse(neutral(raw));
    if (s?.data?.version !== DATA_VERSION) return null;
    // demo data saved before the workflow canvas lacks inputs, outputs, loop settings and the saved baseline: added here
    upgradeData(s.data, seed);
    return { data: s.data, ui: { ...freshUi(), ...s.ui, list: { ...freshUi().list, ...s.ui?.list }, pg: { ...freshUi().pg, ...s.ui?.pg }, cv: { ...freshUi().cv, ...s.ui?.cv } }, past: s.past ?? [], future: s.future ?? [] };
  } catch { return null; }
}

let state = load() ?? { data: seed(), ui: freshUi(), past: [], future: [] };
const listeners = new Set();

function save() {
  try { localStorage.setItem(KEY, JSON.stringify(state)); } catch { /* full or blocked: the preview goes on in memory */ }
}
save();

export const getState = () => state;
export const data = () => state.data;
export const ui = () => state.ui;
export function subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); }
function emit(change) { for (const fn of [...listeners]) fn(change); }

const now = () => new Date().toISOString();
function log(d, project, kind, text, ref) {
  d.seq += 1;
  d.activity.push({ id: `act-${d.seq}`, project, at: now(), who: d.me, kind, text, ref });
}
const mayArchive = (d, p) => ['owner', 'editor'].includes(p.roles?.[d.me]);
const nameOf = (d, id) => d.people[id]?.name ?? id;

// Each action changes a copy of data and returns { label } (what the Undo toast says), or { label, undo: false }.
const actions = {
  attachFile(d, { project, slot, name, size }) {
    const p = d.projects[project];
    p.files[slot] = { name, size, addedAt: now(), addedBy: d.me };
    attachToSlot(d, p, slot); // the same file as an item of the catalogue, or its next version
    const missing = p.thread?.missing?.find((m) => m.slot === slot);
    if (missing) { missing.state = 'attached'; missing.as = name; }
    const node = d.graphs[p.graph]?.nodes.find((n) => n.file === slot);
    log(d, project, 'file', w('act.attached', { name }), node ? { kind: 'step', id: node.id } : { kind: 'file', id: slot });
    return { label: w('undo.attached', { name }) };
  },
  detachFile(d, { project, slot }) {
    const p = d.projects[project];
    const name = p.files[slot]?.name;
    p.files[slot] = null;
    log(d, project, 'file', w('act.detached', { name }), { kind: 'file', id: slot });
    return { label: w('undo.detached', { name }) };
  },
  editGoal(d, { project, goal }) {
    d.projects[project].goal = goal;
    log(d, project, 'change', w('act.goal'), { kind: 'goal' });
    return { label: w('undo.goal') };
  },
  saveSettings(d, { project, name, description, owner }) {
    const p = d.projects[project];
    const changed = [];
    if (p.name !== name) changed.push(w('settings.f.name').toLowerCase());
    if (p.description !== description) changed.push(w('settings.f.description').toLowerCase());
    if (p.owner !== owner) {
      changed.push(w('settings.f.owner').toLowerCase());
      if (p.roles[p.owner] === 'owner') p.roles[p.owner] = 'editor';
      p.roles[owner] = 'owner';
    }
    Object.assign(p, { name, description, owner });
    log(d, project, 'change', w('act.settings', { what: changed.join(', ') || '—' }), { kind: 'settings' });
    return { label: w('undo.settings') };
  },
  archive(d, { project }) {
    const p = d.projects[project];
    if (!mayArchive(d, p)) return { error: w('list.archiveNo') };
    Object.assign(p, { archived: true, archivedAt: now(), archivedBy: d.me });
    log(d, project, 'change', w('act.archived'), { kind: 'settings' });
    return { label: w('undo.archived', { name: p.name }) };
  },
  restore(d, { project }) {
    const p = d.projects[project];
    if (!mayArchive(d, p)) return { error: w('list.archiveNo') };
    p.archived = false;
    log(d, project, 'change', w('act.restored'), { kind: 'settings' });
    return { label: w('undo.restored', { name: p.name }) };
  },
  remind(d, { project }) {
    const p = d.projects[project];
    p.approval.remindedAt = now();
    log(d, project, 'approval', w('act.reminded', { name: nameOf(d, p.approval.reviewer) }), { kind: 'approval' });
    return { label: w('undo.reminded') };
  },
  createProject(d, { id, mode = DEFAULT_MODE, company, name, goal, via, prompt, skill, owner, reviewer, missing, answer }) {
    const graph = `g-${id}`;
    d.graphs[graph] = { id: graph, project: id, version: 'draft', nodes: [], edges: [], groups: [], versions: [{ id: 'draft', label: 'Draft', savedAt: null }] };
    if (d.graphBase) d.graphBase[graph] = { label: null, kind: 'blank', graph: { nodes: [], edges: [], groups: [] } };
    const roles = { [owner]: 'owner' };
    if (owner !== d.me) roles[d.me] = 'editor';
    if (reviewer) roles[reviewer] = 'reviewer';
    const messages = [];
    if (via !== 'blank') {
      messages.push({ who: d.me, at: now(), text: prompt || w('start.skillMessage'), attachment: skill?.fileName });
      messages.push({ who: 'agent', at: now(), simulated: true, text: answer });
    }
    d.projects[id] = {
      id, mode, company, name, goal, description: '', owner, createdAt: now(), roles, agent: 'architect', graph,
      files: {}, versions: [], activeVersion: null, approval: null, deployment: null, tests: null,
      thread: { started: now(), via, skillName: skill?.fileName, skillRef: skill?.text ? skillFromFile(d, { id: `${id}-skill`, project: id, name: skill.parsed?.name || skill.fileName, fileName: skill.fileName, text: skill.text, by: d.me, at: now() }) : undefined, skill: skill?.parsed, messages, reply: '', missing: missing ?? [] },
    };
    // Build Workflow: the Architect drafts from the Skill at once, with the project's own test files and proposed cases
    const drafted = MODES[mode].contract && skill?.text ? draftFromSkill({ project: id, skill: parseRef(d.projects[id].thread.skillRef), text: skill.text, who: reviewer || owner, whoName: nameOf(d, reviewer || owner) }) : null;
    if (drafted) {
      Object.assign(d.graphs[graph], drafted.graph);
      d.graphBase[graph] = { label: null, kind: 'agent', graph: structuredClone(drafted.graph) };
      Object.assign(d.projects[id], { files: drafted.files, testKind: drafted.kind, ...(drafted.testFiles ? { testFiles: drafted.testFiles } : {}) });
      d.caseProposals = [...(d.caseProposals ?? []).filter((x) => x.project !== id), ...drafted.proposals.map((x) => ({ ...x, at: now() }))];
      evaluatorsOf(d, d.projects[id], now());
    }
    d.order.unshift(id);
    d.company = company;
    // the start thread is the project's first thread of the Agent Playground: the same messages, talking on happens there
    if (via !== 'blank') {
      const th = { id: `th-${id}-start`, project: id, title: w('pg.startTitle'), createdAt: now(), createdBy: d.me, updatedAt: now(), setup: null, draft: '', attach: [], items: [], deleted: false };
      d.seq += 1; th.items.push({ id: `m-${d.seq}`, type: 'msg', who: d.me, at: now(), text: messages[0].text, attachments: skill?.fileName ? [{ name: skill.fileName, kind: 'SKILL.md', size: skill.size ?? null }] : [] });
      d.seq += 1; th.items.push({ id: `m-${d.seq}`, type: 'msg', who: 'agent', at: now(), text: answer, state: 'done', simulated: true, run: null, ...(drafted ? { coverage: true } : {}) });
      d.threads[th.id] = th;
      d.projects[id].thread.id = th.id;
    }
    log(d, id, 'change', w(via === 'skill' ? 'act.createdSkill' : via === 'blank' ? 'act.createdBlank' : 'act.createdPrompt', { name: skill?.fileName ?? '' }), { kind: via === 'blank' ? 'settings' : 'thread' });
    return { label: w('undo.created', { name }) };
  },
  missingState(d, { project, index, state: to, file }) {
    const m = d.projects[project].thread.missing[index];
    m.state = to;
    if (file) { m.as = file.name; m.size = file.size; }
    log(d, project, 'file', w(to === 'attached' ? 'act.attached' : 'act.later', { name: file?.name ?? m.name }), { kind: 'thread' });
    return { label: w(to === 'attached' ? 'undo.attached' : 'undo.later', { name: file?.name ?? m.name }) };
  },
  threadReply(d, { project, text }) {
    const p = d.projects[project];
    p.thread.reply = text;
    const th = d.threads?.[p.thread.id];
    if (th) th.draft = text; // the start page and the Playground keep the same unsent words
    return { label: '', undo: false };
  },
  ...pgActions,
  ...wfActions,
  ...testActions,
  ...brainActions,
  rememberCompany(d, { company }) {
    d.company = company;
    return { label: '', undo: false };
  },
};

export function dispatch(type, payload = {}) {
  const fn = actions[type];
  if (!fn) throw new Error(`No action ${type}`);
  const before = state.data;
  const draft = structuredClone(before);
  const out = fn(draft, payload);
  if (out.error || out.same) return out; // refused, or nothing changed: no state, no entry
  // an action that says how to take itself back keeps that (inverse) instead of the whole data before it;
  // an edit of a graph keeps that graph before and after (and its activity line), small enough to keep many and to redo exactly
  let entry;
  if (out.graph) entry = { label: out.label, type, graph: out.graph, before: structuredClone(before.graphs[out.graph]), after: structuredClone(draft.graphs[out.graph]), act: out.actId ? draft.activity.find((a) => a.id === out.actId) : null };
  else if (out.inverse) entry = { label: out.label, type, payload, inverse: out.inverse };
  else entry = { label: out.label, type, payload, data: lean(before) };
  const past = out.undo === false ? state.past : trim([...state.past, entry]);
  state = { ...state, data: draft, past, future: out.undo === false ? state.future : [] };
  save();
  emit({ type, label: out.label, undoable: out.undo !== false, payload, out });
  return out;
}
// test runs are the heaviest records and an undo never takes them back, so the kept copies go without them
const lean = (d) => { const { testRuns, wfRuns, ...rest } = d; return rest; };
// whole-data entries are heavy: at most UNDO_DEPTH of them; graph entries up to GRAPH_DEPTH
function trim(list) {
  let heavy = 0;
  const keep = [];
  for (let i = list.length - 1; i >= 0 && keep.length < GRAPH_DEPTH; i--) {
    if (list[i].data) { if (heavy >= UNDO_DEPTH) continue; heavy++; }
    keep.unshift(list[i]);
  }
  return keep;
}

export const canUndo = () => state.past.length > 0;
export const undoLabel = () => state.past.at(-1)?.label ?? '';
export const canRedo = () => (state.future ?? []).length > 0;
export const redoLabel = () => state.future?.at(-1)?.label ?? '';
// the names of the last changes, newest first (the canvas shows them under its undo and redo)
export const history = (n = 8) => ({ past: state.past.slice(-n).reverse().map((e) => e.label), future: (state.future ?? []).slice(-n).reverse().map((e) => e.label) });
// Conversations are records: undoing an earlier change (an attached file, a goal) never takes back messages, runs or decisions
// written since. A thread's own undoable changes (delete, apply a proposal) carry their inverse.
const RECORDS = ['threads', 'agentRuns', 'facts', 'seq', 'wfRuns', 'validations', 'testRuns', 'testSeq', 'testExamples', 'tests', 'evaluators', 'caseProposals', 'asks', 'askSeq'];
// words typed into a note or a Skill since then are nobody's undo: a working draft on the same version stays
function keepDrafts(data, now) {
  for (const k of ['brain', 'skills']) for (const [id, it] of Object.entries(data[k] ?? {})) {
    const x = now[k]?.[id];
    if (x?.draft && !x.draft.proposed && !it.draft && x.versions.length === it.versions.length && x.status === it.status) data[k] = { ...data[k], [id]: { ...it, draft: x.draft } };
  }
}
export function undo() {
  const last = state.past.at(-1);
  if (!last) return null;
  let data;
  if (last.graph) {
    data = { ...state.data, graphs: { ...state.data.graphs, [last.graph]: structuredClone(last.before) } };
    if (last.act) data.activity = state.data.activity.filter((a) => a.id !== last.act.id);
  } else if (last.inverse) {
    data = structuredClone(state.data);
    actions[last.inverse.type](data, last.inverse.payload);
  } else {
    data = { ...last.data };
    for (const k of RECORDS) if (k in state.data) data[k] = state.data[k];
    // a test session stays, so do its activity lines
    data.activity = [...data.activity, ...state.data.activity.filter((a) => ['xtest', 'case', 'evaluator'].includes(a.ref?.kind) && !data.activity.some((b) => b.id === a.id))];
    keepDrafts(data, state.data);
    // a project made since is gone again, so are its threads; a thread of a project still here stays
  }
  state = { ...state, data, past: state.past.slice(0, -1), future: [...(state.future ?? []), last].slice(-GRAPH_DEPTH) };
  save();
  emit({ type: 'undo', label: last.label, entry: last });
  return last.label;
}

// Redo: a graph edit comes back exactly as it was (the graph after it, its activity line); any other change is made again
export function redo() {
  const next = state.future?.at(-1);
  if (!next) return null;
  let data, entry = next;
  if (next.graph) {
    data = { ...state.data, graphs: { ...state.data.graphs, [next.graph]: structuredClone(next.after) } };
    if (next.act) data.activity = [...state.data.activity.filter((a) => a.id !== next.act.id), next.act];
  } else {
    data = structuredClone(state.data);
    const out = actions[next.type]?.(data, next.payload);
    if (!out || out.error) { state = { ...state, future: state.future.slice(0, -1) }; save(); emit({ type: 'redo-failed' }); return null; }
    entry = out.inverse ? { label: next.label, type: next.type, payload: next.payload, inverse: out.inverse } : { label: next.label, type: next.type, payload: next.payload, data: lean(state.data) };
  }
  state = { ...state, data, past: trim([...state.past, entry]), future: state.future.slice(0, -1) };
  save();
  emit({ type: 'redo', label: next.label, entry });
  return next.label;
}

// A change written without drawing the page again (the words of an answer while they stream in). Kept for a reload.
export function writeSilent(fn) {
  fn(state.data);
  save();
}

// silent: kept for the next visit, but nothing on screen has to be drawn again (place in the list, last project)
export function setUi(patch, { silent = false } = {}) {
  state = { ...state, ui: { ...state.ui, ...patch } };
  save();
  if (!silent) emit({ type: 'ui', patch });
}
export function setList(patch, opts) { setUi({ list: { ...state.ui.list, ...patch } }, opts); }

export function resetDemo() {
  state = { data: seed(), ui: { ...freshUi(), theme: state.ui.theme }, past: [], future: [] };
  save();
  emit({ type: 'reset' });
}
