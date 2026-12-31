// A change by chat, on a draft that exists: one more question to the same Architect. In go the draft as the page holds it, the step that is chosen, what was said, and the last failures when the person
// came from one; out come questions, or operations on steps, fields, cases and requirements. Code checks every operation with the same converters and validator as a draft (draft.ts, steps/bindings.ts),
// lays them on a copy, and gives the page a line for each. Nothing is written here: the page applies the copy in one go (and one press brings the draft before back), or throws it away.
// What a case expects is guarded: a talk that began from a failure may not change or take away an expectation of a case that is there; otherwise such an operation stands on a line of its own,
// and only the ones the person ticks are laid.
import type { User } from '../auth.ts';
import type { Agent } from '../appAgents/shelf.ts';
import type { Context } from '../context.ts';
import { Refusal } from '../util.ts';
import { blockOf } from './ask.ts';
import { bind, BUILT_TOOLS, caseOf, checkOf, withEdges, shapeOf, factSources, fieldOf, howOf, languageLine, lacksOf, roomForData, SCHEMA, stepOf, toolsHere, wantedIn, wantedOf, wantedTool, WANTED, type Requirements, type ToolHere, type Wanted } from './draft.ts';
import { graphBlockers, kindOf, stateOf, type Blocker } from '../steps/bindings.ts';
import { meansWords, toolLine, type Means } from './means.ts';

type Item = Record<string, any>;
/** outputs: what the workflow gives out (contract 3); a draft of before has none */
export type Draft = { steps: Item[]; fields: Item[]; cases: Item[]; outputs?: Item[] };
const text = { type: 'string' }, texts = { type: 'array', items: text }, P = SCHEMA.properties as Record<string, any>;
const OPS = ['add-step', 'change-step', 'remove-step', 'move-step', 'add-field', 'change-field', 'remove-field', 'add-case', 'change-case', 'remove-case', 'requirements', 'outputs'];
const CHANGE = {
  type: 'object', additionalProperties: false, required: ['result', 'say', 'questions', 'cannot', 'ops', 'wanted'],
  properties: {
    result: { type: 'string', enum: ['change', 'ask', 'cannot'] }, say: { ...text, description: 'one or two short sentences to the colleague, in their language: what the operations do, or why not' },
    questions: { ...texts, description: 'only for "ask": at most two' }, cannot: P.cannot, wanted: WANTED,
    ops: { type: 'array', description: 'only for "change": the fewest operations that do what was asked, in order', items: { type: 'object', additionalProperties: false, required: ['op', 'target', 'after', 'step', 'field', 'case', 'requirements', 'outputs'], properties: {
      op: { type: 'string', enum: OPS }, target: { ...text, description: 'the id of the step, field or case that is changed, moved or taken away; empty for an add and for requirements' },
      after: { ...text, description: 'for add-step and move-step: the id of the step it comes after; empty: at the end for add-step, first for move-step' },
      step: { ...P.steps.items, description: 'for add-step and change-step: the whole step as it is to be, what stays included. Else any step' }, field: { ...P.fields.items, description: 'for add-field and change-field: the whole field. Else any field' },
      case: { ...P.cases.items, description: 'for add-case and change-case: the whole case. Else any case' }, requirements: { ...P.requirements, description: 'for "requirements": all of them as they are to be' }, outputs: { ...P.outputs, description: 'for "outputs": every output of the workflow as it is to be. Else empty' },
    } } },
  },
};
/** the same form for a talk in which the app does not know yet whether a question or a change was meant: one call answers or proposes */
const AUTO = { ...CHANGE, properties: { ...CHANGE.properties, result: { type: 'string', enum: ['answer', ...CHANGE.properties.result.enum], description: '"answer": <said> asks something and wants nothing changed; then "say" is the whole answer and "ops" is empty. "change": it asks for a change, an addition or a mend' }, say: { ...text, description: 'for "answer": the answer first, in 2 to 4 short sentences. Else one or two short sentences that say what would change. In the language of <said>, with the names of the steps and never their ids' } } };
const AUTO_HOW = '<now> says how the project stands now, read by code: rely on it for what lacks, what was run and what may be used. What stands neither there nor in <draft> you cannot know: say so and say what would show it. Nothing was tested unless <now> says so. When <said> asks to add or mend something, propose it with operations; never tell the engineer to do it by hand or to press something else first. The approver of a "gate" is set with "approver": "requester" is the project owner. Never take away or loosen a check, a limit or a rule to make something run: put a check the app has in place of a tool that is missing, that holds to the same rule, and say what it does not cover.';
const CHANGE_HOW = 'Change <draft> as <said> asks, with operations on its ids. In sources name a field by its exact name (field:<name>). A step that is not ai, check, ask, sort, gate or tool is changed only by hand. Never change what a case expects unless that is exactly what was asked.';
const KNOWN = ['ai', 'check', 'ask', 'sort', 'gate', 'tool'];

const str = (x: unknown, most = 4000): string => (typeof x === 'string' ? x.trim().slice(0, most) : ''), list = (x: unknown): any[] => (Array.isArray(x) ? x : []);
const nextId = (items: Item[], front: string): string => `${front}${1 + Math.max(0, ...items.map((x) => Number(String(x.id).slice(front.length)) || 0))}`;
const viewSource = (from: unknown, fields: Item[]): string => { const f = str(from); return f.startsWith('field:') ? `field:${fields.find((x) => x.id === f.slice(6))?.name ?? f.slice(6)}` : f; };
const failsOf = (x: Item | undefined): string => { const way = str(x?.do) || 'stop'; return ['stop', 'answer', 'person'].includes(way) ? way : `${way} (by hand only)`; };
/** the draft as the Architect's form says it, sources by the names of fields: what the AI reads (and the stand-in). Every part of a step that the form asks for again stands here, so that what is not asked for can be given back as it was */
export function viewOf(d: Draft): object {
  return {
    steps: d.steps.map((s) => { const kind = kindOf(s); return { id: s.id, name: s.name, kind: KNOWN.includes(kind) ? kind : `${kind} (by hand only)`, ...(s.where === 'client' ? { where: 'client', ...(s.outputs ? { outputs: s.outputs } : {}), ...(s.ability ? { ability: s.ability } : {}) } : {}), ...(s.does ? { orders: s.does } : {}), ...(s.check ? { rules: list(s.check).map((r) => (r?.rule === 'contains' ? { ...r, words: list(r.words).map((w) => viewSource(w, d.fields)) } : r)) } : {}), ...(s.tool ? { tool: s.tool } : {}), ...(kind === 'check' || s.from ? { from: viewSource(s.from ?? 'answer', d.fields) } : {}), ...(s.with ? { with: Object.entries(s.with).map(([input, from]) => ({ input, from: viewSource(from, d.fields) })) } : {}), ...(s.set ? { settings: s.set } : {}), ...(s.put ? { put: s.put } : {}),
      ...(s.approver ? { approver: s.approver } : {}), ...(s.asks ? { asks: s.asks } : {}), ...(s.sorts ? { sorts: s.sorts } : {}), ...(s.thai?.says ? { thai: s.thai.says } : {}), ...(['ai', 'check', 'tool'].includes(kind) ? { fails: failsOf(s.onFail), ...(s.onFail?.text ? { answer: s.onFail.text } : {}) } : {}) }; }),
    fields: d.fields.map((f) => ({ id: f.id, name: f.name, kind: f.kind, must: f.must === true, ...(f.kind === 'file' ? { accept: f.accept } : {}) })),
    ...(d.outputs?.length ? { outputs: d.outputs.map((o) => ({ ...o, from: viewSource(o.from, d.fields) })) } : {}),
    cases: d.cases.filter((c) => !c.off && !c.edge).map((c) => ({ id: c.id, name: c.name, given: d.fields.map((f, i) => c.input?.[f.id] ?? (i ? '' : c.given ?? '')), must: [c.expect, ...list(c.must)].filter(Boolean), never: list(c.not), want: c.want === 'ask' || c.want === 'reject' ? c.want : 'pass' })),
  };
}
const expects = (c: Item | undefined): string => JSON.stringify([c?.expect ?? '', list(c?.must), list(c?.not), c?.want ?? null, c?.reply ?? '']);
const short = (x: unknown): string => { const t = x === undefined ? 'ไม่มี' : typeof x === 'string' ? x : JSON.stringify(x); return t.length > 70 ? `${t.slice(0, 67)}…` : t; };
const LABEL: Record<string, string> = { name: 'ชื่อ', does: 'คำสั่ง', check: 'ข้อตรวจ', set: 'ค่าตั้ง', with: 'ที่มา', from: 'ที่มา', put: 'ผลไปที่', tool: 'tool', onFail: 'เมื่อทำไม่ได้', kind: 'ชนิด', who: 'ใครทำ', must: 'ต้องกรอก', help: 'คำอธิบาย', options: 'ตัวเลือก', input: 'ค่าที่ใส่', expect: 'คาดว่า', not: 'ต้องไม่มี', want: 'ต้องได้' };
/** what differs between two items, key by key, and inside a setting by its own key */
function differs(a: Item, b: Item): string {
  return [...new Set([...Object.keys(a), ...Object.keys(b)])].filter((k) => !['id', 'at', 'thai'].includes(k) && JSON.stringify(a[k]) !== JSON.stringify(b[k])).map((k) => {
    const x = a[k], y = b[k];
    if (x && y && typeof x === 'object' && typeof y === 'object' && !Array.isArray(x)) return [...new Set([...Object.keys(x), ...Object.keys(y)])].filter((j) => JSON.stringify(x[j]) !== JSON.stringify(y[j])).map((j) => `${LABEL[k] ?? k} ${j}: ${short(x[j])} → ${short(y[j])}`).join(' · ');
    return `${LABEL[k] ?? k}: ${short(x)} → ${short(y)}`;
  }).join(' · ') || 'ไม่ต่างจากเดิม';
}

export type Row = { n: number; op: string; words: string; guard: boolean; refused: string | null };
/** the operations laid on a copy of the draft: chosen, the numbers of the guarded ones the person ticked */
export function layOps(draft: Draft, ops: unknown[], { fromFailure = false, ticked = [] as number[], tools = BUILT_TOOLS, requirements = null as Requirements | null, cut = [] as Blocker[] } = {}): { draft: Draft; requirements: Requirements | null; rows: Row[]; lacks: string[]; blockers: Blocker[]; state: 'blocked' | 'ready' } {
  const d: Draft = structuredClone({ steps: list(draft.steps), fields: list(draft.fields), cases: list(draft.cases), ...(draft.outputs ? { outputs: list(draft.outputs) } : {}) }), rows: Row[] = [];
  // a tool a step of the draft waits for may be named again; so may one the answer asks for
  tools = [...tools, ...wantedIn(d.steps).filter((w) => !tools.some((t) => t.id === w.id))];
  let reqs = requirements;
  const all20 = list(ops); if (all20.length > 20) cut = [...cut, { code: 'too-many', step: null, field: null, for: 'agent', words: `Architect ให้การแก้ ${all20.length} ข้อ แอปทำได้ 20 ข้อ จึงยังไม่ได้ทำข้อที่ ${21}–${all20.length}` }];
  all20.slice(0, 20).forEach((raw, n) => {
    const o = (raw ?? {}) as Item, op = String(o.op), row = (words: string, guard = false, refused: string | null = null) => rows.push({ n, op, words, guard, refused }), dropped: string[] = [];
    const at = (items: Item[]) => items.findIndex((x) => x.id === str(o.target)), name = (x: Item | undefined) => `"${x?.name ?? str(o.target)}"`;
    if (!OPS.includes(op)) return row(`ทำไม่ได้: "${op.slice(0, 30)}"`, false, 'แอปไม่มีการแก้ชนิดนี้');
    if (op === 'outputs') { const shaped = shapeOf({ steps: [], fields: [], outputs: o.outputs }).outputs.map((x) => ({ ...x, from: bind(x.from, d.fields) })); d.outputs = shaped; return row(`ตั้งสิ่งที่ workflow ให้: ${shaped.map((x) => x.name).join(', ') || 'คำตอบของขั้นสุดท้าย'}`); }
    if (op === 'requirements') { const r = o.requirements ?? {}; reqs = { goal: str(r.goal, 600), constraints: list(r.constraints).map((x) => str(x, 200)).filter(Boolean), inputs: list(r.inputs).map((x) => str(x, 200)).filter(Boolean), outputs: list(r.outputs).map((x) => str(x, 200)).filter(Boolean) }; return row(`แก้ความต้องการ: ${short(reqs.goal)}`); }
    if (op.endsWith('-step')) {
      const i = at(d.steps), old = d.steps[i];
      if (op !== 'add-step' && i < 0) return row(`ไม่มีขั้น ${str(o.target, 20)}`, false, 'ไม่มีขั้นนี้ในร่าง');
      if (op === 'remove-step') { d.steps.splice(i, 1); return row(`เอาขั้น ${name(old)} ออก`); }
      if (op === 'move-step') { d.steps.splice(i, 1); const to = d.steps.findIndex((x) => x.id === str(o.after)); d.steps.splice(to + 1, 0, old); return row(`ย้ายขั้น ${name(old)} ไป${to < 0 ? 'ไว้แรกสุด' : `หลัง "${d.steps[to].name}"`}`); }
      if (op === 'change-step' && !KNOWN.includes(kindOf(old))) return row(`แก้ขั้น ${name(old)}`, false, 'ขั้นชนิดนี้แก้ทางแชตไม่ได้ แก้เองในหน้า Workflow');
      const made = stepOf(o.step, op === 'add-step' ? nextId(d.steps, 's') : old.id, d.fields, tools, dropped, Math.max(i, 0))[0];
      // a draft whose AI steps read no note (noNotes in draft.ts) does not begin to wait for one because a step is added
      if (made && op === 'add-step' && list(made.notes).length) { const ai = d.steps.filter((x) => kindOf(x) === 'ai'); if (ai.length && ai.every((x) => !list(x.notes).length)) made.notes = []; }
      if (!made) return row(`${op === 'add-step' ? 'เพิ่ม' : 'แก้'}ขั้น ${name(old ?? o.step)}`, false, dropped.join(' · ') || 'ขั้นนี้ไม่ครบ');
      // a step that does not fit is laid where it was asked for, blocked, with what the agent wrote: never dropped (bindings.ts Blocked)
      const stuck = made.blocked ? ` · ติดอยู่: ${dropped.map((x) => x.replace(/^ขั้น "[^"]*": /, '')).join(' · ')}` : '';
      // the rules of an "ai" step stand in a check right after it, in a line of its own (draft.ts checkOf)
      const checked = (it: Item, n: number): void => { const said: string[] = []; for (const c of checkOf(o.step, it, d.steps.slice(n + 1), d.steps.map((x) => x.id), d.fields, tools, said) as Item[]) { d.steps.splice(n + 1, 0, c); rows.push({ n: rows.at(-1)!.n, op: 'add-step', words: `เพิ่มขั้น "${c.name}" หลัง "${it.name}"${said.length ? ` · ติดอยู่: ${said.map((x) => x.replace(/^ขั้น "[^"]*": /, '')).join(' · ')}` : ''}`, guard: false, refused: null }); } };
      if (op === 'add-step') { const to = d.steps.findIndex((x) => x.id === str(o.after)), n = to < 0 ? d.steps.length : to + 1; d.steps.splice(n, 0, made); row(`เพิ่มขั้น "${made.name}" ${to < 0 ? 'ไว้ท้ายสุด' : `หลัง "${d.steps[to].name}"`}${stuck}`); return void checked(made, n); }
      // what the form of the Architect does not hold (an agent, skills, notes of a step made by hand) stays, unless the step becomes another kind
      const next = kindOf(made) === kindOf(old) ? { ...old, ...made, name: made.name || old.name, notes: old.notes ?? made.notes } : made;
      if (!made.blocked) delete next.blocked;
      d.steps[i] = next; row(`แก้ขั้น ${name(old)}: ${differs(old, next)}${stuck}`); return void checked(next, i);
    }
    if (op.endsWith('-field')) {
      const i = at(d.fields), old = d.fields[i];
      if (op !== 'add-field' && i < 0) return row(`ไม่มีช่อง ${str(o.target, 20)}`, false, 'ไม่มีช่องนี้ในฟอร์ม');
      if (op === 'remove-field') { d.fields.splice(i, 1); return row(`เอาช่อง ${name(old)} ออกจากฟอร์ม`); }
      const made = fieldOf(o.field, op === 'add-field' ? nextId(d.fields, 'f') : old.id, dropped)[0];
      if (!made) return row(`${op === 'add-field' ? 'เพิ่ม' : 'แก้'}ช่อง`, false, dropped.join(' · ') || 'ช่องนี้ไม่ครบ');
      const stuck = made.blocked ? ` · ติดอยู่: ${dropped.join(' · ')}` : '';
      if (op === 'add-field') { d.fields.push(made); return row(`เพิ่มช่อง "${made.name}"${stuck}`); }
      d.fields[i] = { ...old, ...made }; if (!made.blocked) delete d.fields[i].blocked; return row(`แก้ช่อง ${name(old)}: ${differs(old, d.fields[i])}${stuck}`);
    }
    const i = at(d.cases), old = d.cases[i];
    if (op !== 'add-case' && i < 0) return row(`ไม่มีเคส ${str(o.target, 20)}`, false, 'ไม่มีเคสนี้');
    const made = op === 'remove-case' ? null : caseOf(o.case, op === 'add-case' ? nextId(d.cases, 'C-') : old.id, d.fields)[0];
    if (op !== 'remove-case' && !made) return row(`${op === 'add-case' ? 'เพิ่ม' : 'แก้'}เคส`, false, 'เคสต้องมีชื่อ และคำที่ต้องอยู่ในคำตอบ');
    if (op === 'add-case') { d.cases.push({ ...made, at: new Date().toISOString() }); return row(`เพิ่มเคส "${made!.name}" คาดว่า: ${short([made!.expect, ...list(made!.must)].join(', '))}`); }
    const guard = op === 'remove-case' || expects(old) !== expects(made!);
    const words = op === 'remove-case' ? `เอาเคส ${name(old)} ออก (คำตอบที่คาดไว้หายไปด้วย)` : `แก้เคส ${name(old)}: ${differs(old, { ...old, ...made })}`;
    if (guard && fromFailure) return row(words, true, 'คุยต่อจากเคสที่ไม่ผ่าน จึงไม่แก้หรือเอาออกซึ่งคำตอบที่เคสเดิมคาดไว้ แก้งานให้ผ่านแทน');
    if (guard && !ticked.includes(n)) return row(words, true);
    if (op === 'remove-case') d.cases.splice(i, 1); else d.cases[i] = { ...old, ...made, at: old.at };
    return row(words, guard);
  });
  const all = [...tools, ...wantedIn(d.steps).filter((w) => !tools.some((t) => t.id === w.id))];
  // answer:<name of a step>, as the Architect writes it, by the id the step has now
  const giver = (v: unknown): any => { const x = /^answer:(.+)$/.exec(str(v))?.[1].trim(); return x ? `answer:${(d.steps.find((s) => s.id === x) ?? d.steps.find((s) => str(s.name).toLowerCase() === x.toLowerCase()))?.id ?? x}` : v; };
  for (const s of d.steps) { if (s.from) s.from = giver(s.from); if (s.with) s.with = Object.fromEntries(Object.entries(s.with).map(([k, v]) => [k, giver(v)])); }
  if (d.outputs) d.outputs = d.outputs.map((o) => ({ ...o, from: giver(o.from) }));
  factSources(d.steps, all); roomForData(d.steps, d.fields, all);
  if (all20.length) d.cases = withEdges(list(draft.steps), d.steps, d.cases, fromFailure); // a limit that changed takes its edges along
  const lacks = lacksOf(d.steps, d.fields, all), blockers = [...cut, ...graphBlockers({ steps: d.steps, fields: d.fields, requirements: reqs, outputs: d.outputs ?? null } as never, all)];
  return { draft: d, requirements: reqs, rows, lacks, blockers, state: stateOf(blockers) };
}

export const draftOfBody = (x: unknown): Draft => { const d = (x ?? {}) as Item; if (!Array.isArray(d.steps) || !Array.isArray(d.fields) || !Array.isArray(d.cases)) throw new Refusal('ส่งร่างที่จะแก้มาด้วย'); if (d.steps.length > 40 || d.fields.length > 30 || d.cases.length > 200) throw new Refusal('ร่างใหญ่เกินกว่าจะแก้ทางแชต', 413); return { steps: d.steps, fields: d.fields, cases: d.cases }; };
export const reqsOf = (x: unknown): Requirements | null => { const r = x as Item | null; return r && typeof r === 'object' ? { goal: str(r.goal, 600), constraints: list(r.constraints).map((y) => str(y, 200)), inputs: list(r.inputs).map((y) => str(y, 200)), outputs: list(r.outputs).map((y) => str(y, 200)) } : null; };

export type Talked = { who: 'me' | 'agent'; text: string };
export type Failure = { id: string; name: string; why: string };
/** what a change is asked about: the draft, the chosen step, what was said about this draft before, the failures it came from */
export type ChangeOn = { draft: Draft; words: string; said: Talked[]; step: string | null; failures: Failure[]; fromFailure: boolean; requirements: Requirements | null; /** the app does not say whether it is a question or a change */ auto?: boolean; /** how the project stands now, read by code */ facts?: string };
/** the one question about a change, the same for every door (runtime.ts) */
export function changeAsk(agent: Agent, on: ChangeOn, tools: ToolHere[] = BUILT_TOOLS, means: Means | null = null) {
  const chosen = on.draft.steps.find((s) => s.id === on.step);
  const prompt = [blockOf('draft', JSON.stringify(viewOf(on.draft), null, 1)), chosen ? `The chosen step: ${chosen.id}` : null, on.requirements ? blockOf('requirements', JSON.stringify(on.requirements)) : null, on.said.length ? blockOf('asked', on.said.map((x) => `${x.who}: ${x.text}`).join('\n')) : null,
    on.failures.length ? blockOf('failed', on.failures.slice(0, 10).map((f) => `${f.id} ${f.name}: ${f.why}`).join('\n')) : null, on.facts ? blockOf('now', on.facts) : null, blockOf('said', on.words), blockOf('tools', [...tools, ...wantedIn(on.draft.steps)].map(toolLine).join('\n')), means ? blockOf('means', meansWords(means)) : null, howOf(means), CHANGE_HOW, on.auto ? AUTO_HOW : null, languageLine(on.words)].filter(Boolean).join('\n\n');
  return { purpose: 'architect-change' as const, system: agent.parts.system, prompt, schema: on.auto ? AUTO : CHANGE };
}
export type Changed = { result: 'answer' | 'change' | 'ask' | 'cannot'; say: string; questions: string[]; cannot: { what: string; why: string; instead: string }[]; wanted: ReturnType<typeof wantedOf>; ops: unknown[]; fromFailure: boolean } & ReturnType<typeof layOps>;
/** what the Architect answered about a change, read by code: its operations laid on a copy, each with a line */
export function readChange(answer: unknown, on: ChangeOn, tools: ToolHere[] = BUILT_TOOLS): Changed {
  const a = (answer ?? {}) as Item, result = ([...(on.auto ? ['answer'] : []), 'change', 'ask', 'cannot'].includes(a.result) ? a.result : 'cannot') as Changed['result'], ops = result === 'change' ? list(a.ops) : [], cut: Blocker[] = [], wanted = wantedOf(a.wanted, [], cut);
  return { result, say: str(a.say, result === 'answer' ? 3000 : 600), questions: list(a.questions).map((q) => str(q, 300)).filter(Boolean).slice(0, 2), cannot: list(a.cannot).map((c) => ({ what: str(c?.what, 200), why: str(c?.why, 300), instead: str(c?.instead, 300) })).filter((c) => c.what), wanted, ops, fromFailure: on.fromFailure, ...layOps(on.draft, ops, { fromFailure: on.fromFailure, tools: [...tools, ...wanted.map(wantedTool)], requirements: on.requirements, cut }) };
}
export const talkedOf = (x: unknown): Talked[] => list(x).slice(-12).map((y) => ({ who: (y?.who === 'agent' ? 'agent' : 'me') as Talked['who'], text: str(y?.text, 2000) })).filter((y) => y.text);
export const failuresOf = (x: unknown): Failure[] => list(x).slice(0, 10).map((f) => ({ id: str(f?.id, 20), name: str(f?.name, 80), why: str(f?.why, 300) }));
/** the chosen operations laid again, by code alone: what Apply writes */
export const layChosen = (context: Context, body: Item) => layOps(draftOfBody(body.draft), list(body.ops), { fromFailure: body.fromFailure === true, ticked: list(body.ticked).map(Number).filter(Number.isInteger), tools: [...toolsHere(context), ...wantedOf(body.wanted).map(wantedTool)], requirements: reqsOf(body.requirements) });
export type { Wanted };
