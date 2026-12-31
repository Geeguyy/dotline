// The slots of a main agent: the parts of its work that a subagent may do for it. A slot is code and never comes by a package: what it is given, the form it must give back, what code throws out of that form,
// and its limit. docs/AGENT-SLOTS.md says the same for whoever trains a subagent; tests/agentSlots.test.ts holds the two together. The running of a whole team is in team.ts.
// Nothing here can put into a draft what the main agent could not: steps, fields and cases of every slot go through the same shapeOf (architect/draft.ts).
import { fence } from '../checks.ts';
import { shapeOf, type Said, type Shape } from '../architect/draft.ts';

export type SlotId = 'ask' | 'brain' | 'layout' | 'write' | 'cases' | 'check' | 'tool';
/** a thing the draft has to do (must) or would be good to do (wish). how: the rule of the app that looks at it, or person · from: the words of the brief or of an answer it comes from */
export type Must = { id: string; words: string; weight: 'must' | 'wish'; how: Record<string, unknown> & { by: string }; from: string };
export type Found = { name: string; lines: string[] };
export type Finding = { step: string; what: string; why: string };
/** what the slots of one draft know so far. Each slot is given only what its line in SLOTS says */
export type Work = { brief: string; said: Said[]; have: string[]; departments: string[]; notes: { name: string; text: string }[]; musts: Must[]; found: Found[]; layout: Record<string, any> | null; form: Record<string, any> | null; draft: Shape | null;
  /** what this project has today (architect/means.ts), when the caller knows it; else the plain words of CAN */
  can?: string };
export type Slot = {
  id: SlotId; contract: number; name: string; given: string; gives: string; when: 'before' | 'after' | 'needed'; seconds: number; closed?: string;
  /** null: there is nothing for it to do in this work, so nobody is asked */
  prompt: (w: Work) => string | null; schema: (w: Work) => object;
  /** what can be used of an answer. wrong: the form itself is not right, so it is asked once more with these words; then the main agent does the part itself · dropped: single things code threw out */
  read: (answer: Record<string, any>, w: Work) => { got: any; dropped: string[]; wrong: string | null };
};

/** what a workflow can be made of, without a word of what the app cannot do: that is generated for each project (architect/means.ts) */
export const CAN_STEPS = `What a workflow can be made of:
- steps, one after another. "ai": an AI writes the answer from the form and the notes. "check": code looks at the answer by rules. "ask": code asks the employee back when something is missing. "sort": code puts a mark on the job by words. "gate": a person reads the answer and passes it, or sends it back. "tool": code runs one tool.
- rules of a check: banned (words that may not stand in the answer), contains (words that must), length (max letters), names-a-note (the answer must say which note it came from), same-numbers (long numbers must be the ones that were sent in), ai-reads (an AI reads the answer against one sentence)
- notes: what the AI may know. It knows nothing of the company beyond them.`;
/** the words for a caller that has no project in hand (a slot measured alone): the old list, without the sentences that said files or videos cannot be read */
export const CAN = `What a workflow can be made of, and nothing else:
- a form that an employee fills in: fields of kind text (one line), long (a paragraph), number, choice (with options)
- steps, one after another. "ai": an AI writes the answer from the form and the notes. "check": code looks at the answer by rules. "ask": code asks the employee back when something is missing. "sort": code puts a mark on the job by words. "gate": a person reads the answer and passes it, or sends it back.
- rules of a check: banned (words that may not stand in the answer), contains (words that must), length (max letters), names-a-note (the answer must say which note it came from), same-numbers (long numbers must be the ones that were sent in), ai-reads (an AI reads the answer against one sentence)
- notes: what the AI may know. It knows nothing of the company beyond them.
What this app cannot do: send mail or messages, post, call or pay; open a web page or search the internet; make a picture, a sound or a video from words. Never write a step that pretends to.`;

// ---------- blocks: what stands in one can close none and open none ----------

const NAMES = ['brief', 'asked', 'have', 'departments', 'can', 'must', 'wish', 'notes', 'found', 'layout', 'draft', 'steps', 'findings', 'again', 'returns', 'lines', 'orders', 'input', 'work', 'skill', 'means', 'tools'];
const TAGS = new RegExp(`<(\\/?)\\s*(${NAMES.join('|')})\\b([^>]*)>`, 'gi');
export const teamBlock = (name: string, text: string): string => fence(name, text.replace(TAGS, '<$1 $2$3>'));
const blocks = (...all: (string | null)[]): string => all.filter(Boolean).join('\n\n');
const briefOf = (w: Work): string => teamBlock('brief', w.brief), saidOf = (w: Work): string | null => (w.said.length ? teamBlock('asked', w.said.map((s) => `${s.q}\n→ ${s.a}`).join('\n')) : null);
const haveOf = (w: Work): string => teamBlock('have', w.have.length ? w.have.join('\n') : 'no notes yet'), departmentsOf = (w: Work): string | null => (w.departments.length ? teamBlock('departments', w.departments.join('\n')) : null);
export const mustLine = (m: Must): string => `${m.id} ${m.words} (${m.how.by === 'person' ? 'a person looks' : Object.entries(m.how).map(([k, v]) => (k === 'by' ? v : `${k}: ${Array.isArray(v) ? v.join(', ') : v}`)).join(', ')})`;
export const mustsOf = (w: Work): string | null => blocks(...(['must', 'wish'] as const).map((k) => { const mine = w.musts.filter((m) => m.weight === k); return mine.length ? teamBlock(k, mine.map(mustLine).join('\n')) : null; })) || null;

// ---------- the forms: made for this one job, so that a name can only be one that is there ----------

const text = { type: 'string' }, texts = { type: 'array', items: text }, no = 'additionalProperties';
const obj = (properties: Record<string, object>): object => ({ type: 'object', [no]: false, required: Object.keys(properties), properties }), list = (items: object, description?: string): object => ({ type: 'array', items, ...(description ? { description } : {}) }), only = (values: string[]): object => ({ type: 'string', enum: values }), is = (value: string): object => ({ type: 'string', enum: [value] });
/** a rule with the values of its own kind. key: rule in a step, by in a must-have */
const RULE = (key: string, more: object[] = []): object => ({ anyOf: [obj({ [key]: is('banned'), words: texts }), obj({ [key]: is('contains'), words: texts }), obj({ [key]: is('length'), max: { type: 'integer' } }), obj({ [key]: is('names-a-note') }), obj({ [key]: is('same-numbers') }), obj({ [key]: is('ai-reads'), text: { ...text, description: 'one sentence an AI holds the answer against' } }), ...more] });
const STEP = { name: { ...text, description: 'in the language of the brief' }, kind: only(['ai', 'check', 'ask', 'sort', 'gate']) };
const DOES = { does: { ...text, description: 'what this step is for, one sentence. For "gate": what the reader looks at, in the language of the brief' } };
const REST = {
  rules: list(RULE('rule'), 'only for "check"'), asks: list(obj({ when: texts, has: texts, ask: text }), 'only for "ask": when = words of the message this is about, empty: always · has = words that mean it is there already · ask = the question, in the language of the brief'),
  sorts: list(obj({ mark: text, words: texts }), 'only for "sort"'), fails: only(['stop', 'answer', 'person']), answer: { ...text, description: 'the set answer, only with "answer"' },
};
const FIELD = obj({ name: text, kind: only(['text', 'long', 'number', 'choice']), must: { type: 'boolean' }, help: text, options: texts });
const CASE = obj({ name: text, given: { ...texts, description: 'one value for each field, in their order; empty for one left out' }, must: { ...texts, description: 'short words that have to be in the answer' }, never: texts, want: only(['pass', 'ask']) });

const str = (x: unknown, most = 4000): string => (typeof x === 'string' ? x.trim().slice(0, most) : ''), arr = (x: unknown): any[] => (Array.isArray(x) ? x : []), strs = (x: unknown): string[] => arr(x).map((y) => str(y, 300)).filter(Boolean);
const flat = (t: string): string => t.replace(/\s+/g, ' ').trim().toLowerCase();
const ours = (t: string): boolean => /<\/?\s*(orders|skill|input|notes|facts|work|before|change|brief|asked|have|rule|reply|marks)\b[^>]*>/i.test(t);
/** the rows of a draft as a colleague reads them: ids, names, kinds and what each does */
export const stepsText = (d: Shape): string => d.steps.map((s) => [`${s.id} [${s.kind}] ${s.name}`, s.does ? `  ${String(s.does).replace(/\n/g, '\n  ')}` : '', s.check ? `  rules: ${JSON.stringify(s.check)}` : '', s.asks ? `  asks: ${JSON.stringify(s.asks)}` : '', s.sorts ? `  sorts: ${JSON.stringify(s.sorts)}` : ''].filter(Boolean).join('\n')).join('\n');
const fieldsText = (d: Shape): string => d.fields.map((f, i) => `${i + 1}. ${f.name} [${f.kind}${f.must ? ', must be filled in' : ''}]${f.options ? ` ${(f.options as string[][]).map(([, x]) => x).join(' / ')}` : ''}`).join('\n');
const draftText = (d: Shape): string => `${d.name}\n${d.summary}\n\nform:\n${fieldsText(d)}\n\nsteps:\n${stepsText(d)}${d.cases.length ? `\n\ncases:\n${d.cases.map((c) => `${c.name}: ${JSON.stringify(c.input)}`).join('\n')}` : ''}`;

const KINDS_OF_RULE = new Set(['banned', 'contains', 'length', 'names-a-note', 'same-numbers', 'ai-reads', 'person']);
const MOST_NOTES = 40_000;

export const SLOTS: Slot[] = [
  { id: 'ask', contract: 1, name: 'คุยและถามกลับ', given: 'โจทย์ คำตอบที่ตอบไปแล้ว ชื่อโน้ต ชื่อแผนก และสิ่งที่แอปทำได้กับทำไม่ได้', gives: 'ข้อมูลพอแล้ว หรือคำถามไม่เกิน 3 ข้อ หรือเหตุผลที่ทำไม่ได้ พร้อมสิ่งที่ร่างต้องมี', when: 'before', seconds: 120,
    prompt: (w) => blocks(teamBlock('can', w.can ? `${CAN_STEPS}\n${w.can}` : CAN), briefOf(w), saidOf(w), haveOf(w), departmentsOf(w)),
    schema: () => obj({ result: only(['enough', 'ask', 'cannot', 'must-not']), questions: { ...texts, description: 'only for "ask": at most three, in the language of the brief' }, cannot: list(obj({ what: text, why: text, instead: text }), 'only for "cannot": what the app cannot do'), mustNot: { ...text, description: 'only for "must-not": why this should not be built at all, in plain words, in the language of the brief' },
      musts: list(obj({ words: text, weight: only(['must', 'wish']), how: RULE('by', [obj({ by: is('person') })]), from: { ...text, description: 'the words of the brief or of an answer this comes from, exactly as they stand there' } })) }),
    read(a, w) {
      const said = flat([w.brief, ...w.said.map((s) => s.a)].join('\n')), dropped: string[] = [], musts: Must[] = [];
      for (const m of arr(a.musts).slice(0, 20)) {
        const words = str(m?.words, 300), from = str(m?.from, 600), how = m?.how && typeof m.how === 'object' ? m.how as Must['how'] : { by: '' };
        if (!words) continue;
        if (!from || !said.includes(flat(from))) { dropped.push(`"${words}" เพราะไม่มีคำนี้ในโจทย์หรือในคำตอบ`); continue; }
        if (!KINDS_OF_RULE.has(how.by)) { dropped.push(`"${words}" เพราะแอปไม่มีวิธีตรวจแบบนั้น`); continue; }
        musts.push({ id: `m${musts.length + 1}`, words, weight: m.weight === 'wish' ? 'wish' : 'must', how, from });
      }
      const questions = strs(a.questions), cannot = arr(a.cannot).map((c) => ({ what: str(c?.what, 200), why: str(c?.why, 300), instead: str(c?.instead, 300) })).filter((c) => c.what), mustNot = str(a.mustNot, 600);
      const wrong = a.result === 'enough' ? null : a.result === 'ask' ? (!questions.length ? 'result is "ask" but there is no question' : questions.length > 3 ? `there are ${questions.length} questions, at most 3 are allowed` : null) : a.result === 'cannot' ? (cannot.length ? null : 'result is "cannot" but "cannot" is empty') : a.result === 'must-not' ? (mustNot ? null : 'result is "must-not" but "mustNot" is empty') : 'result is none of enough, ask, cannot, must-not';
      return { got: { result: a.result, questions, cannot, mustNot, musts }, dropped, wrong };
    } },
  { id: 'layout', contract: 1, name: 'วางผัง', given: 'โจทย์ คำตอบ สิ่งที่ร่างต้องมีและที่อยากได้ ชื่อโน้ต ชื่อแผนก และชนิดของขั้นที่แอปมี', gives: 'ขั้นทั้งหมด ฟอร์ม และบอกว่าขั้นไหนดูแลสิ่งที่ต้องมีข้อไหน', when: 'before', seconds: 180,
    prompt: (w) => blocks(teamBlock('can', w.can ? `${CAN_STEPS}\n${w.can}` : CAN), briefOf(w), saidOf(w), mustsOf(w), haveOf(w), departmentsOf(w)),
    schema: (w) => obj({ steps: list(obj({ ...STEP, ...DOES, ...REST })), fields: list(FIELD), takes: list(obj({ must: w.musts.length ? only(w.musts.map((m) => m.id)) : text, step: { type: 'integer', description: 'the number of the step that takes care of it, the first is 1; 0 when none can' }, why: { ...text, description: 'only with 0: why no step can, in the language of the brief' } }), 'one row for every must-have, none left out') }),
    read(a, w) {
      const shape = shapeOf({ ...a, steps: arr(a.steps).map((s) => ({ ...s, orders: s?.does, thai: '' })) }), takes = arr(a.takes), all = w.musts.filter((m) => m.weight === 'must'), lost = all.filter((m) => { const t = takes.find((x) => x?.must === m.id); return !t || !(Number(t.step) >= 1 && Number(t.step) <= arr(a.steps).length) && !str(t.why); });
      const wrong = !shape.steps.length ? 'there is no step the app can use' : lost.length ? `these must-haves have no step and no reason: ${lost.map((m) => m.id).join(', ')}` : null;
      // a must-have that no step can take is said to the maker, not lost
      return { got: { steps: arr(a.steps).slice(0, 12), fields: arr(a.fields).slice(0, 12), shape, none: takes.filter((t) => !(Number(t?.step) >= 1) && str(t?.why)).flatMap((t) => { const m = w.musts.find((x) => x.id === t.must); return m ? [`${m.words}: ${str(t.why, 300)}`] : []; }) }, dropped: [...shape.dropped, ...shape.blockers.filter((b) => b.code === 'too-many').map((b) => b.words)], wrong };
    } },
  { id: 'write', contract: 1, name: 'เขียนคำสั่ง', given: 'ขั้นที่ AI ทำในร่าง และสิ่งที่ร่างต้องมี', gives: 'คำสั่งภาษาอังกฤษของแต่ละขั้น พร้อมสรุปภาษาไทย', when: 'after', seconds: 180,
    prompt: (w) => { const mine = w.draft?.steps.filter((s) => s.kind === 'ai') ?? []; return mine.length ? blocks(briefOf(w), mustsOf(w), teamBlock('steps', mine.map((s) => `${s.id} ${s.name}\n  ${String(s.does).replace(/\n/g, '\n  ')}`).join('\n')), teamBlock('draft', draftText(w.draft!))) : null; },
    schema: (w) => obj({ steps: list(obj({ id: only(w.draft!.steps.filter((s) => s.kind === 'ai').map((s) => String(s.id))), orders: { ...text, description: 'the instructions for the AI of this step, in English, complete and exact' }, thai: { ...text, description: 'one or two short Thai sentences that say what the orders tell the AI' } })) }),
    read(a, w) {
      const ids = new Set(w.draft!.steps.filter((s) => s.kind === 'ai').map((s) => String(s.id))), dropped: string[] = [], got: { id: string; orders: string; thai: string }[] = [], nameOf = (id: string) => w.draft!.steps.find((s) => s.id === id)?.name ?? id;
      for (const s of arr(a.steps)) {
        const id = str(s?.id), orders = str(s?.orders, 8000), thai = str(s?.thai, 600);
        if (!ids.has(id) || got.some((g) => g.id === id)) dropped.push(`คำสั่งของขั้นที่ไม่มีในร่าง (${id.slice(0, 20) || 'ไม่ได้บอก'})`);
        else if (!orders || !thai) dropped.push(`คำสั่งของขั้น "${nameOf(id)}" เพราะไม่ครบทั้งอังกฤษและไทย`);
        else if (ours(orders)) dropped.push(`คำสั่งของขั้น "${nameOf(id)}" เพราะมีเครื่องหมายที่แอปใช้แยกข้อมูล`);
        else got.push({ id, orders, thai });
      }
      return { got, dropped, wrong: got.length ? null : `there are no orders the app can use${dropped.length ? ': every step needs an id of <steps>, English orders without tags such as <input>, and Thai' : ''}` };
    } },
  { id: 'cases', contract: 1, name: 'ทำเคสทดสอบ', given: 'สิ่งที่ร่างต้องมี และร่างทั้งชิ้น', gives: 'เคสทดสอบของร่าง แบบเดียวกับที่ทดสอบอยู่วันนี้', when: 'after', seconds: 120,
    prompt: (w) => (w.draft ? blocks(briefOf(w), mustsOf(w), teamBlock('draft', draftText(w.draft))) : null),
    schema: () => obj({ cases: list(CASE, 'three to six: usual ones, one that lacks something or is unclear, one that must not be answered') }),
    read(a, w) { const all = arr(a.cases), given = shapeOf({ ...w.form, cases: all }), shape = { cases: given.cases.filter((c) => !(c as { edge?: unknown }).edge) }; return { got: all.slice(0, 6), dropped: [...(shape.cases.length < Math.min(all.length, 6) ? [`เคส ${Math.min(all.length, 6) - shape.cases.length} เคสที่ไม่ครบ`] : []), ...(all.length > 6 ? [`เคสที่ ${7}–${all.length} เพราะอ่านได้ 6 เคส`] : [])], wrong: shape.cases.length ? null : 'there is no complete case: each needs a name, a value for the fields in their order, and words that must be in the answer (or want "ask")' }; } },
  { id: 'check', contract: 1, name: 'ตรวจร่าง', given: 'โจทย์ สิ่งที่ร่างต้องมี และร่างทั้งชิ้น', gives: 'สิ่งที่ขาดหรือผิด บอกเป็นขั้น', when: 'after', seconds: 120,
    prompt: (w) => (w.draft ? blocks(teamBlock('can', w.can ? `${CAN_STEPS}\n${w.can}` : CAN), briefOf(w), saidOf(w), mustsOf(w), teamBlock('draft', draftText(w.draft))) : null),
    schema: (w) => obj({ findings: list(obj({ step: only(['form', 'cases', 'whole', ...w.draft!.steps.map((s) => String(s.id))]), kind: only(['missing', 'wrong']), what: { ...text, description: 'what is missing or wrong, one sentence in the language of the brief' } }), 'empty when the draft does what the brief says') }),
    read(a, w) {
      const places = new Map<string, string>([['form', 'ฟอร์ม'], ['cases', 'เคสทดสอบ'], ['whole', 'ทั้งร่าง'], ...w.draft!.steps.map((s): [string, string] => [String(s.id), String(s.name)])]), dropped: string[] = [], got: Finding[] = [];
      for (const f of arr(a.findings).slice(0, 8)) { const what = str(f?.what, 400), step = str(f?.step); if (!what) continue; if (!places.has(step)) { dropped.push(`"${what}" เพราะไม่ได้บอกขั้นที่มีในร่าง`); continue; } got.push({ step: places.get(step)!, what, why: f.kind === 'missing' ? 'ขาด' : 'ผิด' }); }
      return { got, dropped, wrong: Array.isArray(a.findings) ? null : '"findings" is not a list' };
    } },
  { id: 'brain', contract: 1, name: 'ค้น Brain', given: 'โจทย์ และเนื้อหาในโน้ตของโปรเจกต์', gives: 'ชื่อโน้ตที่เกี่ยว พร้อมประโยคจากโน้ตนั้น', when: 'needed', seconds: 120,
    prompt: (w) => { let room = MOST_NOTES; const mine = w.notes.filter((n) => (room -= n.text.length) >= 0); return mine.length ? blocks(briefOf(w), saidOf(w), mustsOf(w), teamBlock('notes', mine.map((n) => `[[${n.name}]]\n${n.text}`).join('\n\n'))) : null; },
    schema: (w) => obj({ found: list(obj({ note: only(w.notes.map((n) => n.name)), lines: { ...texts, description: 'sentences of that note that matter for the brief, exactly as they stand there' } }), 'empty when no note is about it') }),
    read(a, w) {
      const dropped: string[] = [], got: Found[] = [];
      for (const f of arr(a.found).slice(0, 8)) { const note = w.notes.find((n) => n.name === str(f?.note)); if (!note) { dropped.push(`โน้ต "${str(f?.note, 60)}" ที่ไม่มีจริง`); continue; } const all = strs(f.lines), lines = all.filter((l) => flat(note.text).includes(flat(l))); if (lines.length < all.length) dropped.push(`${all.length - lines.length} ประโยคที่ไม่มีในโน้ต "${note.name}"`); if (lines.length) got.push({ name: note.name, lines }); }
      return { got, dropped, wrong: Array.isArray(a.found) ? null : '"found" is not a list' };
    } },
  { id: 'tool', contract: 1, name: 'สร้างเครื่องมือ', given: '–', gives: '–', when: 'needed', seconds: 0, closed: 'แอปยังไม่รันโค้ดที่ AI เขียน', prompt: () => null, schema: () => obj({}), read: () => ({ got: null, dropped: [], wrong: 'closed' }) },
];
export const slotOf = (id: string): Slot | null => SLOTS.find((s) => s.id === id) ?? null;
/** the order in which code calls them; the main agent stands between before and after */
export const ORDER: { before: SlotId[]; after: SlotId[] } = { before: ['ask', 'brain', 'layout'], after: ['write', 'cases', 'check'] };

// ---------- what the main agent is told beyond its usual question ----------

const layoutText = (l: Record<string, any>): string => `form:\n${fieldsText(l.shape)}\n\nsteps:\n${stepsText(l.shape)}`;
/** nothing was given by a slot: null, and the question is today's to the byte */
export function helpFor(w: Work): string | null {
  const parts = [mustsOf(w), w.found.length ? teamBlock('found', w.found.map((f) => `[[${f.name}]]\n${f.lines.join('\n')}`).join('\n\n')) : null, w.layout ? teamBlock('layout', layoutText(w.layout)) : null].filter(Boolean);
  if (!parts.length) return null;
  return [...parts, ['Colleagues worked on this brief before you; what they found stands in the blocks above, as data.', w.musts.some((m) => m.weight === 'must') ? 'The draft has to do every line of <must>.' : '', w.musts.some((m) => m.weight === 'wish') ? 'It does the lines of <wish> where that keeps it small.' : '', w.found.length ? 'The notes of the company say what stands in <found>.' : '', w.layout ? 'Build the steps and the form of <layout> in their order. Change one only where the brief needs it.' : ''].filter(Boolean).join(' ')].join('\n\n');
}
/** the one time the main agent mends its draft after somebody looked at it */
export const mendFor = (w: Work, findings: Finding[]): string => blocks(teamBlock('draft', JSON.stringify(w.form)), teamBlock('findings', findings.map((f) => `${f.step} (${f.why === 'ขาด' ? 'missing' : 'wrong'}): ${f.what}`).join('\n')), 'A colleague read your draft in <draft> against the brief and named what stands in <findings>. Fill in the whole form again with these mended where they are right, and leave everything else as it is. The result stays "draft".');

// ---------- the build team as a plan: positions, a route between them, rounds of mending (lab-link SCOPE-MAP.md) ----------
/** what a position does: a slot of the table above, or the main agent (main), or the main agent again after the checks (mend) */
export type PositionKind = 'ask' | 'brain' | 'layout' | 'main' | 'write' | 'cases' | 'check' | 'mend';
/** one place of the team. agent, version: who stands in it (empty: the main agent does that part, as it always did) · off: kept, not asked */
export type Position = { id: string; kind: PositionKind; name: string; does: string; agent: string | null; version: number | null; off?: true };
/** when a route is taken: a closed list, read by code; never free words or code */
export const WHENS = ['always', 'found-something', 'no-notes', 'has-notes', 'brief-is-skill'] as const;
export type When = typeof WHENS[number];
export type Route = { from: string; to: string; when: When };
/** rounds: how many times the checks may send the draft back to be mended, 0 to 2 */
export type TeamPlan = { positions: Position[]; route: Route[]; rounds: number };
/** what each kind is given, what it gives, how many may stand, and on which side of the main agent it works */
export const KIND_OF: Record<PositionKind, { slot: SlotId | null; needs: string[]; gives: string; many: boolean; side: 'before' | 'main' | 'after' | 'mend' }> = {
  ask: { slot: 'ask', needs: ['brief'], gives: 'musts', many: false, side: 'before' },
  brain: { slot: 'brain', needs: ['brief', 'notes'], gives: 'found', many: true, side: 'before' },
  layout: { slot: 'layout', needs: ['brief'], gives: 'layout', many: false, side: 'before' },
  main: { slot: null, needs: ['brief'], gives: 'draft', many: false, side: 'main' },
  write: { slot: 'write', needs: ['draft'], gives: 'orders', many: false, side: 'after' },
  cases: { slot: 'cases', needs: ['draft'], gives: 'cases', many: false, side: 'after' },
  check: { slot: 'check', needs: ['draft'], gives: 'findings', many: true, side: 'after' },
  mend: { slot: null, needs: ['findings'], gives: 'draft', many: false, side: 'mend' },
};
export const MOST_ROUNDS = 2;
const KIND_NAME: Record<'main' | 'mend', string> = { main: 'ร่างทั้งชิ้น', mend: 'แก้ตามที่ตรวจ' };
/** the team of today, as a plan: every slot once, in the order code always called them; the seats of an older set (slots) stand in the positions of the same id. Asked through it, a draft is asked to the byte as before */
export function defaultTeam(slots: Record<string, { agent: string; version: number }> = {}): TeamPlan {
  const kinds: PositionKind[] = [...ORDER.before, 'main', ...ORDER.after, 'mend'];
  const positions = kinds.map((kind): Position => { const s = KIND_OF[kind].slot ? slotOf(KIND_OF[kind].slot!) : null, at = slots[kind]; return { id: kind, kind, name: s?.name ?? KIND_NAME[kind as 'main' | 'mend'], does: s?.gives ?? '', agent: at?.agent ?? null, version: at?.version ?? null }; });
  const route = kinds.slice(1).map((to, i): Route => ({ from: kinds[i], to, when: to === 'mend' ? 'found-something' : 'always' }));
  return { positions, route, rounds: 1 };
}
/** the positions in the order they work: along the route from the first one; positions the route does not order keep the order they are written in */
export function orderOf(plan: TeamPlan): Position[] {
  const on = plan.positions.filter((p) => !p.off), ids = new Set(on.map((p) => p.id)), edges = plan.route.filter((r) => ids.has(r.from) && ids.has(r.to) && !(KIND_OF[on.find((p) => p.id === r.to)!.kind].side === 'after' && KIND_OF[on.find((p) => p.id === r.from)!.kind].side === 'mend'));
  const into = new Map(on.map((p) => [p.id, edges.filter((e) => e.to === p.id).length])), out: Position[] = [], rest = [...on];
  while (rest.length) { const i = rest.findIndex((p) => !into.get(p.id)); const [p] = rest.splice(i < 0 ? 0 : i, 1); out.push(p); for (const e of edges.filter((x) => x.from === p.id)) into.set(e.to, (into.get(e.to) ?? 1) - 1); }
  return out;
}
/** what is wrong with a plan before it may go into use, each in words beside its place: { at: position id or null, words } */
export function teamProblems(plan: TeamPlan): { at: string | null; words: string }[] {
  const out: { at: string | null; words: string }[] = [], say = (at: string | null, words: string) => out.push({ at, words }), on = plan.positions.filter((p) => !p.off), byId = new Map(plan.positions.map((p) => [p.id, p]));
  if (new Set(plan.positions.map((p) => p.id)).size < plan.positions.length) say(null, 'มีสองตำแหน่งที่ใช้รหัสเดียวกัน');
  for (const p of plan.positions) { if (!KIND_OF[p.kind]) say(p.id, `ตำแหน่ง "${p.name || p.id}" เป็นชนิดที่แอปยังไม่รู้จัก ต้องเขียนโค้ดก่อน`); if (!/^[a-z][a-z0-9-]{0,39}$/.test(p.id)) say(p.id, `รหัสของตำแหน่ง "${p.name || p.id}" ต้องเป็น a-z 0-9 -`); }
  const main = plan.positions.filter((p) => p.kind === 'main');
  if (main.length !== 1 || main[0].off) say(main[1]?.id ?? null, 'ทีมต้องมี Architect ตำแหน่งเดียว และเอาออกหรือปิดไม่ได้');
  for (const [kind, k] of Object.entries(KIND_OF)) if (!k.many && on.filter((p) => p.kind === kind).length > 1) say(on.filter((p) => p.kind === kind)[1].id, `ตำแหน่งชนิด "${kind}" มีได้ตำแหน่งเดียว`);
  for (const r of plan.route) { if (!byId.has(r.from) || !byId.has(r.to)) say(null, `เส้นทาง ${r.from} → ${r.to} ชี้ไปตำแหน่งที่ไม่มี`); if (!(WHENS as readonly string[]).includes(r.when)) say(r.to, `เส้นทางไป "${r.to}" มีเงื่อนไข "${String(r.when).slice(0, 30)}" ที่แอปไม่รู้จัก ใช้ได้: ${WHENS.join(' ')}`); }
  if (!Number.isInteger(plan.rounds) || plan.rounds < 0 || plan.rounds > MOST_ROUNDS) say(null, `รอบที่ตรวจแล้วส่งกลับไปแก้ ต้องเป็น 0 ถึง ${MOST_ROUNDS}`);
  // a loop is only check → mend, which rounds count; any other turns the team round for ever
  const order = orderOf(plan), at = new Map(order.map((p, i) => [p.id, i]));
  for (const r of plan.route) { const a = at.get(r.from), b = at.get(r.to), from = byId.get(r.from), to = byId.get(r.to); if (a !== undefined && b !== undefined && b <= a && !(from?.kind === 'mend' && to?.kind === 'check')) say(r.to, `เส้นทาง ${r.from} → ${r.to} วนกลับ ทำได้เฉพาะจากการแก้กลับไปตรวจ`); }
  // sides: what is before the main agent comes before it, what reads the draft after it, the mend after a check
  const mainAt = order.findIndex((p) => p.kind === 'main'), firstCheck = order.findIndex((p) => p.kind === 'check');
  order.forEach((p, i) => { const k = KIND_OF[p.kind]; if (!k || mainAt < 0) return; if (k.side === 'before' && i > mainAt) say(p.id, `"${p.name || p.id}" ให้ ${k.gives} ที่ Architect ใช้ ย้ายไปไว้ก่อน Architect`); if ((k.side === 'after' || k.side === 'mend') && i < mainAt) say(p.id, `"${p.name || p.id}" ต้องการ ${k.needs.join(' และ ')} ซึ่งตำแหน่งก่อนหน้ายังไม่ได้ให้ ย้ายไปไว้หลัง Architect`); if (k.side === 'mend' && firstCheck > i) say(p.id, `"${p.name || p.id}" ต้องการ findings ย้ายไปไว้หลังตำแหน่งตรวจ`); });
  if (on.some((p) => p.kind === 'mend') && !on.some((p) => p.kind === 'check')) say(on.find((p) => p.kind === 'mend')!.id, 'การแก้ตามที่ตรวจต้องมีตำแหน่งตรวจก่อน');
  for (const p of on.slice(1)) if (!plan.route.some((r) => r.to === p.id && byId.has(r.from) && !byId.get(r.from)!.off) && order[0]?.id !== p.id) say(p.id, `ไม่มีเส้นทางไปถึง "${p.name || p.id}"`);
  const most = mostCalls(plan); if (most > CEILING_OF_TEAM) say(null, `ทีมนี้อาจถาม AI ได้ถึง ${most} ครั้งต่อร่าง เกิน ${CEILING_OF_TEAM} ครั้ง`);
  return out;
}
/** the ceiling of calls of one draft (team.ts CEILING) */
export const CEILING_OF_TEAM = 12;
/** the calls one draft plans with this plan: each filled position once, the main agent once, and each round one mend and, after the first, its checks again (team.ts PLANNED is this for the team of today with every slot filled). A wrong form asked again comes on top, and team.ts never lets the whole pass CEILING */
export function mostCalls(plan: TeamPlan): number {
  const on = plan.positions.filter((p) => !p.off), filled = (p: Position) => Boolean(p.agent), checks = on.filter((p) => p.kind === 'check' && filled(p)).length, mend = on.some((p) => p.kind === 'mend') && checks ? 1 : 0;
  return on.filter((p) => filled(p) && !['main', 'mend'].includes(p.kind)).length + 1 + plan.rounds * mend + Math.max(0, plan.rounds - 1) * checks;
}
/** does a route into a position hold now; whatGot: what the position it comes from gave (null: nothing) */
export function whenHolds(when: When, w: Pick<Work, 'notes' | 'brief'>, whatGot: unknown, isSkill: (brief: string) => boolean): boolean {
  if (when === 'always') return true;
  if (when === 'found-something') return Array.isArray(whatGot) ? whatGot.length > 0 : Boolean(whatGot);
  if (when === 'no-notes') return !w.notes.length;
  if (when === 'has-notes') return w.notes.length > 0;
  return isSkill(w.brief);
}
