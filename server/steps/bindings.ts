// Where every value a step reads comes from, and whether it is there: one validator for the draft's lacks, for keeping a version (both publish.ts draftOf), for what the Architect answers and for a change
// asked in a chat (architect/). A source is 'field:<id>' · 'message' · 'answer' · 'fact:<name>' · 'text:<words>' · 'file:<step>.<output>' (tool.ts Source). A check without one reads the answer, as every check did before.

/** what a step is, from who does it; the page may say it exactly (kind) */
export const KINDS_OF: Record<string, string[]> = { ai: ['ai', 'ask', 'sort'], code: ['check', 'sort', 'ask', 'tool'], person: ['gate', 'person'], machine: ['local-script'], page: ['drawn'] };
export type StepLike = { id?: string; name?: string; who?: string; kind?: string; tool?: string; with?: Record<string, string>; set?: { finds?: unknown }; put?: string; from?: string; check?: unknown[]; where?: string; outputs?: unknown };
export type FieldLike = { id: string; name: string; drawn?: boolean };
export const kindOf = (s: StepLike): string => (s.kind && KINDS_OF[s.who ?? 'ai']?.includes(s.kind) ? s.kind : KINDS_OF[s.who ?? 'ai']?.[0] ?? 'ai');

const list = (x: unknown): unknown[] => (Array.isArray(x) ? x : []);
/** a step after which there is an answer to read */
export const makesAnswer = (s: StepLike): boolean => { const k = kindOf(s); return k === 'ai' || (k === 'tool' && s.put === 'answer') || ['local-script', 'drawn', 'person'].includes(k); };
/** the names of what a step finds and later steps read as fact:<name>; null: whatever its tool gives, which is not known before it runs */
/** contract 3 of the Architect: an AI step that the person's own AI does gives typed outputs, which later steps read as facts by their ids (steps/made.ts keeps them) */
export const clientOutputs = (s: StepLike): { id: string; kind?: string }[] => (kindOf(s) === 'ai' && s.where === 'client' ? list(s.outputs).filter((o): o is { id: string; kind?: string } => typeof (o as { id?: unknown })?.id === 'string') : []);
export const factsOf = (s: StepLike): string[] | null => (kindOf(s) === 'ai' ? clientOutputs(s).map((o) => o.id) : kindOf(s) !== 'tool' ? [] : s.tool === 'extract' ? list(s.set?.finds).map((f) => String((f as { name?: unknown })?.name ?? '').trim()).filter(Boolean) : s.tool === 'text-rule' ? ['Result', 'Characters', 'Reason'] : null);

/** what is wrong with one source of a step, in words, or null */
export function wrongSource(from: string | undefined, before: StepLike[], fields: FieldLike[]): string | null {
  const f = (from ?? '').trim(), at = f.indexOf(':'), kind = at < 0 ? f : f.slice(0, at), id = at < 0 ? '' : f.slice(at + 1);
  if (!f) return 'ยังไม่ได้บอกว่ามาจากไหน';
  if (kind === 'field') return fields.some((x) => x.id === id && !x.drawn) ? null : `ฟอร์มไม่มีช่อง ${id}`;
  if (kind === 'fact') return before.some((b) => { const facts = factsOf(b); return facts === null || facts.includes(id); }) ? null : `ยังไม่มีขั้นไหนก่อนหน้าที่หา "${id}"`;
  if (kind === 'answer' && id) return before.some((b) => b.id === id && kindOf(b) === 'ai') ? null : `ไม่มีขั้น AI ${id} ก่อนหน้านี้`;
  if (kind === 'answer') return before.some(makesAnswer) ? null : 'ยังไม่มีขั้นไหนก่อนหน้าที่ให้คำตอบ';
  if (kind === 'message') return null;
  if (kind === 'text') return id.trim() ? null : 'ข้อความที่ใส่เองยังว่าง';
  if (kind === 'file') { const [step, output] = id.split('.'); return before.some((b) => b.id === step && kindOf(b) === 'tool' && String(b.tool ?? '').startsWith('made:')) && output ? null : `ยังไม่มีขั้นไหนก่อนหน้าที่ทำไฟล์ "${output ?? id}"`; }
  return `ไม่รู้จักที่มา "${f.slice(0, 40)}"`;
}
/** the mend of a source that is not there, named by what could be read instead */
export function mendOf(from: string | undefined, fields: FieldLike[]): string {
  const can = fields.filter((f) => !f.drawn).map((f) => `"${f.name}"`), kind = (from ?? '').split(':')[0];
  if (kind === 'answer') return can.length ? `เลือกให้อ่านช่อง ${can.join(' หรือ ')} ของฟอร์มแทน หรือย้ายขั้นนี้ไปหลังขั้นที่ให้คำตอบ` : 'ย้ายขั้นนี้ไปหลังขั้นที่ให้คำตอบ';
  return can.length ? `เลือกที่มาใหม่ เช่นช่อง ${can.join(' หรือ ')} ของฟอร์ม` : 'เลือกที่มาใหม่';
}
/** the mend of one press: the first field of the form that can be read, for a source that is not there; null when the form has none */
export function mendTo(step: string, input: string, fields: FieldLike[]): { step: string; input: string; from: string; words: string } | null {
  const f = fields.find((x) => !x.drawn);
  return f ? { step, input, from: `field:${f.id}`, words: `ให้อ่านช่อง "${f.name}"` } : null;
}
/** what a source is, in words for a page: ช่อง "Headline" · คำตอบของขั้นก่อน · "Result" ที่ขั้นก่อนหาได้ */
export function sourceWords(from: string | undefined, fields: FieldLike[]): string {
  const f = (from ?? 'answer').trim(), at = f.indexOf(':'), kind = at < 0 ? f : f.slice(0, at), id = at < 0 ? '' : f.slice(at + 1);
  return kind === 'field' ? `ช่อง "${fields.find((x) => x.id === id)?.name ?? id}"` : kind === 'file' ? `ไฟล์ "${id.split('.')[1] ?? id}" จากขั้น ${id.split('.')[0]}` : kind === 'fact' ? `"${id}" ที่ขั้นก่อนหาได้` : kind === 'message' ? 'ทุกอย่างที่ส่งมา' : kind === 'text' ? `คำที่ใส่ไว้ "${id}"` : 'คำตอบของขั้นก่อน';
}
/** the sources a step reads, by the name of what it reads them as. inputs: the inputs of a tool, from the tool itself */
export function sourcesOf(s: StepLike, inputs: { id: string; name: string }[] | null): { id: string; name: string; from: string | undefined }[] {
  const k = kindOf(s);
  if (k === 'check') return [{ id: 'from', name: 'สิ่งที่ตรวจ', from: s.from ?? 'answer' }];
  if (k === 'tool' && inputs) return inputs.map((p) => ({ id: p.id, name: p.name, from: s.with?.[p.id] ?? (s.tool?.startsWith('system:') || s.tool?.startsWith('made:') ? undefined : 'message') }));
  return [];
}
/** every source of every step that is not there: [{ step, words }]. inputsOf: the inputs of a step's tool, or null when it has none known here */
export function bindingLacks(steps: StepLike[], fields: FieldLike[], inputsOf: (s: StepLike) => { id: string; name: string }[] | null): { step: string; words: string }[] {
  return steps.flatMap((s, i) => sourcesOf(s, inputsOf(s)).flatMap((x) => {
    const why = wrongSource(x.from, steps.slice(0, i), fields), said = String(s.name ?? '').trim() || `ที่ ${i + 1}`;
    if (!why) return [];
    return [{ step: String(s.id ?? `s${i + 1}`), words: kindOf(s) === 'check' ? `ขั้น "${said}" ตรวจ${sourceWords(x.from, fields)} แต่${why} ${mendOf(x.from, fields)}` : `ขั้น "${said}" ยังไม่ได้บอกว่า "${x.name}" มาจากไหน (${why}) ${mendOf(x.from, fields)}` }];
  }));
}

// ---------- the graph as a whole: one validator for a draft the Architect answered, a change of it, and the draft a version is kept from (publish.ts draftOf) ----------
/** what stops a workflow from running, said once: code (a word code and tests read), the step and the field it is about, words for a page, and who mends it: the agent that made the graph, or a person */
export type Blocker = { code: string; step: string | null; field: string | null; words: string; for: 'agent' | 'person' };
/** a step or a field the Architect wrote that does not fit: it stays where it was written, with what was wrong and what the agent wrote, never dropped */
export type Blocked = { why: { code: string; words: string }[]; wrote: unknown };
export type PortLike = { id: string; name: string; kind?: string; must?: boolean };
export type ToolLike = { id: string; name: string; in: PortLike[]; outs?: PortLike[]; sort?: string; spec?: { refused?: string[] } };
/** an output of the workflow: what it gives out, from where (a source as a step reads one, read after the last step) */
export type OutputLike = { id: string; name: string; kind?: string; from?: string };
export type GraphLike = {
  steps: (StepLike & { blocked?: Blocked; onlyWhen?: string; sorts?: { mark?: string }[]; where?: string; outputs?: PortLike[] })[];
  fields: (FieldLike & { kind?: string; accept?: string; blocked?: Blocked })[];
  /** declared outputs of the workflow; none declared: what its steps give (the answer, the files of its tools) */
  outputs?: OutputLike[] | null;
  /** what the agent itself said the work needs, and its summary: the graph is held against them */
  requirements?: { outputs?: string[] } | null; summary?: string; left?: string[]; cases?: unknown[] | null;
};
const FILES = ['video', 'sound', 'image', 'table'];
const isFileKind = (k: string | undefined): boolean => FILES.includes(String(k));
const NUMBERS: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12 };

/** the kind a source gives, when it is known: a field by its kind (a file by what it accepts), a fact or file by the output of the tool before that gives it */
function kindGiven(from: string, before: GraphLike['steps'], fields: GraphLike['fields'], tools: ToolLike[]): string | null {
  const at = from.indexOf(':'), kind = from.slice(0, at < 0 ? from.length : at), id = at < 0 ? '' : from.slice(at + 1);
  if (kind === 'field') { const f = fields.find((x) => x.id === id); return f ? (f.kind === 'file' ? String(f.accept ?? 'file') : String(f.kind ?? 'text')) : null; }
  if (kind === 'fact') { for (const b of [...before].reverse()) { const o = tools.find((t) => t.id === b.tool)?.outs?.find((x) => x.id === id) ?? clientOutputs(b).find((x) => x.id === id); if (o) return o.kind ?? null; } return null; }
  if (kind === 'file') { const [step, out] = id.split('.'), b = before.find((x) => x.id === step); return tools.find((t) => t.id === b?.tool)?.outs?.find((x) => x.id === out)?.kind ?? null; }
  return kind === 'message' || kind === 'answer' || kind === 'text' ? 'text' : null;
}
/** what is wrong with one source of a step of the graph, or null: the sources bindings.ts knows, and facts and files of tools before by their outputs */
function wrongInGraph(from: string | undefined, before: GraphLike['steps'], fields: GraphLike['fields'], tools: ToolLike[]): { code: string; words: string } | null {
  const f = (from ?? '').trim(), kind = f.split(':')[0], id = f.slice(kind.length + 1);
  if (!f) return { code: 'unbound', words: 'ยังไม่ได้บอกว่ามาจากไหน' };
  if (kind === 'fact') {
    const gives = before.map((b) => (kindOf(b) === 'tool' ? tools.find((t) => t.id === b.tool)?.outs?.map((o) => o.id) ?? factsOf(b) : factsOf(b)));
    if (gives.some((g) => g === null || g.includes(id))) return null;
    // an AI step of the app gives its answer, not facts: only one the person's own AI does gives typed outputs (contract 3)
    const ai = before.find((b) => kindOf(b) === 'ai' && list(b.outputs).some((o) => (o as PortLike)?.id === id));
    return { code: 'unbound', words: ai ? `"${id}" เป็นสิ่งที่ขั้น AI "${ai.name}" ให้ แต่ขั้นนั้นแอปทำเอง จึงให้แค่คำตอบ ไม่ได้ให้ "${id}"` : `ยังไม่มีขั้นไหนก่อนหน้าที่ให้ "${id}"` };
  }
  if (kind === 'file') {
    const m = /^([^.\s]+)\.([a-z][a-z0-9_]*)$/.exec(id), at = m ? before.find((s) => s.id === m[1]) : undefined, out = at ? tools.find((t) => t.id === at.tool)?.outs?.find((o) => o.id === m![2]) : undefined;
    if (!m) return { code: 'unbound', words: 'เขียนที่มาไม่ถูก ต้องเป็น file:<ขั้น>.<ไฟล์ที่ให้>' };
    if (!at) return { code: 'unbound', words: `ไม่มีขั้น ${m[1]} ก่อนหน้านี้` };
    if (!out) return { code: 'unbound', words: `ขั้น "${at.name}" ไม่ได้ให้ "${m[2]}"` };
    return out.kind && !isFileKind(out.kind) ? { code: 'wrong-kind', words: `"${m[2]}" ของขั้น "${at.name}" ไม่ใช่ไฟล์ (อ่านเป็น fact:${m[2]})` } : null;
  }
  const why = wrongSource(f, before, fields);
  return why ? { code: 'unbound', words: why } : null;
}
/** cases that can never come out as they say: a question back that no step and no empty field asks, an answer where the form or an "ask" step stops the job first */
function casesThatCannotBe(steps: GraphLike['steps'], fields: GraphLike['fields'], cases: Record<string, any>[]): Blocker[] {
  const asks = (steps as Record<string, any>[]).filter((s) => kindOf(s as StepLike) === 'ask' && !s.onlyWhen && !s.blocked);
  return cases.flatMap((c): Blocker[] => {
    const text = [c.given, ...Object.values(c.input ?? {})].join('\n').toLowerCase(), has = (words: unknown) => list(words).some((w) => text.includes(String(w).toLowerCase()));
    const empty = (fields as Record<string, any>[]).filter((f) => f.must && f.kind !== 'file' && !f.blocked && !String(c.input?.[f.id] ?? '').trim()), asked = asks.some((s) => list(s.asks).some((r: any) => (!list(r.when).length || has(r.when)) && !has(r.has))), want = c.want ?? 'pass';
    const why = want === 'ask' && !empty.length && !asked ? 'ให้ถามกลับ แต่ทุกช่องที่ต้องกรอกมีค่าแล้ว และไม่มีขั้น "ask" ขั้นไหนถามเมื่อได้ค่านี้: ใช้ "reject" ถ้างานหยุดตรงนั้น "pass" ถ้าได้คำตอบ หรือเพิ่มขั้น "ask"'
      : want === 'pass' && empty.length ? `ให้ได้คำตอบ แต่ช่องที่ต้องกรอกว่างอยู่ (${empty.map((f) => f.name).join(', ')}) ฟอร์มจะไม่รับ: ใช้ "ask" หรือให้ค่า` : want === 'pass' && asked ? 'ให้ได้คำตอบ แต่ขั้น "ask" จะถามกลับก่อนเมื่อได้ค่านี้: ใช้ "ask" หรือให้ค่าที่ครบ' : null;
    return why ? [{ code: 'case-cannot-be', step: null, field: null, for: 'agent', words: `เคส "${c.name}" ${why}` }] : [];
  });
}
/**
 * Every blocker of a graph, in the order of its steps, each said once. withBlocked: also what the blocked steps and fields say of themselves (a draft that is kept says all; the lines of a change say those apart).
 * A tool a step names: there (registered, of the app, a system), wanted with a spec (a person presses to have it built), or a blocker of the agent. Inputs are typed: a source that gives another kind is named.
 */
export function graphBlockers(g: GraphLike, tools: ToolLike[], { withBlocked = true } = {}): Blocker[] {
  const out: Blocker[] = [], add = (code: string, words: string, at: { step?: string | null; field?: string | null; for?: Blocker['for'] } = {}) => out.push({ code, step: at.step ?? null, field: at.field ?? null, words, for: at.for ?? 'agent' });
  const steps = g.steps, fields = g.fields, said = (s: StepLike, i: number) => String(s.name ?? '').trim() || `ที่ ${i + 1}`;
  if (withBlocked) for (const f of fields) for (const w of f.blocked?.why ?? []) add(w.code, w.words, { field: f.id });
  steps.forEach((s, i) => {
    const id = String(s.id ?? `s${i + 1}`), name = said(s, i), before = steps.slice(0, i);
    if (withBlocked) for (const w of s.blocked?.why ?? []) add(w.code, w.words, { step: id });
    if (s.onlyWhen && !before.some((b) => list(b.sorts).some((r) => (r as { mark?: string })?.mark === s.onlyWhen))) add('condition-unknown', `ขั้น "${name}" ทำเมื่อติดป้าย "${s.onlyWhen}" แต่ไม่มีขั้นก่อนหน้าที่ติดป้ายนี้`, { step: id });
    if (kindOf(s) !== 'tool' && kindOf(s) !== 'check') return;
    const tool = kindOf(s) === 'tool' ? tools.find((t) => t.id === s.tool) : undefined;
    if (kindOf(s) === 'tool' && !tool) {
      // a step without its tool is kept and blocked already (draft.ts stepOf); a draft written by hand says it here
      if (!s.blocked) add(String(s.tool ?? '').startsWith('wanted:') ? 'missing-tool-definition' : 'unknown-tool', String(s.tool ?? '').startsWith('wanted:') ? `ขั้น "${name}" ใช้ ${s.tool} แต่ไม่มีสเปกของเครื่องมือนี้ใน wanted` : `ขั้น "${name}" ใช้ tool "${s.tool ?? ''}" ที่ไม่มีในโปรเจกต์นี้`, { step: id });
      return;
    }
    if (tool?.sort === 'wanted') {
      add('tool-wanted', `ขั้น "${name}" ใช้เครื่องมือที่ยังไม่มี "${tool.name}": ต้องกดให้สร้างและลอง ผ่านการตรวจ แล้วลงทะเบียนก่อน ขั้นนี้จึงจะรันได้`, { step: id, for: 'person' });
      for (const r of tool.spec?.refused ?? []) add('tool-spec-refused', `สเปกของเครื่องมือ "${tool.name}": ${r}`, { step: id });
    }
    for (const x of sourcesOf(s, tool ? tool.in : null)) {
      const port = tool?.in.find((p) => p.id === x.id), from = x.from;
      if (!from && port && port.must === false) continue;
      const wrong = wrongInGraph(from, before, fields, tools), f = String(from ?? '');
      // the words of before, which pages and makers know: a file, a fact, a check, any other source
      if (wrong) { add(wrong.code, f.startsWith('file:') ? `ขั้น "${name}" อ่านไฟล์ ${f.slice(5)} ${x.id === 'from' ? '' : `เป็น "${x.id}" `}แต่${wrong.words}` : f.startsWith('fact:') ? `ขั้น "${name}" ช่อง "${x.id}" ${wrong.words}` : kindOf(s) === 'check' ? `ขั้น "${name}" ตรวจ${sourceWords(from, fields)} แต่${wrong.words} ${mendOf(from, fields)}` : `ขั้น "${name}" ยังไม่ได้บอกว่า "${x.name}" มาจากไหน (${wrong.words}) ${mendOf(from, fields)}`, { step: id, field: x.id }); continue; }
      const want = port?.kind, got = kindGiven(String(from), before, fields, tools);
      if (want && got && want !== got && (isFileKind(want) || isFileKind(got) || (want === 'number' && got !== 'number'))) add('wrong-kind', `ขั้น "${name}" ช่อง "${x.id}" ต้องการ ${want} แต่ได้ ${got} จาก${sourceWords(from, fields)}`, { step: id, field: x.id });
    }
  });
  // what the workflow gives out: declared, each from a source there after the last step; else what its steps give
  const declared = list(g.outputs) as OutputLike[];
  for (const o of declared) { const why = wrongInGraph(o.from, steps, fields, tools); if (why) add('output-unsourced', `สิ่งที่ workflow ให้ "${o.name || o.id}": ${why.words}`, { field: o.id }); }
  const given = declared.length ? declared.map((o) => o.name || o.id) : [...(steps.some(makesAnswer) ? ['คำตอบ'] : []), ...steps.flatMap((s) => (kindOf(s) === 'tool' ? tools.find((t) => t.id === s.tool)?.outs?.filter((o) => isFileKind(o.kind)).map((o) => o.name) ?? [] : []))];
  // a check gives its verdict (pass or not), and so does a person who decides: such a workflow gives something out
  if (steps.length && !given.length && !steps.some((s) => ['check', 'gate', 'person'].includes(kindOf(s)))) add('outputs-undeclared', 'workflow นี้ยังไม่ให้อะไรออกมา: ไม่มีขั้นที่ให้คำตอบ และไม่ได้บอกสิ่งที่ให้');
  const asked = list(g.requirements?.outputs).map(String).filter(Boolean);
  if (asked.length > given.length) add('incomplete-workflow', `ความต้องการบอกสิ่งที่ต้องได้ ${asked.length} อย่าง (${asked.join(' · ')}) แต่ graph ให้ ${given.length} อย่าง${given.length ? ` (${given.join(' · ')})` : ''}`);
  // the cases that code makes at the edge of a limit are no example of the work (architect/draft.ts withEdges)
  const cases = g.cases ? (list(g.cases) as Record<string, any>[]).filter((c) => !c.edge && !c.off) : null;
  if (cases && !cases.length && steps.length) add('no-cases', 'ยังไม่มีเคสไว้ลอง workflow นี้');
  if (cases) out.push(...casesThatCannotBe(steps, fields, cases));
  // the summary and what is left out are held against the graph: tools they name as a list, and how many tools or steps they say there are
  const words = [String(g.summary ?? ''), ...list(g.left).map(String)].join('\n'), known = new Set(tools.map((t) => t.id.replace(/^(wanted|made|system|script):/, '').replace(/@\d+$/, '')));
  const named = [...new Set([...words.matchAll(/\(([^()]*)\)/g)].flatMap((m) => { const ids = m[1].split(/[,;]\s*/).map((x) => x.trim()); return ids.length > 1 && ids.every((x) => /^[a-z][a-z0-9]*(?:-[a-z0-9]+)+$/.test(x)) ? ids : []; }))], missing = named.filter((x) => !known.has(x));
  if (missing.length) add('summary-claims-more-than-the-graph', `คำสรุปพูดถึงเครื่องมือ ${missing.join(', ')} ที่ไม่มีใน graph และไม่มีสเปก`);
  const wantedHere = tools.filter((t) => t.sort === 'wanted').length, toolSteps = steps.filter((s) => kindOf(s) === 'tool').length;
  for (const m of words.matchAll(/\b(\d+|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)\s+(?:[a-z]+\s+)?(tools|steps)\b/gi)) {
    const n = Number(m[1]) || NUMBERS[m[1].toLowerCase()], what = m[2].toLowerCase(), has = what === 'tools' ? Math.max(wantedHere, toolSteps) : steps.length;
    if (n > has) add('summary-claims-more-than-the-graph', `คำสรุปบอกว่ามี ${what === 'tools' ? 'เครื่องมือ' : 'ขั้น'} ${n} อย่าง แต่ graph มี ${has}`);
  }
  const seen = new Set<string>();
  return out.filter((b) => { const k = `${b.code} ${b.step} ${b.field} ${b.words}`; if (seen.has(k)) return false; seen.add(k); return true; });
}
/** a draft with a blocker is blocked, never ready */
export const stateOf = (blockers: unknown[]): 'blocked' | 'ready' => (blockers.length ? 'blocked' : 'ready');
