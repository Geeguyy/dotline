// What the stand-in (../ai/standIn.ts) answers to the questions of M5: by code, the same every time, no AI. It shows that the way goes through; how good an answer would be it cannot show, and every page
// that draws one of these says that it came from the stand-in.
import { searchNotes } from '../brainSearch.ts';
import { sha16 } from '../util.ts';
import { readBrief } from './brief.ts';

type Block = (prompt: string, name: string) => string;
const NEEDED = /ส่งอีเมล|อีเมลหา|ส่งข้อความไลน์|ไลน์|\bLINE\b|โพสต์|โอนเงิน|จ่ายเงิน|เปิดเว็บ|ค้นเว็บ|อินเทอร์เน็ต|ทุกเช้า|ทุกวัน|ตามเวลา|สร้างรูป|ถ่ายรูป|ทำวิดีโอ|โทรหา/gi;
/** what the brief needs that the app does not do; what it forbids is no need: "ห้ามส่งอีเมล", "do not send" (the tester's brief of 28 Dec) */
const NOT = /(?:ห้าม|ไม่ต้อง|อย่า|ไม่|do not|don't|never|not|without)\s*(?:ให้|to|be)?\s*$/i;
const needed = (brief: string): string[] => [...brief.matchAll(NEEDED)].filter((m) => !NOT.test(brief.slice(Math.max(0, m.index - 14), m.index))).map((m) => m[0]);
/** the brief is read by plain rules (brief.ts), and one plain draft is laid from what they found: the form, the AI with the maker's own words as its orders, a check when something is forbidden, a reader.
 *  What they saw and could not place is listed (left), and the reader goes with the answer as the name of a department (placeReader) */
export function standInArchitect(prompt: string, block: Block): Record<string, unknown> {
  const brief = block(prompt, 'brief').trim(), asked = block(prompt, 'asked').trim(), none = { questions: [], cannot: [], left: [], name: '', summary: '', steps: [], fields: [], cases: [], notes: [], requirements: { goal: brief.slice(0, 600), constraints: [], inputs: [], outputs: [] }, wanted: [] };
  const byRule = ruleDraft(brief);
  if (byRule) return { ...none, ...byRule };
  const needs = [...new Set(needed(brief))];
  if (needs.length) return { ...none, result: 'cannot', cannot: needs.map((what) => ({ what, why: 'แอปนี้ไม่ส่งข้อความ ไม่เปิดเว็บ ไม่จ่ายเงิน และไม่สร้างภาพ', instead: 'ร่างข้อความให้คนอ่านแล้วส่งเอง' })) };
  if ([...brief].length < 40 && !asked) return { ...none, result: 'ask', questions: ['พนักงานจะใส่อะไรเข้ามา', 'ผลที่ได้ต้องมีอะไรบ้าง และมีอะไรที่ห้ามพูด', 'ใครต้องอ่านก่อนใช้'] };
  // only what they said, never the words of our own questions: "มีอะไรที่ห้ามพูด" forbids nothing
  const answers = [...asked.matchAll(/^(.+)\n→ ([\s\S]*?)(?=\n.+\n→ |$)/gm)].map((m) => ({ q: m[1], a: m[2].trim() })), all = [brief, ...answers.map((x) => x.a)].join('\n'), departments = /^Departments of the company: (.+)$/m.exec(prompt)?.[1].split(', ') ?? [];
  const got = readBrief(brief, answers, departments), says = (re: RegExp) => re.test(all), max = Number(/ไม่เกิน\s*([\d,]+)\s*ตัวอักษร/.exec(all)?.[1]?.replaceAll(',', '') ?? 0), read = got.reader.who !== 'nobody';
  const step = (name: string, kind: string, more: object) => ({ ...STEP, name, kind, ...more }), rule = (r: string, more: object = {}) => ({ rule: r, words: [], max: 0, text: '', ...more });
  const rules = [...(got.banned.length ? [rule('banned', { words: got.banned })] : []), ...(max ? [rule('length', { max })] : []), ...(says(/บอกว่ามาจากโน้ต/) ? [rule('names-a-note')] : []), ...(says(/เลข[^\s]*(?:ถูกต้อง|ต้องตรง|ห้ามผิด|ห้ามเพี้ยน)/) ? [rule('same-numbers')] : []), ...got.acts.map((text) => rule('ai-reads', { text }))];
  const lacks = /ไม่ได้บอก([^\s]+)(?:หรือ([^\s]+))?/.exec(all), known = /ไม่มี ให้ตอบว่า ([^\n]+?)(?= คน|\n|$)/.exec(all)?.[1] ?? '', what = got.gives && got.gives.length <= 40 ? got.gives : null;
  const steps = [...(lacks ? [step('ถามสิ่งที่ขาด', 'ask', { asks: [{ when: [], has: [lacks[1], lacks[2]].filter(Boolean), ask: `ขอทราบ${lacks[1]}${lacks[2] ? `หรือ${lacks[2]}` : ''}ด้วยค่ะ` }] })] : []), step(what ? `ร่าง${what}` : says(/สรุป/) ? 'สรุป' : 'ร่างคำตอบ', 'ai', { orders: brief, ...(known ? { fails: 'answer', answer: known } : {}) }), ...(rules.length ? [step('ตรวจก่อนถึงคนอ่าน', 'check', { rules, fails: read ? 'person' : 'stop' })] : []), ...(read ? [step(got.reader.who === 'department' ? `${got.reader.name}อ่านก่อนใช้` : 'คนอ่านก่อนใช้', 'gate', { orders: 'อ่านว่าตอบตรงเรื่องไหม แล้วกดผ่านหรือให้แก้' })] : [])];
  const usual = says(/รีวิว/) ? 'รีวิวของลูกค้า' : says(/ประชุม/) ? 'บันทึกการประชุม' : 'ข้อความที่ได้รับ', fields = (got.fields.length ? got.fields : [{ name: usual, kind: 'long' as const }]).map((f) => ({ ...f, must: true, help: '', options: [] }));
  const left = [...(got.fields.length ? [] : [`ช่องของฟอร์ม: โจทย์ไม่ได้บอกว่าพนักงานกรอกอะไร จึงมีช่อง "${usual}" ช่องเดียว`]), ...got.missed];
  return { ...none, result: 'draft', name: what ?? `งานจาก${fields[0].name}`, summary: `พนักงานกรอก ${fields.length} ช่อง แล้วทำ ${steps.length} ขั้น ${got.reader.who === 'department' ? `แผนก${got.reader.name}อ่านก่อนใช้` : read ? 'คนที่ส่งงานอ่านก่อนใช้' : 'ไม่มีคนอ่านก่อนใช้'}`, left, steps, fields, ...(got.reader.who === 'department' ? { reader: got.reader.name } : {}) };
}
const STEP = { orders: '', thai: '', rules: [], asks: [], sorts: [], fails: 'stop', answer: '', tool: '', from: '', with: [], settings: { trim: true, least: 1, most: 60, notEnd: [], how: '<=', table: '', key: '' }, put: 'answer' };
const SAMPLE = 'Riverside town opens a new library for children and families after years of waiting for one';
/** a headline-like text of exactly n characters */
const fit = (n: number): string => { const t = SAMPLE.repeat(Math.ceil(n / SAMPLE.length) + 1).slice(0, n); return t.endsWith(' ') ? `${t.slice(0, -1)}s` : t; };
/** a brief that is a rule of text ("1–60 characters PASS, empty or >60 FAIL"): one step of code, the tool text-rule, bound to the one field, and the cases at its edges. Plain rules of words, the same every time */
function ruleDraft(brief: string): Record<string, unknown> | null {
  const m = /(\d+)\s*[–—-]\s*(\d+)\s*(?:characters|chars|ตัวอักษร)/i.exec(brief);
  if (!m || !/\bPASS\b|\bFAIL\b|ผ่าน/i.test(brief)) return null;
  const least = Number(m[1]), most = Number(m[2]), field = /^\s*([\p{L}\p{N} ]{1,40}?)\s+(?:checker|check)\b/iu.exec(brief)?.[1]?.trim() ?? 'ข้อความ', empty = /\bempty\b|ว่าง/i.test(brief), trim = /\btrim|ตัดช่องว่าง/i.test(brief), notEnd = /full stop|\bperiod\b|ลงท้ายด้วยจุด/i.test(brief) ? ['.'] : [];
  const at = `field:${field}`, wants = (pass: boolean, n: number) => [`Result: ${pass ? 'PASS' : 'FAIL'}`, `Characters: ${n}`], one = (name: string, given: string, pass: boolean, n: number) => ({ name, given: [given], must: wants(pass, n), never: [], want: 'pass' });
  return {
    result: 'draft', name: brief.split(/[:：]/)[0].trim().slice(0, 60), summary: `พนักงานใส่${field} โค้ดนับตัวอักษร${trim ? 'หลังตัดช่องว่างหัวท้าย' : ''} ${least}–${most} ตัว PASS นอกนั้น FAIL และบอกจำนวนกับเหตุผล ไม่มี AI ในขั้นนี้`,
    steps: [{ ...STEP, name: 'ตรวจตามกฎ', kind: 'tool', tool: 'text-rule', from: at, with: [{ input: 'text', from: at }], settings: { ...STEP.settings, trim, least, most, notEnd }, put: 'answer' }],
    fields: [{ name: field, kind: 'text', must: !empty, help: empty ? 'เว้นว่างได้ ระบบจะตอบ FAIL' : '', options: [] }],
    cases: [...(empty ? [one('ว่าง (empty)', '', false, 0)] : []), one(`${most} ตัวอักษรพอดี`, fit(most), true, most), one(`${most + 1} ตัวอักษร`, fit(most + 1), false, most + 1), ...(trim ? [one(`${most} ตัวอักษร มีช่องว่างหัวท้าย`, `  ${fit(most)}  `, true, most)] : [])],
    requirements: { goal: brief.slice(0, 600), constraints: [`${least}–${most} ตัวอักษร = PASS`, ...(empty ? ['ว่าง = FAIL'] : []), `เกิน ${most} = FAIL`, ...(trim ? ['ตัดช่องว่างหัวท้ายก่อนนับ'] : [])], inputs: [field], outputs: ['Result', 'Characters', 'Reason'] },
  };
}
/** the reader the stand-in found, as every step that a person reads keeps it. A real Architect gives none: its form has no place for it yet */
export function placeReader<T extends { result: string }>(drafted: T, answer: Record<string, unknown>, departments: { id: string; name: string }[]): T & { reader?: string } {
  const found = departments.find((d) => d.name === answer.reader);
  if (!found || drafted.result !== 'draft') return drafted;
  const to = { who: 'department', id: found.id }, shape = drafted as unknown as { steps: { kind?: string; onFail?: { do: string } }[] };
  return { ...drafted, reader: `แผนก${found.name}`, steps: shape.steps.map((s) => ({ ...s, ...(s.kind === 'gate' ? { to } : {}), ...(s.onFail?.do === 'person' ? { onFail: { do: 'person', to } } : {}) })) };
}

/** what the stand-in proposes: the note nearest to a return gets the reason of the person as one more line. It shows the way of a proposal, never how good one would be */
export function standInProposals(prompt: string, block: Block): Record<string, unknown> {
  const returns = block(prompt, 'returns').split(/\n\n(?=\[)/).map((r) => ({ job: /^\[([^\]]+)\]/.exec(r)?.[1] ?? '', message: /^message: ([\s\S]*?)\ndraft: /m.exec(r)?.[1] ?? '', reason: /\nreason: ([\s\S]*)$/.exec(r)?.[1]?.trim() ?? '' })).filter((r) => r.job && r.reason);
  const notes = block(prompt, 'notes').split(/(?:^|\n\n)(?=\[\[)/).flatMap((n) => { const m = /^\[\[(.+?)\]\]\n([\s\S]*)$/.exec(n.trim()); return m ? [{ name: m[1], text: m[2].trim(), body: m[2], hash: sha16(m[2]), links: [] }] : []; });
  const by = new Map<string, { note: (typeof notes)[number]; jobs: string[]; lines: string[] }>();
  for (const r of returns) { const hit = searchNotes(notes, `${r.reason} ${r.message}`).hits[0] ?? searchNotes(notes, r.message).hits[0], note = notes.find((n) => n.name === hit?.name); if (!note) continue; const one = by.get(note.name) ?? { note, jobs: [], lines: [] }; one.jobs.push(r.job); if (!one.lines.includes(r.reason)) one.lines.push(r.reason); by.set(note.name, one); }
  return { proposals: [...by.values()].sort((a, b) => b.jobs.length - a.jobs.length).slice(0, 3).map((x) => ({ note: x.note.name, after: `${x.note.text}\n${x.lines.map((l) => `- ${l}`).join('\n')}`, why: `คนส่งแก้เรื่องนี้ ${x.jobs.length} งาน (ตัวแทนในเครื่องแค่ต่อท้ายคำของคนที่ส่งแก้)`, jobs: x.jobs })) };
}
/** the stand-in puts lines with the same words together, as the page did by code before; the name is the first line itself */
export function standInGroups(prompt: string, block: Block): Record<string, unknown> {
  const lines = block(prompt, 'lines').split('\n').map((l) => /^(\d+)\. (.*)$/.exec(l)).filter((m) => m !== null).map((m) => ({ n: Number(m[1]), text: m[2] })), cut = new Intl.Segmenter('th', { granularity: 'word' }), words = (t: string) => new Set([...cut.segment(t.toLowerCase())].filter((s) => s.isWordLike && s.segment.length > 2).map((s) => s.segment));
  const groups: { name: string; lines: number[]; words: Set<string> }[] = [];
  for (const l of lines) { const w = words(l.text), at = groups.find((g) => [...w].filter((x) => g.words.has(x)).length >= Math.max(1, Math.min(w.size, g.words.size) * 0.5)); if (at) at.lines.push(l.n); else groups.push({ name: l.text.slice(0, 80), lines: [l.n], words: w }); }
  return { groups: groups.sort((a, b) => b.lines.length - a.lines.length).slice(0, 8).map(({ name, lines: n }) => ({ name, lines: n })) };
}

/** a subagent in a slot of a team (appAgents/slots.ts), by code: each gives the form its slot wants, laid from the words of the brief, so that a team can be walked through. It proves no team */
export function standInSlot(purpose: string, prompt: string, block: Block): Record<string, unknown> {
  const plain = standInArchitect(prompt, block) as Record<string, any>, brief = block(prompt, 'brief').trim();
  switch (purpose) {
    case 'slot-ask': {
      if (plain.result === 'cannot') return { result: 'cannot', questions: [], cannot: plain.cannot, mustNot: '', musts: [] };
      if (plain.result === 'ask') return { result: 'ask', questions: plain.questions.slice(0, 2), cannot: [], mustNot: '', musts: [] };
      const first = brief.split('\n')[0].slice(0, 80), max = /ไม่เกิน\s*([\d,]+)\s*ตัวอักษร/.exec(brief), reads = /(?:หัวหน้า|คน)[^\s]*อ่านก่อนใช้/.exec(brief);
      return { result: 'enough', questions: [], cannot: [], mustNot: '', musts: [{ words: first, weight: 'must', how: { by: 'person' }, from: first }, ...(max ? [{ words: max[0], weight: 'must', how: { by: 'length', max: Number(max[1].replaceAll(',', '')) }, from: max[0] }] : []), ...(reads ? [{ words: reads[0], weight: 'must', how: { by: 'person' }, from: reads[0] }] : [])] };
    }
    case 'slot-brain': { const notes = block(prompt, 'notes').split(/(?:^|\n\n)(?=\[\[)/).flatMap((n) => { const m = /^\[\[(.+?)\]\]\n([\s\S]*)$/.exec(n.trim()); return m ? [{ note: m[1], lines: m[2].split('\n').map((l) => l.trim()).filter((l) => l && !/^[#-]/.test(l)).slice(0, 2) }] : []; }); return { found: notes.slice(0, 2).filter((n) => n.lines.length) }; }
    case 'slot-layout': { const steps = plain.result === 'draft' ? plain.steps : [], ids = [...prompt.matchAll(/^(m\d+) /gm)].map((m) => m[1]); return { steps: steps.map((s: Record<string, any>) => ({ name: s.name, kind: s.kind, does: s.orders || s.name, rules: s.rules, asks: s.asks, sorts: s.sorts, fails: s.fails, answer: s.answer })), fields: plain.fields, takes: ids.map((must, i) => ({ must, step: Math.min(i + 1, steps.length), why: '' })) }; }
    case 'slot-write': return { steps: [...block(prompt, 'steps').matchAll(/^(s\d+) (.+)$/gm)].map((m) => ({ id: m[1], orders: `Do the step "${m[2]}" as the brief says. Answer in Thai.`, thai: `ทำขั้น “${m[2]}” ตามโจทย์ (ตัวแทนในเครื่องเขียน)` })) };
    case 'slot-cases': { const n = [...block(prompt, 'draft').matchAll(/^\d+\. /gm)].length; return { cases: ['ปกติ', 'ข้อมูลขาด', 'เรื่องที่ห้ามตอบ'].map((name, i) => ({ name: `${name} (ตัวอย่าง)`, given: Array.from({ length: n }, () => ['ของมาถึงแล้ว ใช้ดีมาก', 'สอบถามหน่อย', 'ขอเงินคืนเดี๋ยวนี้'][i]), must: i === 1 ? [] : ['ค่ะ'], never: i === 2 ? ['คืนเงินแน่นอน'] : [], want: i === 1 ? 'ask' : 'pass' })) }; }
    default: return { findings: [] };
  }
}

/** when the limit moves: a case whose result turns says so (a change of what it expects, which a person ticks), and the new edge gets its two cases */
function turned(cases: Record<string, any>[], was: Record<string, any>, now: Record<string, any>): Record<string, unknown>[] {
  const count = (v: unknown, set: Record<string, any>) => [...(set.trim !== false ? String(v ?? '').trim() : String(v ?? ''))].length, pass = (n: number, set: Record<string, any>) => n >= (set.least ?? 1) && n <= (set.most ?? 60);
  const out: Record<string, unknown>[] = [], seen = new Set<number>(), op = (o: Record<string, unknown>) => ({ op: 'add-case', target: '', after: '', step: STEP, field: NO_FIELD, case: NO_CASE, requirements: NO_REQS, ...o });
  for (const c of cases) {
    const v = c.given?.[0] ?? '', n = count(v, now), before = pass(count(v, was), was), after = pass(n, now); seen.add(n);
    const must = (c.must ?? []) as string[];
    if (before !== after && must.some((m) => /^Result: (PASS|FAIL)$/.test(m))) out.push(op({ op: 'change-case', target: c.id, case: { name: c.name, given: c.given, must: must.map((m) => (/^Result: /.test(m) ? `Result: ${after ? 'PASS' : 'FAIL'}` : m)), never: c.never ?? [], want: c.want ?? 'pass' } }));
  }
  for (const [n, ok] of [[now.most, true], [now.most + 1, false]] as [number, boolean][]) if (!seen.has(n)) out.push(op({ case: { name: `${n} ตัวอักษร`, given: [fit(n)], must: [`Result: ${ok ? 'PASS' : 'FAIL'}`, `Characters: ${n}`], never: [], want: 'pass' } }));
  return out;
}
const NO_FIELD = { name: '', kind: 'text', must: false, help: '', options: [] }, NO_CASE = { name: '', given: [], must: [], never: [], want: 'pass' }, NO_REQS = { goal: '', constraints: [], inputs: [], outputs: [] };
/** a change asked by chat (change.ts), by plain rules: an ending that fails, the most or the fewest characters of a text-rule step. Anything else it cannot do, and it says so plainly */
export function standInChange(prompt: string, block: Block): Record<string, unknown> {
  const said = block(prompt, 'said').trim(), none = { result: 'cannot', say: '', questions: [], cannot: [], ops: [], wanted: [] };
  let view: { steps?: Record<string, any>[] } = {};
  try { view = JSON.parse(block(prompt, 'draft') || '{}'); } catch { /* nothing to read: it cannot */ }
  const rule = (view.steps ?? []).find((s) => s.tool === 'text-rule'), end = /full stop|\bperiod\b|ลงท้ายด้วยจุด|จุดท้าย|จุดปิดท้าย/i.test(said) ? '.' : /question mark|เครื่องหมายคำถาม/i.test(said) ? '?' : null;
  const most = /(\d+)\s*(?:→|->|to|เป็น)\s*(\d+)/i.exec(said)?.[2] ?? /(?:limit|ขีดจำกัด|ขีด)\D{0,8}?(\d+)/i.exec(said)?.[1] ?? /(?:at most|no more than|max(?:imum)?|ไม่เกิน|มากสุด)\s*(\d+)/i.exec(said)?.[1], least = /(?:at least|min(?:imum)?|อย่างน้อย|น้อยสุด)\s*(\d+)/i.exec(said)?.[1];
  if (rule && (end || most || least)) {
    const settings = { ...STEP.settings, ...rule.settings, ...(end ? { notEnd: [...new Set([...(rule.settings?.notEnd ?? []), end])] } : {}), ...(most ? { most: Number(most) } : {}), ...(least ? { least: Number(least) } : {}) };
    const step = { ...STEP, name: rule.name, kind: 'tool', tool: 'text-rule', from: rule.with?.[0]?.from ?? '', with: rule.with ?? [], settings, put: rule.put ?? 'answer' };
    const cases = most ? turned(view.cases ?? [], rule.settings ?? {}, settings) : [];
    return { ...none, result: 'change', say: `แก้ค่าตั้งของขั้น "${rule.name}"${end ? ` ให้ FAIL เมื่อลงท้ายด้วย "${end}"` : ''}${most ? ` ยาวสุด ${most}` : ''}${least ? ` สั้นสุด ${least}` : ''}${cases.length ? ` และเคสที่ผลเปลี่ยน ${cases.length} ข้อ` : ''} (ตัวแทนในเครื่องแก้ตามคำ ไม่มี AI อ่าน)`, ops: [{ op: 'change-step', target: rule.id, after: '', step, field: NO_FIELD, case: NO_CASE, requirements: NO_REQS }, ...cases] };
  }
  return { ...none, say: 'ตัวแทนในเครื่องแก้ได้แค่ไม่กี่อย่างที่เขียนไว้ตายตัว (ลงท้ายด้วยจุด จำนวนตัวอักษรสูงสุดหรือต่ำสุดของขั้นตรวจข้อความ) เรื่องนี้ทำไม่ได้', cannot: [{ what: said.slice(0, 120), why: 'ไม่มี AI อ่านคำขอนี้', instead: 'แก้เองในหน้า Workflow หรือถาม AI จริง' }] };
}
