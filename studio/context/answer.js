// Answers of Ask, from the project's own data: what a step is and what binds it, a loop, and what Project Brain says about a question, each
// passage with its note, version and source. It reads and never writes. Everything is worked out from the references of the message.
import * as G from '../workflow/graph.js';
import { contractOf } from '../workflow/contract.js';
import { ask, askedWords, quote } from '../brain/search.js';
import { itemOf, executorOf } from '../resources.js';
import { graphOf } from '../model.js';
import { atRun } from '../workflow/lacks.js';
import { checkWorkflow } from '../workflow/validate.js';
import { readRef } from './refs.js';
import { w } from '../words.js';

const list = (xs) => xs.filter(Boolean).join(', ');
export function stepText(d, p, n) {
  const g = graphOf(d, p), gr = G.nodeOf(g, n.id) ? null : n;
  if (gr) return [w('ctx.an.loop', { name: gr.label, steps: list(gr.nodes.map((id) => G.nameOf(g, id))) }), gr.limit?.retries != null || gr.limit?.max != null ? w('ctx.an.loopLimit', { n: gr.limit.retries ?? gr.limit.max }) : null].filter(Boolean).join('\n');
  const c = contractOf(p, g, n), name = (r) => { const x = readRef(d, p, r); return `${x.name}${x.v ? ` ${x.v}` : ''}${x.ok ? '' : ` (${w(`ctx.st.${x.state}`)})`}`; };
  const lacks = checkWorkflow(d, p).design.concat(checkWorkflow(d, p).ready).flatMap((x) => x.items).filter((i) => i.node === n.id && !i.soft && !atRun(i)).map((i) => i.text);
  return [
    `${n.name}: ${n.purpose || w('ctx.an.noPurpose')}`,
    w('ctx.an.by', { who: w(`ctx.an.ex.${executorOf(n)}`) }),
    c.in.length ? w('ctx.an.in', { what: list(c.in.map((i) => i.name)) }) : null, c.out ? w('ctx.an.out', { what: c.out.name }) : null,
    c.checks.length ? `${w('ctx.an.rules')}\n${c.checks.map((x) => `- ${x.text}${x.critical ? ` (${w('ctx.pr.critical')})` : ''}`).join('\n')}` : w('ctx.an.noRules'),
    c.skill || c.brain.length ? w('ctx.an.bound', { what: list([c.skill, ...c.brain].filter(Boolean).map(name)) }) : w('ctx.an.noBound'),
    c.evidence.length ? w('ctx.an.evidence', { what: list(c.evidence.map((e) => e.name)) }) : null,
    lacks.length ? w('ctx.an.lacks', { what: lacks.join('; ') }) : null,
  ].filter(Boolean).join('\n');
}
// the project as it is with only the pinned version of each named note, so a question is answered from the version of its chip
function pinnedTo(d, refs) {
  const brain = { ...d.brain };
  for (const r of refs) { const it = itemOf(d, 'brain', r.id); if (it) brain[r.id] = { ...it, versions: it.versions.filter((v) => String(v.v) === String(r.version)) }; }
  return { ...d, brain };
}
// What the notes say. id: the ASK number it will be kept under, which its passages name.
export function brainText(d, p, { q, refs = [], id, need = null }) {
  const all = !refs.length || refs.some((r) => r.id === '*'), named = refs.filter((r) => r.id !== '*');
  const r = ask(all ? d : pinnedTo(d, named), p, { q, sources: all ? null : named.map(({ id: x }) => ({ id: x })), need: need ?? (all ? null : 1) });
  const read = r.hits.map((x) => { const y = quote(d, p, x); return `- ${y.name} v${y.version}, line ${x.line}: ${y.text}`; }).join('\n') || w('br.ask.none');
  const out = [];
  if (r.hits.length) out.push(`${w(r.conflicts.length ? 'pg.brain.conflict' : 'pg.brain.found')}\n${r.hits.slice(0, 4).map((_, i) => `⟦a:${id}:${i}⟧`).join('\n')}`);
  else if (r.state === 'restricted') out.push(w('ctx.no.restricted'));
  else out.push(all ? w('pg.brain.none') : w('ctx.an.notInNote', { names: named.map((x) => { const y = readRef(d, p, x); return `${y.name} ${y.v}`; }).join(', ') }));
  if (r.locked) out.push(w(r.locked === 1 ? 'ctx.an.locked1' : 'ctx.an.locked', { n: r.locked }));
  return { asked: r, text: out.join('\n'), read, found: !!r.hits.length };
}
// Without a reference: the Brain answers first only when an approved note has every word of the question
export const brainKnows = (d, p, q) => { const n = askedWords(q).length; return n >= 2 && ask(d, p, { q, need: n }).hits.some((h) => h.words.length); };
export const relationText = (d, p, n, r) => {
  const has = (n.brain ?? []).concat(n.skill ?? []).find((x) => x.kind === r.kind && x.id === r.id), x = readRef(d, p, r);
  return !has ? w('ctx.an.relNone', { step: n.name, name: x.name, v: x.v }) : String(has.version) === String(r.version) ? w('ctx.an.relBound', { step: n.name, name: x.name, v: x.v }) : w('ctx.an.relOther', { step: n.name, name: x.name, v: x.v, has: `v${has.version}` });
};
