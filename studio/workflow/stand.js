// What a draft still lacks, told apart: the design (what is drawn or written is not whole), what one run needs (no fault of the draft), and what this server does not do yet. Each thing once, with its step, its reason and the one way out.
// Read from the list every page counts (lacks.js, server/studio/lacks.ts); nothing is judged here. No DOM: tested without a browser.
import '../words.testing.js';
import '../words.once.js';
import { w } from '../words.js';
import { atRun } from './lacks.js';

const TOOL = ['tool-wanted', 'missing-tool-definition', 'unknown-tool', 'tool-spec-refused'];
/** a row says its step first; here the step stands above the reason, so it is not said twice */
const said = (text, name) => { const front = `“${name}” `; return name && text.startsWith(front) && text.length > front.length ? text[front.length].toUpperCase() + text.slice(front.length + 1) : text; };
const ENDS = { image: ['jpg, png, webp', '10 MB'], table: ['csv', '10 MB'], sound: ['wav, mp3', '2 GB'], video: ['mp4, mov', '2 GB'] }; // as server/uploads.ts takes them
/** an input that is given at the run, by its kind and its limits */
export const inputWords = (f) => { const [ends, most] = ENDS[f?.accept] ?? []; return ends ? w('ar.input', { name: f.name, kind: w(`ar.k.${f.accept}`), ends, most }) : f?.name ?? w('ar.k.file'); };
/** rows: p.live.lacks · g: the graph · fields: the form → { design, cannot, run, later }, each { row, step, name, why, fix }. fix: agent · approve (words a person reads first) · field (a form of the app)
 *  run: what one run needs (no fault of the draft), each with its own way: give · able · connect · aside · open. halts: the server cannot try the draft without it */
export function standOf(rows, g, fields = []) {
  const out = { design: [], cannot: [], run: [], later: [] }, nameOf = (id) => g.nodes.find((n) => n.id === id)?.name ?? g.groups.find((x) => x.id === id)?.label ?? null;
  for (const row of rows ?? []) {
    const step = row.node ?? row.step ?? null, name = nameOf(step), it = { id: row.id, row, step, name, why: said(row.text, name), fix: row.words || row.kind === 'context' ? 'approve' : row.sort === 'agent' && TOOL.includes(row.code) ? 'agent' : 'field' };
    if (!atRun(row)) { out[row.stops === 'design' ? 'design' : 'later'].push(it); continue; }
    const wants = g.nodes.find((n) => n.id === step)?.raw?.wanted?.name, client = row.kind === 'client', way = row.sort === 'input' ? 'give' : client ? 'connect' : row.by === 'architect' ? 'aside' : row.sort === 'ability' ? 'able' : 'open';
    const why = way === 'give' ? inputWords(fields.find((f) => f.id === row.slot) ?? { name: name ?? row.text }) : client ? w('ar.client') : way === 'able' ? w('ar.ability', { what: wants ?? name ?? row.text }) : way === 'open' && step ? w(wants ? 'st.tool' : 'st.toolNoName', { tool: wants }) : row.text;
    out.run.push({ ...it, why, way, halts: way === 'open', how: { give: w('ar.inputHow'), connect: w('ar.clientHow'), able: w('ar.abilityHow') }[way] ?? null });
  }
  for (const n of g.nodes) if (n.raw?.ability && !out.run.some((i) => i.way === 'able' && i.step === n.id)) out.run.push({ id: `able:${n.id}`, row: null, step: n.id, name: n.name, why: w('ar.ability', { what: n.raw.ability }), way: 'able', halts: false, how: w('ar.abilityHow') });
  const own = (id, name, why) => out.cannot.push({ id: `run:${id}`, row: null, step: id, name, why, fix: 'agent' });
  for (const n of g.nodes) if (n.type === 'branch') own(n.id, n.name, w('st.branch'));
  for (const x of g.groups) if (x.kind === 'loop') own(x.id, x.label, w('st.loop'));
  return out;
}
/** a file that is given at the run, or a tool of the person's own AI: a round on this server has neither, so the test is one with that AI */
export const byOwnAi = (i) => i.way === 'give' || i.way === 'able';
/** what the agent is asked. The revision, the bindings, the issues and the tools that are here are added by the server */
export const fixWords = (i) => `${i.name ? `“${i.name}” cannot run: ` : 'The draft cannot run: '}${i.why.replace(/\s*$/, '')} Use the checks this app has. Keep every rule as strict as it is.`;
/** the words of the head of the canvas */
export function standWords({ design, cannot: own, run = [] }, empty) {
  const cannot = [...own, ...run.filter((i) => i.halts)];
  if (empty) return w('st.empty');
  return [w('st.draft'), design.length ? w('st.fill', { n: design.length }) : null, cannot.length ? w('st.cannot', { n: cannot.length }) : null].filter(Boolean).join(' · ') + (design.length || cannot.length ? '' : ` · ${w('st.canTest')}`);
}
