// The way back: a graph the canvas changed → the draft and the drawing the server keeps. It stands on the drawing the change was made on (was): only what differs from it is written, so whatever the
// server keeps and the page does not show (how a tool is wired, the rules of a check, a note, a wanted tool…) stays exactly as it was. Nothing changed gives back the very same rows.
// No DOM and no store here: tested without a browser.
import { skillRef, purposeOf, giverIn, givesAnswer, idsOf, kindOf, list, namesOf, ruleFrom, shapeOf, stepId, toGraph } from './map.js';

const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null), none = (x) => x === undefined || x === null || x === '';
const without = (x, ...keys) => { const y = { ...x }; for (const k of keys) delete y[k]; return y; };
const wantedName = (t) => String(t ?? '').replace(/^.*\/(?=wanted:)/, ''); // the page writes a wanted tool with its project before it
export const pairOf = (e) => `${e.from}>${e.to}`, lineOf = (e) => `${pairOf(e)}|${e.label ?? ''}|${e.kind ?? ''}`;

// what a step says of itself that no row of the draft has a field for: it stands beside the draft (canvas.steps)
const BESIDE = ['in', 'out', 'capability', 'evidence', 'reads', 'approvalFor', 'onMissing', 'onFail', 'retries', 'timeoutS', 'constraints', 'instructions', 'deliver', 'language', 'skill', 'brain'];
const PLAIN = { agent: null, skills: [], tools: [], notes: [], onFail: { do: 'stop' } };

/** the row of a node that was just put down, or of a copy: a copy keeps what its original does, but not what it was wired to */
function rowOf(n, mode, tools) {
  const words = { name: n.name, does: n.purpose ?? '' };
  if (n.of === 'field') return { ...structuredClone(n.raw), id: n.id, name: n.name, help: n.purpose ?? '' };
  if (n.of === 'output') return { ...structuredClone(n.raw), id: n.id, name: n.name };
  if (n.of === 'step') return { ...structuredClone(n.raw), id: n.id, name: n.name, ...(n.purpose && n.purpose !== purposeOf(n.raw, mode.names) ? { does: n.purpose } : {}) };
  if (n.type === 'input' || n.type === 'file') return { id: n.id, name: n.name, help: n.purpose ?? '', kind: n.type === 'file' ? 'file' : 'long', must: true };
  if (n.type === 'output') return { id: n.id, name: n.name, from: '' };
  const s = { ...PLAIN, id: n.id, ...words };
  if (n.type === 'agent') return { ...s, who: 'ai', kind: 'ai', ...(mode.app ? {} : { where: 'client' }) };
  if (n.type === 'human') return { ...s, who: 'person', kind: 'gate' };
  if (n.type === 'check') return { ...s, who: 'code', kind: 'check', check: [] };
  if (n.type === 'capability') return { ...s, who: 'code', kind: 'tool', tool: `wanted:${n.id}`, with: {}, put: 'answer', wanted: { id: n.id, name: n.name, purpose: n.purpose || n.name, inputs: [{ id: 'plan', name: 'Input', about: '', kind: 'text', must: true }], outputs: [{ id: 'result', name: 'Result', about: '', kind: 'text' }] } };
  const tool = wantedName(n.tool), wanted = tools.find((x) => x.tool === tool && x.wanted)?.wanted;
  return { ...s, who: 'code', kind: 'tool', ...(tool ? { tool, ...(wanted ? { wanted: structuredClone(wanted) } : {}) } : {}), with: {}, put: 'answer' };
}

/** the checks of a step: a rule of its row stays one, also when its words were typed over; what a person said of it (critical, the rule of a Skill) and the checks they wrote stand beside it */
function checksBack(n, w, row, beside) {
  const entry = (c, i) => (typeof c === 'string' ? list(w.checks).find((x) => x.text === c) ?? { id: `${n.id}.c${i + 1}`, v: 1, text: c } : c);
  const had = list(w.checks).filter((c) => c.byCode), next = list(n.checks).map(entry), at = (x) => (x.byCode ? had.findIndex((c) => c.id === x.id) : -1), ruled = next.filter((x) => at(x) >= 0);
  const check = ruled.map((x) => (had[at(x)].text === x.text ? list(row.check)[at(x)] : ruleFrom(x.text, list(row.check)[at(x)]))), r = same(check, list(row.check)) ? row : { ...row, check };
  const marks = ruled.filter((x) => x.critical || x.rule).map((x) => ({ text: x.text, ...(x.critical ? { critical: true } : {}), ...(x.rule ? { rule: x.rule } : {}) }));
  const own = next.filter((x) => at(x) < 0).map((x) => without(x, 'byCode')), taken = new Set(check.map((_, i) => `${n.id}.c${i + 1}`)); let k = taken.size;
  const mine = own.map((x) => { let id = x.id; while (!id || taken.has(id)) id = `${n.id}.c${++k}`; taken.add(id); return { id, ...without(x, 'id') }; });
  const more = without(beside, 'checks', 'checksMore', 'marks'), where = beside.checks || !(kindOf(r) === 'check' && list(r.check).length) ? 'checks' : 'checksMore';
  return { row: r, beside: { ...more, ...(marks.length ? { marks } : {}), ...(mine.length ? { [where]: mine } : {}) } };
}

/** what changed on one node, written into its row and into what stands beside it. w: the node as it was drawn from the same row */
function nodeBack(n, w, row0, beside0, tools) {
  let row = row0, beside = beside0;
  const set = (k, v) => { beside = none(v) ? without(beside, k) : { ...beside, [k]: v }; };
  if (n.name !== w.name) { if (row.wanted && (n.type === 'capability') && row.wanted.name === (row.name ?? '')) row = { ...row, wanted: { ...row.wanted, name: n.name } }; row = { ...row, name: n.name }; }
  if ((n.purpose ?? '') !== (w.purpose ?? '')) {
    const p = n.purpose ?? '';
    if (n.of === 'output' || n.type === 'output') set('purpose', p); else {
      if (row.wanted && n.type === 'capability' && [row.does, row.name].includes(row.wanted.purpose)) row = { ...row, wanted: { ...row.wanted, purpose: p || n.name } };
      row = { ...row, [w.of === 'field' ? 'help' : 'does']: p }; if ('purpose' in beside) beside = without(beside, 'purpose');
    }
  }
  for (const k of BESIDE) if (k in n ? !same(n[k], w[k]) : k in beside) set(k, n[k]);
  // what the Architect said that the AI of the person must be able to do stands in the row as well: Overview reads it there, and the next change would bring it back
  if (row.ability && !same(n.capability, w.capability)) row = none(n.capability) ? without(row, 'ability') : { ...row, ability: n.capability };
  // the AI is given what the row names, so a Skill or a note that is bound or taken off is written there too
  if (w.of === 'step' && kindOf(row) === 'ai') {
    if (!same(n.skill, w.skill)) { const rest = list(row.skills).filter((r) => ![n.skill?.id, w.skill?.id].includes(skillRef(r)?.id)); row = { ...row, skills: [...rest, ...(n.skill ? [`${n.skill.id}@${n.skill.version}`] : [])] }; }
    const now = list(n.brain).map((r) => r.id), was = list(w.brain).map((r) => r.id);
    if (!same(now, was) && !list(row.notes).includes('*')) { const gone = was.filter((id) => !now.includes(id)).map(tools.noteName), more = now.map(tools.noteName).filter(Boolean), rest = list(row.notes).filter((x) => !gone.includes(x)); row = { ...row, notes: [...rest, ...more.filter((x) => !rest.includes(x))] }; }
  }
  if (!same(n.who, w.who)) set('who', none(n.who) ? null : Number(n.who));
  if (!same(n.checks, w.checks)) ({ row, beside } = checksBack(n, w, row, beside));
  if (w.of === 'step') {
    if (n.type === 'tool' && !same(n.tool, w.tool)) {
      const tool = wantedName(n.tool), wanted = tools.rows.find((x) => x.tool === tool && x.wanted)?.wanted, ins = tools.inputs(tool, wanted);
      row = tool ? { ...without(row, 'wanted', 'set'), tool, with: Object.fromEntries(Object.entries(row.with ?? {}).filter(([k]) => ins.some((i) => i.id === k))), put: row.put ?? 'answer', ...(wanted ? { wanted: structuredClone(wanted) } : {}) } : { ...without(row, 'tool', 'wanted', 'set'), with: {} };
    }
    // the first tool of a tool step is the tool of its row; what else it may use stands beside it
    const refs = (x) => list(x).map((t) => [t.id, t.section ?? null]);
    if (!same(n.tools, w.tools)) set('tools', n.type === 'tool' ? (list(n.tools).length > (row.tool ? 1 : 0) ? n.tools : null) : list(n.tools).length ? n.tools : null);
    else if (n.type === 'tool' && beside.tools && same(refs(beside.tools), row.tool ? refs([{ id: n.tool }]) : [])) set('tools', null);
    if (n.executor && n.executor !== w.executor) {
      if (kindOf(row) === 'ai' && ['external', 'runtime-ai'].includes(n.executor)) { row = n.executor === 'external' ? { ...row, where: 'client' } : without(row, 'where'); set('executor', null); } else set('executor', n.executor === shapeOf(row, tools.app).executor ? null : n.executor);
    }
  }
  return { row, beside };
}

/** the steps in an order their lines agree with: each stays where it is unless a line says otherwise; a new one stands behind what leads to it */
function ordered(ids, fresh, g) {
  const into = new Map(), add = (a, b) => into.set(b, [...(into.get(b) ?? []), a]), loops = new Map(g.groups.filter((x) => x.kind === 'loop').map((x) => [x.id, x]));
  for (const e of g.edges) if (e.kind !== 'data') add(loops.has(e.from) ? `${e.from}#out` : e.from, loops.has(e.to) ? `${e.to}#in` : e.to);
  for (const [id, x] of loops) { add(`${id}#in`, `${id}#out`); for (const m of x.nodes) { add(`${id}#in`, m); add(m, `${id}#out`); } }
  const steps = new Set([...ids, ...fresh]), before = (id) => { const out = new Set(), seen = new Set([id]), go = (x) => { for (const y of into.get(x) ?? []) if (!seen.has(y)) { seen.add(y); if (steps.has(y)) out.add(y); else go(y); } }; go(id); return out; };
  const pre = new Map([...steps].map((id) => [id, before(id)])), line = [...ids];
  for (const id of fresh) {
    const last = Math.max(-1, ...[...pre.get(id)].map((x) => line.indexOf(x))), first = line.findIndex((x) => pre.get(x).has(id));
    line.splice(last >= 0 ? last + 1 : first >= 0 ? first : line.length, 0, id);
  }
  const out = [], done = new Set(), left = [...line];
  while (left.length) { const i = Math.max(0, left.findIndex((id) => [...pre.get(id)].every((x) => done.has(x)))); done.add(left[i]); out.push(...left.splice(i, 1)); }
  return out;
}

/** what reaches a step along its lines: what is joined to it, and through a check, a Condition, an approval or a For each what those hand on */
function reach(g, id) {
  const nodes = new Map(g.nodes.map((n) => [n.id, n])), groups = new Map(g.groups.map((x) => [x.id, x])), out = [], seen = new Set([id]);
  const passes = (n) => n.type === 'branch' || (n.of === 'step' ? !givesAnswer(n.raw) : ['check', 'human'].includes(n.type));
  const go = (x) => { for (const e of g.edges) if (e.to === x) step(e.from); const lp = g.groups.find((y) => y.kind === 'loop' && y.nodes.includes(x)); if (lp && !seen.has(`in ${lp.id}`)) { seen.add(`in ${lp.id}`); for (const e of g.edges) if (e.to === lp.id) step(e.from); } };
  const step = (s) => { if (seen.has(s)) return; seen.add(s); const gr = groups.get(s), n = nodes.get(s); if (gr) { for (const m of [...gr.nodes].reverse()) step(m); return; } if (!n) return; out.push(s); if (passes(n)) go(s); };
  go(id); return out;
}

/** where each step takes what it works on, after its lines changed: a source whose line is gone goes too, and a line that is drawn fills a place that has none */
function wired(rows, list0, was, now, before, after, tools) {
  const at0 = giverIn(before), at = giverIn(after), old = new Map(list0.map((r, i) => [r.page, i])), key = (g, id) => g.edges.filter((e) => e.to === id).map(pairOf).sort().join(), fieldOf = new Map(now.nodes.filter((n) => n.of === 'field' || ['input', 'file'].includes(n.type)).map((n) => [n.id, n.raw?.id && was.nodes.some((x) => x.id === n.id) ? n.raw.id : n.id]));
  return rows.map(({ page, row, out, i }) => {
    const there = old.has(page), from = there ? reach(was, page) : [], to = reach(now, page), w0 = there ? list0[old.get(page)] : null;
    const goes = (src) => { if (none(src)) return false; const a = there ? at0(src, w0.i) : null, b = at(src, i); if (b && to.includes(b)) return false; return there ? Boolean(a) && from.includes(a) : true; };
    let r = row;
    if (Object.values(r.with ?? {}).some(goes)) r = { ...r, with: Object.fromEntries(Object.entries(r.with).filter(([, s]) => !goes(s))) };
    if (goes(r.from)) r = out ? { ...r, from: '' } : without(r, 'from');
    if (there && key(was, page) === key(now, page)) return { page, row: r };
    const givers = to.map((x) => (fieldOf.has(x) ? `field:${fieldOf.get(x)}` : at('answer', i) === x ? 'answer' : null)).filter(Boolean), k = out ? 'output' : kindOf(r);
    if (k === 'output' && none(r.from) && givers.length) r = { ...r, from: givers[0] };
    if (k === 'check' && none(r.from) && givers.length && givers[0] !== 'answer') r = { ...r, from: givers[0] }; // a check without a source reads the answer before it
    if (k === 'tool' && r.tool) {
      const empty = tools.inputs(r.tool, r.wanted).filter((x) => none(r.with?.[x.id])), used = new Set(Object.values(r.with ?? {})), free = givers.filter((x) => !used.has(x)), fill = empty.slice(0, free.length).map((x, n) => [x.id, free[n]]);
      if (fill.length) r = { ...r, with: { ...(r.with ?? {}), ...Object.fromEntries(fill) } };
    }
    return { page, row: r };
  });
}

/** kept: { draft, canvas } as the server has them · was: the drawing of it · now: the same drawing after a change. opts.inputs: the inputs of a tool the server has.
 *  → { draft: { steps, fields, outputs }, canvas }, or { lost } naming what the server has no place for */
export function backOf(kept, was, now, { app = false, toolId = (t) => t, inputs = () => [], noteName = () => null } = {}) {
  const c = kept.canvas ?? {}, had = new Map(was.nodes.map((n) => [n.id, n])), d0 = { steps: list(kept.draft.steps), fields: list(kept.draft.fields), outputs: list(kept.draft.outputs) }, own = idsOf(kept.draft), names = namesOf(kept.draft);
  const tools = { app, noteName, rows: d0.steps, inputs: (t, spec) => (spec?.inputs ? list(spec.inputs) : inputs(t)) }, draw = (row, of) => toGraph({ steps: [], fields: [], [of]: [row] }, null, { app, toolId, names }).nodes[0];
  const kind = (n) => (had.get(n.id)?.of ?? n.of ?? (n.type === 'input' || n.type === 'file' ? 'field' : n.type === 'output' ? 'output' : n.type === 'branch' ? 'branch' : 'step')), beside = {}, rows = { field: [], step: [], output: [], branch: [] };
  const keyOf = (id, raw) => (c.steps?.[id] ? id : raw !== undefined && c.steps?.[raw] ? raw : id);
  // ---------- each node ----------
  for (let n of now.nodes) {
    const of = kind(n), w0 = had.get(n.id); let row = w0?.raw, w = w0, by = c.steps?.[keyOf(n.id, row?.id)] ?? {};
    if (of === 'branch') { rows.branch.push(n); const next = nodeBack(n, { ...(w0 ?? { in: n.in, out: n.out }), name: n.name, purpose: n.purpose }, {}, by, tools).beside; if (Object.keys(next).length) beside[n.id] = next; continue; }
    if (!w0) { row = rowOf(n, { app, names }, d0.steps); by = n.type === 'code' && app ? { type: 'code' } : {}; w = draw(row, `${of}s`); if (by.type) { w = without(w, 'tool', 'tools'); w.type = by.type; }
      // the checks of a copy are its own: those that code runs are the ones of its row, the rest get a name of their own
      if (n.of && list(n.checks).length) n = { ...n, checks: list(n.checks).map((x) => (x?.byCode ? { ...x, id: list(w.checks).find((y) => y.text === x.text)?.id ?? x.id } : typeof x === 'object' ? without(x, 'id') : x)) }; }
    const next = nodeBack(n, w, row, by, tools); rows[of].push({ page: n.id, row: next.row, out: of === 'output' }); if (Object.keys(next.beside).length || (w0 && c.steps?.[keyOf(n.id, w0.raw?.id)])) beside[n.id] = next.beside;
  }
  // ---------- the order, and what each step reads ----------
  const joined = (g) => [...g.edges.map(pairOf), ...g.groups.filter((x) => x.kind === 'loop').map((x) => `${x.id}:${x.nodes}`)].sort().join(), moved = !same([...had.keys()].sort(), now.nodes.map((n) => n.id).sort()) || joined(was) !== joined(now);
  const fields = rows.field.map((x) => x.row); let steps = rows.step, outs = rows.output;
  if (moved) {
    const at = new Map(steps.map((x) => [x.page, x])), first = steps.filter((x) => had.has(x.page)).map((x) => x.page), order = ordered(first, steps.filter((x) => !had.has(x.page)).map((x) => x.page), now), stay = same(order, d0.steps.map(stepId));
    steps = order.map((id) => { const x = at.get(id); return stay || x.row.id !== undefined ? x : { ...x, row: { ...x.row, id } }; }); // a step known by its place only gets that name for good once the places change
    const old = [...d0.steps.map((s, i) => ({ page: stepId(s, i), i })), ...d0.outputs.map((o) => ({ page: own.outputs.get(o.id), i: d0.steps.length }))], after = { steps: steps.map((x) => x.row), fields, outputs: outs.map((x) => x.row) };
    const all = wired([...steps.map((x, i) => ({ ...x, i })), ...outs.map((x) => ({ ...x, i: steps.length }))], old, was, now, kept.draft, after, tools); steps = all.slice(0, steps.length); outs = all.slice(steps.length);
  }
  const draft = { steps: steps.map((x) => x.row), fields, ...(outs.length || kept.draft.outputs ? { outputs: outs.map((x) => x.row) } : {}) };
  // ---------- frames, Conditions and places ----------
  const edges = new Map(now.edges.map((e) => [pairOf(e), e])), then = new Map(was.edges.map((e) => [pairOf(e), e])), page = (id) => own.fields.get(id) ?? own.outputs.get(id), real = (id) => (had.has(id) || was.groups.some((g) => g.id === id) || now.nodes.some((n) => n.id === id) || now.groups.some((g) => g.id === id) ? id : page(id) ?? null);
  const groups = now.groups.map((g) => {
    const w = was.groups.find((x) => x.id === g.id), k = list(c.groups).find((x) => x.id === g.id), keys = g.kind === 'loop' ? ['label', 'over', 'limit', 'exit', 'onFail', 'stop', 'collect'] : ['label'], bare = (x) => (x && typeof x === 'object' ? Object.fromEntries(Object.entries(x).filter(([, v]) => !none(v))) : x);
    if (!w || !k) return { id: g.id, kind: g.kind, nodes: g.nodes, ...Object.fromEntries(keys.filter((x) => !none(g[x])).map((x) => [x, bare(g[x])])) };
    let next = k; for (const x of keys) if (!same(bare(g[x]), bare(w[x]))) next = none(g[x]) ? without(next, x) : { ...next, [x]: bare(g[x]) };
    return same(g.nodes, w.nodes) ? next : { ...next, nodes: g.nodes };
  });
  const branches = rows.branch.map((n) => {
    const w = had.get(n.id), k = w?.raw ?? { id: n.id, name: n.name, does: n.purpose ?? '', after: null, paths: [], ...(n.raw?.in ? { in: n.raw.in } : {}), ...(n.raw?.out ? { out: n.raw.out } : {}) }, into = now.edges.filter((e) => e.to === n.id), from = now.edges.filter((e) => e.from === n.id);
    let next = k; if (n.name !== (w?.name ?? k.name)) next = { ...next, name: n.name }; if ((n.purpose ?? '') !== (w?.purpose ?? k.does ?? '')) next = { ...next, does: n.purpose ?? '' };
    const paths = w && same(n.conditions, w.conditions) ? list(k.paths) : list(n.conditions).map((x) => ({ label: x.label, ...(x.when ? { when: x.when } : {}), ...(x.field ? { field: x.field, op: x.op, value: String(x.value ?? '') } : {}), to: list(k.paths).find((y) => y.label === x.label)?.to }));
    const led = paths.map((x) => {
      const mine = from.filter((e) => (e.label ?? '') === x.label && (e.kind ?? '') === (x.when === 'default' ? '' : 'branch')), to = x.to ? real(x.to) : null, e = edges.get(`${n.id}>${to}`), o = then.get(`${n.id}>${to}`);
      if (x.to && (!to || (e && (mine.includes(e) || (o && lineOf(o) === lineOf(e)))))) return x; // where it leads still stands
      return mine[0] ? { ...x, to: mine[0].to } : 'to' in x ? without(x, 'to') : x;
    });
    if (!same(led, k.paths)) next = { ...next, paths: led };
    const plain = into.filter((e) => !e.label && !e.kind && now.nodes.some((x) => x.id === e.from)); if (!(k.after ? plain.some((e) => e.from === real(k.after)) || (!real(k.after) && !w) : !plain.length)) next = { ...next, after: plain[0]?.from ?? null };
    return next;
  });
  const pos = {}, spots = new Map([...now.nodes, ...now.groups].map((x) => [x.id, x.pos])); for (const [id, p] of Object.entries(c.places ?? {})) if (spots.get(id)) pos[id] = same(p, spots.get(id)) ? p : { x: spots.get(id).x, y: spots.get(id).y };
  for (const [id, p] of spots) if (p) pos[id] ??= { x: p.x, y: p.y };
  // ---------- the lines: what the order and the sources draw by themselves is not written; what a person drew, or took away, is ----------
  const stays = (id) => real(id) && spots.has(real(id));
  const lines = list(c.lines).filter((l) => { const id = `${real(l.from)}>${real(l.to)}`, e = edges.get(id); return e && (!then.has(id) || lineOf(e) === lineOf(then.get(id))); }), ids = (x) => list(x).filter(stays);
  const canvas = { ...c, branches, groups, lines, loose: ids(c.loose), steps: beside, hand: ids(c.hand), places: pos };
  const drawn = () => toGraph(draft, canvas, { app, toolId }), intoOf = (g) => { const m = new Map(); for (const e of g.edges) (m.get(e.to) ?? m.set(e.to, new Map()).get(e.to)).set(lineOf(e), e); return m; }, want = intoOf(now), missing = (id, have) => [...(want.get(id) ?? new Map())].filter(([k]) => !have.has(k)).map(([, e]) => e), EMPTY = new Map();
  const put = (e) => { if (!canvas.lines.some((l) => real(l.from) === e.from && real(l.to) === e.to)) canvas.lines = [...canvas.lines, { from: e.from, to: e.to, ...(e.label ? { label: e.label } : {}), ...(e.kind ? { kind: e.kind } : {}), ...(e.input ? { input: e.input } : {}) }]; };
  const differs = (have) => now.nodes.filter((n) => { const a = have.get(n.id) ?? EMPTY, b = want.get(n.id) ?? EMPTY; return a.size !== b.size || [...b.keys()].some((k) => !a.has(k)); }), ownsLines = (n) => ['step', 'output'].includes(kind(n));
  // a step or a field that nothing is joined to stands alone
  const out = new Set(now.edges.map((e) => e.from)); let have = intoOf(drawn());
  for (const n of now.nodes) if (kind(n) === 'field' && !out.has(n.id) && drawn().edges.some((e) => e.from === n.id)) canvas.loose = [...canvas.loose, n.id];
  for (const n of differs(have)) if (ownsLines(n) && !want.get(n.id) && !canvas.loose.includes(n.id)) canvas.loose = [...canvas.loose, n.id];
  // a line that nothing draws is written down; where something else is drawn than what stands there, all that comes into the step is said by hand
  for (const x of [...now.nodes, ...now.groups]) { have = intoOf(drawn()); const h = have.get(x.id) ?? EMPTY, w = want.get(x.id) ?? EMPTY; if ([...h.keys()].every((k) => w.has(k))) for (const e of missing(x.id, h)) put(e); }
  for (let turn = 0; turn < 3; turn += 1) {
    const off = differs(intoOf(drawn())).filter((n) => ownsLines(n) && !canvas.hand.includes(n.id)); if (!off.length) break;
    canvas.hand = [...canvas.hand, ...off.map((n) => n.id)]; for (const n of off) { const h = intoOf(drawn()).get(n.id) ?? EMPTY; for (const e of missing(n.id, h)) put(e); }
  }
  for (const k of ['hand', 'places']) if (!Object.keys(canvas[k]).length && !(k in c)) delete canvas[k];
  for (const k of ['branches', 'groups', 'lines', 'loose', 'hand', 'places', 'steps']) if (k in canvas && k in c && same(canvas[k], c[k])) canvas[k] = c[k];
  if (canvas.steps !== c.steps && same(Object.fromEntries(Object.entries(canvas.steps).sort()), Object.fromEntries(Object.entries(c.steps ?? {}).sort()))) canvas.steps = c.steps ?? {};
  const got = drawn(), lost = differ(now, got, had);
  return lost ? { lost } : { draft: { ...draft }, canvas, graph: got };
}

// what must stand the same on both sides, or the change is not made at all
const HELD = ['type', 'name', 'capability', 'evidence', 'reads', 'approvalFor', 'onMissing', 'onFail', 'retries', 'timeoutS', 'constraints', 'instructions', 'deliver', 'language', 'skill', 'brain'];
function differ(want, got, had) {
  const a = new Map(got.nodes.map((n) => [n.id, n])), g = new Map(got.groups.map((x) => [x.id, x])), text = (cs) => list(cs).map((x) => (typeof x === 'string' ? x : x.text)), lineSet = (x) => x.edges.map(lineOf).sort(), some = (x) => (none(x) ? null : x);
  if (a.size !== want.nodes.length || g.size !== want.groups.length) return 'steps';
  for (const n of want.nodes) {
    const m = a.get(n.id); if (!m) return n.name;
    for (const k of HELD) if (k in n && !same(some(n[k]), some(m[k]))) return `${n.name}: ${k}`;
    const read = !m.raw?.does && had.get(n.id)?.purpose === n.purpose; // a purpose nobody wrote is read off the rules, and follows them
    if ((n.purpose && n.purpose !== m.purpose && !read) || String(n.who ?? '') !== String(m.who ?? '') || !same(text(n.checks), text(m.checks)) || (n.type === 'tool' && (n.tool ?? null) !== (m.tool ?? null)) || (n.executor && n.executor !== m.executor) || !same(n.pos, m.pos)) return n.name;
    if (n.type === 'branch' && !same(list(n.conditions).map((x) => [x.label, some(x.when), some(x.field)]), list(m.conditions).map((x) => [x.label, some(x.when), some(x.field)]))) return `${n.name}: paths`;
  }
  for (const x of want.groups) { const y = g.get(x.id); if (!y || x.label !== y.label || !same(x.nodes, y.nodes) || !same(some(x.over), some(y.over)) || !same(x.pos, y.pos)) return x.label ?? 'a frame'; }
  return same(lineSet(want), lineSet(got)) ? null : `lines: ${[...lineSet(want).filter((l) => !lineSet(got).includes(l)), ...lineSet(got).filter((l) => !lineSet(want).includes(l))].join(', ')}`;
}

/** the same drawing with the names its lines had: a line that stands keeps its id, a new one gets the next free one */
export function carry(graph, ...before) {
  const ids = new Map(); for (const g of [...before].reverse()) for (const e of g?.edges ?? []) ids.set(pairOf(e), e.id);
  const used = new Set(); let k = 0; const free = () => { do k += 1; while (used.has(`e${k}`) || [...ids.values()].includes(`e${k}`)); return `e${k}`; };
  return { ...graph, edges: graph.edges.map((e) => { const was = ids.get(pairOf(e)), id = was && !used.has(was) ? was : free(); used.add(id); return { ...e, id }; }) };
}
