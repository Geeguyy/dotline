// A proposal that names the whole draft (a saved version brought back). What an existing case expects is guarded in it as in every other change: such a row stands on a line of its own, and only a ticked one is laid.
import type { Draft } from '../architect/change.ts';
import type { Canvas } from './canvas.ts';

// (a case the app itself laid at the edge of a limit goes with the limit)
const expects = (c: Record<string, any>): string => JSON.stringify([c.expect ?? '', c.must ?? [], c.not ?? [], c.want ?? null, c.reply ?? '', c.off ?? null]);
const guarded = (before: Draft, after: Draft) => before.cases.flatMap((c) => { if (c.edge) return []; const to = after.cases.find((x) => x.id === c.id); return !to || expects(to) !== expects(c) ? [{ was: c, to }] : []; });
export const wholeRows = (before: Draft, after: Draft, ticked: number[]) => guarded(before, after).map(({ was, to }, n) => ({ n, op: to ? 'change-case' : 'remove-case', words: to ? `The test case “${was.name}” expects something else in that version` : `The test case “${was.name}” is not in that version`, guard: true, refused: null, ticked: ticked.includes(n) }));
export function wholeSides(before: Draft, whole: { draft: Draft; canvas: Canvas }, ticked: number[]): { draft: Draft; canvas: Canvas } {
  const stay = guarded(before, whole.draft).filter((_, n) => !ticked.includes(n)).map((g) => g.was), left = new Map(stay.map((c) => [c.id, c]));
  const cases = [...whole.draft.cases.map((c) => { const kept = left.get(c.id); left.delete(c.id); return kept ?? c; }), ...left.values()];
  return { draft: { ...structuredClone(whole.draft), cases }, canvas: whole.canvas };
}
