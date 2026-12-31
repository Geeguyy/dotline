// Plays a sample run out over time. The whole run is worked out at once (sample.js) and kept as a record; what the canvas shows
// is read from the clock against the record's frames, never from animation frames, so a hidden page or a reload lands in the
// same place. Stop keeps what was shown. Every result carries Sample.
import { dispatch, data } from '../store.js';
import { simulate, stateAt, runBlockers } from './sample.js';
import { signatures } from './graph.js';
import { graphOf, validate } from '../model.js';

let timer = null;

export const runOf = (d, id) => d.wfRuns?.find((r) => r.id === id) ?? null;
export function latestRun(d, p) {
  const list = (d.wfRuns ?? []).filter((r) => r.project === p.id && !r.hidden);
  return list.at(-1) ?? null;
}

// how far a run is: by the clock while it plays, by what was kept once it ended or was stopped
export function runStateNow(run, now = Date.now()) {
  let upTo;
  if (run.state === 'running') {
    const elapsed = now - Date.parse(run.startedAt);
    upTo = run.frames.filter((f) => f.at <= elapsed).length;
  } else upTo = run.upTo ?? run.frames.length;
  const states = stateAt(run.frames, upTo);
  const taken = {};
  for (const [id, s] of Object.entries(states)) if (s.path && s.state === 'done' && run.taken?.[id]) taken[id] = run.taken[id];
  for (const [id, label] of Object.entries(run.taken ?? {})) if (states[id]?.state === 'done') taken[id] = label;
  const current = Object.entries(states).filter(([, s]) => s.state === 'running' || s.state === 'retry').map(([id]) => id);
  return { states, upTo, total: run.frames.length, state: run.state, taken, current, done: upTo >= run.frames.length };
}

export function startRun(ctx, m) {
  const d = data();
  const p = d.projects[ctx.p.id];
  const g = graphOf(d, p);
  const sim = simulate(d, p, g, { problems: runBlockers(validate(d, p)) });
  if (sim.blocked) return { blocked: sim.blocked };
  const run = {
    id: `wr-${Date.now().toString(36)}`, project: p.id, graph: g.id, by: d.me, startedAt: new Date().toISOString(), sample: true,
    frames: sim.frames, endsAt: sim.endsAt, state: 'running', result: sim.state, failed: sim.failed, taken: sim.taken, sigs: signatures(g),
    durationMs: sim.durationMs, steps: g.nodes.length,
  };
  dispatch('wfRunStart', { run });
  tick();
  return { run };
}

export function stopRun(id) {
  const r = runOf(data(), id);
  if (!r || r.state !== 'running') return;
  const now = runStateNow(r);
  dispatch('wfRunEnd', { id, state: 'stopped', upTo: now.upTo });
}

// one clock for the run that plays; it asks for a redraw when a frame comes due and writes the end
let lastUpTo = -1;
function tick() {
  clearTimeout(timer);
  const d = data();
  const r = (d.wfRuns ?? []).find((x) => x.state === 'running');
  if (!r) { lastUpTo = -1; timer = null; return; }
  const now = runStateNow(r);
  if (now.done) { lastUpTo = -1; timer = null; dispatch('wfRunEnd', { id: r.id, state: r.result, upTo: r.frames.length }); return; }
  if (now.upTo !== lastUpTo) { lastUpTo = now.upTo; window.dispatchEvent(new Event('studio:redraw')); }
  timer = setTimeout(tick, 90);
}
// after a reload a run that was playing goes on from the clock (or has ended by now)
export function resumeCheck(d) {
  if (!timer && (d.wfRuns ?? []).some((x) => x.state === 'running')) queueMicrotask(tick);
}
