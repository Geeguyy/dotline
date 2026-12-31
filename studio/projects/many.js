// Several projects at once, the plain rules: what stays chosen, one press after another, and the words of the end. No DOM: tested without a browser.
import { w } from '../words.js';

/** choosing holds only what is shown */
export const onlyShown = (chosen, shown) => new Set(shown.filter((id) => chosen.has(id)));
/** what a person types to delete n projects. It is compared as it stands */
export const leadWords = (n, company) => w(n === 1 ? 'list.leadOne' : 'list.lead', { n, company });
export const typedFor = (n) => `delete ${n} project${n === 1 ? '' : 's'}`;
/** each is pressed by itself, in order. press answers why it was refused, or nothing: one that stays stops none of the others */
export async function oneByOne(items, press) {
  const went = [], stayed = [];
  for (const x of items) { const why = await press(x); if (why) stayed.push({ ...x, why }); else went.push(x); }
  return { went, stayed };
}
const NAMED = 5;
const namesOf = (items) => items.slice(0, NAMED).map((x) => x.name).join(', ') + (items.length > NAMED ? ` ${w('many.more', { n: items.length - NAMED })}` : '');
/** "3 projects archived: A, B, C. Not changed: D. Why." Every one that stayed is named with its reason */
export const endWords = (key, { went, stayed }) => [went.length ? `${w(went.length === 1 ? `${key}1` : key, { n: went.length })}: ${namesOf(went)}.` : null, ...stayed.map((x) => `${w('many.stayed', { name: x.name })} ${x.why}`)].filter(Boolean).join(' ');
