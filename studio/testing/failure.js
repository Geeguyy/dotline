// Why a run did not pass, at the step it stopped: the step with its revision and executor as pinned, the piece of evidence, and what was
// expected beside what came. The run's page and the step in today's draft show this same answer. No DOM.
import { w } from '../words.js';

export const expectedWord = (c, x) => (c.id === 'spans' ? w('df.stays', { t: x.expected }) : c.id === 'gone' ? w('df.cut', { t: x.expected }) : x.expected);
export const actualWord = (c, x) => (c.id === 'spans' ? (x.actual ? w('df.cutThere', { t: x.actual }) : w('df.whole')) : c.id === 'gone' ? (x.actual ? w('df.covered', { t: x.actual }) : w('df.stillIn')) : x.actual);

// row: one of rowsOf(). null when the run passed, is open, or names no step
export function failureOf(row) {
  const v = row.view, vd = row.verdict, pin = row.run.pin;
  if (!vd.step || ['open', 'pass'].includes(vd.result)) return null;
  const n = pin.graph.nodes.find((x) => x.id === vd.step);
  if (!n) return null;
  const mine = v.evidence.filter((e) => e.step === n.id);
  const lacks = mine.filter((e) => ['missing', 'refused'].includes(e.status));
  const base = { step: n.id, name: n.name, revision: pin.steps?.[n.id] ?? null, executor: pin.executors?.[n.id] ?? null, result: vd.result, check: vd.check ?? null };
  if (vd.why === 'check') {
    const c = vd.check, read = v.evidence.find((e) => e.kind === (c.id === 'length' ? 'technical' : 'cutlist') && e.status === 'received');
    return { ...base, evidence: [...mine.filter((e) => e.status === 'received').slice(0, 1), ...(read && read.step !== n.id ? [read] : [])].map((e) => ({ name: e.text, status: e.status, from: e.stepName })),
      rows: (c.diff ?? []).filter((x) => !x.ok).map((x) => ({ what: x.what, expected: expectedWord(c, x), actual: actualWord(c, x) })) };
  }
  if (vd.why === 'capability') return { ...base, evidence: lacks.map((e) => ({ name: e.text, status: e.status, from: e.stepName })), rows: [{ what: w('ct.capability'), expected: vd.capability, actual: w('cap.unavailable') }] };
  return { ...base, evidence: lacks.map((e) => ({ name: e.text, status: e.status, from: e.stepName })), rows: lacks.map((e) => ({ what: e.text, expected: w('fl.handedIn'), actual: w(e.status === 'refused' ? 'fl.refused' : 'fl.notCame') })) };
}
