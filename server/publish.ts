// From the draft people draw on the pages (files of draft/, brain/ and things/) to a version that runs: workflows/main/v<N>.json. It holds everything it needs by itself: its steps with
// the orders and skills as they were, its form, its notes. So a version of before opens, and runs, as it was. Beside it things/release/main/v<N>.json says which pieces went in, each with its print.
// Nothing is guessed here: what a draft lacks is said in words (lacks), and it is not kept until that is mended.
import { namesOf, ruleWords } from '../studio/live/map.js';
import { handRules, mustRunWhole, readCanvas, typedOn } from './studio/canvas.ts';
import { madeInputs, wrongWhere } from './made/step.ts';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { mustBeOpen } from './access.ts';
import { record } from './audit.ts';
import type { User } from './auth.ts';
import { agentIn, heldPin, pinFor, whyNotPin, type Holder } from './appAgents/door.ts';
import { aboutOf, printOf as printOfAgent } from './appAgents/shelf.ts';
import { agentsAsked } from './flowDiff.ts';
import { listNotes } from './brain.ts';
import type { Context } from './context.ts';
import { inTransaction } from './db.ts';
import { departmentName, departmentsOf } from './departments.ts';
import { claudeCatalog } from './ai/catalog.ts';
import { FORMAT, loadProject, MADE_WORKFLOW, type Flow, type Project, type TestCase } from './project.ts';
import { readFile, walk } from './projectParts.ts';
import { isHide } from './steps/hide.ts';
import { MOST, type AskRule, type Limits, type MadeStep, type OnFail, type SortRule, type To } from './steps/made.ts';
import { wrongRule, type Rule } from './steps/rules.ts';
import type { CaseFile } from './caseFiles.ts';
import { thaiOf, type ThaiBeside } from './architect/english.ts';
import { entriesOf } from './local/allow.ts';
import { builtIn, wrongSettings, type Settings } from './steps/builtIn.ts';
import { fieldOf, TEMPLATES, type DrawnStep } from './steps/drawn.ts';
import type { ToolStep } from './steps/tool.ts';
import { graphBlockers, kindOf, mendOf, mendTo, sourceWords, stateOf, wrongSource, type Blocked, type OutputLike } from './steps/bindings.ts';
import { systemsFor } from './connectors/connectors.ts';
import { MOST_LONG } from './forms.ts';
import { nowIso, Refusal } from './util.ts';
import { fingerprint, getVersion, listVersions, writeOnce, type Form, type FormField, type Version } from './versions.ts';

export const MOST_STEPS = 40, MOST_FIELDS = 30;
const MOST_TEXT = 8000, MODEL = 'claude-sonnet-5-6', EFFORT = 'low';
/** page: the part of the project where it is mended; step: the step it is about */
/** mend: what one press would write to mend it (POST /api/architect/mend) */
/** code, field, for: a lack is a blocker as steps/bindings.ts says one (graphBlockers), when it is one of those; for: who mends it */
export type Lack = { words: string; page: 'flow' | 'form' | 'notes' | 'cases' | 'agents'; step?: string; mend?: { step: string; input: string; from: string; words: string }; code?: string; field?: string; for?: 'agent' | 'person' };
type Piece = { ref: string; name: string; print: string };
/** state: a draft with a lack is blocked, never ready */
export type Draft = { version: Version; lacks: Lack[]; pieces: Piece[]; state: 'blocked' | 'ready' };

const text = (x: unknown): string => (typeof x === 'string' ? x.trim() : ''), list = (x: unknown): unknown[] => (Array.isArray(x) ? x : []);
export const printOf = (value: unknown): string => crypto.createHash('sha256').update(typeof value === 'string' ? value : JSON.stringify(value ?? null)).digest('hex').slice(0, 16);
const draftFile = (project: Project, name: string): Record<string, unknown> | null => { const read = readFile(project, `draft/${name}.json`); if (read?.reason) throw new Refusal(`อ่านร่างไม่ออก (draft/${name}.json) ${read.reason}`, 409); return (read?.value ?? null) as Record<string, unknown> | null; };

type DraftStep = { blocked?: Blocked; from?: string; sign?: string; id?: string; name?: string; who?: string; kind?: string; does?: string; agent?: string | null; skills?: string[]; notes?: string[]; check?: Rule[]; sorts?: SortRule[]; asks?: AskRule[]; by?: string; to?: To; onFail?: OnFail; limits?: Limits; hide?: string[]; onlyWhen?: string; model?: string; effort?: string; script?: string; list?: boolean; tool?: string; with?: Record<string, string>; set?: Settings; put?: string; template?: string; tone?: string; look?: string };
export { kindOf, KINDS_OF } from './steps/bindings.ts';

/** a version by its id; 'draft' is the draft as it is drawn now, which must lack nothing */
export function versionOf(context: Context, id: string): Version {
  if (id !== 'draft' || (context.project.hasWorkflow && !context.project.made)) return getVersion(context.project.workflowDir, id);
  const { version, lacks } = draftOf(context);
  if (lacks.length) throw new Refusal(`ร่างยังลองไม่ได้: ${lacks.map((l) => l.words).join(' · ')}`, 409, { lacks });
  return version;
}

/** the draft of a project as a version that is not kept yet (id 'draft'), and what is missing before it can be */
export function draftOf(context: Context): Draft {
  const { project } = context, lacks: Lack[] = [], pieces: Piece[] = [], bad = (words: string, page: Lack['page'] = 'flow', step?: string, mend?: Lack['mend'] | null, more: Pick<Lack, 'code' | 'field' | 'for'> = {}) => void lacks.push({ words, page, ...(step ? { step } : {}), ...(mend ? { mend } : {}), ...more });
  const brain = listNotes(project.brainDir), flow = draftFile(project, 'flow'), steps = list(flow?.steps) as DraftStep[], fields = list(draftFile(project, 'form')?.fields) as Record<string, any>[];
  const codeOf = new Map(brain.map((n) => [/^---\n[\s\S]*?^รหัส: *(\S+)[\s\S]*?\n---\n/m.exec(n.text)?.[1] ?? `f:${n.name}`, n.name])), names = brain.map((n) => n.name);
  if (steps.length > MOST_STEPS) throw new Refusal(`workflow มี ${steps.length} ขั้น เกิน ${MOST_STEPS} ขั้นที่รับได้ แยกเป็นสองงาน`, 413);
  if (fields.length > MOST_FIELDS) throw new Refusal(`ฟอร์มมี ${fields.length} ช่อง เกิน ${MOST_FIELDS} ช่องที่รับได้`, 413);
  if (!steps.length) bad('ยังไม่มีขั้นใน workflow');
  // what did not fit when the Architect wrote it stays in the draft, blocked: it is said here until a person or the agent mends it (steps/bindings.ts Blocked)
  steps.forEach((s, i) => { for (const w of s.blocked?.why ?? []) bad(`ขั้น "${text(s.name) || `ที่ ${i + 1}`}": ${w.words}`, 'flow', /^[a-z][a-z0-9-]{0,39}$/.test(text(s.id)) ? text(s.id) : `s${i + 1}`, null, { code: w.code, for: 'agent' }); });
  for (const f of fields) for (const w of (f.blocked as Blocked | undefined)?.why ?? []) bad(w.words, 'form', undefined, null, { code: w.code, field: text(f.id), for: 'agent' });
  const form = formOf(fields, bad, (list(draftFile(project, 'cases')?.cases) as { empty?: unknown; off?: unknown }[]).some((c) => c?.empty === true && !c.off)), used = new Set<string>(), canvas = readCanvas(context).canvas, marks = steps.flatMap((s) => list(s.sorts).map((r) => text((r as SortRule).mark))).filter(Boolean);

  const idOf = (s: DraftStep, i: number): string => (/^[a-z][a-z0-9-]{0,39}$/.test(text(s.id)) ? text(s.id) : `s${i + 1}`);
  const made = steps.map((s, i): MadeStep => {
    const id = idOf(s, i), name = text(s.name).slice(0, 80), said = name || `ที่ ${i + 1}`, kind = kindOf(s), no = (words: string, page?: Lack['page'], mend?: Lack['mend'] | null) => bad(words, page, id, mend);
    if (!name) no(`ขั้นที่ ${i + 1} ยังไม่มีชื่อ`);
    if ([...text(s.does)].length > MOST_TEXT) no(`คำสั่งของขั้น "${said}" ยาวเกิน ${MOST_TEXT.toLocaleString('en')} ตัวอักษร`);
    const step: MadeStep = { id, name, kind, ...(text(s.does) ? { orders: text(s.does) } : {}) };
    if (text(s.onlyWhen)) { if (!marks.includes(text(s.onlyWhen))) no(`ขั้น "${said}" ทำเมื่อติดป้าย "${text(s.onlyWhen)}" แต่ไม่มีขั้นไหนติดป้ายนี้`); step.onlyWhen = text(s.onlyWhen); }
    if (['ai', 'ask', 'sort'].includes(kind)) step.by = s.who === 'code' ? 'code' : kind === 'ai' ? undefined : 'ai';
    if (s.who === 'ai' || !s.who) aiParts(s, step, said, no);
    // an AI step the person's own AI does over MCP keeps that with it, as a made tool step does (madeParts); a word that is neither is said, never dropped
    if (kind === 'ai' && (s as { where?: unknown }).where !== undefined && (s as { where?: unknown }).where !== 'app') { const where = wrongWhere((s as { where?: unknown }).where, []); if (where) no(`ขั้น "${said}": ${where}`); else (step as MadeStep & { where?: string }).where = 'client';
      // contract 3: what the person's own AI gives back, typed; later steps read each as fact:<id> (steps/made.ts)
      const outs = (list((s as { outputs?: unknown }).outputs) as { id?: unknown; name?: unknown; kind?: unknown }[]).map((o) => ({ id: text(o?.id), name: text(o?.name) || text(o?.id), kind: text(o?.kind) || 'text' }));
      for (const o of outs) if (!/^[a-z][a-z0-9_]{0,39}$/.test(o.id)) no(`ขั้น "${said}": สิ่งที่ AI ของผู้ใช้ให้ "${o.name || '?'}" ต้องมีรหัส a-z 0-9 _`); // a file comes back as what it is (capability/handed.ts), and stays with the person
      if (outs.length) (step as MadeStep & { outputs?: unknown }).outputs = outs; }
    if (kind === 'check') {
      // what a person wrote on the canvas is a check of this step too, and a rule they ticked as critical is one
      const ticked = list(canvas.steps[id]?.marks).filter((m: { critical?: boolean }) => m.critical).map((m: { text?: string }) => m.text), named = namesOf(form);
      step.rules = [...list(s.check).map((r: Rule) => (ticked.includes(ruleWords(r, named)) ? { ...r, critical: true } : r)), ...handRules(canvas, id)] as Rule[];
      if (!step.rules.length) no(`ขั้น "${said}" ยังไม่ได้เลือกว่าตรวจอะไร`);
      // what it reads: a field, a fact, the answer. Not said: the answer, as every check of before
      const why = wrongSource(s.from ?? 'answer', steps.slice(0, i), form.fields);
      if (why) no(`ขั้น "${said}" ตรวจ${sourceWords(s.from, form.fields)} แต่${why} ${mendOf(s.from ?? 'answer', form.fields)}`, undefined, mendTo(id, 'from', form.fields)); else if (s.from !== undefined) step.from = text(s.from);
      for (const r of step.rules) { const why = wrongRule(r, names, form.fields.map((f) => f.id)); if (why) no(`ขั้น "${said}": ${why}`); if (r?.rule === 'only-listed' && names.includes(r.note)) used.add(r.note); if (r?.rule === 'ai-reads' && !step.notes) step.notes = notesFor(s); }
    }
    if (kind === 'sort') { step.sorts = (list(s.sorts) as SortRule[]).map((r) => ({ mark: text(r?.mark), words: list(r?.words).map(text).filter(Boolean), ...(text(r?.means) ? { means: text(r.means) } : {}) })); if (!step.sorts.length || step.sorts.some((r) => !r.mark || (!r.words.length && !(step.by === 'ai' && r.means)))) no(`ขั้น "${said}" ต้องบอกป้าย และคำที่ทำให้ติดป้าย`); }
    if (kind === 'ask' && step.by === 'code') { step.asks = (list(s.asks) as AskRule[]).map((r) => ({ when: list(r?.when).map(text).filter(Boolean), has: r?.has === 'number' || r?.has === 'model' ? r.has : list(r?.has).map(text).filter(Boolean), ask: text(r?.ask) })); if (!step.asks.length || step.asks.some((r) => !r.ask || !r.has.length)) no(`ขั้น "${said}" ต้องบอกว่าต้องมีอะไร และถามว่าอะไร`); }
    if (kind === 'tool') toolParts(s, step as ToolStep, said, no, steps.slice(0, i));
    if (kind === 'drawn') drawnParts(s, step as DrawnStep, said, no);
    if (kind === 'local-script') step.script = scriptOf(s, said, no);
    if (kind === 'gate' && s.list === true) step.list = true;
    if (kind === 'gate' && text(s.look)) (step as MadeStep & { look?: string }).look = text(s.look).slice(0, 80); // what a person says yes to picture by picture (local/set.ts)
    if (kind === 'gate' && text(s.sign)) step.sign = text(s.sign).slice(0, 40);
    if (kind === 'gate' || kind === 'person') { step.to = whom(s.to, said, no); if (kind === 'person' && !step.orders) no(`ขั้น "${said}" ยังไม่ได้บอกว่าให้คนทำอะไร`); }
    if (kind === 'ai' || kind === 'check' || kind === 'tool') step.onFail = failing(s.onFail, said, no, i);
    const limits = limitsOf(s.limits, said, no); if (limits) step.limits = { ...step.limits, ...limits };
    const thai = kind === 'ai' ? thaiOf(s, text(s.does)) : undefined; if (thai) Object.assign(step, { thai }); // the summary in Thai of English orders: nothing an AI reads
    return step;
  });
  function toolParts(s: DraftStep, step: ToolStep, said: string, no: (words: string, page?: Lack['page'], mend?: Lack['mend'] | null) => void, before: DraftStep[]) {
    if (text(s.tool).startsWith('made:')) return madeParts(s, step, said, no, before);
    const own = builtIn(text(s.tool)), system = own ? undefined : systemsFor(context, project).find((x) => `system:${x.code}` === text(s.tool));
    step.tool = text(s.tool); step.put = s.put === 'answer' ? 'answer' : 'facts'; delete step.orders;
    if (!own && !system) return no(text(s.tool) ? `ขั้น "${said}": ไม่มี tool หรือระบบนี้แล้ว` : `ขั้น "${said}" ยังไม่ได้เลือก tool`);
    if (own) { const wrong = wrongSettings(own.id, s.set ?? {}); if (wrong) no(`ขั้น "${said}": ${wrong}`); if (own.sets) step.set = s.set ?? {}; }
    if (system?.state === 'off') no(`ขั้น "${said}": ผู้ดูแลปิดระบบ "${system.name}" ไว้`);
    step.with = Object.fromEntries((own?.in ?? system!.takes).map((p) => { const from = text(s.with?.[p.id] ?? (own ? 'message' : '')), why = wrongSource(from, before, form.fields); if (why) no(`ขั้น "${said}" ยังไม่ได้บอกว่า "${p.name}" มาจากไหน${from ? ` (${why}) ${mendOf(from, form.fields)}` : ''}`, undefined, mendTo(step.id, p.id, form.fields)); return [p.id, why ? '' : from]; }));
    pieces.push({ ref: step.tool.includes(':') ? step.tool : `tool:${step.tool}`, name: own?.name ?? system!.name, print: printOf([step.tool, step.set ?? null]) });
  }
  /** a tool the company made (made/step.ts): only a registered version that is not switched off; a release that names another is refused here */
  function madeParts(s: DraftStep, step: ToolStep, said: string, no: (words: string, page?: Lack['page'], mend?: Lack['mend'] | null) => void, before: DraftStep[]) {
    step.tool = text(s.tool); step.put = s.put === 'answer' ? 'answer' : 'facts'; delete step.orders;
    const made = madeInputs(context, step.tool);
    if ('why' in made) return no(`ขั้น "${said}": ${made.why}`);
    const where = wrongWhere((s as { where?: unknown }).where, made.outputs);
    if (where) no(`ขั้น "${said}": ${where}`); else if ((s as { where?: unknown }).where === 'client') (step as ToolStep & { where?: string }).where = 'client';
    step.with = Object.fromEntries(made.inputs.filter((p) => p.must || text(s.with?.[p.id])).map((p) => { const from = text(s.with?.[p.id]), why = from ? wrongSource(from, before, form.fields) : 'ยังไม่ได้บอกว่ามาจากไหน'; if (why) no(`ขั้น "${said}" ยังไม่ได้บอกว่า "${p.name}" มาจากไหน${from ? ` (${why}) ${mendOf(from, form.fields)}` : ''}`, undefined, mendTo(step.id, p.id, form.fields)); return [p.id, why ? '' : from]; }));
    pieces.push({ ref: step.tool, name: made.name, print: made.print });
  }
  /** the page draws from this template; each part gets a field of its own, which no form shows */
  function drawnParts(s: DraftStep, step: DrawnStep, said: string, no: (words: string, page?: Lack['page']) => void) {
    const t = TEMPLATES[text(s.template)];
    step.template = text(s.template);
    if (!t) return no(`ขั้น "${said}" ยังไม่ได้เลือกแม่แบบ`);
    if (t.tones.length) step.tone = t.tones.includes(text(s.tone)) ? text(s.tone) : t.tones[0];
    step.with = Object.fromEntries(t.takes.flatMap((x) => {
      const id = text(s.with?.[x.id]).replace(/^field:/, '') || (form.fields.some((f) => f.id === x.id) ? x.id : ''), f = form.fields.find((y) => y.id === id);
      if (!f) { if (x.must || id) no(`ขั้น "${said}" ต้องใช้ "${x.name}" แต่ยังไม่ได้เลือกช่องของฟอร์ม`, 'form'); return []; }
      if (!x.kinds.includes(f.kind) || (f.kind === 'file' && f.accept !== 'image')) { no(`ช่อง "${f.name}" ใช้เป็น "${x.name}" ไม่ได้ คนละชนิดกัน`, 'form'); return []; }
      return [[x.id, `field:${f.id}`]];
    }));
    for (const p of t.parts) if (!form.fields.some((f) => f.id === fieldOf(p.id))) form.fields.push({ id: fieldOf(p.id), name: p.name, kind: 'file', accept: p.ends === 'png' ? 'image' : 'video', must: false, drawn: true }); else no(`มีสองขั้นที่วาด "${p.name}"`);
    pieces.push({ ref: `template:${step.template}`, name: t.name, print: printOf(t) });
  }
  /** a script of the project's own folder local/, and the fields it uses are in the form. Whether it may run here is asked when it runs (local/lane.ts), not when a version is kept */
  function scriptOf(s: DraftStep, said: string, no: (words: string, page?: Lack['page']) => void): string {
    const { entries, wrong } = entriesOf(project), one = entries.find((e) => e.id === text(s.script));
    if (wrong || !one) { no(wrong ?? (text(s.script) ? `ขั้น "${said}": ไม่พบสคริปต์ ${text(s.script)} ใน local/steps.json` : `ขั้น "${said}" ยังไม่ได้เลือกสคริปต์`)); return text(s.script); }
    if (!one.entry) { no(`ขั้น "${said}": สคริปต์ ${one.id} ใช้ไม่ได้ ${one.wrong}`); return one.id; }
    pieces.push({ ref: `script:${one.id}`, name: one.entry.name, print: printOf(one.entry) });
    for (const [id, want] of Object.entries(one.entry.in)) {
      const f = form.fields.find((x) => x.id === id), isFile = ['image', 'video', 'sound', 'table'].includes(want.kind);
      if (!f) { if (want.or === undefined) no(`ขั้น "${said}" ต้องใช้ช่อง ${id} แต่ฟอร์มไม่มีช่องนี้`, 'form'); } else if (isFile ? f.accept !== want.kind : f.kind === 'file') no(`ขั้น "${said}" ใช้ช่อง "${f.name}" คนละชนิดกับที่ฟอร์มรับ`, 'form'); else if (!f.must && want.or === undefined) no(`ขั้น "${said}" ขาดช่อง "${f.name}" ไม่ได้ แต่ฟอร์มให้เว้นได้`, 'form');
    }
    return one.id;
  }
  function notesFor(s: DraftStep): string[] {
    const asked = list(s.notes).map(String), mine = asked.includes('*') ? names : asked.map((id) => codeOf.get(id) ?? (names.includes(id) ? id : '')).filter(Boolean);
    for (const n of mine) used.add(n);
    return [...new Set(mine)];
  }
  function aiParts(s: DraftStep, step: MadeStep, said: string, no: (words: string, page?: Lack['page']) => void) {
    const agent = s.agent ? pieceOf(project, s.agent) : null, spec = (agent?.value.spec ?? {}) as Record<string, any>;
    if (s.agent && !agent) no(`agent ของขั้น "${said}" ไม่อยู่แล้ว`);
    if (agent) { pieces.push(agent.piece); step.orders = [text(spec.instructions), text(s.does)].filter(Boolean).join('\n\n'); const most = Number(spec.harness?.max_calls); if (Number.isInteger(most) && most > 1 && s.limits?.tries === undefined) step.limits = { ...step.limits, tries: Math.min(most, MOST.tries) }; }
    if (!step.orders) no(`ขั้น "${said}" ยังไม่ได้บอกว่าให้ AI ทำอะไร`);
    const typed = typedOn(canvas, step.id); if (typed) step.orders = [step.orders, typed].filter(Boolean).join('\n\n');
    const model = text(s.model) || text(spec.model?.id), effort = text(s.effort) || text(spec.model?.effort), known = claudeCatalog().models.find((m) => m.id === model);
    if (model && !known) no(`ขั้น "${said}" เลือกโมเดลที่แอปนี้ไม่มี (${model})`); else if (known) { step.model = known.id; step.effort = known.efforts.includes(effort) ? effort : EFFORT; }
    const skills = [...new Set([...list(spec.skills).map(String), ...list(s.skills).map(String)])].flatMap((ref) => { const one = pieceOf(project, ref); if (!one) { no(`skill ${ref} ของขั้น "${said}" ไม่อยู่ในโปรเจกต์นี้`); return []; } pieces.push(one.piece); const words = skillText(one.value), thai = thaiOf(one.value.spec ?? {}, words); return [{ name: one.piece.name, text: words, ...(thai ? { thai } : {}) }]; });
    if (skills.length) step.skills = skills;
    const notes = notesFor(s);
    if (list(s.notes).length && !notes.length) no(`ขั้น "${said}" ให้อ่านโน้ต แต่โปรเจกต์นี้ยังไม่มีโน้ต`, 'notes');
    if (notes.length) step.notes = notes;
    const hide = list(s.hide).map(String), strange = hide.filter((x) => !isHide(x) && !form.fields.some((f) => f.id === x));
    if (strange.length) no(`ขั้น "${said}" ให้ปิด ${strange.join(', ')} แต่ไม่มีช่องนี้ในฟอร์ม`);
    if (hide.length) step.hide = hide;
  }
  function whom(to: unknown, said: string, no: (words: string) => void): To {
    const t = (to ?? {}) as Record<string, unknown>;
    if (t.who === 'department') { if (!departmentsOf(context, project.company).some((d) => d.id === t.id)) no(`แผนกของขั้น "${said}" ไม่มีในบริษัทนี้`); return { who: 'department', id: String(t.id) }; }
    if (t.who === 'person') {
      const one = context.db.prepare('SELECT users.id, users.display_name AS name, project_members.role AS inside FROM users LEFT JOIN project_members ON project_members.user_id = users.id AND project_members.project_id = ? WHERE users.username = ? AND users.company_id = ? AND users.active = 1').get(project.id, String(t.user ?? ''), project.company) as { name: string; inside: string | null } | undefined;
      if (!one) no(`คนที่ขั้น "${said}" ส่งให้ ไม่อยู่ในบริษัทนี้แล้ว`); else if (!one.inside) no(`${one.name} ยังไม่อยู่ในโปรเจกต์นี้ จึงเปิดงานที่ขั้น "${said}" ส่งให้ไม่ได้ ขอผู้ดูแลเพิ่มก่อน`);
      return { who: 'person', user: String(t.user ?? '') };
    }
    return { who: 'sender' };
  }
  function failing(way: unknown, said: string, no: (words: string) => void, at: number): OnFail {
    const w = (way ?? {}) as Record<string, unknown>;
    if (w.do === 'step') {
      // forward only, so that a round ends; and never past somebody who has to read
      const to = steps.findIndex((x, i) => i > at && idOf(x, i) === w.step), person = to < 0 ? undefined : steps.slice(at + 1, to).find((x) => ['gate', 'person'].includes(kindOf(x)));
      if (to < 0) no(`ขั้น "${said}" ให้ไปต่อที่ขั้นอื่นเมื่อทำไม่ได้ แต่ยังไม่ได้เลือกขั้นที่อยู่หลังจากนี้`);
      if (person) no(`ขั้น "${said}" ข้ามไปขั้นที่เลือกไม่ได้ เพราะจะข้าม "${text(person.name)}" ที่คนต้องอ่าน`);
      return { do: 'step', step: String(w.step ?? '') };
    }
    if (w.do === 'answer') { if (!text(w.text)) no(`ขั้น "${said}" ยังไม่ได้เขียนคำตอบที่ใช้เมื่อทำไม่ได้`); return { do: 'answer', text: text(w.text) }; }
    return w.do === 'person' ? { do: 'person', to: whom(w.to, said, no) } : { do: 'stop' };
  }

  const notes = Object.fromEntries(brain.filter((n) => used.has(n.name)).map((n) => [n.name, { hash: n.hash, text: n.body }]));
  for (const n of Object.keys(notes)) pieces.push({ ref: `brain:${n}`, name: n, print: notes[n].hash });
  // the word a maker gave the last gate ("ฟังแล้ว") goes with the files, beside the name of whoever passed the job
  // what the workflow gives out is a schema of its own (flow.json outputs), checked by the one validator; none declared: what its steps give, as before
  const outputs = (list(flow?.outputs) as OutputLike[]).map((o) => ({ id: text(o?.id), name: text(o?.name) || text(o?.id), ...(text(o?.kind) ? { kind: text(o.kind) } : {}), from: text(o?.from), ...((o as { must?: unknown; required?: unknown })?.must === false || (o as { required?: unknown })?.required === false ? { must: false } : {}) })).filter((o) => o.id);
  for (const b of graphBlockers({ steps: steps as never, fields: form.fields, outputs }, []).filter((x) => ['output-unsourced', 'outputs-undeclared'].includes(x.code))) bad(b.words, 'flow', undefined, null, { code: b.code, ...(b.field ? { field: b.field } : {}), for: 'person' });
  const signs = text(steps.filter((s) => s.sign && ['gate', undefined].includes(s.kind) && s.who === 'person').at(-1)?.sign).slice(0, 40), mark = (signs ? `${signs}โดย {by}` : text(flow?.mark)).slice(0, 100), all: Flow = { name: project.name, about: project.about, steps: made, ...(mark ? { mark } : {}), ...(outputs.length ? { outputs } : {}) } as Flow;
  const version: Version = { id: 'draft', createdAt: '', createdBy: '', basedOn: null, why: '', formatVersion: 2, schemaVersion: form.schema, config: { prompt: '', banned: [], maxLength: 2000, aiCheck: false, aiRule: '', model: MODEL, effort: EFFORT }, notes, flow: all, form };
  const agents = agentsOf(context, version, bad, pieces);
  if (agents) version.config.agents = agents;
  return { version: { ...version, print: printOf([all, { fields: form.fields }, notes, ...(agents ? [agents] : [])]) }, lacks, pieces, state: stateOf(lacks) };
}
/**
 * The app's own agents this draft asks in its steps, each in the version it is kept with (draft/agents.json, written by appAgents/step.ts tryVersionOf). Nothing said there: the version the last release has, so
 * that an update of ours changes nothing by itself; in a project without one, the version the company has now. Only what is not version 1 is written down.
 */
export function pinsOf(context: Context, version: Version): Record<string, number | Holder> {
  const { project } = context, asked = (draftFile(project, 'agents')?.agents ?? {}) as Record<string, unknown>, last = project.hasWorkflow && project.made ? listVersions(project.workflowDir).at(-1) : undefined;
  // a role is pinned as the set in use fills it (door.ts pinFor): a number for the agent of the same id, as before, or { agent, version } for one of another id
  const was = (id: string): number | Holder => { const h = heldPin(last!.config, id); return h.agent === id ? h.version : h; };
  return Object.fromEntries(agentsAsked(version).map((id) => [id, Number.isInteger(asked[id]) && (asked[id] as number) > 0 ? asked[id] as number : last ? was(id) : pinFor(context.db, id)]));
}
function agentsOf(context: Context, version: Version, bad: (words: string) => void, pieces: Piece[]): Record<string, number | Holder> | null {
  const pins = pinsOf(context, version), last = context.project.hasWorkflow && context.project.made ? listVersions(context.project.workflowDir) : [], held = (id: string, pin: number | Holder): Holder => (typeof pin === 'number' ? { agent: id, version: pin } : pin);
  for (const [id, pin] of Object.entries(pins)) {
    const h = held(id, pin), why = whyNotPin(context.db, id, h.version, context.project.company, last.some((v) => { const o = heldPin(v.config, id); return o.agent === h.agent && o.version === h.version; }));
    if (why) bad(why); else if (h.version > 1 || h.agent !== id) pieces.push({ ref: `app-agent:${h.agent}@${h.version}`, name: aboutOf(id)!.name, print: printOfAgent(agentIn(context.db, id, h)) });
  }
  const other = Object.entries(pins).filter(([id, pin]) => { const h = held(id, pin); return h.version > 1 || h.agent !== id; });
  return other.length ? Object.fromEntries(other) : null;
}

/** what a field takes: one of four sorts of file, also as the names of types the page of the form keeps */
function acceptOf(x: unknown): FormField['accept'] | null {
  const all = [...new Set((Array.isArray(x) ? x : [x]).map((t) => (['image', 'video', 'sound', 'table'].includes(String(t)) ? String(t) : /^image\//.test(String(t)) ? 'image' : /^video\//.test(String(t)) ? 'video' : /^audio\//.test(String(t)) ? 'sound' : t === 'text/csv' ? 'table' : '')))];
  return all.length === 1 && all[0] ? all[0] as FormField['accept'] : null;
}
/** emptyOk: a case leaves everything empty on purpose, so the form may have no field that must be filled (an employee may send nothing, and gets an answer) */
function formOf(fields: Record<string, any>[], bad: (words: string, page: Lack['page']) => void, emptyOk = false): Form {
  const out = fields.flatMap((f): FormField[] => {
    const id = text(f?.id), name = text(f?.name), say = (words: string) => { bad(words, 'form'); return []; };
    if (f?.blocked) return [];
    if (!/^[a-zA-Z][\w-]{0,39}$/.test(id) || !name) return say('มีช่องในฟอร์มที่ยังไม่มีชื่อ');
    const accept = f.kind === 'file' ? acceptOf(f.accept) : null;
    if (f.kind === 'file' && !accept) return say(`ช่อง "${name}" ยังไม่ได้บอกว่ารับไฟล์ชนิดไหน เลือกหนึ่งอย่าง: ภาพ วิดีโอ เสียง หรือตาราง`);
    if (!['text', 'long', 'number', 'choice', 'file'].includes(f.kind)) return say(`ช่อง "${name}" เป็นชนิดที่ฟอร์มของแอปยังไม่รับ`);
    const options = list(f.options).filter((o): o is [string, string] => Array.isArray(o) && typeof o[0] === 'string');
    if (f.kind === 'choice' && !options.length) return say(`ช่อง "${name}" ยังไม่มีตัวเลือก`);
    if (f.kind === 'choice' && options.some(([, w]) => !text(w))) return say(`ช่อง "${name}" มีตัวเลือกที่ยังไม่ได้เขียนคำ`);
    if (f.kind === 'choice' && (new Set(options.map(([v]) => v)).size < options.length || new Set(options.map(([, w]) => text(w))).size < options.length)) return say(`ช่อง "${name}" มีตัวเลือกซ้ำกัน`);
    const number = (x: unknown) => (Number.isFinite(x) ? { x: x as number } : null);
    return [{ id, name, kind: f.kind, must: f.must === true, ...(accept ? { accept } : {}), ...(text(f.help) ? { help: text(f.help).slice(0, 200) } : {}), ...(number(f.max) ? { max: f.max } : {}), ...(number(f.min) ? { min: f.min } : {}), ...(f.kind === 'choice' ? { options: options.map(([v, w]) => [v, String(w ?? v)] as [string, string]) } : {}), ...(typeof f.default === 'string' ? { default: f.default } : {}) }];
  });
  // the form is no gate: a workflow without one takes what is sent (message), and is written, checked, tested and approved as any other. A form is one way to deliver it (แอปและฟอร์ม)
  if (fields.length && !out.some((f) => f.must) && !emptyOk) bad('ฟอร์มต้องมีอย่างน้อยหนึ่งช่องที่ขาดไม่ได้', 'form');
  // with no form the input of the workflow is what is sent, as one text (message): a case, a try, an app or MCP gives it by that one id
  if (!fields.length) out.push({ id: 'message', name: 'ข้อความที่ส่งมา', kind: 'long', must: !emptyOk, max: MOST_LONG, help: 'workflow นี้ไม่มีฟอร์ม ทุกอย่างที่ส่งมาคือสิ่งที่รับเข้า' });
  if (new Set(out.map((f) => f.id)).size < out.length) bad('มีสองช่องในฟอร์มที่ใช้รหัสเดียวกัน', 'form');
  return { schema: 1, fields: out };
}
function limitsOf(asked: unknown, said: string, no: (words: string) => void): Limits | null {
  const l = (asked ?? {}) as Record<string, unknown>, out: Limits = {};
  for (const k of ['seconds', 'tries', 'chars'] as const) { if (l[k] === undefined || l[k] === null || l[k] === '') continue; const n = Number(l[k]); if (!Number.isInteger(n) || n < 1 || n > MOST[k]) no(`เพดานของขั้น "${said}" ต้องเป็นเลข 1 ถึง ${MOST[k].toLocaleString('en')}`); else out[k] = n; }
  return Object.keys(out).length ? out : null;
}

/** 'agent:hr@2', 'skill:tone@1' or 'tone@1' (a skill) → the piece in this project's folder */
function pieceOf(project: Project, ref: string): { piece: Piece; value: Record<string, unknown> } | null {
  const m = /^(?:([a-z]+):)?([a-z0-9][a-z0-9-]*)@([1-9]\d*)$/.exec(ref);
  for (const kind of m ? (m[1] ? [m[1]] : ['skill', 'tool', 'harness']) : []) {
    const value = readFile(project, `things/${kind}/${m![2]}/v${m![3]}.json`)?.value as Record<string, unknown> | null | undefined;
    if (value) return { value, piece: { ref: `${kind}:${m![2]}@${m![3]}`, name: String(value.name), print: printOf(value) } };
  }
  return null;
}
const skillText = (value: Record<string, unknown>): string => { const spec = (value.spec ?? {}) as Record<string, any>; return list(spec.steps).map((s: any, i) => `${i + 1}. ${text(s?.do)}${text(s?.pass) ? ` (${text(s.pass)})` : ''}`).join('\n') || text(spec.text) || text(value.what); };

// ---------- keeping it ----------

const nameWho = (context: Context, to: To | undefined): string => (!to || to.who === 'sender' ? 'คนส่งงาน' : to.who === 'department' ? `แผนก${departmentName(context, context.project.company, to.id)}` : (context.db.prepare('SELECT display_name AS name FROM users WHERE username = ?').get(to.user) as { name: string } | undefined)?.name ?? to.user);
export { nameWho };

/**
 * The draft becomes the next version. The one it is like already is not kept twice, so two presses at once give one version. The first one makes the project one that runs:
 * project.json gets its workflow, and from then on the pages of a running project are about it.
 */
const clock = (at: string): string => new Date(at).toLocaleString('th-TH', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Bangkok' });
/** the last change of the draft (its steps, form, notes and pieces) by somebody else: { by, at, what }, or null when the last one was this person's own. since: only what came after */
export function changedBy({ db, project }: Context, user: User, since = ''): { by: string; at: string; what: string } | null {
  const last = db.prepare(`SELECT audit_log.actor_id AS id, users.display_name AS by, audit_log.at, audit_log.detail FROM audit_log LEFT JOIN users ON users.id = audit_log.actor_id
    WHERE audit_log.company_id = ? AND action IN ('file.write', 'file.remove', 'file.restore') AND (target LIKE ? OR target LIKE ? OR target LIKE ? OR target LIKE ?) AND audit_log.at > ? ORDER BY audit_log.id DESC LIMIT 1`)
    .get(project.company, `${project.id}/draft/flow%`, `${project.id}/draft/form%`, `${project.id}/brain/%`, `${project.id}/things/%`, since) as { id: number | null; by: string | null; at: string; detail: string } | undefined;
  return last && last.id !== null && last.id !== user.id ? { by: last.by ?? 'คนอื่น', at: last.at, what: String((JSON.parse(last.detail) as { what?: string }).what ?? 'ร่าง') } : null;
}
/** seen: the print of the draft on the page where the button was pressed. Another one now means that somebody wrote in it meanwhile, and nobody keeps what they have not seen */
export function publish(context: Context, user: User, body: { why?: unknown; seen?: unknown }) {
  mustBeOpen(context); mustRunWhole(context);
  const { project } = context;
  if (!project.home) throw new Refusal('โปรเจกต์นี้อยู่นอกโฟลเดอร์โปรเจกต์ของแอป ย้ายโฟลเดอร์เข้ามาก่อนจึงจะเก็บเป็นรุ่นได้', 409);
  if (project.hasWorkflow && !project.made) throw new Refusal('โปรเจกต์นี้มี workflow ที่ทำมาอีกแบบ รุ่นใหม่ทำที่หน้า Playground', 409);
  const { version, lacks, pieces } = draftOf(context), draftSteps = list(draftFile(project, 'flow')?.steps) as DraftStep[], dir = path.join(project.dir, 'workflows', MADE_WORKFLOW);
  if (lacks.length) throw new Refusal(`ยังเก็บเป็นรุ่นไม่ได้: ${lacks.map((l) => l.words).join(' · ')}`, 409, { lacks });
  if (typeof body.seen === 'string' && body.seen !== version.print) {
    const other = changedBy(context, user);
    throw new Refusal(other ? `ยังไม่ได้เก็บ ${other.by} แก้ร่างนี้เมื่อ ${clock(other.at)} (${other.what}) อ่านร่างตอนนี้ก่อน แล้วลองทั้งชุดอีกครั้ง` : 'ยังไม่ได้เก็บ ร่างเปลี่ยนไปหลังจากที่เปิดหน้านี้ อ่านร่างตอนนี้ก่อน แล้วลองทั้งชุดอีกครั้ง', 409, { changed: other ?? {} });
  }
  const before = fs.existsSync(dir) ? listVersions(dir) : [], last = before.at(-1), same = last?.print === version.print ? last : null;
  if (same) return { version: same.id, again: true };
  const why = text(body.why).slice(0, 300) || (last ? '' : 'รุ่นแรก');
  if (!why) throw new Refusal(`บอกก่อนว่าเปลี่ยนอะไรจากรุ่น ${last!.id.slice(1)}`);
  const n = Math.max(0, ...(fs.existsSync(dir) ? fs.readdirSync(dir) : []).map((f) => Number(/^v(\d+)\.json$/.exec(f)?.[1] ?? 0))) + 1, id = `v${n}`, at = nowIso();
  const schema = !last ? 1 : (last.form?.schema ?? 1) + (narrower(last.form, version.form as Form) ? 1 : 0), kept: Version = { ...version, id, createdAt: at, createdBy: user.displayName, basedOn: last?.id ?? null, why, schemaVersion: schema, form: { ...version.form as Form, schema } };
  fs.mkdirSync(dir, { recursive: true });
  writeOnce(path.join(dir, `${id}.json`), kept);
  const release = path.join(project.dir, 'things', 'release', MADE_WORKFLOW);
  fs.mkdirSync(release, { recursive: true });
  writeOnce(path.join(release, `${id}.json`), { formatVersion: FORMAT, kind: 'release', id: MADE_WORKFLOW, version: n, name: project.name, what: why, at, by: user.displayName, state: 'draft', needs: [], touches: [], notes: Object.keys(kept.notes), spec: { print: kept.print, pieces, steps: kept.flow!.steps.map((s, i) => { const agent = draftSteps[i]?.agent; return { id: s.id, name: s.name, kind: s.kind, print: printOf(s), ...(agent ? { agent } : {}) }; }), form: { schema, print: printOf(kept.form) }, before: last ? `release:${MADE_WORKFLOW}@${last.id.slice(1)}` : null } });
  writeWhole(path.join(dir, 'flow.json'), { formatVersion: 2, ...kept.flow }); // the newest one, for a page that asks for the workflow without a version
  if (!project.hasWorkflow) { const file = path.join(project.dir, 'project.json'); writeWhole(file, { ...JSON.parse(fs.readFileSync(file, 'utf8')) as object, workflow: MADE_WORKFLOW }); }
  inTransaction(context.db, () => {
    // a test of exactly this draft is a test of this version: it is about the same content (versions.ts fingerprint)
    const made = loadProject(path.dirname(project.dir), project.id, true), print = fingerprint(kept, readMadeCases(made), kept.flow);
    context.db.prepare("UPDATE eval_runs SET workflow = ?, version = ? WHERE project = ? AND version = 'draft' AND fingerprint = ?").run(MADE_WORKFLOW, id, project.id, print);
    record(context.db, user, 'version.draft', `${project.id}/${id}`, { project: project.name, from: kept.basedOn, why });
  });
  return { version: id, again: false };
}
/** can somebody who knows only the form before still be served? Not when a field is new and must be filled, or another kind now; nor when the choices of a field are others or are called something else: code cannot tell a better word from another meaning */
const narrower = (old: Form | undefined, now: Form): boolean => Boolean(old) && (now.fields.some((f) => { const was = old!.fields.find((x) => x.id === f.id); return f.must && !was?.must; }) || old!.fields.some((f) => { const n = now.fields.find((x) => x.id === f.id); return !n || n.kind !== f.kind || JSON.stringify(n.options ?? []) !== JSON.stringify(f.options ?? []); }));

function writeWhole(file: string, value: unknown): void {
  const half = `${file}.tmp-${process.pid}-${crypto.randomBytes(4).toString('hex')}`;
  fs.writeFileSync(half, `${JSON.stringify(value, null, 2)}\n`, { flag: 'wx' });
  fs.renameSync(half, file);
}

// ---------- a version of before as the draft again ----------

/** its steps and its form become the draft; what the draft was goes to Deleted, from where one press brings it back (projectStore.ts removeFile does that for the page). Notes stay as they are today: they are the project's, not the version's */
export function draftFrom(context: Context, _user: User, id: unknown): { files: Record<string, unknown>; version: string; notesChanged: string[] } {
  const version = getVersion(context.project.workflowDir, String(id ?? ''));
  if (!version.flow || !context.project.made) throw new Refusal('รุ่นนี้ไม่ได้ทำจากหน้าวาด จึงเอามาเป็นร่างที่นี่ไม่ได้', 409);
  const now = new Map(listNotes(context.project.brainDir).map((n) => [n.name, n]));
  // what the canvas of today says of a step stands there still: it is not written into the step a second time
  const canvas = readCanvas(context).canvas, ordersOf = (s: MadeStep): string | undefined => { const typed = typedOn(canvas, s.id); return typed && s.orders?.endsWith(typed) ? s.orders.slice(0, -typed.length).trim() : s.orders; }, rulesOf = (s: MadeStep) => { const hand = handRules(canvas, s.id).map((r) => r.text); return s.rules!.filter((r) => !(r.rule === 'ai-reads' && hand.includes(r.text))).map(({ critical: _, ...r }: Rule & { critical?: boolean }) => r); };
  const who: Record<string, string> = { ai: 'ai', check: 'code', gate: 'person', person: 'person', tool: 'code', drawn: 'page', 'local-script': 'machine' };
  const steps = (version.flow.steps as MadeStep[]).map((s) => ({ id: s.id, name: s.name, who: who[s.kind] ?? (s.by === 'code' ? 'code' : 'ai'), kind: s.kind, does: [ordersOf(s), ...(s.skills ?? []).map((k) => k.text)].filter(Boolean).join('\n\n'), agent: null, skills: [], tools: [], notes: (s.notes ?? []).filter((n) => now.has(n)).map((n) => /^---\n[\s\S]*?^รหัส: *(\S+)[\s\S]*?\n---\n/m.exec(now.get(n)!.text)?.[1] ?? `f:${n}`),
    ...(s.rules ? { check: rulesOf(s) } : {}), ...(s.sorts ? { sorts: s.sorts } : {}), ...(s.asks ? { asks: s.asks } : {}), ...(s.to ? { to: s.to } : {}), ...(s.sign ? { sign: s.sign } : {}), ...(s.onFail ? { onFail: s.onFail } : {}), ...(s.limits ? { limits: s.limits } : {}), ...(s.hide ? { hide: s.hide } : {}), ...(s.onlyWhen ? { onlyWhen: s.onlyWhen } : {}), ...(s.model ? { model: s.model, effort: s.effort } : {}), ...thaiBack({ ...s, orders: ordersOf(s) }), ...Object.fromEntries(['script', 'list', 'tool', 'with', 'set', 'put', 'template', 'tone', 'look'].flatMap((k) => ((s as unknown as Record<string, unknown>)[k] === undefined ? [] : [[k, (s as unknown as Record<string, unknown>)[k]]]))) }));
  return { version: version.id, notesChanged: Object.entries(version.notes).filter(([name, n]) => now.get(name)?.hash !== n.hash).map(([name]) => name), files: { 'draft/flow.json': { steps, from: version.id }, 'draft/form.json': { fields: (version.form?.fields ?? []).filter((f) => !f.drawn) }, ...(agentsAsked(version).length ? { 'draft/agents.json': { agents: Object.fromEntries(agentsAsked(version).map((a) => { const h = heldPin(version.config, a); return [a, h.agent === a ? h.version : h]; })) } } : {}) } };
}

/** the Thai of a version as the draft keeps it: it stands beside the same orders again, when no skill was mixed into them */
const thaiBack = (s: MadeStep) => { const t = (s as { thai?: ThaiBeside }).thai; return t && !t.old && !s.skills?.length ? { thai: { says: t.says, was: t.was, of: s.orders ?? '', ...(t.fine ? { fine: t.fine } : {}) } } : {}; };

// ---------- the cases ----------

export type MadeCase = TestCase & { input: Record<string, string>; files?: Record<string, CaseFile>; must: string[]; not: string[]; expect: 'pass' | 'reject' | 'ask'; from?: string; /** a case at the edge of a length limit (architect/draft.ts withEdges) */ edge?: { step: string; n: number } };
/** the cases of a project made on the pages, from draft/cases.json; one that is not used any more is left out */
export const readMadeCases = (project: Project): MadeCase[] => madeCases(list(draftFile(project, 'cases')?.cases), list(draftFile(project, 'form')?.fields));
/** the same of rows that are kept elsewhere (studio/versions.ts) */
export function madeCases(rows: unknown[], fields: unknown[]): MadeCase[] {
  const cases = rows as Record<string, any>[], first = (fields[0] as { id?: string } | undefined)?.id ?? 'message';
  if (cases.length > 200) throw new Refusal('มีเคสเกิน 200 เคส เลิกใช้บางเคสก่อน', 413);
  return cases.filter((c) => c && !c.off).map((c) => {
    // no field of its own filled in ("input": {}): what was given is the first field, as the page shows it
    const input = c.input && typeof c.input === 'object' && Object.keys(c.input).length ? Object.fromEntries(Object.entries(c.input as object).map(([k, v]) => [k, String(v)])) : { [first]: text(c.given) };
    return { id: text(c.id), name: text(c.name), message: text(c.given) || Object.values(input).join('\n'), input, ...(filesOf(c.files) ? { files: filesOf(c.files) } : {}), must: [c.expect, ...list(c.must)].map(text).filter(Boolean), not: list(c.not).map(text).filter(Boolean), ...(text(c.mark) ? { mark: text(c.mark) } : {}), ...(text(c.from) ? { from: text(c.from) } : {}), ...(text(c.reply) ? { reply: text(c.reply) } : {}), ...(c.edge && typeof c.edge.step === 'string' && Number.isInteger(c.edge.n) ? { edge: { step: c.edge.step, n: c.edge.n } } : {}), ...(c.important === true ? { important: true } : {}), expect: c.want === 'reject' ? 'reject' : c.want === 'ask' && !text(c.reply) ? 'ask' : 'pass' };
  });
}
/** the files a case names, field by field (caseFiles.ts); whether each is there is asked when the case is run */
function filesOf(given: unknown): Record<string, CaseFile> | undefined {
  const all = given && typeof given === 'object' ? Object.entries(given as Record<string, any>).filter(([, f]) => f && typeof f.id === 'string') : [];
  return all.length ? Object.fromEntries(all.map(([field, f]) => [field, { id: f.id, name: text(f.name), bytes: Number(f.bytes) || 0 }])) : undefined;
}
/** which files of this project a page may still need to know of: is there anything drawn at all */
export const hasDraft = (project: Project): boolean => walk(project, ['draft']).files.includes('draft/flow.json');
