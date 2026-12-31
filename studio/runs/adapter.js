// One list over the records that exist: answers of the agents, questions to the Brain, MCP tests, simulated samples. It reads them each
// time and keeps nothing; a row holds the record's own ID and the way to the detail that is already there. What a record never kept is
// null, and the page says N/A. Runs of released workflows are not here: only their number, for the one line about Monitoring.
import { rowsOf as testRows } from '../testing/results.js';
import { setOf } from '../testing/sets.js';
import { runWords } from './words.js';

export const KINDS = ['agent', 'brain', 'knowledge', 'mcp', 'sample'], LIVE_KINDS = ['agent', 'test', 'session'];
// every row says its execution and its verdict in the words of runs/words.js; the record's own state stays beside them
const row = (x) => ({ draft: null, agentVersion: null, asked: null, harness: null, executor: null, message: null, case: null, step: null, ms: null, ...x, ...runWords(x.state, x.verdict) });

function agentRow(d, r) {
  const t = d.threads?.[r.thread], i = t?.items.findIndex((m) => m.run === r.id && m.type === 'msg') ?? -1;
  const asked = i >= 0 ? t.items.slice(0, i).findLast((m) => m.type === 'msg' && m.who !== 'agent') : null;
  const step = r.events?.find((e) => e.state === 'failed');
  return row({ id: r.id, kind: 'agent', mode: r.simulated ? 'simulated' : r.source?.evidence === 'live' ? 'live' : r.source?.evidence === 'recorded' && !r.source.model ? 'outside' : null, usage: r.usage ?? null, state: r.state, at: r.startedAt, ms: r.endedAt ? Date.parse(r.endedAt) - Date.parse(r.startedAt) : null, by: asked?.who ?? t?.createdBy ?? null, executor: r.agentName, agentVersion: r.version, asked: r.source ? [r.source.provider, r.source.model, r.source.effort].filter(Boolean).join(' · ') : null, title: r.input,
    message: i >= 0 ? { thread: r.thread, msg: t.items[i].id } : null, event: step?.id ?? null, open: t && !t.deleted ? { page: 'playground', thread: r.thread, tab: 'run', id: r.id } : r.live ? { page: 'runs', sub: r.id } : null });
}
const askRow = (d, r) => row({ id: r.id, kind: r.test ? 'knowledge' : 'brain', mode: 'words', state: r.result.state, verdict: r.test?.verdict, at: r.at, by: r.by, title: r.result.q, message: r.thread ? { thread: r.thread, msg: r.msg ?? null } : null, question: r.question ?? null, open: { page: 'runs', sub: r.id } });
function testRow(x, clients) {
  const mcp = x.mode === 'manual-mcp', v = x.view, end = v.events.at(-1)?.at;
  const over = x.verdict.result !== 'open' || ['expired', 'revoked', 'cancelled', 'stopped'].includes(x.state);
  return row({ id: x.id, kind: mcp ? 'mcp' : 'sample', mode: mcp ? 'manual' : 'simulated', state: x.state, verdict: x.verdict, at: x.at, ms: over && end ? Math.max(0, Date.parse(end) - Date.parse(x.at)) : null, by: x.by, executor: mcp ? clients[x.client]?.name ?? x.client : null, draft: x.revision, title: x.case.name, case: x.case.id, step: ['fail', 'blocked'].includes(x.verdict.result) ? x.verdict.step ?? null : null, open: { page: 'testing', sub: `run/${x.id}` } });
}
// a round of tests of the live app (live/tests.js): a pass only where the server says so
const roundRow = (r) => row({ id: r.id, kind: 'test', mode: r.simulated ? 'simulated' : r.live ? 'live' : 'code', state: r.state === 'held' ? 'incomplete' : r.state, verdict: r.verdict === 'simulated' ? null : r.verdict, at: r.at, ms: r.state === 'running' ? null : r.ms, executor: 'dotline', source: r.via ?? null, version: r.version ?? null, asked: r.asked.map((x) => [x.provider, x.model, x.effort].filter(Boolean).join(' · ')).join(', ') || null, draft: r.revision.slice(0, 8), title: `${r.only ? 'One step: ' : ''}${r.right} of ${r.of} cases ${r.simulated ? 'came out right, simulated' : 'passed'}${r.old ? '. The draft has changed since' : ''}`, step: r.failed, open: { page: 'testing', sub: `run/${r.id}` } });
// a test session of the live app (live/clientTest.js): what was done, and by which client. It gives no verdict of its own
const sessionRow = (s) => row({ id: s.id, kind: 'session', mode: 'client', state: s.state === 'open' ? (s.waits ? 'waiting' : 'running') : s.state === 'expired' ? 'expired' : 'done', verdict: null, at: s.at, ms: s.endedAt ? Math.max(0, Date.parse(s.endedAt) - Date.parse(s.at)) : null, executor: s.clients.join(', ') || null, draft: s.revision.slice(0, 8), title: `${s.jobs} ${s.jobs === 1 ? 'job' : 'jobs'}, ${s.approved} approved${s.old ? '. The draft has changed since' : ''}`, open: { page: 'testing', sub: `external/${s.id}` } });
// a sample played on the canvas: it never kept a revision, and only the newest one still has a place that shows it
const canvasRow = (r) => row({ id: r.id, kind: 'sample', mode: 'simulated', state: r.state, at: r.startedAt, ms: r.state === 'running' ? null : r.durationMs ?? null, by: r.by, title: null, step: r.failed?.node ?? null, open: { page: 'workflow', panel: 'run' } });

export function runRows(d, p, { clients = {}, now = Date.now() } = {}) {
  const canvas = (d.wfRuns ?? []).filter((r) => r.project === p.id && !r.hidden).at(-1);
  return [
    ...(d.agentRuns ?? []).filter((r) => r.project === p.id).map((r) => agentRow(d, r)),
    ...(d.asks ?? []).filter((r) => r.project === p.id).map((r) => askRow(d, r)),
    ...(p.live?.tests ?? []).map(roundRow),
    ...(p.live?.sessions ?? []).map(sessionRow),
    ...testRows(d, p.id, now).map((x) => testRow(x, clients)),
    ...(canvas ? [canvasRow(canvas)] : []),
  ].sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : a.id < b.id ? 1 : -1));
}
export function filterRuns(rows, { q = '', kind, execution, verdict } = {}) {
  const parts = q.trim().toLowerCase().split(/\s+/).filter(Boolean);
  return rows.filter((r) => (!kind || r.kind === kind) && (!execution || r.execution === execution) && (!verdict || r.verdict === verdict) && parts.every((x) => [r.id, r.title, r.case, r.question, r.executor, r.asked, r.draft].filter(Boolean).join(' ').toLowerCase().includes(x)));
}
// the numbers on the filter, from the rows themselves
export const countsOf = (rows) => ({ all: rows.length, ...Object.fromEntries([...KINDS, ...['test', 'session'].filter((k) => rows.some((r) => r.kind === k))].map((k) => [k, rows.filter((r) => r.kind === k).length])) });
// not in the list, and said so: runs of a released workflow (Monitoring), rounds of an older test set (they stand in Testing, without a Run ID)
export const elsewhere = (d, p) => ({ released: (d.runs ?? []).filter((r) => r.project === p.id).length, rounds: setOf(d, p)?.runs?.length ?? 0 });
