// A test question asked of the approved notes, judged, and kept as a record (an ASK id, listed in Runs). The record holds a copy of what
// was expected and of what was found at which version, so a later change of a note or of the question touches no old run. No DOM.
import { checkQuestion, newAsk, quote, wordsOf, askedWords } from '../brain/search.js';
import { itemOf } from '../resources.js';
import { currentOf } from '../brain/versions.js';
import { inScope } from '../brain/scope.js';

// → { verdict: pass|fail|blocked, why, found: { kind, id, version, line } | null, result }
export function judge(d, p, q) {
  const r = checkQuestion(d, p, q), found = r.found ? { kind: r.found.kind, id: r.found.id, version: r.found.version, line: r.found.line } : null;
  const say = (verdict, why) => ({ verdict, why, found, result: r.result });
  if (q.expect.kind === 'note' && !currentOf(itemOf(d, q.expect.ref.kind, q.expect.ref.id))) return say('blocked', 'notApproved');
  if (r.state === 'conflict') return say('blocked', 'conflict');
  if (r.state !== 'as-expected') return say('fail', r.state);
  if (q.answer) {
    const has = new Set(wordsOf(quote(d, p, r.found)?.text ?? ''));
    if (!askedWords(q.answer).every((x) => has.has(x))) return say('fail', 'answer');
  }
  return say('pass', 'asExpected');
}
export function runQuestion(d, p, q, { seq, by, at }) {
  const { result, ...said } = judge(d, p, q);
  return { ...newAsk({ seq, project: p.id, result, by, at, question: q.id }), test: { expect: structuredClone(q.expect), ...(q.answer ? { answer: q.answer } : {}), ...said } };
}
export const questionsOf = (d, p) => d.brainQuestions?.[p.id] ?? [];
export const runsOfQuestion = (d, p, id) => (d.asks ?? []).filter((a) => a.project === p.id && a.question === id && a.test).reverse();
// did a note change since then? The last result may say less than it did
export const changedSince = (d, p, at) => inScope(d, p).some((n) => (n.aside?.at ?? '') > at || (n.versions ?? []).some((v) => v.at > at || (v.approval?.at ?? '') > at || (v.revoked?.at ?? '') > at));
