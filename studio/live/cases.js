// The test cases of a draft as a person changes them: what was written in the form → the rows the server keeps (draft/cases.json). No DOM and no store: tested without a browser.
import { w } from '../words.js';

/** a word and the output it is held against ('' = all that comes out), as one line of the form and of the case (server/evals.ts wordsIn reads it) */
export const wordIn = (at, word) => (at ? `output:${at}:${word}` : word);
/** … and back. outs: the outputs of the workflow; a line that names none of them stands as it was written */
export function partOf(line, outs = []) {
  const rest = /^output:([^]*)$/i.exec(line)?.[1]; if (rest === undefined) return { at: '', word: line };
  for (const o of outs) for (const n of [o.name, o.id]) if (n && rest.toLowerCase().startsWith(`${n.toLowerCase()}:`)) return { at: o.id, word: rest.slice(n.length + 1) };
  return { at: '', word: line };
}
export const linesOf = (text) => String(text ?? '').split('\n').map((x) => x.trim()).filter((x) => x && !/^output:[^:]*:$/i.test(x));
const nextId = (rows) => `C-${1 + Math.max(0, ...rows.map((c) => Number(/^C-(\d+)$/.exec(c.id)?.[1]) || 0))}`; // as the server numbers them
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/** what stands in the form for a case, or for a new one */
export const formOf = (c, fields, files = []) => ({ name: c?.name ?? '', given: Object.fromEntries(fields.length || files.length ? fields.map((f, i) => [f.id, String(c?.input?.[f.id] ?? (i ? '' : c?.given ?? ''))]) : [['', c?.given ?? '']]), files: { ...c?.files }, empty: c?.empty === true, expect: c?.expect ?? '', must: (c?.must ?? []).join('\n'), not: (c?.not ?? []).join('\n'), critical: c?.important === true, why: '' });
/** what is still missing, by the box it is missing in. was: the case as it is kept · files: the inputs of the form that take a file */
export function wrongIn(f, was = null, files = []) {
  const err = {};
  if (!f.name.trim()) err.name = w('cs.need.name');
  if (!f.empty && !Object.values(f.given).some((x) => x.trim()) && !Object.keys(f.files).length && !files.some((x) => x.must)) err[files.length && !Object.keys(f.given).length ? `file-${files[0].id}` : 'input'] = w('cs.need.input');
  if (!f.empty && !was?.edge && !['ask', 'reject'].includes(was?.want)) for (const x of files) if (x.must && !f.files[x.id]) err[`file-${x.id}`] = w('cs.need.file');
  if (!linesOf(f.expect).length && !linesOf(f.must).length && !['ask', 'reject'].includes(was?.want) && !was?.reply) err.expect = w('cs.need.expected');
  if (was?.important === true && !f.critical && !f.why.trim()) err.why = w('cs.need.why');
  return err;
}
/** → { rows, id, label, act } or { same } or { error } */
export function saveCase(rows, fields, id, f, at, files = []) {
  const was = id ? rows.find((c) => c.id === id) : null; if (id && !was) return { error: w('cs.no.gone') };
  const { important: _, markWhy, empty: __, must: ___, files: ____, ...rest } = was ?? { off: null }, nid = id ?? nextId(rows), values = Object.values(f.given), must = linesOf(f.must), names = Object.fromEntries(files.map((x) => [x.id, f.files[x.id]?.name ?? ''])), blank = ![...values, ...Object.values(names)].some((x) => x.trim()), named = (x) => Object.fromEntries(Object.entries({ ...x, ...f.given, ...names }).filter(([k, v]) => v || !(k in names)));
  const next = { ...rest, id: nid, name: f.name.trim(), given: [...values, ...Object.values(names)].find((x) => x.trim())?.trim() ?? (was?.edge ? was.given : ''), ...(fields.length || files.length ? { input: named(was?.input) } : {}), ...(Object.keys(f.files).length ? { files: f.files } : {}), ...(blank && f.empty ? { empty: true } : {}), expect: linesOf(f.expect).length ? f.expect.trim() : '', ...(must.length ? { must } : {}), not: linesOf(f.not), ...(f.critical ? { important: true } : was?.important ? { markWhy: f.why.trim() } : markWhy ? { markWhy } : {}) };
  const bare = (c) => { const { at: when, ...x } = c; return Object.fromEntries(Object.entries({ must: [], not: [], ...x, ...(fields.length === 1 && !x.input ? { input: { [fields[0].id]: x.given } } : {}) }).sort(([a], [b]) => (a < b ? -1 : 1))); };
  if (was && same(bare(was), bare(next))) return { same: true };
  next.at = at;
  return { id: nid, rows: was ? rows.map((c) => (c.id === id ? next : c)) : [...rows, next], label: w(was ? 'undo.cs.changed' : 'undo.cs.added', { id: nid }), act: w(was ? 'act.cs.changed' : 'act.cs.added', { id: nid, name: next.name }) };
}
/** does: delete · retire · back */
export function moveCase(rows, id, does) {
  const was = rows.find((c) => c.id === id); if (!was || (does === 'back') !== Boolean(was.off)) return { error: w('cs.no.gone') };
  return { id, rows: does === 'delete' ? rows.filter((c) => c.id !== id) : rows.map((c) => (c.id === id ? { ...c, off: does === 'back' ? null : w('cs.offWhy') } : c)), label: w(`undo.cs.${does}`, { id }), act: w(`act.cs.${does}`, { id, name: was.name }) };
}
