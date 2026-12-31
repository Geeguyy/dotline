// The one card (docs/missing/CONTRACT.md): every question a person has to answer, at once, with the advice chosen beforehand. What is typed is kept by the question, so a project that changed takes nothing away. No DOM: tested without a browser.
const PINNED = ['noApprover', 'context', 'ref']; // settled by a choice only: a person, or words that are read and approved
const askable = (r) => r.sort === 'decide' && (r.choices?.length > 0 || !(r.words || PINNED.includes(r.kind)));
/** the rows of the card, what stops the design first. Empty: there is no card */
export const cardRows = (rows) => { const all = (rows ?? []).filter(askable), stop = all.filter((r) => r.stops === 'design'); return stop.length ? [...stop, ...all.filter((r) => r.stops !== 'design')] : []; };
/** what stands chosen or written for a row: the person's own, else the advice, else nothing */
export const chosenOf = (r, said) => said[r.id] ?? r.advice ?? '';
/** { answers, open }: the body of the one press, or null while a question that stops the design has no answer */
export function answersOf(rows, said) {
  const all = rows.map((r) => ({ id: r.id, value: String(chosenOf(r, said)).trim(), must: r.stops === 'design' })), open = all.filter((x) => x.must && !x.value).map((x) => x.id);
  return { answers: open.length ? null : all.filter((x) => x.value).map(({ id, value }) => ({ id, value })), open };
}
/** the words that still belong to a question of the card as it is now */
export const keepWords = (rows, said) => Object.fromEntries(rows.filter((r) => r.id in said && (!r.choices.length || r.choices.some((c) => c.value === said[r.id]))).map((r) => [r.id, said[r.id]]));
