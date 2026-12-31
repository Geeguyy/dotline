// What the agent may propose, made from the person's words and the references that stand beside them: rules, bindings, names and steps of the
// draft, or a Skill as a draft for the library. It writes nothing: a change is a list, applied by one function to a copy (to show and to
// check it) and, when a person presses Apply, to the draft. No DOM, no model: the words it knows are listed here.
import * as G from '../workflow/graph.js';
import { mergeChecks, checksOf } from '../workflow/contract.js';
import { bind, unbind } from '../skills/bind.js';
import { look, inScope, mayEdit } from '../brain/scope.js';
import { currentOf } from '../brain/versions.js';
import { itemOf, toolsOf } from '../resources.js';
import { graphOf } from '../model.js';
import { readRef, stepIn } from './refs.js';
import { w } from '../words.js';

// ---------- asked for a change? ----------
const VERBS = 'propose|suggest|change|add|remove|delete|rename|replace|set|make|build|create|write|update|edit|fix|improve|move|bind|attach|apply|insert|put|swap|turn|use|connect|disconnect|draft';
const ASKS_CHANGE = new RegExp(`(?:^|[.!?;:\\n]\\s*|\\b(?:please|then|and|also|just|now)\\s+|\\b(?:can|could|would|will)\\s+you\\s+(?:please\\s+)?|\\b(?:i want you to|i want to|i would like to|i'd like to|let's|let us|you should|go ahead and)\\s+)(?:${VERBS})\\b`, 'i');
const TH_CHANGE = /(?:^|\s|ช่วย|ให้|กรุณา|ขอ)(?:เสนอ|แก้|เพิ่ม|ลบ|เปลี่ยน|สร้าง|ทำให้|ตั้ง|เอาออก)/;
// a command typed by hand and sent as words (“/skill add a rule: …”) is not part of what is asked
const COMMAND = /(^|\s)\/(?:brain|skill|test|save-to-brain)(?=\s|$)[ \t]*/i;
export const bare = (text) => String(text ?? '').replace(COMMAND, '$1').trim();
export const wantsChange = (text) => ASKS_CHANGE.test(bare(text)) || TH_CHANGE.test(bare(text));
// “/skill …” that asks for a change is about a Skill: the one it names, or the only one this person may change
export function skillMeant(d, p, text) {
  if (!/(^|\s)\/skill(?=\s|$)/i.test(String(text ?? '')) || !wantsChange(text)) return null;
  const words = bare(text).toLowerCase(), mine = inScope(d, p, ['skill']).filter((it) => currentOf(it) && mayEdit(d, it, p).ok);
  const it = mine.find((x) => words.includes(x.name.toLowerCase())) ?? (mine.length === 1 ? mine[0] : null);
  if (/\bnew skill\b/i.test(words)) return { kind: 'skill-new' };
  return it ? { kind: 'skill-change', id: it.id, version: currentOf(it).v } : null;
}

// ---------- a list of changes, applied ----------
// changes: { op: 'add', node, after } · { op: 'change', id, from, to } · { op: 'remove', id, from }; lines: { add: [{ from, to, label, kind }], remove: [...] }
// keep: a removed step and line stay (the canvas shows them marked); gives the IDs of the lines it made
export function applyChanges(g, { changes, lines = null }, { tools = {}, keep = false } = {}) {
  const made = [];
  const line = (e) => { let k = g.edges.length + 1; while (g.edges.some((x) => x.id === `e${k}`)) k++; g.edges.push({ id: `e${k}`, ...e }); made.push(`e${k}`); };
  for (const c of changes) {
    if (c.op === 'change') {
      const n = G.nodeOf(g, c.id);
      if (!n) continue;
      for (const [k, v] of Object.entries(c.to)) if (v == null) delete n[k]; else n[k] = structuredClone(v);
      // the tool references follow the change of tool; node.tool mirrors the first
      if ('tool' in c.to) n.tools = c.to.tool ? [{ kind: 'tool', id: c.to.tool, version: tools[c.to.tool]?.version ?? null }] : (n.tools ?? []).filter((t) => t.id !== c.from?.tool);
    } else if (c.op === 'add') {
      if (G.nodeOf(g, c.node.id)) continue;
      g.nodes.push(structuredClone(c.node));
      if (c.after && !lines) line({ from: c.after, to: c.node.id });
      const gr = G.groupOf(g, c.node.group) ?? g.groups.find((x) => x.nodes.includes(c.after));
      if (gr) gr.nodes.splice(gr.nodes.indexOf(c.after) + 1, 0, c.node.id);
    } else if (c.op === 'remove' && !keep) {
      g.nodes = g.nodes.filter((x) => x.id !== c.id);
      g.edges = g.edges.filter((e) => e.from !== c.id && e.to !== c.id);
      for (const gr of g.groups) gr.nodes = gr.nodes.filter((x) => x !== c.id);
    }
  }
  if (!keep) for (const r of lines?.remove ?? []) g.edges = g.edges.filter((e) => !(e.from === r.from && e.to === r.to));
  for (const a of lines?.add ?? []) if (!g.edges.some((e) => e.from === a.from && e.to === a.to)) line({ ...a });
  return made;
}
/** the draft as it would be after Apply, with marks for what is new, changed or taken away. A proposal of the live app brings its whole graph; what it takes away stays in it, marked */
export function proposedGraph(g, item) {
  const marks = { lines: {} }, b = item.live?.graph; for (const c of item.changes) marks[c.id ?? c.node.id] = c.op;
  if (b) {
    const has = (xs, x) => xs.some((y) => y.id === x.id), out = structuredClone({ ...g, ...b, nodes: [...b.nodes, ...g.nodes.filter((n) => !has(b.nodes, n))], edges: [...b.edges, ...g.edges.filter((e) => !has(b.edges, e))] });
    for (const e of b.edges) if (!has(g.edges, e)) marks.lines[e.id] = 'add'; return { graph: out, marks };
  }
  const out = structuredClone(g); for (const id of applyChanges(out, item, { keep: true })) marks.lines[id] = 'add';
  return { graph: out, marks };
}
export function afterOf(d, p, item) {
  const g = structuredClone(graphOf(d, p));
  applyChanges(g, item, { tools: d.tools });
  return g;
}

// ---------- before and after, to be read by a person ----------
const nameAt = (d, p, r) => { const x = look(d, p, r); return x.state === 'restricted' ? w('ctx.restricted') : `${x.item?.name ?? r.id} v${r.version}`; };
const ruleLine = (c) => `${c.text}${c.critical ? ` (${w('ctx.pr.critical')})` : ''}`;
const FIELDS = [
  ['name', (n) => [n.name]], ['type', (n, d) => [d.nodeTypes?.[n.type]?.word ?? n.type]], ['tool', (n, d) => toolsOf(d, n).map((t) => d.tools[t.id]?.name ?? t.id)], ['purpose', (n) => [n.purpose].filter(Boolean)],
  ['rules', (n) => checksOf(n).map(ruleLine)],
  ['skill', (n, d, p) => (n.skill ? [nameAt(d, p, n.skill)] : [])], ['brain', (n, d, p) => (n.brain ?? []).map((r) => nameAt(d, p, r))],
];
export function viewOf(d, p, item) {
  const g = graphOf(d, p), a = afterOf(d, p, item), df = G.diff(g, a);
  const fieldsFor = (o, n) => FIELDS.flatMap(([k, read]) => {
    const was = o ? read(o, d, p) : [], now = n ? read(n, d, p) : [];
    return was.join('\n') === now.join('\n') ? [] : [{ k, was, now }];
  });
  return {
    steps: [
      ...df.added.map((x) => ({ op: 'add', id: x.id, name: x.name, fields: fieldsFor(null, G.nodeOf(a, x.id)).filter((f) => f.k !== 'name') })),
      ...df.changed.map((x) => ({ op: 'change', id: x.id, name: x.was, fields: fieldsFor(G.nodeOf(g, x.id), G.nodeOf(a, x.id)) })),
      ...df.removed.map((x) => ({ op: 'remove', id: x.id, name: x.name, fields: [] })),
    ],
    lines: [...df.linesAdded.map((e) => ({ op: 'add', from: G.nameOf(a, e.from), to: G.nameOf(a, e.to), label: e.label })), ...df.linesRemoved.map((e) => ({ op: 'remove', from: e.fromName, to: e.toName, label: e.label }))],
  };
}
const word = (f) => w(`ctx.f.${f}`);
export const viewText = (v) => [
  ...v.steps.map((s) => [`${{ add: '+ added  ', change: '~ changed', remove: '− removed' }[s.op]} ${s.name}`, ...s.fields.flatMap((f) => [`    ${word(f.k)}`, ...f.was.filter((x) => !f.now.includes(x)).map((x) => `    − ${x}`), ...f.now.filter((x) => !f.was.includes(x)).map((x) => `    + ${x}`)])].join('\n')),
  ...v.lines.map((l) => `${l.op === 'add' ? '+' : '−'} line ${l.from} → ${l.to}${l.label ? ` (${l.label})` : ''}`),
].join('\n\n');

// ---------- the words it knows ----------
const clean = (s) => String(s).trim().replace(/^["“'‘]+|["”'’.\s]+$/g, '').trim();
// steps named by a chip, else by their name in the words
export function stepsMeant(g, text, refs) {
  const chips = (refs ?? []).filter((r) => r.kind === 'node').map((r) => stepIn(g, r.id)).filter(Boolean);
  if (chips.length) return chips;
  const low = text.toLowerCase();
  return g.nodes.filter((n) => low.includes(n.name.toLowerCase())).sort((a, b) => b.name.length - a.name.length).slice(0, 1);
}
const said = (key, vars) => ({ say: w(`ctx.pp.${key}`, vars) });

// gives { pr: { id, title, changes, lines } }, { say } when it knows the words but not enough, or null when these are not its words
export function proposalFor(d, p, { text, refs = [] }) {
  const g = graphOf(d, p), t = text.trim(), found = stepsMeant(g, t, refs);
  const items = refs.filter((r) => ['brain', 'skill'].includes(r.kind) && r.id !== '*');
  const steps = found.filter((x) => G.nodeOf(g, x.id)), loop = found.find((x) => !G.nodeOf(g, x.id));
  const rule = /\b(?:rule|check)\b(?:[^:：\n]{0,80}[:：]|\s+that(?: says)?\b)\s*(.+)$/is.exec(t) ?? /^\s*(?:เพิ่ม)?กฎ\s*[:：]?\s*(.+)$/s.exec(t);
  const rename = /\brename\b.*?\bto\b\s+(.+)$/is.exec(t);
  const purpose = /\b(?:purpose|what it does)\b\s*(?:to\b|[:：])\s*[:：]?\s*(.+)$/is.exec(t);
  const addStep = /\b(?:add|insert|put)\b\s+(?:a |one |another )?(?:new |more )?step\b\s*(?:called|named|[:：])?\s*(.*)$/is.exec(t);
  const takeOff = /\b(?:remove|delete|take (?:out|off|away)|unbind|drop|stop using)\b|ลบ|เอาออก/i.test(t);
  if (!rule && !items.length && !/\bstep\b/i.test(t) && /\brules?\b/i.test(t) && wantsChange(t)) return said('ruleHow');
  const known = rule || rename || purpose || addStep || takeOff || items.length;
  if (!known) return null;
  if (!found.length) return items.length || rule || rename || purpose || addStep || /\bstep\b/i.test(t) ? said('whichStep') : null;
  if (!steps.length) return said('loop', { name: loop.label });
  const field = (n) => ({ name: n.name, type: n.type, tool: n.tool ?? null, purpose: n.purpose });
  const one = (title, changes, lines) => ({ pr: { id: `pr-${G.hash(`${title}${JSON.stringify(changes)}`).slice(0, 6)}`, title, changes, ...(lines ? { lines } : {}) } });
  const names = steps.map((n) => n.name).join(', '), n = steps[0];

  if (rename || purpose) {
    const v = clean((rename ?? purpose)[1]);
    if (!v) return said('unknown');
    if (rename && g.nodes.some((x) => x.id !== n.id && x.name.toLowerCase() === v.toLowerCase())) return said('nameTaken', { name: v });
    if ((rename ? n.name : n.purpose) === v) return said('already', { name: n.name });
    return one(rename ? w('ctx.pp.t.rename', { name: n.name, to: v }) : w('ctx.pp.t.purpose', { name: n.name }), [{ op: 'change', id: n.id, from: field(n), to: rename ? { name: v } : { purpose: v } }]);
  }
  if (addStep) {
    const name = clean(addStep[1].replace(/\s*\b(?:right )?after\b.*$/is, '').replace(/^that\s+/i, '')) || w('ctx.pp.newStep');
    if (g.nodes.some((x) => x.name.toLowerCase() === name.toLowerCase())) return said('nameTaken', { name });
    const short = name.length > 60 ? `${name.slice(0, 59)}…` : name, out = G.flowEdges(g).filter((e) => e.from === n.id);
    const node = { ...G.makeNode(g, { type: 'agent', name: short, purpose: name.charAt(0).toUpperCase() + name.slice(1) }), executor: n.executor ?? 'external', x: (n.x ?? 0) + 0.5, y: (n.y ?? 0) + 0.5, ...(n.out ? { in: [{ name: n.out.name, type: n.out.type, required: true }], out: structuredClone(n.out) } : {}) };
    if (n.type === 'output') return said('afterEnd', { name: n.name });
    const e = out.length === 1 && out[0].kind !== 'branch' ? out[0] : null; // one way on: the step is put on that line
    return one(w('ctx.pp.t.step', { name: short, after: n.name }), [{ op: 'add', node, after: n.id, afterName: n.name }], { add: [{ from: n.id, to: node.id }, ...(e ? [{ from: node.id, to: e.to }] : [])], remove: e ? [{ from: e.from, to: e.to }] : [] });
  }
  if (rule || items.length) {
    const text1 = rule ? clean(rule[1]) : null;
    if (rule && text1.length < 4) return said('unknown');
    const off = takeOff && !rule, changes = [], title = [];
    for (const s of steps) {
      let next = s;
      for (const r of items) next = off ? unbind(next, r) : bind(d, p, next, r);
      if (next.error) return said('notUsable');
      const to = {};
      if (JSON.stringify(next.skill ?? null) !== JSON.stringify(s.skill ?? null)) to.skill = next.skill ?? null;
      if (JSON.stringify(next.brain ?? []) !== JSON.stringify(s.brain ?? [])) to.brain = next.brain;
      if (text1 && !checksOf(s).some((c) => c.text === text1)) to.checks = mergeChecks(s, [...checksOf(s), { text: text1.charAt(0).toUpperCase() + text1.slice(1), critical: /\b(never|must|do not|don't)\b|ห้าม|ต้อง/i.test(text1) }]);
      if (Object.keys(to).length) changes.push({ op: 'change', id: s.id, from: field(s), to });
    }
    if (!changes.length) return said(off ? 'notBound' : 'already', { name: names });
    const what = items.map((r) => nameAt(d, p, r)).join(', ');
    if (text1) title.push(w('ctx.pp.t.rule', { name: names }));
    if (items.length && changes.some((c) => 'brain' in c.to || 'skill' in c.to)) title.push(w(off ? 'ctx.pp.t.unbind' : 'ctx.pp.t.bind', { what, name: names }));
    return one(title.join('; ') || w('ctx.pp.t.rule', { name: names }), changes);
  }
  // take steps out: the steps before are joined to the steps after, where that line is allowed
  const trial = structuredClone(g);
  G.remove(trial, steps.map((s) => s.id), { join: true });
  const df = G.diff(g, trial), gone = new Set(steps.map((s) => s.id));
  return one(w('ctx.pp.t.remove', { name: names }), steps.map((s) => ({ op: 'remove', id: s.id, from: field(s) })), { add: trial.edges.filter((e) => df.linesAdded.some((x) => x.from === e.from && x.to === e.to)).map(({ id, ...e }) => e), remove: df.linesRemoved.filter((e) => !gone.has(e.from) && !gone.has(e.to)).map(({ from, to }) => ({ from, to })) });
}

// ---------- a Skill for the library ----------
const slug = (s) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '') || 'new-skill';
export function skillFor(d, p, { task, text }) {
  const t = text.trim();
  if (task.kind === 'skill-change') {
    const it = itemOf(d, 'skill', task.id), now = currentOf(it);
    if (!it || !now || look(d, p, { kind: 'skill', id: task.id, version: now.v }).state !== 'approved') return said('notUsable');
    const rule = clean(t.replace(/^\s*(?:please\s+)?(?:add|write|put)\s+(?:a|one|the)?\s*(?:new\s+)?rule\s*[:：]?\s*/i, ''));
    const lines = now.content.split('\n'), at = lines.findIndex((l) => /^##\s+rules\b/i.test(l));
    const row = `- ${rule.charAt(0).toUpperCase()}${rule.slice(1)}${/[.!?]$/.test(rule) ? '' : '.'}`;
    if (lines.includes(row)) return said('already', { name: it.name });
    if (at < 0) lines.push('', '## Rules', '', row);
    else { let end = lines.findIndex((l, i) => i > at && /^##?\s/.test(l)); if (end < 0) end = lines.length; while (end > at + 1 && !lines[end - 1].trim()) end--; lines.splice(end, 0, row); }
    return { pr: { id: `pr-skill-${it.id}`, target: 'skill', skill: { id: it.id, name: it.name, base: now.v, content: lines.join('\n'), was: now.content }, title: w('ctx.pp.t.skillChange', { name: it.name }), changes: [] } };
  }
  const named = /\b(?:called|named)\s+["“]?([^"”:.\n,]+)/i.exec(t);
  const parts = t.split(/\n|(?<=[.;])\s+/).map((x) => x.replace(/^[-•*]\s*/, '').trim()).filter(Boolean);
  const isRule = (x) => /\b(never|must|always|do not|don't|only|keep)\b|ห้าม|ต้อง/i.test(x);
  const about = parts.filter((x) => !isRule(x)).join(' ') || parts[0], rules = parts.filter(isRule);
  const name = clean(named?.[1] ?? about.replace(/^(?:please\s+)?(?:a|new|make|write|propose|create|add|draft)\b(?:\s+(?:a|new))*(?:\s+skill)?(?:\s+(?:for|to|that))?\s*/i, '').split(/\s+/).slice(0, 6).join(' ')) || w('ctx.pp.newSkill');
  const title = name.charAt(0).toUpperCase() + name.slice(1);
  const content = `---\nname: ${slug(name)}\ndescription: ${about.replace(/\n/g, ' ')}\n---\n\n# ${title}\n\n## Rules\n\n${(rules.length ? rules : [w('ctx.pp.ruleHere')]).map((r) => `- ${r}`).join('\n')}\n\n## Steps\n\n1. ${w('ctx.pp.stepHere')}\n`;
  return { pr: { id: `pr-skill-${slug(name)}`, target: 'skill', skill: { id: null, name: title, base: null, content, was: '' }, title: w('ctx.pp.t.skillNew', { name: title }), changes: [] } };
}
export const isReadable = (d, p, r) => readRef(d, p, r).ok;
