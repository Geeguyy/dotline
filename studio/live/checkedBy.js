// Who looks at the work, as it is: dotline by code, the connected AI (the rule "ai-reads"), or both. A rule that only holds the form of an answer says no more than that. Words only: nothing here runs a check.
import '../words.once.js';
import { w } from '../words.js';
const list = (x) => (Array.isArray(x) ? x : []);
/** a rule that looks at the form alone: what is there, how long it is, which words it has. One that compares with what a person put in a field, a note or a number does more */
export const formOnly = (r) => ['length', 'banned', 'fields-present'].includes(r?.rule) || (r?.rule === 'contains' && !list(r.words).some((x) => /^field:/.test(String(x))));
const said = (code, ai) => (code && ai ? w('cb.both') : ai ? w('cb.ai') : code ? w('cb.dotline') : null);
/** a check step by its rules, or null when it has none yet */
export const checkedBy = (rules) => said(list(rules).some((r) => r.rule !== 'ai-reads'), list(rules).some((r) => r.rule === 'ai-reads'));
/** a check step as it is drawn: its rules, and the checks a person wrote beside them, which an AI reads */
export const stepCheckedBy = (n) => checkedBy([...list(n.raw?.check), ...list(n.checks).filter((c) => !c.byCode).map(() => ({ rule: 'ai-reads' }))]);
/** one rule of a check step */
export const ruleBy = (r) => (!r ? null : r.rule === 'ai-reads' ? w('cb.ai') : formOnly(r) ? w('cb.form') : w('cb.dotline'));
/** a check step that ran, by what it did: one line of its output for each rule it looked at (server/steps/made.ts), and whether an AI was asked. asked: 'live' | 'simulated' | null. null: it looked at nothing */
export function ranBy(output, asked) {
  const looked = String(output ?? '').split('\n').filter((l) => /^(ผ่าน|ไม่ผ่าน|ยังไม่ได้ตัดสิน): /.test(l)).length;
  if (!looked && !asked) return null; // it was left out
  return asked === 'simulated' ? w(looked > 1 ? 'cb.bothSham' : 'cb.sham') : said(!asked || looked > 1, Boolean(asked));
}
/** a rule of a proof by its words (server/studio/proof.ts wordsOf): the same line between form and more */
export const formWords = (rule) => /^(Hands back “|None of these words: |At most \d+ characters$|From \d+ to \d+ characters$|Filled in: )/.test(rule) || (/^Has these words: /.test(rule) && !/[ ,]field:/.test(rule));
