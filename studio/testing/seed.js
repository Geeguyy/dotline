// The rows Testing starts with: the case sets as versions, evaluators, one case the agent proposed, and eight example runs of the video
// project on two earlier drafts of it. The examples are made by the same functions as every run, so nothing about them is typed by hand.
import { cases as CASES, proposals, evaluatorSeeds } from './fixtures.js';
import { makePin } from './pins.js';
import * as S from './session.js';
import { newSample } from './simulated.js';
import { outputOf } from './media.js';
import { readContext } from '../runs/manifest.js';

export function seedTesting(d, at) {
  d.tests ??= {};
  for (const set of Object.values(d.tests)) if (!set.versions) { set.versions = [{ v: 1, at: set.runs?.[0]?.at ?? at('d-9'), by: d.projects[set.project]?.owner, change: 'first', cases: set.cases }]; delete set.cases; }
  for (const [pid, cases] of Object.entries(CASES)) if (d.projects[pid] && !d.projects[pid].tests) d.tests[`t-${pid}`] ??= { id: `t-${pid}`, project: pid, runs: [], versions: [{ v: 1, at: at('d-5'), by: d.projects[pid].owner, change: 'first', cases: structuredClone(cases) }] };
  d.evaluators ??= {};
  for (const p of Object.values(d.projects)) evaluatorsOf(d, p, at('d-5'));
  d.caseProposals ??= structuredClone(proposals).map((x) => ({ ...x, at: at('d-1') }));
  if (!d.testExamples) { d.testExamples = true; examples(d, at); }
  return d;
}
export function evaluatorsOf(d, p, at) {
  return ((d.evaluators ??= {})[p.id] ??= evaluatorSeeds(p.id, p.testKind ?? (p.id === 'video' ? 'media' : null)).map(({ params, map, ...e }) => ({ ...e, versions: [{ v: 1, at, by: p.owner, change: 'first', params: structuredClone(params), map: { ...map }, cases: null }] })));
}

function examples(d, at) {
  const p = d.projects.video, base = d.graphBase?.['g-video']?.graph;
  if (!p || !base?.nodes?.length) return;
  // two earlier drafts: the first bound version 1 of the pauses note, the second said less about the QA step
  const draft = (change) => { const g = structuredClone({ id: 'g-video', ...base }); for (const n of g.nodes) change(n); return { ...d, me: p.owner, graphs: { ...d.graphs, 'g-video': g } }; };
  const early = (n) => { if (n.id === 'qa') n.purpose = 'Length and audio jumps.'; };
  const A = draft((n) => { early(n); if (n.id === 'protect') n.brain = n.brain.map((r) => (r.id === 'protected-pauses' ? { ...r, version: '1' } : r)); });
  const B = draft(early);
  const add = (dd, caseId, filesId, when, make) => {
    const pin = makePin(dd, p, { caseId, filesId }, when);
    if (pin.error) return;
    pin.example = true;
    d.testSeq = (d.testSeq ?? 0) + 1;
    (d.testRuns ??= []).push(make(S.runId(d.testSeq), pin, d.testSeq));
  };
  const plus = (iso, s) => new Date(Date.parse(iso) + s * 1000).toISOString();
  const client = (who, scenario, decision) => (id, pin, seq) => {
    let r = S.play(S.newSession({ seq, pin, client: who, by: 'arisa', at: pin.at }), scenario, plus(pin.at, 40), outputOf(d, pin), readContext(d, pin));
    if (decision) r = S.review(r, { by: 'napat', decision }, plus(pin.at, 900));
    return r;
  };
  const sample = (o = {}) => (id, pin) => {
    let r = newSample(d, { id, pin, by: 'arisa', at: pin.at });
    if (o.stop) r = S.stop(r, plus(pin.at, o.stop));
    if (o.decision) r = S.review(r, { by: 'napat', decision: o.decision }, plus(pin.at, 600));
    return r;
  };
  add(A, 'VC-01', 'ep12-first', at('h-75'), client('claude-code', 'all', 'accepted')); // complete and passed
  add(A, 'VC-02', 'ep12-price', at('h-74'), sample()); // protected span violated, though the judge likes it
  add(A, 'VC-04', 'ep12-first', at('h-73'), sample()); // the wrong take left in
  add(B, 'VC-02', 'ep12-price', at('h-30'), client('codex', 'oldRevision')); // an old revision
  add(B, 'VC-03', 'ep12-first', at('h-29'), sample({ stop: 3.2 })); // interrupted
  add(B, 'VC-05', 'ep12-tail', at('h-28'), sample()); // a tool failed after its retries
  add(B, 'VC-02', 'ep12-price', at('h-27'), sample({ decision: 'accepted' }));
  add(B, 'VC-01', 'ep12-first', at('h-26'), client('claude-code', 'noClip')); // clip missing
}
