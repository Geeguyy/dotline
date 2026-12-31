// The common contract of what a workflow still lacks (docs/missing/CONTRACT.md): every row of the one list (lacks.ts) says which of five sorts it is, what it stops, and, when a person must answer, the choices and the advice.
// The Architect, the harness, the pages and the MCP doors all read this one shape. No AI, no words of any one kind of work. Changing it is the director's.
export const SORTS = ['decide', 'agent', 'input', 'ability', 'connect'] as const;
/** decide: a person has to choose · agent: the agent can mend it alone · input: the real thing is given when it runs · ability: the outside AI that does the work must be able to · connect: something is not connected yet */
export type Sort = (typeof SORTS)[number];
/** design: the workflow is not whole without it · run: the workflow is whole, one run needs it · null: worth saying, stops nothing */
export type Stops = 'design' | 'run' | null;
/** effect: what changes in the workflow when it is chosen, in the words of the reader */
export type Choice = { value: string; label: string; effect: string };
export type Missing = { sort: Sort; stops: Stops; why: string; choices: Choice[]; advice: string | null };
/** one question of the Architect beside its draft (the form's "decide"). step: the name of the step it is about, or empty for the whole. advice: the value of one choice */
export type Decide = { step: string; what: string; why: string; choices: Choice[]; advice: string };
/** what the outside AI hands in when a run takes a file: what it is and never the file, nor where it lies on that person's machine */
export type Handed = { name: string; kind: string; bytes: number; sha256: string };
/** one rule beside what came back. said: the words of the outside AI, never enough alone. checked: who saw that it holds. A run passes only when every rule is "pass", and "pass" is never by "nobody" */
export type Proof = { step: string; rule: string; said: string | null; checked: 'dotline' | 'person' | 'nobody'; verdict: 'pass' | 'fail' | 'missing' | 'unproved'; why: string };

type Row = { kind: string; code?: string; group: 'agent' | 'person' | 'connect'; blocks: boolean; why?: unknown; choices?: unknown; advice?: unknown };
const TOOL = ['tool', 'toolNoSpec', 'toolMissing'], CODES = ['tool-wanted', 'missing-tool-definition', 'tool-spec-refused', 'unknown-tool'];
/** outside: the person's own AI does the work (Build Workflow), so a tool this app has not is no hole of the workflow but something that AI must be able to do */
export function sortOf(r: Row, outside: boolean): Pick<Missing, 'sort' | 'stops'> {
  if (r.kind === 'file') return { sort: 'input', stops: 'run' };
  if (r.kind === 'cannot') return { sort: 'ability', stops: null };
  if (r.group === 'connect') return { sort: outside && (TOOL.includes(r.kind) || CODES.includes(r.code ?? '')) ? 'ability' : 'connect', stops: 'run' };
  return { sort: r.group === 'person' ? 'decide' : 'agent', stops: r.blocks ? 'design' : null };
}
export function missingOf<T extends Row>(r: T, outside: boolean): T & Missing {
  const choices = (Array.isArray(r.choices) ? r.choices : []) as Choice[], advice = typeof r.advice === 'string' && choices.some((c) => c.value === r.advice) ? r.advice : null;
  return { ...r, ...sortOf(r, outside), why: typeof r.why === 'string' ? r.why : '', choices, advice };
}
/** the one card: every question at once, what stops the design first */
export const cardOf = <T extends Missing>(rows: T[]): T[] => { const open = rows.filter((r) => r.sort === 'decide'); return [...open.filter((r) => r.stops === 'design'), ...open.filter((r) => r.stops !== 'design')]; };
/** the design is whole: nothing a person or the agent owes it. What a run needs is no fault of it */
export const isWhole = (rows: Missing[]): boolean => !rows.some((r) => r.stops === 'design');
export const passed = (proofs: Proof[]): boolean => proofs.length > 0 && proofs.every((p) => p.verdict === 'pass' && p.checked !== 'nobody');
