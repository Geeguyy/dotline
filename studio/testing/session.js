// A test session: one Run ID, one pin, one or more attempts. The row keeps what was decided (pin, client, tokens, attempts, review);
// its state, events and evidence are read from the clock against the attempt's script, as workflow/runner.js does, so a hidden page
// or a reload lands in the same place. Every function gives a new row and leaves the old one. No DOM.
//
// The row, one shape for a manual MCP test and (simulated.js) a simulated sample:
//   { id, mode, project, pin, client (null in a sample), createdAt, by, again?, attempts: [{ n, token, openedAt, client, play?, end? }], review? }
import { SCENARIOS } from './fixtures.js';
import { makeScript, scenariosFor } from './script.js';
import { sampleView } from './simulated.js';
import { evaluate, verdictOf } from './evaluate.js';

export const TOKEN_MIN = 60;
export const STATES = ['waiting', 'connected', 'receiving', 'review', 'incomplete', 'complete', 'failed', 'expired', 'revoked', 'cancelled', 'running', 'stopped'];
const ms = (iso) => Date.parse(iso);
const iso = (t) => new Date(t).toISOString();
const token = (n, at) => ({ n, issuedAt: at, expiresAt: iso(ms(at) + TOKEN_MIN * 60_000) });

export const runId = (seq) => `TEST-${String(seq).padStart(3, '0')}`;
export function newSession({ seq, pin, client, by, at }) {
  return { id: runId(seq), mode: 'manual-mcp', project: pin.project, pin, client, createdAt: at, by, attempts: [{ n: 1, client, openedAt: at, token: token(1, at) }], review: null };
}
export const lastAttempt = (run) => run.attempts.at(-1);

// one attempt as it stands at a moment
export function attemptView(run, a, now) {
  const start = a.play ? ms(a.play.at) : null;
  const until = a.end ? Math.min(now, ms(a.end.at)) : now;
  const rows = a.play ? a.play.script.filter((r) => start + r.at <= until) : [];
  const v = { n: a.n, client: a.client, state: 'waiting', messages: rows.map((r) => ({ ...r, time: iso(start + r.at) })), connection: null, tools: [], fail: null, finished: false, got: {}, refused: {}, caps: {}, context: [], playing: !!a.play && !a.end && rows.length < a.play.script.length, events: [{ at: a.openedAt, kind: 'opened', attempt: a.n }] };
  for (const r of rows) {
    const x = r.does;
    if (!x) continue;
    const at = iso(start + r.at);
    const ev = (kind, more = {}) => v.events.push({ at, kind, attempt: a.n, ...more });
    if (x.connect) { v.connection = { ...x.connect, at }; v.state = 'connected'; ev('connected', x.connect); }
    if (x.context) v.context.push({ ...x.context, at });
    if (x.tools) { v.tools = x.tools; ev('tools', { n: x.tools.length }); }
    if (x.caps) { for (const c of x.caps) v.caps[c.step] = { name: c.name, ok: c.ok, onMissing: c.onMissing, at }; ev('caps', { n: x.caps.filter((c) => c.ok).length, total: x.caps.length }); }
    for (const g of x.got ?? []) { v.got[g.id] = { ref: g.ref, hash: g.hash, at }; v.state = 'receiving'; ev('received', { ask: g.id }); }
    for (const g of x.refused ?? []) { v.refused[g.id] = { why: g.why, at }; ev('refused', { ask: g.id, why: g.why }); }
    if (x.fail) { v.state = 'failed'; v.fail = { code: x.fail, at, ...(x.sentRevision ? { sent: x.sentRevision } : {}) }; ev('failed', { code: x.fail }); }
    if (x.expire) { v.state = 'expired'; ev('expired'); }
    if (x.finish) { v.finished = true; ev('finished'); }
  }
  // the token also runs out by the clock, while nothing has ended the attempt
  if (!a.end && !v.finished && !['failed', 'expired'].includes(v.state) && now >= ms(a.token.expiresAt)) { v.state = 'expired'; v.playing = false; v.events.push({ at: a.token.expiresAt, kind: 'expired', attempt: a.n }); }
  if (a.end) { v.state = a.end.kind; v.playing = false; v.events.push({ at: a.end.at, kind: a.end.kind, attempt: a.n }); }
  return v;
}

// the whole session at a moment: what a page shows, and what Testing lists as a run
export function viewOf(run, now = Date.now()) {
  if (run.mode === 'simulated') return sampleView(run, now);
  const attempts = run.attempts.map((a) => attemptView(run, a, now));
  const cur = attempts.at(-1);
  const review = run.review && run.review.attempt === cur.n ? run.review : null;
  // only the newest attempt counts, so pieces of two attempts never make one result
  const evidence = run.pin.asks.map((a) => {
    if (a.by === 'person') return { ...a, status: review ? 'received' : 'missing', ...(review ? { at: review.at, decision: review.decision, reviewer: review.by, note: review.reason } : {}) };
    if (cur.got[a.id]) return { ...a, status: 'received', ...cur.got[a.id] };
    if (cur.refused[a.id]) return { ...a, status: 'refused', ...cur.refused[a.id] };
    if (cur.caps[a.step]?.ok === false) return { ...a, status: 'missing', why: 'capability' };
    if (a.optional && cur.finished) return { ...a, status: 'na', why: 'optional' };
    return { ...a, status: 'missing' };
  });
  const lacks = evidence.filter((e) => ['missing', 'refused'].includes(e.status));
  let state = cur.state;
  if (cur.finished && !lastAttempt(run).end) state = !lacks.length ? 'complete' : lacks.every((e) => e.by === 'person') ? 'review' : 'incomplete';
  const events = attempts.flatMap((a) => a.events);
  if (run.review) events.push({ at: run.review.at, kind: 'reviewed', attempt: run.review.attempt, decision: run.review.decision, by: run.review.by });
  events.sort((a, b) => ms(a.at) - ms(b.at));
  const out = cur.finished ? handedIn(run, evidence) : null;
  const checks = evaluate(run.pin, { out, review, open: ['waiting', 'connected', 'receiving'].includes(state) });
  return { id: run.id, state, attempt: cur.n, attempts, connection: cur.connection, tools: cur.tools, fail: cur.fail, messages: cur.messages, playing: cur.playing, events, evidence, caps: cur.caps, context: cur.context, received: evidence.filter((e) => e.status === 'received').length, applies: evidence.filter((e) => e.status !== 'na').length, out, checks, finished: cur.finished, lacks, token: lastAttempt(run).token, tokenLive: tokenLive(run, cur, state, now), verdict: verdictOf({ pin: run.pin, state, evidence, review, checks, caps: cur.caps }) };
}
// what the client handed in of the result: the cut list only when it came, the clip only when it came
function handedIn(run, evidence) {
  const o = lastAttempt(run).play?.output;
  if (!o || !o.candidates) return o ?? null;
  const came = (kind) => { const l = evidence.filter((e) => e.kind === kind); return !l.length || l.some((e) => e.status === 'received'); };
  const { cuts, clip, ...rest } = o;
  return { ...rest, ...(came('cutlist') ? { cuts } : { candidates: null }), ...(came('clip') ? { clip } : {}) };
}
// a client that is done has no more use for its token, unless pieces of its own lack: then it may try again
function tokenLive(run, cur, state, now) {
  const a = lastAttempt(run);
  return !a.end && (!cur.finished || state === 'incomplete') && cur.state !== 'expired' && now < ms(a.token.expiresAt);
}

// ---------- what may be done now ----------
export function can(run, now = Date.now()) {
  const v = viewOf(run, now);
  if (run.mode === 'simulated') return { play: false, cancel: false, revoke: false, retry: false, renew: false, client: false, stop: v.state === 'running', review: v.state === 'review' };
  const a = lastAttempt(run);
  const over = ['failed', 'expired', 'revoked', 'incomplete'].includes(v.state);
  const closed = v.state === 'cancelled' || v.state === 'complete';
  return {
    play: v.state === 'waiting' && !a.play,
    cancel: !closed,
    revoke: v.tokenLive,
    retry: over && v.tokenLive, // the same token
    renew: !closed && (over || (v.state === 'waiting' && !a.play)),
    client: v.state === 'waiting' && !a.play,
    review: v.state === 'review',
  };
}
const withLast = (run, patch) => ({ ...run, attempts: [...run.attempts.slice(0, -1), { ...lastAttempt(run), ...patch }] });
const refuse = { error: 'xt.no.now' };

export function chooseClient(run, client, at) {
  return can(run, ms(at)).client ? withLast({ ...run, client }, { client }) : refuse;
}
export function play(run, scenario, at, output = null, context = [], reading = 'reads') {
  if (!can(run, ms(at)).play || !scenariosFor(run.pin, SCENARIOS).includes(scenario)) return refuse;
  return withLast(run, { play: { scenario, at, ...(run.pin.context?.items?.length ? { reading } : {}), ...(output ? { output } : {}), script: makeScript({ runId: run.id, pin: run.pin, client: run.client, scenario, context }) } });
}
export function end(run, kind, at) {
  return can(run, ms(at))[kind === 'revoked' ? 'revoke' : 'cancel'] ? withLast(run, { end: { kind, at } }) : refuse;
}
// again with the same token: the pin and the Run ID stay, the attempt is counted
export function retry(run, at) {
  if (!can(run, ms(at)).retry) return refuse;
  return { ...run, attempts: [...run.attempts, { n: run.attempts.length + 1, client: run.client, openedAt: at, token: lastAttempt(run).token }] };
}
// a new token; the one before ends. An attempt that nobody used is not counted again
export function renew(run, at) {
  if (!can(run, ms(at)).renew) return refuse;
  const last = lastAttempt(run);
  const t = token(last.token.n + 1, at);
  if (viewOf(run, ms(at)).state === 'waiting') return withLast(run, { token: t });
  return { ...run, attempts: [...run.attempts, { n: run.attempts.length + 1, client: run.client, openedAt: at, token: t }] };
}
// a simulated sample is stopped where it is
export function stop(run, at) {
  return can(run, ms(at)).stop ? withLast(run, { end: { kind: 'stopped', at } }) : refuse;
}
export function review(run, { by, decision, reason }, at) {
  if (!can(run, ms(at)).review || !['accepted', 'changes'].includes(decision)) return refuse;
  return { ...run, review: { by, decision, ...(reason ? { reason } : {}), at, attempt: lastAttempt(run).n, revision: run.pin.revision, simulated: true } };
}
