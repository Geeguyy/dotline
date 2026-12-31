// The trace of a run, from the events of that run only: a step the run said nothing about has no state. One shape for both modes.
import { flowOrder, isLoopId, groupOf, nodeOf, flowEdges, inputsOf, outputOf as gives, typeWord, loopOf } from '../workflow/graph.js';

export function traceOf(run, v) {
  const g = run.pin.graph;
  const order = flowOrder(g).units.flatMap((u) => (isLoopId(g, u) ? groupOf(g, u).nodes.map((id) => ({ id, loop: u })) : [{ id: u, loop: null }]));
  const base = order.filter((x) => nodeOf(g, x.id)).map(({ id, loop }) => {
    const n = nodeOf(g, id);
    const from = flowEdges(g).filter((e) => e.to === id).map((e) => nodeOf(g, e.from)?.name ?? groupOf(g, e.from)?.label).filter(Boolean);
    return { step: id, name: n.name, type: n.type, loop, executor: run.pin.executors[id], refs: run.pin.refs.filter((r) => r.step === id).map((r) => r.ref), standIn: (run.pin.standIn ?? []).includes(n.tool),
      inputs: [...inputsOf(n).map((i) => `${i.name} (${typeWord(i.type)})`)], from, files: [...(n.file ? [n.file] : []), ...(n.uses ?? [])].map((s) => run.pin.files.files.find((f) => f.slot === s)?.name).filter(Boolean), gives: gives(n) ? typeWord(gives(n).type) : null,
      asks: v.evidence.filter((e) => e.step === id) };
  });
  const rows = run.mode === 'simulated' ? base.map((x) => sampleRow(x, run, v)) : base.map((x) => clientRow(x, v));
  const person = (x) => (x.type === 'human' ? { ...x, state: run.review ? 'done' : x.state === 'notrun' || x.state === null || v.state === 'stopped' ? x.state : 'waits', time: run.review?.at ?? null, result: null } : x);
  return rows.map(person);
}

function sampleRow(x, run, v) {
  const s = v.steps[x.step], mine = v.frames.filter((f) => f.node === x.step);
  const last = mine.findLast((f) => f.state !== 'running') ?? mine.at(-1);
  const retries = mine.filter((f) => f.state === 'retry');
  const row = { ...x, state: s?.state === 'retry' ? 'running' : s?.state ?? null, time: last?.time ?? null, tries: retries.length ? Math.max(...retries.map((f) => f.attempt)) : s?.state ? 1 : 0, why: s?.why ?? null, result: s?.state === 'done' ? s.result ?? null : null };
  if (x.loop) {
    const lf = v.frames.findLast((f) => f.node === x.loop && f.result);
    const rounds = lf?.result?.rounds ?? [];
    row.rounds = rounds.map((r) => ({ n: r.n, item: r.item, state: r.ran[x.step] ?? 'skipped', path: x.type === 'branch' ? r.path : null, note: r.failed?.node === x.step ? r.failed.why : r.note, tries: r.failed?.node === x.step ? r.failed.tries : 1 }));
  } else if (x.type === 'branch') row.path = s?.path ?? s?.result?.path ?? null;
  return row;
}

// a manual test: what Touchstone was asked to do and what the client handed back, message by message
function clientRow(x, v) {
  const mine = v.messages.filter((m) => ['run_step', 'submit_evidence', 'get_step'].includes(m.name) && m.request.params?.arguments?.step === x.step);
  const got = x.asks.filter((e) => e.status === 'received').length, refused = x.asks.filter((e) => e.status === 'refused').length;
  const state = !mine.length ? null : refused ? 'refused' : got === x.asks.length ? 'done' : v.playing ? 'running' : 'part';
  return { ...x, state, time: mine.at(-1)?.time ?? null, tries: mine.length ? v.attempt : 0, result: null, got, of: x.asks.length };
}
export const loopName = (run, id) => loopOf(run.pin.graph, id)?.label ?? null;
