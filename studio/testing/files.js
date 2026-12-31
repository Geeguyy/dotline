// What may fill the file slots of a draft for one test: the project's test files, its own attached files, or the case's words when the
// draft reads no file. Kept apart so that readiness (workflow/validate.js) and the pin read the same answer. No DOM.
import { fileSets as SETS } from './fixtures.js';

export const slotsOf = (g) => [...new Set(g.nodes.flatMap((n) => [...(n.file ? [n.file] : []), ...(n.uses ?? [])]))];

export function fileSetsOf(d, p) {
  const need = slotsOf(d.graphs[p.graph] ?? { nodes: [] });
  if (!need.length) return [{ id: 'case-input', kind: 'words', files: [] }];
  const own = need.map((slot) => (p.files?.[slot] ? { slot, name: p.files[slot].name, size: p.files[slot].size } : null));
  const fits = (s) => need.every((slot) => s.files.some((f) => f.slot === slot));
  return [
    ...(p.testFiles ?? SETS[p.id] ?? []).filter(fits).map((s) => ({ ...s, kind: 'test' })),
    ...(own.every(Boolean) ? [{ id: 'project', kind: 'project', files: own }] : []),
  ];
}
