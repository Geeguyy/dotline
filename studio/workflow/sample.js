// A sample run of a workflow, worked out at once and without a browser: which steps run in which order, which path each
// Condition takes, every round of a For each up to its limit, a step that fails and its retries. Nothing is executed; every
// result comes from fixtures/samples.js or is passed on from the step before. The page plays the frames out over time.
import { samples, rounds as ROUNDS } from '../fixtures/samples.js';
import { flowOrder, nodeOf, groupOf, isLoopId, loopOf, pathsOf, defaultPath, flowEdges, graphProblems, signatures, ranks, hash, parseWhen } from './graph.js';
import { w } from '../words.js';

const STEP_MS = 340; // how long one step lights in the playback

// frames: [{ at, node, state: running | done | failed | skipped | retry | round, result?, round?, of?, why?, todo? }]
export function simulate(d, p, g, { problems = [], S = samples[p.id] ?? {}, R = ROUNDS[p.id] ?? {} } = {}) {
  if (problems.length) return { blocked: problems };
  const frames = [];
  let t = 0;
  const state = {}; // node or loop → done | failed | skipped
  const taken = {}; // branch node → path label (outside loops)
  const counts = {}; // what each step handed on
  const results = {};
  const order = flowOrder(g);
  let failed = null;

  const fixedOrPassed = (id, fromIds) => {
    const f = S[id];
    if (f) return { count: f.count, unit: f.unit, ms: f.ms, rows: f.rows ?? [], note: f.note ?? null, path: f.path ?? null };
    const n = nodeOf(g, id);
    const inCount = Math.max(1, ...fromIds.map((x) => counts[x] ?? 1));
    // a step the fixture does not know (added by a person) passes on what it got, in a time from its name
    return { count: inCount, unit: w('wf.run.items'), ms: 200 + (parseInt(hash(n?.name ?? id), 36) % 700), rows: [], generic: true };
  };
  const reachedBy = (id) => {
    const into = flowEdges(g).filter((e) => e.to === id);
    if (!into.length) return true;
    return into.some((e) => {
      const from = e.from;
      if (state[from] !== 'done') return false;
      const fn = nodeOf(g, from);
      if (fn?.type === 'branch' && e.label) return taken[from] === e.label;
      return true;
    });
  };
  const runStep = (id) => {
    const n = nodeOf(g, id);
    const into = flowEdges(g).filter((e) => e.to === id).map((e) => e.from);
    if (!reachedBy(id)) { state[id] = 'skipped'; frames.push({ at: t, node: id, state: 'skipped' }); return; }
    frames.push({ at: t, node: id, state: 'running' });
    t += STEP_MS;
    const res = fixedOrPassed(id, into);
    if (n.type === 'branch') {
      const path = res.path ?? defaultPath(n)?.label ?? pathsOf(n)[0]?.label;
      taken[id] = path;
      res.path = path;
      res.count = counts[into[0]] ?? res.count;
    }
    counts[id] = res.count;
    results[id] = res;
    state[id] = 'done';
    frames.push({ at: t, node: id, state: 'done', result: res });
  };

  const runLoop = (lid) => {
    const gr = groupOf(g, lid);
    if (!reachedBy(lid) && flowEdges(g).some((e) => e.to === lid)) { state[lid] = 'skipped'; frames.push({ at: t, node: lid, state: 'skipped' }); for (const m of gr.nodes) frames.push({ at: t, node: m, state: 'skipped' }); return; }
    const items = counts[gr.over] ?? S[gr.over]?.count ?? 1;
    const max = gr.limit?.maxItems ?? 0;
    const n = Math.min(items, max);
    const rf = R[lid] ?? {};
    const inner = gr.nodes.filter((m) => nodeOf(g, m));
    const ir = ranks(g, { within: inner });
    const innerOrder = [...inner].sort((a, b) => ir[a] - ir[b]);
    const perRound = [];
    const pathCount = {};
    frames.push({ at: t, node: lid, state: 'running', of: items, max });
    t += 120;
    const show = (r) => r <= 2 || rf.fail?.[r] || rf.paths && Object.values(rf.paths).some((m) => m[r]) && r <= 5;
    let stoppedAt = null;
    for (let r = 1; r <= n; r++) {
      const ran = {};
      const pathOf = {};
      const fail = rf.fail?.[r];
      let roundFailed = null;
      for (const m of innerOrder) {
        const node = nodeOf(g, m);
        const into = g.edges.filter((e) => e.to === m && inner.includes(e.from));
        const reached = !into.length || into.some((e) => ran[e.from] === 'done' && (!(nodeOf(g, e.from)?.type === 'branch' && e.label) || pathOf[e.from] === e.label));
        if (!reached || roundFailed) { ran[m] = 'skipped'; continue; }
        if (fail?.node === m) {
          const tries = 1 + (gr.limit?.retries ?? 0);
          roundFailed = { node: m, why: fail.why, todo: fail.todo, tries };
          ran[m] = 'failed';
          if (show(r)) {
            frames.push({ at: t, node: m, state: 'running', round: r, of: n });
            for (let k = 1; k < tries; k++) { t += STEP_MS; frames.push({ at: t, node: m, state: 'retry', round: r, attempt: k + 1, of: n, why: fail.why }); }
            t += STEP_MS;
            frames.push({ at: t, node: m, state: 'failed', round: r, of: n, why: fail.why, tries });
          }
          continue;
        }
        if (node.type === 'branch') {
          const named = rf.paths?.[m]?.[r];
          const generic = !rf.paths?.[m] && pathsOf(node).some((c) => c.when !== 'default') && ((r * 37) % 100) < 6 ? pathsOf(node).find((c) => c.when !== 'default')?.label : null;
          pathOf[m] = named ?? generic ?? defaultPath(node)?.label;
          pathCount[pathOf[m]] = (pathCount[pathOf[m]] ?? 0) + 1;
        }
        ran[m] = 'done';
        if (show(r)) { frames.push({ at: t, node: m, state: 'running', round: r, of: n }); t += Math.round(STEP_MS * 0.7); frames.push({ at: t, node: m, state: 'done', round: r, of: n, path: pathOf[m] ?? null }); }
      }
      perRound.push({ n: r, item: rf.item?.(r) ?? w('wf.run.item', { n: r }), ran, path: Object.values(pathOf)[0] ?? null, note: rf.values?.[r] ?? null, failed: roundFailed });
      if (!show(r) && (r % 6 === 0 || r === n)) { t += 160; frames.push({ at: t, node: lid, state: 'round', round: r, of: n, max }); }
      else if (show(r)) frames.push({ at: t, node: lid, state: 'round', round: r, of: n, max });
      if (roundFailed) {
        if ((gr.onFail ?? 'stop') === 'stop') { stoppedAt = r; failed = { node: roundFailed.node, loop: lid, round: r, why: roundFailed.why, todo: roundFailed.todo, tries: roundFailed.tries }; break; }
      }
    }
    // what each step inside handed on over all rounds
    for (const m of innerOrder) {
      const done = perRound.filter((x) => x.ran[m] === 'done').length;
      const fails = perRound.filter((x) => x.ran[m] === 'failed').length;
      const ms = (rf.ms?.[m] ?? 30) * Math.max(1, done);
      results[m] = { count: done, unit: w('wf.run.rounds'), ms, rows: nodeOf(g, m)?.type === 'branch' ? Object.entries(pathCount).map(([k, v]) => [k, String(v)]) : fails ? [[w('wf.run.failedRounds'), String(fails)]] : [], perLoop: lid };
      state[m] = fails && failed ? 'failed' : done ? 'done' : 'skipped';
      frames.push({ at: t, node: m, state: state[m], result: results[m], final: true });
    }
    const atLimit = items > max;
    const skippedRounds = perRound.filter((x) => x.failed).length;
    const kept = perRound.length - skippedRounds;
    const res = { count: failed ? perRound.length - 1 : kept, unit: w('wf.run.rounds'), rounds: perRound, items, max, atLimit: atLimit && !failed, ms: perRound.length * 60,
      rows: [[w('wf.run.roundsRun'), `${perRound.length} / ${items}`], ...Object.entries(pathCount).map(([k, v]) => [k, String(v)]), ...(skippedRounds && !failed ? [[w('wf.run.skippedRounds'), String(skippedRounds)]] : [])] };
    results[lid] = res;
    counts[lid] = res.count;
    if (failed) { state[lid] = 'failed'; frames.push({ at: t, node: lid, state: 'failed', result: res, why: failed.why }); return; }
    if (atLimit) {
      // a loop that reaches its limit stops there: the steps after it do not run
      state[lid] = 'failed';
      failed = { node: lid, loop: lid, round: max, why: w('wf.run.limitWhy', { max, items }), todo: 'wf.run.todo.limit', limit: true };
      frames.push({ at: t, node: lid, state: 'failed', result: res, why: failed.why });
      return;
    }
    state[lid] = 'done';
    t += 120;
    frames.push({ at: t, node: lid, state: 'done', result: res });
  };

  for (const u of order.units) {
    if (failed) {
      // after a failure nothing more runs
      if (isLoopId(g, u)) for (const m of groupOf(g, u).nodes) frames.push({ at: t, node: m, state: 'notrun' });
      frames.push({ at: t, node: u, state: 'notrun' });
      continue;
    }
    if (isLoopId(g, u)) runLoop(u);
    else runStep(u);
  }
  const total = Object.values(results).reduce((s, r) => s + (r.ms ?? 0), 0);
  return { frames, results, failed, endsAt: t + 200, durationMs: total, state: failed ? 'failed' : 'done', taken };
}

// what lacks before a run may go: the same problems as the Overview names (files, tools, inputs, loops)
export function runBlockers(issues) {
  return issues.filter((i) => ['file', 'tool', 'unbound', 'loopOver', 'loopLimit'].includes(i.kind));
}

// the state of each step after the frames played so far
export function stateAt(frames, upTo) {
  const st = {};
  for (let i = 0; i < Math.min(upTo, frames.length); i++) {
    const f = frames[i];
    const cur = st[f.node] ?? {};
    st[f.node] = { ...cur, state: f.state === 'round' ? cur.state ?? 'running' : f.state, result: f.result ?? cur.result, round: f.round ?? cur.round, of: f.of ?? cur.of, attempt: f.attempt ?? cur.attempt, why: f.why ?? cur.why, path: f.path ?? cur.path };
  }
  return st;
}
export { signatures };
// parseWhen is re-exported for the inspector's condition fields
export { parseWhen };
