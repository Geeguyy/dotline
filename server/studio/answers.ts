// One press for the whole card (docs/missing/CONTRACT.md, One card, one press): every answer is read against the card as it stands now, and refused as a whole when one of them is not right. What code can lay it lays: a choice the agent advised (its
// draft stands on it already), a goal, a purpose, an ability, a check, an approver, the words of a note. The rest goes to the agent in one question (live.ts answersIn). Nothing is written here, and no AI is asked.
import { ownerIdOf } from '../access.ts';
import type { User } from '../auth.ts';
import type { Context } from '../context.ts';
import { Refusal } from '../util.ts';
import { approveOf, type Lacking } from './lacks.ts';
import { cardOf, type Missing } from './missing.ts';
import type { Patch, Sides } from './proposal.ts';
import { checksAfter } from './report.ts';
import { cardWords, refusedWords, type Lang, type REFUSED } from './say.ts';
import { wordRows, type WordRow } from './words.ts';

type Item = Record<string, any>;
type Row = Lacking & Missing & Item;
/** words: the whole card as it was answered · typed: what the person wrote themself on it · start: what code lays · settled: what was decided, for the requirements · answered: the rows that are asked no more · byPerson: the steps whose canvas the
 *  person wrote · rest: what the agent is asked, once · named: the steps those answers are about · approve, write: the notes and Skills said yes to, and those the person wrote */
export type Card = { words: string; typed: string[]; start: { goal: string | null; patch: Patch }; settled: string[]; answered: string[]; byPerson: string[]; rest: string | null; named: string[]; approve: WordRow[]; write: { name: string; text: string }[] };
const list = (x: unknown): any[] => (Array.isArray(x) ? x : []), MOST: Record<string, number> = { noPurpose: 600, noCapability: 300, noRuleCheck: 500, goal: 2000 };

export function readCard(context: Context, user: User, body: Item, x: Item, lang: Lang): Card {
  const no = (code: keyof typeof REFUSED, more: Item = {}): Refusal => new Refusal(refusedWords(code, lang), code === 'answers_stale' ? 409 : 400, { code, ...more });
  if (Object.keys(body).some((k) => !['base', 'answers'].includes(k)) || !Array.isArray(body.answers) || body.answers.some((a) => typeof a?.id !== 'string' || typeof a?.value !== 'string')) throw no('answers_invalid');
  if (body.base !== x.print) throw no('answers_stale', { stale: true });
  const card = cardOf(x.lacks as Row[]), said = new Map<string, string>(); for (const a of body.answers as { id: string; value: string }[]) { if (said.has(a.id) || !card.some((r) => r.id === a.id)) throw no('answer_unknown', { row: a.id }); said.set(a.id, a.value.trim()); }
  const lost = card.find((r) => r.stops === 'design' && !said.has(r.id)); if (lost || !said.size) throw no('answer_missing', { row: lost?.id ?? null });
  const out: Card = { words: '', typed: [], start: { goal: null, patch: {} }, settled: [], answered: [], byPerson: [], rest: null, named: [], approve: [], write: [] }, p = out.start.patch, all: { text: string; value: string }[] = [], rest: { text: string; value: string }[] = [], drafts = wordRows(context), later = new Set<string>();
  const owe = (id: string, y: Item): void => { p.owes = { ...p.owes, [id]: { ...p.owes?.[id], ...y } }; out.byPerson.push(id); };
  for (const r of card) {
    const v = said.get(r.id); if (v === undefined) continue; const c = r.choices.find((y) => y.value === v), shown = c?.label ?? v;
    if (!v || v.length > (MOST[r.kind] ?? 4000)) throw no('answer_empty', { row: r.id }); if (!c && (r.words || r.kind === 'noApprover')) throw no('answer_choice', { row: r.id }); if (r.kind === 'goal' && v.length < 10) throw no('answer_short', { row: r.id });
    all.push({ text: r.text, value: shown }); if (!c) out.typed.push(v); const agent = (): void => { rest.push({ text: r.text, value: c?.effect ? `${shown} (${c.effect})` : shown }); if (r.step) out.named.push(r.step); };
    if (r.words) { const w = drafts.find((y) => y.id === r.words.id && y.kind === (r.words.kind === 'skill' ? 'skill' : 'note')); if (v === 'later') { later.add(r.words.id); continue; } if (!w || v !== approveOf(w.content)) throw no('answer_choice', { row: r.id }); if (!out.approve.includes(w)) out.approve.push(w); continue; }
    if (r.kind === 'noApprover') { if (v !== 'later' && r.step) owe(r.step, { who: v === 'me' ? user.id : Number(v.slice(1)) }); continue; }
    if (r.kind === 'toWrite') { if (/[/\\]|^\./.test(r.name) || [...r.name].length > 60) throw no('answer_empty', { row: r.id }); out.write.push({ name: r.name, text: v }); continue; }
    out.answered.push(r.id);
    if (r.kind === 'decide') { out.settled.push(`${r.text.slice(0, Math.max(40, 196 - shown.length))}: ${shown}`.slice(0, 200)); if (v !== r.advice) agent(); continue; }
    if (r.kind === 'goal') { out.start.goal = v; continue; }
    if (r.kind === 'noPurpose' && r.step) { const f = list(x.draft.fields).find((y) => y.id === r.step || `in-${y.id}` === r.step); if (f && !list(x.draft.steps).some((y) => y.id === r.step)) p.fields = { ...p.fields, [f.id]: { ...f, help: v } }; else owe(r.step, { purpose: v }); continue; }
    if (r.kind === 'noCapability' && r.step) { owe(r.step, { capability: v }); continue; }
    if (r.kind === 'noRuleCheck' && r.open.step && r.rule) { const at = r.open.step, had = list(p.owes?.[at]?.checksMore ?? x.canvas.steps[at]?.checksMore); owe(at, { checksMore: [...had, { id: `${at}.r${had.length + 1}`, v: 1, text: v, critical: true, rule: r.rule }] }); continue; }
    agent();
  }
  out.approve = out.approve.filter((w) => !later.has(w.id)); // one word that two steps read, and only one yes
  if ((out.approve.length || out.write.length) && ownerIdOf(context.db, context.project.id) !== user.id) throw no('answer_owner');
  if (out.approve.some((w) => w.kind === 'skill' && [...w.content.trim()].length > 8000)) throw no('answer_empty');
  out.words = cardWords(lang, all); out.rest = rest.length ? cardWords(lang, rest) : null; return out;
}

const changed = (a: Item[], b: Item[]): string[] => [...new Set([...a, ...b].map((x) => String(x.id)))].filter((id) => JSON.stringify(a.find((x) => x.id === id)) !== JSON.stringify(b.find((x) => x.id === id)));
/** does the agent change more than the steps the answers name. mine: the same proposal with nothing in it but what code laid */
export function goesBeyond(s: Sides, mine: Sides, named: string[]): boolean {
  const ok = (id: string): boolean => named.includes(id) || named.some((n) => checksAfter(s.after.steps, n).some((c) => c.id === id) || checksAfter(mine.after.steps, n).some((c) => c.id === id)), order = (x: Item[], y: Item[]): string => x.map((z) => z.id).filter((id) => y.some((z) => z.id === id)).join();
  if (s.rows.some((r) => r.guard && !r.refused) || (s.fill?.goal ?? null) !== (mine.fill?.goal ?? null) || s.fill?.words.length || JSON.stringify(s.laid?.requirements ?? null) !== JSON.stringify(mine.laid?.requirements ?? null)) return true;
  const drawn = Object.entries(s.canvas.after.steps), were = Object.entries(mine.canvas.after.steps), steps = changed(were.map(([id, x]) => ({ ...x, id })), drawn.map(([id, x]) => ({ ...x, id })));
  return ![...changed(mine.after.steps, s.after.steps), ...changed(mine.after.fields, s.after.fields), ...changed(list(mine.after.outputs), list(s.after.outputs)), ...steps].every(ok) || changed(mine.after.cases, s.after.cases).some((id) => ![...mine.after.cases, ...s.after.cases].filter((c) => c.id === id).every((c) => c.edge && ok(String(c.edge.step)))) // the length cases of a limit go with it
    || order(mine.after.steps, s.after.steps) !== order(s.after.steps, mine.after.steps);
}
