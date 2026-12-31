// What the screens say about a project, worked out from the rows of the demo data every time: state, readiness, blockers, the next action.
// Nothing here is stored; change a row (attach a file, archive) and every screen says the new thing.
import { problemsOf } from './skills/bind.js';
import { w } from './words.js';
import { ago } from './ui/format.js';
import { issuesOf, goalWritten } from './workflow/validate.js';
import { alsoOpen, atRun, byHand, hotOf, toFill } from './workflow/lacks.js';
import { cardRows } from './workflow/card.js';
import { byOwnAi, standOf } from './workflow/stand.js';
import './words.pages.js';
import { setOf, setLatest, setCase, setCases } from './testing/sets.js';
import { resultsToday, rowsOf } from './testing/results.js';
import { runWords } from './runs/words.js';
import { fileSetsOf } from './testing/files.js';
import { revisionOf } from './testing/pins.js';
import { capabilitiesOf } from './testing/capabilities.js';
import { modeOf } from './mode.js';
import { toolOk } from './resources.js';

export const DAY = 86_400_000;
export const person = (d, id) => d.people[id] ?? { id, name: id === 'agent' ? 'Workflow Architect' : id === 'system' ? 'dotline' : id, initials: '··' };
// a short way to say a name; the demo names (“Demo User”) stay whole
export const firstOf = (name) => (/^Demo /.test(name) ? name : name.split(' ')[0]);
export const graphOf = (d, p) => d.graphs[p.graph] ?? { nodes: [], edges: [], groups: [], versions: [] };
export const myRole = (d, p) => p.roles?.[d.me] ?? 'viewer';
export const canEdit = (d, p) => ['owner', 'editor'].includes(myRole(d, p)) && !p.archived;
export const projectsOf = (d, company) => d.order.map((id) => d.projects[id]).filter((p) => p && p.company === company);
export const runsOf = (d, p) => d.runs.filter((r) => r.project === p.id);
// One timeline per project: what people and the agent did, and every run row. Last activity, the list, the strip of facts,
// Recent activity and Last run all read it, so they cannot disagree.
export const activityOf = (d, p) => [
  // an older stored seed carried one run as an activity line; the run row itself now stands for it
  ...d.activity.filter((a) => a.project === p.id && a.ref?.kind !== 'run'),
  ...d.runs.filter((r) => r.project === p.id).map((r) => ({
    id: `run-${r.id}`, project: p.id, at: r.startedAt, who: 'system', kind: 'run',
    text: r.status === 'failed' ? w('act.runFailed', { id: r.id, step: d.graphs[p.graph]?.nodes.find((n) => n.id === r.failedStep)?.name ?? r.failedStep }) : w('act.runOk', { id: r.id, v: r.version }),
    ref: { kind: 'run', id: r.id },
  })),
].sort((a, b) => b.at.localeCompare(a.at));
export const lastActivity = (d, p) => activityOf(d, p)[0]?.at ?? p.createdAt;

export function fileSlots(d, p) {
  const g = graphOf(d, p);
  return Object.entries(p.files ?? {}).map(([slot, file]) => {
    const node = g.nodes.find((n) => n.file === slot);
    const readers = g.nodes.filter((n) => n.uses?.includes(slot) || g.edges.some((e) => e.from === node?.id && e.to === n.id && e.kind !== 'data'));
    return { slot, file, node, readers };
  });
}

export function toolsUsed(d, p) {
  const g = graphOf(d, p);
  return g.nodes.filter((n) => n.tool).map((n) => ({ node: n, tool: d.tools[n.tool] }));
}

// The check of the draft, done by the preview itself (no AI): Validate workflow's two verdicts (workflow/validate.js) as one list
// of problems per step, in the words the Overview, the canvas's marks and the report all use.
export function validate(d, p) {
  if (d.live) return p.live.lacks; // the server's own list, whole
  const g = graphOf(d, p);
  const issues = [];
  if (!g.nodes.length) issues.push({ kind: 'empty', text: w('val.empty') });
  issues.push(...issuesOf(d, p));
  return issues;
}
export const DESIGN_KINDS = (i) => !['empty', 'file', 'tool', 'context', 'noExecutor', 'noApprover'].includes(i.kind);

// The one source of what tests say of a project. The recorded rounds of its case set, and over them the newest decided run of each case
// on today's draft: that run counts instead of the round. A case changed since the round, or never run, is not run: no pass, no fail.
export function testSummary(d, p) {
  const set = setLatest(setOf(d, p));
  if (!set?.cases.length) return null;
  const rounds = [...(setOf(d, p).runs ?? [])].sort((a, b) => a.at.localeCompare(b.at));
  const known = (r, c) => { const was = setCase(d, p, c.id, r.setV ?? 1); return !!was && was.expected === c.expected && was.input === c.input; };
  const counted = (r) => { const cases = setCases(d, p, r.setV ?? 1); return { ...r, total: cases.length, passed: cases.length - r.failed.length, notRun: [] }; };
  const today = resultsToday(d, p), last = rounds.at(-1);
  if (!last && !today.length) return null;
  const history = rounds.map(counted);
  if (today.length || (last && set.cases.some((c) => !known(last, c)))) {
    const of = (c) => today.find((x) => x.case.id === c.id) ?? (last && known(last, c) ? { result: last.failed.includes(c.id) ? 'fail' : 'pass', out: { text: last.gotForFailed?.[c.id] ?? c.got } } : null);
    const all = set.cases.map((c) => ({ c, r: of(c) }));
    const ids = (k) => all.filter((x) => (k ? x.r?.result === k : !x.r)).map((x) => x.c.id);
    history.push({ id: 'today', today: true, at: today.map((x) => x.at).sort().at(-1) ?? set.at, version: w('tst.draft'), setV: set.v, failed: ids('fail'), notRun: ids(null), passed: ids('pass').length, total: all.length, runs: Object.fromEntries(today.map((x) => [x.case.id, x.run])), gotForFailed: Object.fromEntries(all.filter((x) => x.r?.result === 'fail' && x.r.out?.text).map((x) => [x.c.id, x.r.out.text])), note: w(today.length ? 'tst.todayNote' : 'tst.changedNote', { n: today.length }) });
  }
  const latest = history.at(-1), failed = set.cases.filter((c) => latest.failed.includes(c.id));
  return { set, runs: history, latest, total: latest.total, passed: latest.passed, failed, notRun: latest.notRun, criticalFailed: failed.filter((c) => c.critical), critical: set.cases.filter((c) => c.critical).length, history };
}
export const caseCount = (d, p) => setLatest(setOf(d, p))?.cases.length ?? 0;
/** no example of the work itself: nothing, or only the cases code made at the edge of a length limit */
export const noExample = (d, p) => (setLatest(setOf(d, p))?.cases ?? []).every((c) => c.own?.edge);

// the one window of "the last n days" everywhere (run lists, next action, the list's order):
// today and the n − 1 calendar days before it; not n × 24 hours back from now
export function windowStart(days, end = Date.now()) {
  const t = new Date(end);
  t.setHours(0, 0, 0, 0);
  t.setDate(t.getDate() - (days - 1));
  return t.getTime();
}
export function runWindow(d, p, days, end = Date.now()) {
  const from = windowStart(days, end);
  return runsOf(d, p).filter((r) => { const t = Date.parse(r.startedAt); return t >= from && t <= end; });
}

export function stateOf(d, p) {
  if (p.archived) return 'archived';
  if (p.deployment) return 'deployed';
  const a = assess(d, p);
  return a.state;
}

// The seven gates every project passes on its way to people, in order. status: ok · block · wait · todo
export function assess(d, p) {
  const mode = modeOf(p);
  const g = graphOf(d, p);
  const me = d.me;
  const checks = [];
  const issues = validate(d, p);

  checks.push(goalWritten(p)
    ? { id: 'goal', status: 'ok', short: w('chk.goal.ok'), what: w('chk.goal.ok'), why: p.goal, who: p.owner, ref: { kind: 'goal' } }
    : { id: 'goal', status: 'todo', short: w('chk.goal.todo'), what: w('chk.goal.todo'), why: w('chk.goal.why'), who: p.owner, ref: { kind: 'goal' } });

  const shape = d.live ? stepRows(issues) : issues.filter(DESIGN_KINDS); // what Validate workflow calls the design's problems
  const readyGaps = issues.filter((i) => ['noExecutor', 'noApprover', 'context'].includes(i.kind));
  checks.push(g.nodes.length && shape.length
    ? { id: 'steps', status: 'block', short: shape.length === 1 ? w('chk.steps.shortOne', { what: shape[0].text }) : w('chk.steps.short', { n: shape.length }), what: shape.map((i) => i.text).join(' '), why: w('chk.steps.blockWhy'), who: canEdit(d, p) ? me : p.owner, ref: { kind: 'canvas', id: shape[0].node } }
    : g.nodes.length
    ? { id: 'steps', status: 'ok', short: w('chk.steps.ok', { n: g.nodes.length }), what: w('chk.steps.ok', { n: g.nodes.length, loops: g.groups.filter((x) => x.kind === 'loop').length }), why: g.version && g.version !== 'draft' ? w('chk.steps.okSaved', { v: g.version }) : w('chk.steps.okWhy', { agent: `${d.agents[p.agent]?.name} ${d.agents[p.agent]?.version}` }), who: d.live ? null : 'agent', ref: { kind: 'validation' } }
    : { id: 'steps', status: 'todo', short: w('chk.steps.todo'), what: w('chk.steps.todo'), why: w('chk.steps.why'), who: me, ref: { kind: 'canvas' } });

  const slots = fileSlots(d, p);
  const gone = slots.filter((s) => !s.file);
  // a manual test brings its own test files: a project file that is not attached is said, and stops nothing
  const fileSoft = mode.contract && gone.length > 0 && fileSetsOf(d, p).length > 0;
  const missing = fileSoft ? [] : gone;
  const goneNames = gone.map((m) => m.node?.name ?? m.slot).join(', ');
  checks.push(fileSoft
    ? { id: 'files', status: 'todo', what: w('chk.files.soft', { file: goneNames }), why: w('chk.files.softWhy'), who: canEdit(d, p) ? me : p.owner, ref: { kind: 'file', id: gone[0].slot } }
    : !g.nodes.length
    ? { id: 'files', status: 'todo', what: w('chk.files.noSteps'), why: w('chk.noStepsWhy'), who: null, ref: null }
    : !slots.length
    ? { id: 'files', status: 'ok', what: w('chk.files.none'), why: w('chk.files.noneWhy'), who: null, ref: null }
    : missing.length
      ? { id: 'files', status: 'block', short: w('chk.files.short', { file: missing.map((m) => m.node?.name ?? m.slot).join(', ') }), what: w('chk.files.block', { file: missing.map((m) => m.node?.name ?? m.slot).join(', ') }), why: w('chk.files.why', { steps: [...new Set(missing.flatMap((m) => m.readers.map((r) => r.name)))].join(' and ') }), who: canEdit(d, p) ? me : p.owner, ref: { kind: 'file', id: missing[0].slot } }
      : { id: 'files', status: 'ok', what: slots.length === 1 ? w('chk.files.one') : w('chk.files.ok', { n: slots.length }), why: slots.map((s) => s.file.name).join(', '), who: slots[0].file.addedBy, ref: { kind: 'file', id: slots[0].slot } });

  const used = mode.tools ? toolsUsed(d, p) : [];
  const notReady = used.filter((u) => !toolOk(u.tool));
  checks.push(!g.nodes.length
    ? { id: 'tools', status: 'todo', what: w('chk.tools.noSteps'), why: w('chk.noStepsWhy'), who: null, ref: null }
    : mode.contract
    ? capabilityStage(d, p, g)
    : !used.length
    ? { id: 'tools', status: 'ok', what: w('chk.tools.none'), why: w('chk.tools.noneWhy'), who: null, ref: null }
    : notReady.length
      ? toolBlock(d, notReady[0])
      : { id: 'tools', status: 'ok', what: used.length === 1 ? w('chk.tools.one') : w('chk.tools.ok', { n: used.length }), why: used.map((u) => [u.tool.name, u.tool.version].filter(Boolean).join(' ')).join(', '), who: null, ref: { kind: 'tool', id: used[0].tool.id } });

  const t = testSummary(d, p);
  checks.push(!t
    ? { id: 'tests', status: 'todo', what: w(caseCount(d, p) ? 'chk.tests.notRun' : 'chk.tests.todo'), why: w(caseCount(d, p) ? 'chk.tests.notRunWhy' : 'chk.tests.why', { n: caseCount(d, p) }), who: me, ref: { kind: 'tests' } }
    : t.criticalFailed.length
      ? { id: 'tests', status: 'block', short: w('chk.tests.short', { id: t.criticalFailed[0].id }), what: w('chk.tests.critical', { passed: t.passed, total: t.total, id: t.criticalFailed[0].id }), why: w('chk.tests.criticalWhy', { name: t.criticalFailed[0].name }), who: p.owner, ref: { kind: 'testrun', id: t.latest.id } }
      : t.failed.length
        ? { id: 'tests', status: 'wait', what: w('chk.tests.some', { passed: t.passed, total: t.total }), why: t.latest.note, who: p.owner, ref: { kind: 'testrun', id: t.latest.id } }
        : t.notRun.length ? { id: 'tests', status: 'wait', what: w('chk.tests.part', { passed: t.passed, total: t.total, n: t.notRun.length }), why: t.latest.note, who: p.owner, ref: { kind: 'testrun', id: t.latest.id } }
        : { id: 'tests', status: 'ok', what: w('chk.tests.ok', { passed: t.passed, total: t.total, version: t.latest.version }), why: t.latest.note, who: null, ref: { kind: 'testrun', id: t.latest.id } });

  const ap = p.approval;
  checks.push(ap?.status === 'approved'
    ? { id: 'approval', status: 'ok', what: w('chk.appr.ok', { v: ap.version, name: person(d, ap.reviewer).name }), why: w('chk.appr.okWhy'), who: ap.reviewer, ref: { kind: 'approval' } }
    : ap?.status === 'pending'
      ? { id: 'approval', status: 'wait', what: w('chk.appr.wait', { v: ap.version, name: person(d, ap.reviewer).name }), why: w('chk.appr.waitWhy'), who: ap.reviewer, ref: { kind: 'approval' } }
      : p.versions.length
        ? { id: 'approval', status: 'todo', what: w('chk.appr.todo', { v: p.versions.at(-1).id }), why: w('chk.appr.todoWhy'), who: p.owner, ref: { kind: 'version', id: p.versions.at(-1).id } }
        : { id: 'approval', status: 'todo', what: w('chk.appr.noVersion'), why: w('chk.appr.noVersionWhy'), who: p.owner, ref: { kind: 'approval' } });

  checks.push(p.deployment
    ? { id: 'release', status: 'ok', what: w('chk.rel.ok', { v: p.deployment.version, target: p.deployment.target }), why: w('chk.rel.okWhy'), who: p.deployment.by, ref: { kind: 'version', id: p.deployment.version } }
    : { id: 'release', status: 'todo', what: w('chk.rel.todo'), why: w('chk.rel.why'), who: null, soon: true, ref: null });

  const fill = d.live ? toFill(issues) : [], hot = d.live ? hotOf(d, p) : [];
  if (d.live) calm(d, p, checks, { fill, hot, off: issues.filter(atRun), some: g.nodes.length > 0 });
  for (const c of checks) { c.stage = w(c.id === 'tools' && mode.contract ? 'stage.capabilities' : `stage.${c.id}`); c.short ??= c.what; c.word = w((d.live && LIVE_WORD[`${c.id}.${c.status}`]) || `status.${c.status}`); if (d.live && c.id === 'tests') Object.assign(c, lastRoundOf(p)); }
  const blockers = checks.filter((c) => c.status === 'block');
  const counted = checks.filter((c) => !c.soon), ready = counted.filter((c) => c.status === 'ok').length; // what is Coming Soon is not counted

  let state;
  if (p.archived) state = 'archived';
  else if (p.deployment) state = 'deployed';
  else if (d.live && hot.length) state = 'blocked';
  else if (d.live) state = p.live.state === 'proposal' ? 'decide' : 'draft';
  else if (missing.length || notReady.length || shape.length || readyGaps.length) state = 'blocked';
  else if (t?.criticalFailed.length || t?.failed.length) state = 'failing';
  else if (ap?.status === 'pending') state = 'awaiting';
  else if (ap?.status === 'approved') state = 'approved';
  else state = 'draft';

  const next = (d.live && nextLive(d, p, { state, fill, hot, some: g.nodes.length > 0 })) || nextAction(d, p, d.live ? { state, missing: [], notReady: [], t, ap, shape: [], mode } : { state, missing, notReady, t, ap, shape, mode });
  return { state, fill: d.live ? fill.length : null, hot, fileSoft, checks, blockers, ready, total: counted.length, issues, tests: t, next, side: sideOf(d, p, { state, blockers, issues, ap, next }) };
}

const stepRows = (rows) => toFill(rows).filter((r) => !['goal', 'cases', 'empty', 'toWrite'].includes(r.kind)); // what the steps themselves lack
// in the live app unfinished is no fault: a station is red only for what a person asked about, or for what worked and is broken. What is not connected says so
function calm(d, p, checks, { fill, hot, off, some }) {
  const at = (id) => checks.find((c) => c.id === id), own = stepRows(fill), steps = at('steps'), files = off.filter((r) => r.sort === 'input'), tools = off.filter((r) => (r.sort === 'connect' && r.kind !== 'client') || r.kind === 'cannot');
  if (some && own.length) { const n = own.length, what = w(n === 1 ? 'lk.stepsOne' : 'lk.steps', { n }); Object.assign(steps, { status: hot.length ? 'block' : 'todo', what, short: what, why: (hot[0] ?? own[0]).text, who: d.me, ref: { kind: 'validation' } }); }
  else if (some) { const note = (p.live.lacks ?? []).find((r) => r.kind === 'toWrite'); if (note) Object.assign(steps, { status: 'todo', what: note.text, short: note.text, why: note.text, who: d.me, ref: { kind: 'validation' } }); } // nothing lacks in the steps, but they are not ready without it
  if (some && files.length) Object.assign(at('files'), { status: 'todo', what: w('ar.inputHow'), short: w('ar.h'), why: w('ar.lead'), who: null, ref: { kind: 'validation' } });
  if (some && tools.length) Object.assign(at('tools'), { status: 'todo', what: tools[0].text, short: tools[0].text, why: tools[0].text, who: null, ref: { kind: 'validation' } });
  if (at('approval').status === 'todo') at('approval').soon = true;
}
// the one thing to do now, from the same list; null: as in the preview
function nextLive(d, p, { state, fill, hot, some }) {
  if (state === 'archived' || p.live.unread) return null;
  if (state === 'decide') return { title: w('lk.decide'), why: w('lk.decideWhy'), who: d.me, action: { kind: 'talk', label: w('lk.decideOpen') } };
  if (!some) return { title: w('lk.begin'), why: w('lk.beginWhy'), who: null, action: { kind: 'begin', row: fill.find((r) => r.kind === 'empty'), label: w('lk.tell') } };
  // the server runs a test by itself: a client that is not connected stops nothing. What was found in the newest round comes before a new one, and a run that waits for a person before both
  const { design, cannot: own, run } = standOf(p.live.lacks, graphOf(d, p), p.live.files), cannot = [...own, ...run.filter((i) => i.halts)], ask = cardRows(p.live.lacks), rounds = p.live.tests ?? [], going = rounds.find((r) => ['running', 'waiting', 'held'].includes(r.state)), last = rounds.find((r) => r.state === 'done'), n = p.live.cases, go = (title, why, action) => ({ title, why, who: d.me, action: { ...action, label: title } });
  if (going) { const waits = going.state !== 'running'; return { ...go(w(waits ? 'nx.wait' : 'nx.running'), w(waits ? 'nx.waitWhy' : 'nx.runningWhy'), { kind: 'run', id: going.id }), waits }; }
  if (ask.length) return { title: w(ask.length === 1 ? 'oc.next1' : 'oc.nextN', { n: ask.length }), why: ask[0].text, who: canEdit(d, p) ? d.me : p.owner, action: { kind: 'fill', row: ask[0], label: w('oc.answer') } };
  if (!design.length && !cannot.length && n > 0 && canEdit(d, p)) return last && !last.old && !last.saved ? go(w('nx.result'), w('nx.resultWhy', { a: last.right, b: last.of, when: ago(last.at) }), { kind: 'run', id: last.id }) : run.some(byOwnAi) ? go(w('ar.test'), w('ar.testWhy'), { kind: 'xt' }) : go(w('nx.test'), w(n === 1 ? 'nx.testWhy1' : 'nx.testWhy', { n }), { kind: 'cases' });
  const row = hot[0] ?? fill[0] ?? alsoOpen(p.live.lacks)[0];
  if (row) return { title: w(!fill.length ? 'oc.also' : fill.length === 1 ? 'lk.nextOne' : 'lk.next', { n: fill.length }), why: row.text, who: canEdit(d, p) ? d.me : p.owner, action: { kind: 'fill', row, label: w(byHand(row)) } };
  const stop = cannot[0];
  return stop ? { title: w('nx.stop'), why: [stop.name && `“${stop.name}”`, stop.why].filter(Boolean).join(': '), who: null, stops: true, action: { kind: 'none' } } : { title: w('nx.dash'), why: p.live.lacks.find((r) => r.kind === 'cannot')?.text ?? '', who: null, idle: true, action: { kind: 'none' } };
}

// What stands beside the next action: the blockers, or else what the project waits on, or for a live project its health. Never an empty frame.
function sideOf(d, p, { state, blockers, issues, ap }) {
  // what a step may not use stops the draft as well, though no station of the track is about it
  const held = issues.filter((i) => i.kind === 'context').map((i, k) => ({ id: `ctx-${k}`, short: i.text, who: p.owner, ref: { kind: 'validation' }, why: i.text }));
  if (d.live && !p.archived) return { kind: 'lacks' };
  if (blockers.length || held.length) return { kind: 'blockers', items: [...blockers, ...held] };
  if (state === 'deployed') {
    const last = runsOf(d, p).sort((a, b) => b.startedAt.localeCompare(a.startedAt))[0];
    return { kind: 'health', live: p.deployment, last };
  }
  if (ap?.status === 'pending') return { kind: 'waiting', approval: ap };
  return { kind: 'clear', issues: issues.filter((i) => i.kind !== 'empty') };
}

// A tool that is not registered: only proposed, or built in the Agent Playground and approved there (waits for its reviewer), or declined there
const byWord = (d, id) => (id === d.me ? w('shell.you').toLowerCase() : person(d, id).name);
function toolBlock(d, { tool, node }) {
  const c = tool.candidate;
  const base = { id: 'tools', status: 'block', ref: { kind: 'tool', id: tool.id } };
  const name = person(d, tool.reviewer).name;
  if (c?.state === 'approved') return { ...base, short: w('chk.tools.shortReview', { tool: tool.name, name: firstOf(name) }), what: w('chk.tools.review', { tool: tool.name, by: byWord(d, c.by), name }), why: w('chk.tools.reviewWhy', { by: byWord(d, c.by), when: ago(c.at), step: node.name, name }), who: tool.reviewer };
  if (c?.state === 'declined') return { ...base, short: w('chk.tools.shortDeclined', { tool: tool.name }), what: w('chk.tools.declined', { tool: tool.name, by: c.by === d.me ? w('shell.youCap') : person(d, c.by).name }), why: w('chk.tools.declinedWhy', { step: node.name }), who: c.by };
  return { ...base, short: w('chk.tools.short', { tool: tool.name }), what: w('chk.tools.block', { tool: tool.name }), why: w('chk.tools.why', { step: node.name }), who: tool.reviewer };
}

// the newest round of tests that ended: in place only when it passed with a real AI, over the draft as it is
function lastRoundOf(p) {
  const r = p.live.tests?.find((x) => x.state === 'done'); if (!r) return {};
  const ok = r.verdict === 'pass' && !r.old, what = w('lk.round', { a: r.right, b: r.of }), why = r.old ? w('ov.num.old') : r.verdict === 'simulated' ? w('truth.badgeTip') : what;
  return { status: ok ? 'ok' : 'todo', what, short: what, why, word: r.old ? w('lk.roundOld') : r.verdict === 'simulated' ? w('thread.simulated') : what };
}
// the live app says of each station what its evidence is, not more: a goal that stands there is written, nobody checked it
const LIVE_WORD = { 'goal.ok': 'chk.word.written', 'files.ok': 'chk.word.noFile', 'tools.ok': 'chk.word.here', 'tools.todo': 'wf.st.notConnected', 'tests.todo': 'wf.st.ready' };

// what the draft asks of the client, as its newest runs left it; a client's word is not evidence, so only evidence that came makes it ready
function capabilityStage(d, p, g) {
  const all = capabilitiesOf(d, p, g), of = (s) => all.filter((c) => c.state === s);
  const base = { id: 'tools', who: null };
  if (d.live) return { ...base, status: 'todo', what: w('chk.cap.live'), why: w('chk.cap.liveWhy'), ref: null }; // no client can connect yet, so nothing of it was checked
  if (!all.length) return { ...base, status: 'ok', what: w('chk.cap.none'), why: w('chk.cap.noneWhy'), ref: null };
  const no = of('unavailable'), got = of('received'), first = no[0] ?? all.find((c) => c.state !== 'received') ?? all[0];
  const ref = { kind: 'canvas', id: first.step };
  if (no.length) return { ...base, status: 'block', short: w('chk.cap.noShort', { what: no[0].name }), what: w('chk.cap.no', { what: no[0].name, step: no[0].stepName }), why: w('chk.cap.noWhy', { run: no[0].run }), ref };
  if (got.length === all.length) return { ...base, status: 'ok', what: w('chk.cap.ok', { n: all.length }), why: w('chk.cap.okWhy'), ref };
  return { ...base, status: of('unchecked').length === all.length ? 'todo' : 'wait', what: w('chk.cap.todo', { n: all.length, got: got.length }), why: w('chk.cap.todoWhy'), ref };
}

const lastSentence = (t) => (t.match(/[^.!?]+[.!?]+/g) ?? [t]).map((x) => x.trim()).filter(Boolean).at(-1) ?? t;

// The one thing to do next, with why. action.kind: attach · evidence · remind · thread · canvas · cases · none (what is left is Coming Soon) · restore
function nextAction(d, p, { state, missing, notReady, t, ap, shape = [], mode = modeOf(p) }) {
  const mine = canEdit(d, p);
  if (state === 'archived') return { title: w('next.archived'), why: w('next.archivedWhy'), who: p.owner, action: { kind: 'restore', label: w('next.restore') } };

  if (missing.length) {
    const m = missing[0];
    const name = m.node?.name ?? m.slot;
    const sample = p.sample?.slot === m.slot ? p.sample : null;
    return {
      title: w('next.attach', { file: name.toLowerCase() }), who: mine ? d.me : p.owner,
      why: w('next.attachWhy', { steps: m.readers.map((r) => r.name).join(' and '), after: notReady.length ? w('next.attachAfterTool', { tool: notReady[0].tool.name }) : '' }),
      action: { kind: 'attach', slot: m.slot, sample, label: sample ? w(/\.(mp4|mov|m4v|mkv|webm)$/i.test(sample.name ?? '') ? 'next.attachSample' : 'next.attachSampleFile') : w('next.attachChoose') },
      refs: [{ kind: 'file', id: m.slot }],
    };
  }
  if (notReady.length) {
    const tool = notReady[0].tool;
    const c = tool.candidate;
    if (c?.state === 'declined') return {
      title: w('next.toolDeclined', { step: notReady[0].node.name }), who: c.by,
      why: w('next.toolDeclinedWhy', { by: c.by === d.me ? w('shell.youCap') : person(d, c.by).name, tool: tool.name }),
      action: { kind: 'evidence', ref: { kind: 'tool', id: tool.id }, label: w('next.toolOpen') },
    };
    return {
      title: w('next.tool', { tool: tool.name }), who: tool.reviewer,
      why: c?.state === 'approved' ? w('next.toolReviewWhy', { by: byWord(d, c.by), when: ago(c.at), name: person(d, tool.reviewer).name }) : w('next.toolWhy', { step: notReady[0].node.name, name: person(d, tool.reviewer).name }),
      action: { kind: 'evidence', ref: { kind: 'tool', id: tool.id }, label: w('next.toolOpen') },
    };
  }
  if (shape.length) {
    const i = shape[0];
    const whole = i.kind === 'live' && !i.node; // what the server says of the whole draft names no step
    return { title: whole ? w('next.designWhole') : w(['unbound', 'loopOver', 'loopLimit'].includes(i.kind) ? `next.${i.kind}` : 'next.design', { step: graphOf(d, p).nodes.find((n) => n.id === i.node)?.name ?? graphOf(d, p).groups.find((x) => x.id === i.node)?.label ?? i.node, input: i.input ?? '' }), who: mine ? d.me : p.owner, why: shape.length > 1 ? w('next.shapeMore', { text: i.text, n: shape.length - 1 }) : i.text, action: { kind: 'canvas', step: i.node, label: w('next.shapeOpen') } };
  }
  // a step holds a Skill or note it may not use: said before any test, with the way to mend it
  const pin = d.projects[p.id] ? graphOf(d, p).nodes.flatMap((n) => problemsOf(d, p, n)).find((x) => !x.optional) : null;
  if (pin) return { title: w(pin.mend === 'approve' ? 'next.contextApprove' : 'next.context', { step: pin.stepName, name: pin.name ?? '' }), who: mine ? d.me : p.owner, why: w(pin.name ? 'bd.said' : 'bd.saidNoName', { name: pin.name, v: pin.ref.version, why: w(`bd.${pin.state}`) }),
    action: pin.mend === 'approve' ? { kind: 'item', ref: pin.ref, step: pin.step, label: w('bd.mend.approve') } : { kind: 'canvas', step: pin.step, label: w('next.contextOpen') } };
  // the newest run is on today's draft and did not pass: the step where it stopped, with what was expected and what came
  const newest = mode.contract && graphOf(d, p).nodes.length ? rowsOf(d, p.id).find((r) => r.verdict.result !== 'open') : null;
  if (newest && newest.revision === revisionOf(graphOf(d, p)) && ['fail', 'blocked'].includes(newest.verdict.result)) {
    const step = graphOf(d, p).nodes.find((n) => n.id === newest.verdict.step), fail = newest.verdict.result === 'fail', how = runWords(newest.state, newest.verdict).execution;
    return { title: w(fail ? 'next.runFailed' : 'next.runBlocked', { run: newest.id, id: newest.case.id }), who: mine ? d.me : p.owner, why: w(fail ? 'next.runFailedWhy' : ['cancelled', 'expired', 'failed'].includes(how) ? 'next.runEndedWhy' : 'next.runBlockedWhy', { how: w(`run.execution.${how}`), name: newest.case.name, step: step?.name ?? '' }),
      action: fail && step ? { kind: 'canvas', step: step.id, from: newest.id, label: w('next.runStep') } : { kind: 'run', id: newest.id, label: w('next.runOpen') } };
  }
  if (t?.criticalFailed.length) {
    const c = t.criticalFailed[0];
    return { title: w('next.critical', { id: c.id }), who: p.owner, why: w('next.criticalWhy', { name: c.name, expected: c.expected, got: c.got }), action: { kind: 'evidence', ref: { kind: 'testrun', id: t.latest.id }, label: w('next.criticalOpen') } };
  }
  if (state === 'awaiting') {
    const name = person(d, ap.reviewer).name;
    const remindedToday = ap.remindedAt && Date.now() - Date.parse(ap.remindedAt) < DAY;
    return {
      title: !remindedToday && ap.requestedBy === d.me ? w('next.remindTitle', { first: firstOf(name), v: ap.version }) : w('next.awaiting', { name, v: ap.version }),
      who: !remindedToday && ap.requestedBy === d.me ? d.me : ap.reviewer,
      why: remindedToday ? w('next.remindedWhy', { first: firstOf(name) }) : w('next.awaitingWhy', { when: ago(ap.requestedAt) }),
      action: remindedToday || ap.requestedBy !== d.me ? { kind: 'evidence', ref: { kind: 'approval' }, label: w('next.openApproval') } : { kind: 'remind', label: w('next.remind', { first: firstOf(name) }) },
      second: remindedToday ? null : { kind: 'evidence', ref: { kind: 'approval' }, label: w('next.openApproval') },
    };
  }
  if (state === 'deployed') {
    const week = runWindow(d, p, 7).filter((r) => r.status === 'failed');
    if (week.length) {
      const top = Object.entries(week.reduce((m, r) => ({ ...m, [r.failedStep]: (m[r.failedStep] ?? 0) + 1 }), {})).sort((a, b) => b[1] - a[1])[0];
      const step = graphOf(d, p).nodes.find((n) => n.id === top[0]);
      return { title: w('next.failedRuns', { n: week.length }), who: mine ? d.me : p.owner, why: w('next.failedRunsWhy', { n: top[1], step: step?.name ?? top[0] }), action: { kind: 'evidence', ref: { kind: 'runs', filter: 'failed', days: 7 }, label: w('next.failedRunsOpen') } };
    }
    return { title: w('next.healthy'), who: p.owner, why: w('next.healthyWhy'), action: { kind: 'evidence', ref: { kind: 'runs', days: 7 }, label: w('next.runsOpen') } };
  }
  // what comes next is planned: say so, without a button
  if (mode.id === 'app') return { title: w('next.app'), who: null, why: w('next.appWhy'), action: { kind: 'none' } };
  if (state === 'approved') return { title: w('next.release', { v: ap.version }), who: null, why: w('next.releaseWhy'), action: { kind: 'none' } };
  const lastMsg = p.thread?.messages.at(-1);
  if (lastMsg?.who === 'agent' && !(mode.contract && graphOf(d, p).nodes.length)) return { title: w('next.thread'), who: d.me, why: w('next.threadWhy', { text: lastSentence(lastMsg.text) }), action: { kind: 'thread', label: w('next.threadOpen') } };
  if (!graphOf(d, p).nodes.length) return { title: w('next.firstStep'), who: d.me, why: w('next.firstStepWhy'), action: { kind: 'canvas', label: w('next.firstStepOpen') } };
  if (mode.contract && caseCount(d, p) && (!t || t.notRun.length)) return { title: w('next.clientTest'), who: d.me, why: w('next.clientTestWhy', { n: t ? t.notRun.length : caseCount(d, p) }), action: { kind: 'xt', label: w('next.clientTestOpen') } };
  if (mode.contract && !caseCount(d, p) && (d.caseProposals ?? []).some((x) => x.project === p.id)) return { title: w('next.confirmCases'), who: d.me, why: w('next.confirmCasesWhy', { n: d.caseProposals.filter((x) => x.project === p.id).length }), action: { kind: 'cases', label: w('next.confirmCasesOpen') } };
  if (!t || t.notRun.length) return { title: w(caseCount(d, p) ? 'next.runTests' : 'next.tests'), who: d.me, why: w(caseCount(d, p) ? 'next.runTestsWhy' : 'next.testsWhy', { n: t ? t.notRun.length : caseCount(d, p) }), action: { kind: 'cases', label: w('next.testsOpen') } };
  return { title: w('next.approval'), who: null, why: w('next.approvalWhy'), action: { kind: 'none' } };
}
