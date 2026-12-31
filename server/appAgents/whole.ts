// Two ways to talk in the Playground beside one of the eight: with a whole team (the main agent and whoever stands in its slots, team.ts), where every part says who did it, and with one subagent alone, on the work
// of its slot. Both are data and one function each: no subagent is known here by name.
import fs from 'node:fs';
import path from 'node:path';
import type { AskResult, Route } from '../ai/types.ts';
import { readAnswer } from '../architect/draft.ts';
import { standInArchitect } from '../architect/standIn.ts';
import type { Llm } from '../llm.ts';
import { Refusal } from '../util.ts';
import { linesOf, noteBlocks } from './given.ts';
import type { Agent } from './shelf.ts';
import { slotOf, type SlotId, type Work } from './slots.ts';
import type { Sub } from './subs.ts';
import { MINUTES, PLANNED, type Filled, type Part } from './team.ts';
import { modeOfRoute, runArchitect, type Run } from '../architect/runtime.ts';
import type { Trace } from './trace.ts';
import type { Shape } from '../architect/draft.ts';
import type { Means } from '../architect/means.ts';
import { ofAgent } from './door.ts';
import { sheetOf, type Field, type Piece, type Sheet, type Shown, type Tried, type Turn } from './tries.ts';

const HELLO = JSON.parse(fs.readFileSync(path.resolve(import.meta.dirname, '..', '..', 'agents', 'slots.json'), 'utf8')) as Partial<Record<SlotId, { hello: string; look: string }>>;
export const TEAM = 'team-architect', MAIN = 'architect';
/** the same talk as with the main agent, but the documents stand there whole: one of the slots reads them */
const withDocs = (sheet: Sheet, more: Partial<Sheet>): Sheet => { const docs = sheetOf('brain-ask')!.fields.find((f) => f.id === 'notes')!; return { ...sheet, ...more, fields: sheet.fields.map((f): Field => (f.id === 'notes' ? { ...docs, must: false } : f)) }; };
export const teamSheet = (): Sheet => withDocs(sheetOf(MAIN)!, { hello: 'เล่างานที่อยากทำ แล้วทั้งทีมช่วยกันวางขั้นตอนให้', look: 'ดูว่าแต่ละตัวทำส่วนของมันดีไหม และร่างที่ได้ใช้ได้ไหม' });
export const slotSheet = (s: Sub): Sheet => { const slot = Object.keys(s.slots)[0] as SlotId, words = HELLO[slot] ?? { hello: s.card.does, look: '' }; return withDocs(sheetOf(MAIN)!, { ...words, doing: `กำลังทำส่วน "${slotOf(slot)?.name ?? slot}"`, mends: false, ends: [['did', 'ทำได้'], ...(slot === 'ask' ? [['ask', 'ถามกลับ'], ['cannot', 'บอกว่าทำไม่ได้'], ['must-not', 'บอกว่าไม่ควรทำ']] as [string, string][] : [])] }); };

const listOf = (name: string, items: string[]): Piece[] => (items.length ? [{ kind: 'list', name, items }] : []);
/** what a slot gave back, as a person reads it */
function saidBy(id: string, got: any): { pieces: Piece[]; asks: string[] } {
  if (id === 'ask') return { pieces: [...listOf('สิ่งที่ร่างต้องมี', got.musts.filter((m: any) => m.weight === 'must').map((m: any) => m.words)), ...listOf('ถ้าทำได้ก็ดี', got.musts.filter((m: any) => m.weight === 'wish').map((m: any) => m.words)), ...got.cannot.map((c: any): Piece => ({ kind: 'says', ok: false, words: c.what, why: [c.why, c.instead ? `ทำแทนได้: ${c.instead}` : ''].filter(Boolean).join(' ') })), ...(got.result === 'must-not' ? [{ kind: 'says', ok: false, words: 'ไม่ควรทำ', why: got.mustNot } as Piece] : [])], asks: got.result === 'ask' ? got.questions : [] };
  if (id === 'brain') return { pieces: got.length ? got.flatMap((f: any) => listOf(f.name, f.lines)) : [{ kind: 'text', name: '', text: 'ไม่มีเอกสารที่เกี่ยว' }], asks: [] };
  if (id === 'layout') return { pieces: [...listOf('ขั้นที่วางไว้', got.shape.steps.map((s: any) => s.name)), ...listOf('พนักงานกรอก', got.shape.fields.map((f: any) => f.name)), ...listOf('ยังทำไม่ได้', got.none)], asks: [] };
  if (id === 'write') return { pieces: listOf('คำสั่งที่เขียนใหม่', got.map((s: any) => s.thai)), asks: [] };
  if (id === 'cases') return { pieces: listOf('เรื่องที่ใช้ลอง', got.map((c: any) => String(c?.name ?? ''))), asks: [] };
  return { pieces: got.length ? listOf('ที่ทักไว้', got.map((f: any) => `${f.step}: ${f.what}`)) : [{ kind: 'text', name: '', text: 'อ่านแล้ว ไม่มีอะไรให้แก้' }], asks: [] };
}
/** one part of a talk with a team: who did it, how it went, what it was given and gave back */
export type PartView = { id: string; agent: string | null; name: string; by: string; version: number | null; state: Part['state'] | 'running'; why: string; pieces: Piece[]; asks: string[]; dropped: string[]; sent: Part['sent']; form: Part['form']; mode: string | null; calls: number; tokens: number; ms: number };
const viewOf = (p: Part, main: string, version: number): PartView => ({ id: p.id, agent: p.by?.agent ?? MAIN, name: p.name, by: p.by?.name ?? main, version: p.by?.version ?? version, state: p.state, why: p.why, ...(p.got !== undefined && p.state === 'done' && slotOf(p.id) ? saidBy(p.id, p.got) : { pieces: [], asks: [] }), dropped: p.dropped, sent: p.sent, form: p.form, mode: p.mode, calls: p.calls, tokens: p.tokens, ms: p.ms });

export const callsAtMost = (helpers: number): number => (helpers ? Math.min(12, helpers * 2 + 2) : 1);
export const teamWords = { planned: PLANNED, minutes: MINUTES };

/** a draft as the Architect's form gave it, for a talk kept from before a result carried its draft */
const draftOfForm = (form: Record<string, any> | null | undefined): Shape | null => { if (!form) return null; try { const d = readAnswer(form); return d.result === 'draft' ? d : null; } catch { return null; } };

/** the Architect, alone or with whoever stands in its slots, on one message, through the one runtime the maker's door uses too (../architect/runtime.ts). A message after a draft changes that draft:
 *  one question to the Architect, its operations laid by code, as on the pages of a project. onParts: the parts so far, while it works */
export async function tryArchitect(llm: Pick<Llm, 'ask'>, route: Route, main: Agent, mainName: string, filled: Filled, set: number, turn: Turn, onParts: (p: PartView[]) => void, onAsk: (a: AskResult) => void, trace?: Trace, docs = false, means: Means | null = null): Promise<Tried & { parts: PartView[] }> {
  const notes = docs ? noteBlocks(turn.given.notes).map((n) => ({ name: n.name, text: n.text })) : [], done: PartView[] = [], before = turn.before?.change ? turn.before.draft ?? draftOfForm(turn.before.form) : null;
  const show = (parts: Part[]) => { done.splice(0, done.length, ...parts.map((p) => viewOf(p, mainName, main.version))); onParts(done); };
  const run: Run = { mode: modeOfRoute(route), agent: main, name: mainName, set, filled: before ? {} : filled, calls: before ? 1 : callsAtMost(Object.keys(filled).length), draft: before ? { steps: before.steps, fields: before.fields, cases: before.cases } : null,
    means, tools: means?.tools, brief: turn.given.brief, said: turn.said, have: docs ? notes.map((n) => n.name) : linesOf(turn.given.notes), departments: linesOf(turn.given.departments), notes,
    ...(before ? { change: { words: turn.before!.change!, said: [], step: null, failures: [], fromFailure: false, requirements: before.requirements?.goal ? before.requirements : null } } : {}) };
  const ran = await runArchitect(run, {
    ask: async (_, r) => { const got = await llm.ask({ ...r, recordKey: '', recordedDir: '' }); onAsk(got); return got; }, trace,
    begin: (p) => { if (Object.keys(run.filled).length) onParts([...done, { id: p.id, agent: null, name: p.name, by: p.by, version: null, state: 'running', why: '', pieces: [], asks: [], dropped: [], sent: null, form: null, mode: null, calls: 0, tokens: 0, ms: 0 }]); }, ended: (p) => { if (Object.keys(run.filled).length) show(p); },
  });
  const last = ran.asks.at(-1), base = { dropped: [] as string[], asks: [] as string[] }, out = (shown: Shown, form: Record<string, unknown> | null, sent: Tried['sent']) => ({ shown, form, sent, asks: ran.asks, parts: [...done] });
  const cannot = (list: { what: string; why: string; instead: string }[]): Piece[] => list.map((c) => ({ kind: 'says', ok: false, words: c.what, why: [c.why, c.instead ? `ทำแทนได้: ${c.instead}` : ''].filter(Boolean).join(' ') }));
  if (ran.kind === 'change') {
    const c = ran.changed, rows = c.rows.map((r) => `${r.words}${r.refused ? ` · ไม่แก้: ${r.refused}` : r.guard ? ' · รอติ๊ก' : ''}`);
    if (Object.keys(filled).length) show([{ id: 'main', name: 'แก้ตามที่ขอ', by: null, state: 'done', why: '', dropped: [], sent: last?.sent ?? null, form: last?.answer ?? null, mode: last?.mode ?? null, calls: 1, tokens: (last?.tokensIn ?? 0) + (last?.tokensOut ?? 0), ms: last?.ms ?? 0 }]);
    if (c.result === 'ask') return out({ end: 'ask', pieces: [], ...base, asks: c.questions }, last?.answer ?? null, last?.sent ?? null);
    if (c.result === 'cannot') return out({ end: 'cannot', pieces: [...(c.say ? [{ kind: 'text', name: '', text: c.say } as Piece] : []), ...cannot(c.cannot)], ...base }, last?.answer ?? null, last?.sent ?? null);
    return out({ end: 'draft', pieces: [{ kind: 'draft', draft: { ...before!, ...c.draft, requirements: c.requirements ?? before!.requirements, lacks: c.lacks } }, ...(c.say ? [{ kind: 'text', name: '', text: c.say } as Piece] : []), ...listOf('การแก้', rows)], ...base, dropped: c.rows.filter((r) => r.refused).map((r) => `${r.words}: ${r.refused}`) }, last?.answer ?? null, last?.sent ?? null);
  }
  const draft = ran.drafted;
  if (Object.keys(filled).length) show(draft.parts);
  const shown: Shown = draft.result === 'ask' ? { end: 'ask', pieces: [], ...base, asks: draft.questions } : draft.result === 'cannot' ? { end: 'cannot', pieces: cannot(draft.cannot), ...base } : draft.result === 'must-not' ? { end: 'must-not', pieces: [{ kind: 'says', ok: false, words: 'ไม่ควรทำ', why: draft.why }], ...base }
    : { end: 'draft', pieces: [{ kind: 'draft', draft: (({ parts: _p, moved: _m, findings: _f, none: _n, form: _o, result: _r, ...d }) => d)(draft) as Shape }, ...listOf('ร่างไม่ตรงกับผังที่วางไว้', draft.moved), ...listOf('ยังทำไม่ได้', draft.none)], ...base, dropped: draft.dropped };
  return out(shown, draft.form ?? last?.answer ?? null, draft.parts.length ? null : last?.sent ?? null);
}
/** the whole team on one message: tryArchitect with the slots of the set */
export const tryTeam = (llm: Llm, route: Route, main: Agent, mainName: string, filled: Filled, set: number, turn: Turn, onParts: (p: PartView[]) => void, onAsk: (a: AskResult) => void, trace?: Trace, means: Means | null = null) => tryArchitect(llm, route, main, mainName, filled, set, turn, onParts, onAsk, trace, true, means);

/** one subagent alone: its slot, on the message. A slot that works on a draft gets one that code lays from the message */
export async function trySub(llm: Llm, route: Route, s: Sub, turn: Turn, onAsk: (a: AskResult) => void): Promise<Tried> {
  const slot = slotOf(Object.keys(s.slots)[0])!, notes = noteBlocks(turn.given.notes).map((n) => ({ name: n.name, text: n.text }));
  const w: Work = { brief: turn.given.brief, said: turn.said, have: notes.map((n) => n.name), departments: linesOf(turn.given.departments), notes, musts: [], found: [], layout: null, form: null, draft: null };
  if (slot.when === 'after') { const form = standInArchitect(`<brief>\n${w.brief}\n</brief>`, (p, name) => (name === 'brief' ? w.brief : '')) as Record<string, any>; const d = form.result === 'draft' ? readAnswer(form) : null; if (d?.result !== 'draft') throw new Refusal('ตัวนี้ทำงานกับร่าง เล่างานให้ชัดกว่านี้ก่อน'); w.form = form; w.draft = d; }
  const prompt = slot.prompt(w); if (prompt === null) throw new Refusal('ไม่มีอะไรให้ตัวนี้ทำในเรื่องที่เล่า');
  const got = await llm.ask({ purpose: `slot-${slot.id}` as `slot-ask`, ...ofAgent(s), agent: { id: s.id, version: s.version, slot: slot.id }, system: s.parts.system, prompt, schema: slot.schema(w), route, recordKey: '', recordedDir: '' }); onAsk(got);
  const read = slot.read(got.answer, w); if (read.wrong) throw new Refusal(`กรอกแบบฟอร์มไม่ถูก: ${read.wrong}`, 502);
  const said = saidBy(slot.id, read.got), result = slot.id === 'ask' ? String(read.got.result) : 'enough';
  return { shown: { end: result === 'enough' ? 'did' : result, pieces: said.pieces.length || said.asks.length ? said.pieces : [{ kind: 'text', name: '', text: 'ข้อมูลพอแล้ว ไม่มีอะไรต้องถาม' }], asks: said.asks, dropped: read.dropped }, form: got.answer, sent: got.sent, asks: [got] };
}
