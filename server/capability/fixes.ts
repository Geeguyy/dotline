// What an AI outside can do about a refusal, in English, beside the words of the app (engineer.ts): the pages keep theirs. A fix names what is really there in this draft, never a form alone,
// for a name that looks right and is not there costs the client minutes (P1-A, the check with the real Codex).
import type { Draft } from '../architect/change.ts';
import type { ToolHere } from '../architect/draft.ts';
import { readTable } from '../csv.ts';
import { factsOf, kindOf, type StepLike } from '../steps/bindings.ts';
import { builtIn } from '../steps/builtIn.ts';

type Item = Record<string, any>;
const list = (x: unknown): any[] => (Array.isArray(x) ? x : []), LINES: Record<string, string[]> = { today: builtIn('today')!.run({}, {}).lines.map(([k]) => k), 'compare-numbers': ['ผลเทียบ'], 'text-rule': ['Result', 'Characters', 'Reason'] };
/** the names a step's facts really have when it runs. null: not known before (a system answers with what it has) */
function gives(s: Item, tools: ToolHere[]): string[] | null {
  if (kindOf(s as StepLike) !== 'tool') return factsOf(s as StepLike);
  if (s.put === 'answer') return []; // what it makes becomes the answer, and no fact is kept (steps/tool.ts)
  if (s.tool === 'table-lookup') { try { return readTable(String(s.set?.table ?? ''))[0] ?? []; } catch { return []; } }
  const outs = tools.find((t) => t.id === s.tool)?.outs; return outs ? outs.map((o) => o.id) : LINES[String(s.tool)] ?? factsOf(s as StepLike);
}
/** of a tool alone: what a later step or an output may read of it */
export const givesOf = (id: string): string[] | null => LINES[id]?.map((x) => `fact:${x}`) ?? null;
const named = (xs: Item[]): string => xs.slice(0, 20).map((x) => `${x.id} (${x.name || 'no name'})`).join(', ') || 'none yet';
function sources(draft: Draft, before: Item[], tools: ToolHere[]): string {
  const all = [...(draft.fields as Item[]).filter((f) => f.kind !== 'file').map((f) => `field:${f.name}`), ...before.flatMap((s) => (s.put === 'answer' ? [] : gives(s, tools) ?? []).map((x) => `fact:${x}`)), ...before.filter((s) => kindOf(s as StepLike) === 'ai').map((s) => `answer:${s.id}`)];
  return all.length ? `What can be read here: ${[...new Set(all)].slice(0, 30).join(', ')}.` : 'Nothing can be read here yet: add an input, or a step before it.';
}
/** a source that is not there, and what is */
function sourceFix(what: string, from: string, draft: Draft, before: Item[], tools: ToolHere[]): string {
  const id = /^answer:(.+)$/.exec(from)?.[1], at = id ? before.find((s) => s.id === id || s.name === id) : undefined, facts = at && kindOf(at as StepLike) === 'tool' ? gives(at, tools) : null;
  const why = !from ? `${what} has no source.` : facts ? `${what} reads "${from}", but “${at!.name}” is a code step, and only an AI step has an answer to read by its name. Give the step "put":"facts" and read ${facts.map((x) => `fact:${x}`).join(' or ')}.` : `${what} reads "${from}", which nothing before it gives.`;
  const fact = /^fact:(.+)$/.exec(from)?.[1], hides = fact ? before.find((s) => s.put === 'answer' && gives({ ...s, put: 'facts' }, tools)?.includes(fact)) : undefined; if (hides) return `${what} reads "${from}", but the code step “${hides.name}” gives its result as the answer. Give that step "put":"facts".`;
  return `${why} ${sources(draft, before, tools)}`;
}
export const CASE_FIX = 'A case needs "name", "given" (one value for each input, in their order) and what is right: "want":"pass" with at least one word in "must" that stands in the result, or "want":"reject" when the workflow has to stop it, or "want":"ask".';

/** the way out of one fault, or null when there is no general one */
export function fixOf(b: Item, draft: Draft, tools: ToolHere[]): string | null {
  const steps = draft.steps as Item[], at = steps.findIndex((s) => s.id === b.step), s = steps[at];
  if (b.code === 'output-unsourced') { const o = list(draft.outputs).find((x) => x.id === b.field); return sourceFix(`The output “${o?.name ?? b.field}”`, String(o?.from ?? ''), draft, steps, tools); }
  if (b.code === 'unbound' && s) return sourceFix(`${b.field === 'from' ? '"from"' : `The input "${b.field}"`} of the step “${s.name}”`, String((b.field === 'from' ? s.from : s.with?.[b.field]) ?? ''), draft, steps.slice(0, at), tools);
  if (b.code === 'wrong-port') return 'An output needs an "id" of a-z, 0-9 and _ that begins with a letter, a "name", a "kind" such as text, and "from".';
  if (['case-blocked', 'no-cases'].includes(b.code)) return CASE_FIX;
  if (b.code === 'case-cannot-be') return 'Use "want":"ask" when an input that must be filled is empty, "want":"reject" when a check stops it, else "want":"pass" with every such input filled.';
  if (b.code === 'unknown-tool') return `Use the id of a tool that is here, exactly: ${tools.map((t) => t.id).join(', ')}.`;
  return null;
}
/** a change that could not be laid: its target is not there, or its case is not whole */
export function changeFix(op: Item, draft: Draft): string | null {
  const kind = String(op?.op ?? '').split('-')[1], all = { step: draft.steps, field: draft.fields, case: draft.cases }[kind as 'step'] as Item[] | undefined; if (!all) return null;
  if (!String(op.op).startsWith('add-') && !all.some((x) => x.id === op.target)) return `"target" is the id of a ${kind}. Here: ${named(all)}.`;
  return kind === 'case' ? CASE_FIX : null;
}
/** a fact by a name that no step gives when it runs. The rest of the app cannot tell beforehand and lets it stand, and then the output is missing from the result without a word */
export function silentIn(draft: Draft, tools: ToolHere[]): Item[] {
  const steps = draft.steps as Item[], lost = (from: unknown, before: Item[]) => { const id = /^fact:(.+)$/.exec(String(from ?? ''))?.[1]; if (!id) return false; const all = before.map((s) => gives(s, tools)); return !all.includes(null) && !all.some((g) => g!.includes(id)); };
  const no = (code: string, step: string | null, field: string, from: string) => ({ code, step, field, for: 'agent', words: `No step before it gives "${from}".` });
  return [...steps.flatMap((s, i) => [...(s.from && lost(s.from, steps.slice(0, i)) ? [no('unbound', s.id, 'from', s.from)] : []), ...Object.entries(s.with ?? {}).filter(([, v]) => lost(v, steps.slice(0, i))).map(([k, v]) => no('unbound', s.id, k, String(v)))]), ...list(draft.outputs).filter((o) => lost(o.from, steps)).map((o) => no('output-unsourced', null, o.id, o.from))];
}
/** both lists, each fault once */
export const withSilent = (found: Item[], draft: Draft, tools: ToolHere[]): Item[] => { const key = (b: Item) => `${b.code} ${b.step} ${b.field}`, had = new Set(found.map(key)); return [...found, ...silentIn(draft, tools).filter((b) => !had.has(key(b)))]; };
