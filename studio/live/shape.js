// What the server says (GET /api/studio/world and /api/ai/runtime) → the shape the pages of the preview read (fixtures/index.js makes the same one). A collection the server has nothing for is empty: nothing is added that the server did not say. No DOM: tested without a browser.
import { nodeTypes } from '../fixtures/nodeTypes.js';
import { MODELS, AGENT_TOOLS } from '../fixtures/agents.js';
import { changesOf, idsOf, toGraph } from './map.js';
import { knowledge } from './knowledge.js';
import { agentStanding, nameOf, toolStandingOf } from './standing.js';
import { lackWords, rowWords, say, toolName } from './english.js';
import { shortTitle } from '../context/talk.js';

const initials = (name) => String(name ?? '?').split(/\s+/).filter(Boolean).map((x) => [...x][0]).slice(0, 2).join('').toUpperCase() || '?';
/** one word for where a project stands: a proposal waits, a draft, or nothing yet */
export const stateOf = (p) => (p.unread ? 'unread' : p.thread.some((x) => x.type === 'proposal' && x.state === 'open' && !x.stale) ? 'proposal' : !p.draft.steps.length ? 'empty' : 'draft');
/** how the steps of this project are drawn: a tool step of an app names the tool the server has, or the one that is asked for */
export const asOf = (x) => ({ app: x.kind === 'app', toolId: (t) => (String(t).startsWith('wanted:') ? `${x.id}/${t}` : t) });
const ROLE = { owner: 'owner', builder: 'editor' }, DECIDED = { open: 'open', applied: 'applied', discarded: 'declined', undone: 'declined', closed: 'outdated' };
// the lines of the canvas are numbered as the preview numbers them; a line the draft gains later takes the next number
const numbered = (g) => ({ ...g, edges: g.edges.map((e, i) => ({ ...e, id: `e${i + 1}` })) });
export const threadId = (project) => `th-${project}`;

const FAILED = { state: 'failed', error: { what: 'No proposal came of it', why: 'Where each fault came from says why.' } };
/** one run of an agent as a row of the pages */
const runOf = (id, s, thread, project, at, input) => ({ id, live: true, thread, project, agent: 'architect', agentName: nameOf(s), version: String(s.version), model: s.model, input, history: 0, context: [], budget: null, startedAt: at, endedAt: null, state: 'done', error: null, events: [], simulated: s.evidence === 'simulated', usage: s.spent ?? null, source: s });
/** the talk the server keeps of a project → one thread of the Agent Playground, and a run row for each answer of the Architect. idOf: a name in the server's words → the person of the pages */
function talkOf(x, id, me, idOf) {
  const items = [], runs = [];
  const as = asOf(x);
  for (const m of x.thread) {
    const mine = m.who === 'person', run = m.run ? String(m.run) : null, at = m.at ?? x.createdAt, s = m.source;
    if (run && s && !runs.some((r) => r.id === run)) runs.push(runOf(run, s, id, x.id, at, items.findLast((i) => i.who === me)?.text ?? ''));
    if (m.type === 'failed') { const r = runs.find((y) => y.id === run); if (r) Object.assign(r, FAILED); items.push({ id: m.id, type: 'msg', who: 'agent', at, text: '', state: 'failed', run, replyTo: items.at(-1)?.id ?? null, simulated: s?.evidence === 'simulated', attachments: [], error: { kind: 'tool', what: 'No answer came', why: say(m.text), todo: 'Your words are kept. Nothing was changed.' }, live: m }); continue; }
    if (m.type !== 'proposal') { items.push({ id: m.id, type: 'msg', who: mine ? me : 'agent', at, text: m.text, state: 'done', run: mine ? null : run, simulated: !mine && s?.evidence === 'simulated', attachments: (m.files ?? []).map((name) => ({ name })), ...(mine ? { mode: m.ask ? 'ask' : 'propose', refs: m.about ? [{ kind: 'node', id: m.about.id, name: m.about.name }] : [] } : { live: m }) }); continue; }
    const y = { ...m, ...changesOf(m.before, m.after, m.canvas?.before ?? x.canvas, as, m.canvas?.after ?? x.canvas, (ref) => m.fill?.words.find((q) => q.id === ref)?.name ?? ref), wrong: m.wrong.map((b) => lackWords(b, m.after)), ticks: m.ticks.map((t) => ({ ...t, words: rowWords(t) })), refused: m.refused.map(rowWords) }, by = idOf(m.by);
    if (m.text) items.push({ id: `${m.id}-said`, type: 'msg', who: 'agent', at, text: m.text, state: 'done', run, simulated: s?.evidence === 'simulated', live: m });
    items.push({ id: m.id, type: 'proposal', at, run, title: m.title ?? 'A change of the draft', changes: y.changes, view: y.view, base: null, state: DECIDED[m.state] ?? m.state, appliedBy: by, appliedAt: m.decidedAt, decidedBy: by, decidedAt: m.decidedAt, live: y });
  }
  return { items, runs };
}

/** the inputs a case fills in by words: a file is chosen when a job is sent */
export const wordFields = (draft) => (draft?.fields ?? []).filter((f) => f.kind !== 'file');
const filled = (f, x) => (f.kind === 'choice' ? (f.options ?? []).find(([id]) => id === x)?.[1] ?? x : x);
/** the cases the server keeps in the draft → the case set of Testing. The words a right answer must have, or must not have, are said beside it. own: the row itself, for the form */
/** the files of a case beside its words; the words already name the file when there is nothing else */
const withFiles = (words, c) => [words, ...Object.values(c.files ?? {}).map((f) => f.name).filter((n) => n !== words)].filter(Boolean).join('\n');
const caseOf = (fields) => (c) => ({ id: c.id, name: c.name, input: withFiles(c.input && fields.length > 1 && !c.edge ? fields.filter((f) => String(c.input[f.id] ?? '').trim()).map((f) => `${f.name}: ${filled(f, c.input[f.id])}`).join('\n') : c.given ?? '', c), expected: [c.edge ? (c.want === 'reject' ? 'The length check refuses it' : 'The length check lets it through') : c.want === 'ask' ? 'Asks back' : c.want === 'reject' ? 'Stops without an answer' : '', c.expect, ...(c.must ?? []).map((x) => `Must have: ${x}`), ...(c.not ?? []).map((x) => `Must not have: ${x}`)].filter(Boolean).join('\n'), critical: c.important === true, tags: [], own: c });
function setOfCases(x) {
  const all = x.draft.cases ?? [], one = caseOf(wordFields(x.draft));
  return all.length ? { id: `t-${x.id}`, project: x.id, runs: [], versions: [{ v: 1, at: all.map((c) => c.at).filter(Boolean).sort().at(-1) ?? x.createdAt, by: x.owner, change: 'first', cases: all.filter((c) => !c.off).map(one), retired: all.filter((c) => c.off).map(one) }] } : null;
}

/** the tools an app of this company may name: those the server has, and one that a step asks for and nobody made yet. Approved is said only of one that a person registered or allowed */
function toolsOf(tools, x, co) {
  if (x.kind !== 'app') return;
  const row = (id, name, more) => (tools[id] ??= { id, kind: 'tool', name, version: null, versions: [], owner: null, purpose: '', scope: { level: 'platform' }, source: { kind: 'registry' }, ...more });
  for (const t of x.tools ?? []) if (t.sort !== 'wanted') row(t.id, toolName(t.id, t.name), { ...toolStandingOf(t), here: true, io: { in: t.in.map((name) => ({ name, type: 'any', required: true })), out: { name: t.outs.join(', ') || 'result', type: 'any' } } });
  for (const s of x.draft.steps) if (String(s.tool ?? '').startsWith('wanted:')) row(`${x.id}/${s.tool}`, s.wanted?.name ?? s.name, { status: 'proposed', proposedIn: x.id, purpose: s.wanted?.purpose ?? '', scope: { level: 'project', id: x.id }, ...(s.wanted ? { io: { in: (s.wanted.inputs ?? []).map((i) => ({ name: i.name, type: 'any', required: i.must === true })), out: { name: (s.wanted.outputs ?? []).map((o) => o.name).join(', ') || 'result', type: 'any' } } } : {}) });
}

export function shape(world, ai, know = null, choices = null) {
  const co = world.company.id, people = {}, add = (id, name) => { if (id != null && !people[id]) people[id] = { id, name: name ?? 'Unknown', title: id === world.me.id ? 'Engineer' : '', initials: initials(name), companies: id === world.me.id ? [co] : [] }; };
  add(world.me.id, world.me.name); people.agent = { id: 'agent', name: 'Architect', title: '', initials: 'A', companies: [] };
  for (const x of world.projects) { add(x.owner, x.ownerName); for (const [who, name] of Object.entries(x.approvers ?? {})) add(Number(who), name); for (const e of x.edits?.lines ?? []) add(e.by, e.name); if (x.edits?.last) add(x.edits.last.by, x.edits.last.name); if (x.archived) add(x.archived.by, x.archived.name); for (const e of x.moves ?? []) add(e.by, e.name); }
  const idOf = (name) => Object.values(people).find((x) => x.name === name)?.id ?? world.me.id, projects = {}, graphs = {}, graphBase = {}, threads = {}, agentRuns = [], activity = [], tests = {}, tools = {}, line = (project, id, at, who, kind, text, ref) => activity.push({ id: `act-${project}-${id}`, project, at, who, kind, text, ref });
  for (const x of world.projects) {
    const g = `g-${x.id}`, tid = threadId(x.id), talk = talkOf(x, tid, world.me.id, idOf), titleOf = (items) => { const i = items.find((y) => y.who === world.me.id); return shortTitle(i?.text, x.name); };
    // a thread that was deleted leaves the list and nothing else: what was applied from it, and how the project began, stay as they were
    const gone = (x.gone ?? []).map((q) => ({ ...q, ...talkOf({ ...x, thread: q.thread }, q.id, world.me.id, idOf) })), said = [...gone.flatMap((q) => q.items), ...talk.items], applied = said.filter((i) => i.type === 'proposal' && i.state === 'applied'), first = said.find((i) => i.who === world.me.id);
    for (const q of gone) { add(q.by, q.name); agentRuns.push(...q.runs); if (q.items.length) threads[q.id] = { id: q.id, project: x.id, title: titleOf(q.items), createdAt: q.items[0].at, createdBy: world.me.id, updatedAt: q.items.at(-1).at, setup: null, draft: '', attach: [], items: q.items, deleted: true, deletedAt: q.at, deletedBy: q.by }; }
    graphs[g] = { id: g, project: x.id, version: 'draft', ...numbered(toGraph(x.draft, x.canvas, asOf(x))), savedAt: x.edits?.last?.at ?? applied.at(-1)?.appliedAt ?? null, savedBy: x.edits?.last?.by ?? applied.at(-1)?.appliedBy ?? null, versions: [{ id: 'draft', label: 'Draft', savedAt: null }] };
    // what the draft is compared with: the agent's first draft where it began with one, else the empty start. A project with a version, or one nobody has changed here, has nothing to be compared with yet
    const begun = [...(x.gone ?? []).flatMap((q) => q.thread), ...x.thread].find((i) => i.type === 'proposal' && i.state === 'applied' && !i.before?.steps?.length && i.after)?.after, touched = x.edits?.past.length || x.edits?.lines.length || x.edits?.future.length;
    graphBase[g] = { label: null, kind: touched && !begun && !x.version ? 'blank' : 'agent', graph: touched && !x.version ? (begun ? numbered(toGraph(begun, null, asOf(x))) : { nodes: [], edges: [], groups: [] }) : { nodes: graphs[g].nodes, edges: graphs[g].edges, groups: graphs[g].groups } };
    toolsOf(tools, x, co);
    if (talk.items.length) threads[tid] = { id: tid, project: x.id, title: titleOf(talk.items), createdAt: talk.items[0].at, createdBy: world.me.id, updatedAt: talk.items.at(-1).at, setup: null, draft: '', attach: [], items: talk.items, deleted: false };
    agentRuns.push(...talk.runs, ...(x.failed ?? []).filter((r) => r.source && !talk.runs.some((y) => y.id === r.id)).map((r) => ({ ...runOf(r.id, r.source, tid, x.id, r.at, 'No proposal came of this press.'), ...FAILED }))); const set = setOfCases(x); if (set) tests[set.id] = set;
    line(x.id, 'made', x.createdAt, x.owner, 'change', first ? 'Started from words' : 'Started a blank project', first ? { kind: 'thread' } : { kind: 'settings' });
    for (const i of applied) line(x.id, i.id, i.appliedAt ?? i.at, i.appliedBy, 'change', `Applied: ${i.title}`, { kind: 'canvas' });
    for (const e of x.edits?.lines ?? []) line(x.id, `e${e.id}`, e.at, e.by, 'change', e.text, e.ref ?? { kind: 'canvas' });
    for (const e of x.moves ?? []) line(x.id, `m${e.id}`, e.at, e.by, 'change', e.text, e.ref ?? { kind: 'settings' });
    projects[x.id] = {
      id: x.id, ...(x.archived ? { archived: true, archivedAt: x.archived.at, archivedBy: x.archived.by } : {}), mode: x.kind === 'app' ? 'app' : 'workflow', company: co, name: x.name, goal: x.goal || x.about, description: x.about, owner: x.owner, createdAt: x.createdAt, roles: { ...(x.owner != null ? { [x.owner]: 'owner' } : {}), [world.me.id]: x.owner === world.me.id ? 'owner' : ROLE[x.role] ?? 'viewer' }, agent: 'architect', graph: g, files: Object.fromEntries(graphs[g].nodes.filter((n) => n.file).map((n) => [n.file, null])), versions: [], activeVersion: null, approval: null, deployment: null, tests: null,
      thread: talk.items.length ? { id: tid, started: talk.items[0].at, via: 'prompt', messages: talk.items.filter((i) => i.type === 'msg').map((i) => ({ who: i.who, at: i.at, text: i.text, simulated: i.simulated })), reply: '', missing: [] } : { started: x.createdAt, via: 'blank', messages: [], reply: '', missing: [] },
      live: { versions: x.versions ?? null, steps: x.draft.steps, outputs: x.draft.outputs ?? [], mark: x.mark ?? null, ran: x.ran ?? { rows: [], of: 0 }, tests: x.tests ?? [], sessions: x.sessions ?? [], spent: x.spent ?? null, use: x.use ?? null, fields: wordFields(x.draft), files: (x.draft?.fields ?? []).filter((f) => f.kind === 'file'), knows: know?.project === x.id, print: x.print, talk: x.talk ?? '', owners: x.owners ?? null, asking: x.asking, busy: x.busy, now: x.busy && x.now ? { ...x.now, by: idOf(x.now.by) } : null, setup: x.setup === true, version: x.version, cases: x.draft.cases?.length ?? 0, unread: x.unread ? say(x.unread) : null, state: stateOf(x), lacks: x.lacks?.map((r) => ({ ...r, node: r.step })) ?? null, found: (x.found ?? []).map((b) => ({ field: b.field, person: b.person === true, node: b.step ?? idsOf(x.draft)[b.code === 'output-unsourced' ? 'outputs' : 'fields'].get(b.field) ?? null, code: b.code, text: lackWords(b, x.draft) })) },
    };
  }
  const at = ai?.positions?.find((q) => q.position === 'architect') ?? null, stand = agentStanding(world.agents?.architect), v = stand.v;
  Object.assign(AGENT_TOOLS, { read_project: { name: 'Read project', what: 'Reads the goal and the draft workflow of this project. Read only.' }, propose_change: { name: 'Propose a change', what: 'Writes a change to the draft. Nothing changes until a person presses Apply.' } });
  if (at) MODELS[at.model] = { id: at.model, name: at.model };
  for (const r of agentRuns) MODELS[r.model] ??= { id: r.model, name: r.model };
  MODELS['—'] = { id: '—', name: 'Not known' };
  const agentLib = { architect: { id: 'architect', name: stand.name, from: stand.from, role: 'Plans, explains and changes the draft workflow of a project.', versions: [{ v, state: stand.ok ? 'approved' : 'none', inUse: stand.ok, stand, model: at?.model ?? '—', instructions: stand.builtIn ? `The instructions of version ${v} come with dotline. They are read in Platform Admin.` : `The instructions belong to version ${v} of the agent. They are kept and read in Platform Admin.`, skills: [], tools: ['read_project', 'propose_change'], budget: { tokens: null, usd: null, toolCalls: null }, approvedBy: null, approvedAt: null }] } };
  // who wrote a version is a name on the server: one that is nobody here is still that name, never the person who looks
  const writer = (name) => { if (!name) return null; const known = Object.values(people).find((x) => x.name === name); if (known) return known.id; add(`by-${name}`, name); return `by-${name}`; };
  const known = know ? knowledge(know.project, know.notes, know.skills, writer) : { brain: {}, skills: {} };
  return {
    live: true, me: world.me.id, operator: world.me.operator, company: co, companies: [{ id: co, name: world.company.name }], people, order: world.projects.map((x) => x.id), projects, graphs, graphBase, nodeTypes, threads, agentRuns, agentLib, activity, pretend: world.pretend,
    agents: { architect: { id: 'architect', name: stand.name, version: v, from: stand.from, approvedBy: null, stand } },
    tools, tests, runs: [], skills: known.skills, brain: known.brain, files: {}, wfRuns: [], testRuns: [], evaluators: {}, caseProposals: [], asks: [], brainQuestions: {}, validations: {}, seq: 0,
    choices, ai: at ? { ready: at.ready === true, why: at.code ? at.reason : null, code: at.code ?? null, model: at.model, version: at.version, effort: at.effort } : { ready: false, why: ai?.refused ?? 'The server did not say which AI answers here.', code: ai?.code ?? 'unread', model: null },
  };
}
