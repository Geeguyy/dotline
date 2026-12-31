// The contract of a step: what the canvas shows, what 3.5 asks the client for, and what Testing judges by. It is read from the step
// itself, never written twice. Also: which rule of the Skill is carried by which step and check. No DOM.
//
// Fields a step has for it, beside those it had: constraints (text) · capability (what the client must be able to do) · evidence
// [{ id, name, type, required }] · checks [{ id, v, text, critical, rule?, evaluator?, reads? }] · onMissing (stop | ask) ·
// onFail (stop | retry | ask, with retries). A check written as plain text (Build App, older data) counts as version 1.
import * as G from './graph.js';
import { executorOf, resolve, refsOf, cmpV, itemOf } from '../resources.js';
import { modeOf, modeId } from '../mode.js';
import { parseSkill } from '../start/skillParse.js';

export const EVIDENCE = ['ranges', 'cutlist', 'clip', 'technical', 'output'];
export const ON_MISSING = ['stop', 'ask'];
export const ON_FAIL = ['stop', 'retry', 'ask'];

export const checksOf = (n) => (n.checks ?? []).map((c, i) => (typeof c === 'string' ? { id: `${n.id}.c${i + 1}`, v: 1, text: c } : c));
export const checkText = (c) => (typeof c === 'string' ? c : c.text);
export const isWork = (n) => ['agent', 'capability'].includes(n.type) && executorOf(n) === 'external';
export const evidenceOf = (n) => (executorOf(n) === 'person' ? [{ id: '1', name: n.evidence?.[0]?.name ?? checksOf(n)[0]?.text ?? null, type: 'review', required: true }] : n.evidence ?? []);
export const stepRevision = (n) => { const { pos, x, y, group, ...rest } = n; return G.hash(JSON.stringify(rest)).padStart(6, '0').slice(0, 6); };

export function contractOf(p, g, n) {
  return {
    id: n.id, revision: stepRevision(n), mode: modeId(p), executor: executorOf(n),
    instruction: n.instructions || n.purpose || '', constraints: n.constraints ?? '', in: G.inputsOf(n), out: G.outputOf(n),
    skill: n.skill ?? null, brain: n.brain ?? [], capability: n.capability ?? null,
    evidence: evidenceOf(n), checks: checksOf(n), onMissing: n.onMissing ?? 'stop', onFail: n.onFail ?? (n.retries ? 'retry' : 'stop'), retries: n.retries ?? 0,
  };
}

// the checks a person wrote in the form, laid over those that were: a changed one gets the next version, a new one its own ID
export function mergeChecks(n, rows) {
  const was = checksOf(n);
  let k = Math.max(0, ...was.map((c) => Number(/\.c(\d+)$/.exec(c.id)?.[1] ?? 0)));
  return rows.filter((r) => r.text.trim()).map((r) => {
    const o = was.find((c) => c.id === r.id);
    if (o?.exact) return o; // code holds it against a field of the form: it is taken away or changed through the agent, never typed over
    const next = { ...(o ?? { id: `${n.id}.c${++k}`, v: 1 }), text: r.text.trim(), critical: !!r.critical, ...(r.rule ? { rule: r.rule } : {}) };
    if (!r.rule) delete next.rule;
    const same = o && o.text === next.text && !!o.critical === next.critical && (o.rule ?? '') === (next.rule ?? '');
    return o && !same ? { ...next, v: o.v + 1 } : next;
  });
}
export function mergeEvidence(n, rows) {
  let k = Math.max(0, ...(n.evidence ?? []).map((e) => Number(e.id) || 0));
  return rows.filter((r) => r.name.trim()).map((r) => ({ id: r.id ?? String(++k), name: r.name.trim(), type: r.type, required: r.required !== false }));
}

// ---------- the rules of the Skill, and what carries each ----------
export const ruleKey = (t) => String(t).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
// a rule that forbids or demands is critical; one that only prefers is not
export const isCritical = (t) => /\b(never|must|do not|don't)\b/i.test(t);

// the Skills the draft works by: each at the newest version one of its steps pins; before any step pins one, the project's own
export function skillsOf(d, p, g) {
  const best = new Map();
  for (const n of g.nodes) if (n.skill?.version != null && (!best.has(n.skill.id) || cmpV(n.skill.version, best.get(n.skill.id)) > 0)) best.set(n.skill.id, n.skill.version);
  return [...best].map(([id, version]) => ({ kind: 'skill', id, version })).map((ref) => ({ ref, res: resolve(d, ref, { project: p.id }) })).filter((x) => x.res.ok && !x.res.restricted);
}
export function coverageOf(d, p, g = d.graphs[p.graph]) {
  if (!modeOf(p).contract || !g?.nodes.length) return [];
  const checks = g.nodes.flatMap((n) => checksOf(n).filter((c) => c.rule).map((c) => ({ n, c, key: ruleKey(c.rule) })));
  return skillsOf(d, p, g).flatMap(({ ref, res }) => parseSkill(res.content).constraints.map((r) => {
    const hit = checks.find((x) => x.key === ruleKey(r.text)) ?? null;
    return { skill: ref, skillName: res.item.name, text: r.text, critical: isCritical(r.text), step: hit?.n.id ?? null, stepName: hit?.n.name ?? null, check: hit?.c ?? null };
  }));
}
// every rule a check of this project may be tied to
export const rulesFor = (d, p, g = d.graphs[p.graph]) => [...new Set(coverageOf(d, p, g).map((r) => r.text))];

// what a Touchstone check reads of what was handed in, and whether the clip is part of it
export function readsOf(g, n) {
  const before = new Set(); const st = [n.id];
  while (st.length) { const id = st.pop(); for (const e of g.edges.filter((x) => x.to === id)) for (const f of G.isLoopId(g, e.from) ? G.groupOf(g, e.from).nodes : [e.from]) if (!before.has(f)) { before.add(f); st.push(f); } }
  const given = g.nodes.filter((x) => before.has(x.id)).flatMap((x) => evidenceOf(x).map((e) => ({ ...e, step: x.id })));
  const want = n.reads ?? [];
  return { types: want, from: given.filter((e) => want.includes(e.type)), lacks: want.filter((t) => !given.some((e) => e.type === t)), seesClip: want.includes('clip') };
}
export { refsOf, itemOf };
