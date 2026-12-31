// Proof of a run, one line for each rule (docs/missing/CONTRACT.md): what the outside AI said stands apart from what was checked. A pass is green only when dotline or a person saw it; missing and unproved never are. No DOM.
import '../words.once.js';
import { w } from '../words.js';
import { formWords } from './checkedBy.js';
const LOOK = { pass: ['ok', 'ok'], fail: ['fail', 'block'], missing: ['warn', 'wait'], unproved: ['help', 'wait'] };
export function proofLine(p) {
  const verdict = p.verdict === 'pass' && !['dotline', 'person'].includes(p.checked) ? 'unproved' : LOOK[p.verdict] ? p.verdict : 'unproved', [icon, tone] = LOOK[verdict];
  return { step: p.step, rule: p.rule, said: p.said || null, verdict, icon, tone, word: w(verdict === 'pass' ? `pf.pass.${p.checked === 'dotline' && formWords(p.rule) ? 'form' : p.checked}` : `pf.${verdict}`), why: p.why ?? '' };
}
export function proofSum(all) { const rows = (all ?? []).map(proofLine), a = rows.filter((r) => r.verdict === 'pass').length; return { rows, ok: rows.length > 0 && a === rows.length, words: rows.length ? w('pf.sum', { a, b: rows.length }) : w('pf.none') }; }
/** the mark of a step that ran, [icon, tone]: green only when it did not break and each of its rules is proved. The worst of its rules speaks */
export function stepMark(x, all) {
  if (x.failed || x.ok === false) return LOOK.fail; const mine = x.by === 'client' ? (all ?? []).map(proofLine).filter((r) => r.step === x.name && r.verdict !== 'pass') : [];
  return mine.length ? LOOK[(mine.find((r) => r.verdict === 'fail') ?? mine[0]).verdict] : LOOK.pass;
}
