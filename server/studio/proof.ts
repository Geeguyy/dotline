// What the AI of a person hands in for a step, held against each rule of that step (docs/missing/CONTRACT.md, Proof). What dotline can check it checks; what that AI says of itself stands beside it and is never enough. No AI is asked, and no file
// is taken: of one only what it is comes here, and where it lies on that machine is not kept.
import { checkRule, type Rule, type Seen } from '../steps/rules.ts';
import type { Handed, Proof } from './missing.ts';
import { checksAfter } from './report.ts';
import { PROVED, provedWords, type Lang } from './say.ts';

type Item = Record<string, any>;
/** what is held against what came. output: it has to be handed back · check: a rule of the check that reads it, right after the step · owed: a rule in words that no code can read */
export type StepRule = { rule: string } & ({ by: 'output'; id: string; kind: string } | { by: 'check'; id: string; check: Rule } | { by: 'owed' });
/** one thing that AI says of a rule: the rule in the words it was given, whether it holds, and its own words */
export type SaidOf = { rule: string; holds: boolean; words: string };
const list = (x: unknown): any[] => (Array.isArray(x) ? x : []), FILES = ['image', 'video', 'sound', 'table', 'file'], one = (x: unknown): string => String(x ?? '').replace(/\s+/g, ' ').trim().toLowerCase(), empty = (x: unknown): boolean => x === undefined || x === null || (typeof x === 'string' && !x.trim());
const wordsOf = (r: Item): string => { switch (r.rule) {
  case 'ai-reads': return String(r.text); case 'banned': return `None of these words: ${list(r.words).join(', ')}`; case 'contains': return `Has these words: ${list(r.words).join(', ')}`; case 'length': return `${r.min ? `From ${r.min} to` : 'At most'} ${r.max} characters`; case 'fields-present': return `Filled in: ${list(r.fields).join(', ')}`;
  case 'names-a-note': return 'Names a note that is there'; case 'only-listed': return `Only what the note “${r.note}” lists`; case 'timed-rows': return `Each row lies within the times of “${r.within}”`; case 'same-numbers': return 'Only long numbers that were given'; default: return String(r.rule); } };

export function rulesFor(steps: Item[], id: string, owed: { text: string }[]): StepRule[] {
  const step = steps.find((s) => s.id === id), outs = list(step?.outputs).length ? list(step?.outputs) : step?.kind === 'ai' ? [{ id: 'answer', name: 'Answer', kind: 'text' }] : [], names = outs.map((o) => String(o.id)), reads = (from: unknown): string | undefined => { const m = /^fact:(.+)$/.exec(String(from ?? '')); return m ? (names.includes(m[1]) ? m[1] : undefined) : ['', 'answer'].includes(String(from ?? '')) ? 'answer' : undefined; };
  const checks = [...list(step?.check).map((check) => ({ check, id: reads(step?.from) ?? 'answer' })), ...checksAfter(steps, id).flatMap((c) => { const at = reads(c.from); return at === undefined ? [] : list(c.check).map((check) => ({ check, id: at })); })];
  const all: StepRule[] = [...outs.map((o): StepRule => ({ by: 'output', id: String(o.id), kind: String(o.kind ?? 'text'), rule: `Hands back “${o.name ?? o.id}”` })), ...checks.map((c): StepRule => ({ by: 'check', ...c, rule: wordsOf(c.check) })), ...owed.filter((o) => !empty(o?.text)).map((o): StepRule => ({ by: 'owed', rule: String(o.text) }))];
  return all.filter((r, i) => all.findIndex((x) => one(x.rule) === one(r.rule) && x.by === r.by) === i);
}
/** what a file that stayed where it is says of itself, or null when it is no such thing */
export const handedOf = (x: unknown): Handed | null => { const h = x as Item | null; return h && typeof h === 'object' && typeof h.name === 'string' && h.name.trim() && typeof h.kind === 'string' && Number.isInteger(h.bytes) && h.bytes > 0 && /^[a-f0-9]{64}$/i.test(String(h.sha256)) ? { name: h.name.split(/[/\\]/).at(-1)!.slice(0, 200), kind: h.kind, bytes: h.bytes, sha256: h.sha256.toLowerCase() } : null; };
const fits = (kind: string, v: unknown): boolean => (kind === 'number' ? typeof v === 'number' && Number.isFinite(v) : kind === 'json' ? typeof v === 'object' || (typeof v === 'string' && ((): boolean => { try { JSON.parse(v); return true; } catch { return false; } })()) : typeof v === 'string');
/** an answer as the door takes it (../steps/kinds.ts: the words under answer, the rest under outputs) as one list by the id of each output */
export const flat = (a: Item): Item => { const { outputs, ...rest } = a ?? {}; return outputs && typeof outputs === 'object' && !Array.isArray(outputs) ? { ...rest, ...outputs } : { ...rest, ...(outputs === undefined ? {} : { outputs }) }; };
/** seen: what the check of the app itself would have beside the words (the inputs, the notes); a rule that needs it and has it not is left unproved */
export function proofOf({ step, rules, answer, said, seen = null, lang = 'en' }: { step: string; rules: StepRule[]; answer: Item; said: SaidOf[]; seen?: Omit<Seen, 'answer'> | null; lang?: Lang }): Proof[] {
  return rules.map((r): Proof => {
    const own = list(said).find((s) => one(s?.rule) === one(r.rule)), words = own && !empty(own.words) ? String(own.words).slice(0, 2000) : null, is = (checked: Proof['checked'], verdict: Proof['verdict'], why: keyof typeof PROVED): Proof => ({ step, rule: r.rule, said: words, checked, verdict, why: provedWords(why, lang) });
    const byWord = (none: Proof): Proof => (own?.holds === false ? is('nobody', 'fail', 'admits') : words ? is('nobody', 'unproved', 'word') : none);
    if (r.by === 'owed') return byWord(is('nobody', 'missing', 'none'));
    const sole = Object.values(answer ?? {}), v = answer?.[r.id] ?? (r.by === 'check' && r.id === 'answer' && sole.length === 1 ? sole[0] : undefined);
    if (r.by === 'output') {
      if (empty(v)) return is('nobody', 'missing', 'none');
      if (FILES.includes(r.kind)) { const h = handedOf(v); return !h ? is('nobody', 'unproved', 'word') : r.kind !== 'file' && h.kind !== r.kind ? is('dotline', 'fail', 'form') : own?.holds === false ? is('nobody', 'fail', 'admits') : is('nobody', 'unproved', 'away'); }
      return !fits(r.kind, v) ? is('dotline', 'fail', 'form') : own?.holds === false ? is('nobody', 'fail', 'admits') : is('dotline', 'pass', 'came');
    }
    if (empty(v)) return is('nobody', 'missing', 'none');
    if (r.check.rule === 'ai-reads') return byWord(is('nobody', 'missing', 'none'));
    const alone = ['banned', 'length'].includes(r.check.rule) || (r.check.rule === 'contains' && !r.check.words.some((w) => w.startsWith('field:')));
    if (typeof v !== 'string' || (!alone && !seen)) return own?.holds === false ? is('nobody', 'fail', 'admits') : is('nobody', 'unproved', 'blind');
    return checkRule(r.check, { input: {}, message: '', notes: {}, named: [], ...seen, answer: v }).ok ? own?.holds === false ? is('nobody', 'fail', 'admits') : is('dotline', 'pass', 'holds') : is('dotline', 'fail', 'breaks');
  });
}
/** a person looked at these: what nobody could prove holds by their eye. What is missing or failed stays as it is */
export const seenByPerson = (proofs: Proof[], rules: string[], lang: Lang = 'en'): Proof[] => proofs.map((p) => (p.verdict === 'unproved' && rules.includes(p.rule) ? { ...p, checked: 'person', verdict: 'pass', why: provedWords('person', lang) } : p));
