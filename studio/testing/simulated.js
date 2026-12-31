// A simulated sample: the pinned draft played by workflow/sample.js with the material of its case. The record has the shape of a manual
// test (session.js); its state, trace and evidence are read from the clock against the frames kept in the record. Nothing is executed.
import { simulate, stateAt } from '../workflow/sample.js';
import { sampleHash } from './pins.js';
import { outputOf, sampleRows } from './media.js';
import { evaluate, verdictOf } from './evaluate.js';

const ms = (iso) => Date.parse(iso);
const iso = (t) => new Date(t).toISOString();

export function newSample(d, { id, pin, by, at, again }) {
  const out = outputOf(d, pin);
  const sim = simulate(d, d.projects[pin.project], pin.graph, sampleRows(pin, out) ?? {});
  return { id, mode: 'simulated', project: pin.project, pin, client: null, createdAt: at, by, ...(again ? { again } : {}), review: null,
    attempts: [{ n: 1, client: null, openedAt: at, play: { scenario: 'sample', at, frames: sim.frames, endsAt: sim.endsAt, failed: sim.failed, durationMs: sim.durationMs, output: sim.failed ? null : out } }] };
}

export function sampleView(run, now = Date.now()) {
  const a = run.attempts[0], start = ms(a.play.at);
  const until = a.end ? Math.min(now, ms(a.end.at)) : now;
  const frames = a.play.frames.filter((f) => start + f.at <= until);
  const played = until >= start + a.play.endsAt;
  const steps = stateAt(frames, frames.length);
  const { pin } = run, review = run.review;
  const evidence = pin.asks.map((x) => {
    if (x.by === 'person') return { ...x, status: review ? 'received' : 'missing', ...(review ? { at: review.at, decision: review.decision, reviewer: review.by, note: review.reason } : {}) };
    if (x.kind === 'source') return { ...x, by: 'sample', status: 'na', why: 'sampleReads' }; // a sample opens nothing
    const st = steps[x.step]?.state;
    const base = { ...x, by: x.by === 'client' ? 'sample' : x.by };
    if (st === 'done') { const f = frames.findLast((q) => q.node === x.step && q.state === 'done'); return { ...base, status: 'received', ref: `run/${run.id}/${x.step}/${x.id}`, hash: sampleHash([run.id, pin.revision, x.id]), at: iso(start + f.at) }; }
    if (st === 'skipped') return { ...base, status: 'na', why: 'path' };
    return { ...base, status: 'missing', ...(st === 'failed' ? { why: 'stepFailed' } : st === 'notrun' ? { why: 'notRun' } : {}) };
  });
  const lacks = evidence.filter((e) => ['missing', 'refused'].includes(e.status));
  const state = a.end ? 'stopped' : !played ? 'running' : a.play.failed ? 'failed' : !lacks.length ? 'complete' : lacks.every((e) => e.by === 'person') ? 'review' : 'incomplete';
  const out = state === 'running' || state === 'stopped' || state === 'failed' ? null : a.play.output;
  const checks = evaluate(pin, { out, review, open: state === 'running' });
  const events = [{ at: a.openedAt, kind: 'started' }, ...(a.end ? [{ at: a.end.at, kind: 'stopped' }] : played ? [{ at: iso(start + a.play.endsAt), kind: a.play.failed ? 'failed' : 'ended' }] : []), ...(review ? [{ at: review.at, kind: 'reviewed', decision: review.decision, by: review.by }] : [])];
  const verdict = verdictOf({ pin, state, evidence, review, checks });
  return { id: run.id, state, attempt: 1, attempts: [], connection: null, tools: [], messages: [], events, evidence, lacks, received: evidence.filter((e) => e.status === 'received').length, applies: evidence.filter((e) => e.status !== 'na').length, playing: state === 'running', steps, frames: frames.map((f) => ({ ...f, time: iso(start + f.at) })), out, checks, fail: state === 'failed' ? { code: 'step', ...a.play.failed } : null, tokenLive: false, token: null, verdict: state === 'failed' ? { ...verdict, step: a.play.failed.node } : verdict, durationMs: a.play.durationMs };
}
