// How one of the app's own agents is tried by hand, as a chat: what a message fills, what of a company it sees beside it (made up, filled beforehand), examples to press and how it can end (agents/<id>/try.json), the one question it is asked, in the very words the
// app sends (the builders of its callers), and what a person would meet in the app, as pieces a page can draw without knowing the agent. The Playground (playground.ts) and วัดผล (measure.ts) both go through here.
// A ninth agent: its folder with a try.json, and one entry below beside its caller. No page changes.
import type { Means } from '../architect/means.ts';
import fs from 'node:fs';
import path from 'node:path';
import type { AskResult } from '../ai/types.ts';
import { englishAsk } from '../architect/english.ts';
import type { Shape } from '../architect/draft.ts';
import { linesOf, noteBlocks } from './given.ts';
import { brainAskWords, checkCitations, isFollowUp } from '../brainAsk.ts';
import { gradeWords, quizWords, verdictText } from '../brainQuiz.ts';
import { notesNamed, searchScoped, type ScopedNote } from '../brainScope.ts';
import type { Hit } from '../brainSearch.ts';
import { NOT_IN_BRAIN } from '../brainStore.ts';
import { fence, judgeReply } from '../checks.ts';
import { byAi } from '../compare/judge.ts';
import type { Llm } from '../llm.ts';
import { groupAsk, readGroups } from '../quality/measures.ts';
import { proposeAsk, readProposals } from '../quality/proposals.ts';
import { FRAME, judgeStepParts, JUDGE_STEP } from '../steps/made.ts';
import { askRisk, ordersToAi } from '../steps/risk.ts';
import { Refusal } from '../util.ts';
import type { Version } from '../versions.ts';
import { lostIn } from '../lost.js';
import { ofAgent } from './door.ts';
import { aboutOf, agentsHere, type Agent } from './shelf.ts';
import { tryArchitect } from './whole.ts';
import { builderAsk, evaluatorAsk, evaluatorLacks, readBuilt, readTests, specOnly, standInBuilder, standInEvaluator, BUILDER, EVALUATOR } from '../made/agents.ts';
import { specOf, type Test } from '../made/spec.ts';
import type { Trace } from './trace.ts';

/** kind: long, text · lines: one value a line · notes: "# name" begins a note · choice: one of options */
export type Field = { id: string; name: string; kind: 'long' | 'text' | 'lines' | 'notes' | 'choice'; must: boolean; help?: string; options?: [string, string][]; example: string };
export type Given = Record<string, string>;
export type Said = { q: string; a: string };
/** what one piece of a result is. A page draws these and nothing else, so it needs to know no agent */
export type Piece =
  | { kind: 'says'; ok: boolean | null; words: string; why: string } | { kind: 'text'; name: string; text: string } | { kind: 'list'; name: string; items: string[] }
  | { kind: 'change'; name: string; before: string | null; after: string; why: string } | { kind: 'draft'; draft: Shape };
/** end: one of the ends of try.json, or none: nobody judged · asks: questions to answer before it goes on · dropped: what code threw out of the answer, and why · behind: what a person in the app would not see */
export type Shown = { end: string; pieces: Piece[]; asks: string[]; dropped: string[]; behind?: Piece[] };
/** what a message goes on from. form: what the AI filled in before · change: what somebody asks to change in it · past: earlier questions with their answers */
export type Thread = { form?: Record<string, any> | null; change?: string; draft?: Shape | null; past?: { question: string; answer: string }[] };
/** said: what was answered to its questions so far */
export type Turn = { given: Given; said: Said[]; before: Thread | null };
type Trier = (llm: Pick<Llm, 'ask'>, agent: Agent, turn: Turn) => Promise<Shown>;
/** hello: what it does, for somebody who never saw the app · doing: what is said while it works · says: the field that a message fills, null: a message only starts it · look: what to look for · write: what stands in the empty field · mends: a message after a result changes that result */
export type Sheet = { hello: string; look: string; doing: string; write: string; says: string | null; mends?: boolean; examples: { name: string; text: string }[]; fields: Field[]; ends: [string, string][] };

const DIR = path.resolve(import.meta.dirname, '..', '..', 'agents');
const SHEETS = new Map<string, Sheet>(agentsHere().map((a) => path.join(DIR, a.id, 'try.json')).filter((f) => fs.existsSync(f)).map((f) => [path.basename(path.dirname(f)), JSON.parse(fs.readFileSync(f, 'utf8')) as Sheet]));
export const JOB_MODEL = 'claude-sonnet-5-6'; // an agent in jobs is asked on the model of its workflow: here the one a new workflow begins with

const show = (end: string, pieces: Piece[], more: Partial<Shown> = {}): Shown => ({ end, pieces, asks: [], dropped: [], ...more });
const none = (words: string): Shown => show('none', [{ kind: 'says', ok: null, words: 'ยังไม่ตัดสิน', why: words }]);
const PLACE = { id: 'playground', name: 'โน้ตที่ลองใส่' };
/** the notes as the search and the callers know them */
const scoped = (text: string): ScopedNote[] => noteBlocks(text).map((n) => ({ ...n, key: `${PLACE.id}/${n.name}`, project: PLACE.id, projectName: PLACE.name, links: n.links.map((l) => `${PLACE.id}/${l}`) }));
const byName = (text: string): Record<string, { text: string }> => Object.fromEntries(noteBlocks(text).map((n) => [n.name, { text: n.text }]));
const words = (xs: unknown): string[] => (Array.isArray(xs) ? xs.map(String).filter(Boolean) : []);
const last = (name: string): string => name.split('/').slice(1).join('/') || name;
const NAMED = (kept: string[]): Piece[] => (kept.length ? [{ kind: 'list', name: 'มาจากเอกสาร', items: kept.map(last) }] : []);
const notSent = (dropped: string[]): string[] => dropped.map((d) => `โน้ต "${last(d)}" ที่ AI อ้าง แต่ไม่ได้ส่งไปให้อ่าน`);

const TRIERS: Record<string, Trier> = {
  // the Architect is asked through its one runtime (../architect/runtime.ts), as the maker's door asks it: tryAgent sends it there (whole.ts tryArchitect)
  architect: async () => { throw new Error('the Architect goes through architect/runtime.ts'); },
  async english(llm, agent, { given }) {
    const ask = await llm.ask({ ...ofAgent(agent), recordKey: '', ...englishAsk(agent, given.text) }), english = String(ask.answer.english ?? '').trim(), says = String(ask.answer.thai ?? '').trim();
    if (!english || !says) return ask.mode === 'stand-in' ? none('แบบที่เตรียมไว้แปลไม่ได้ ต้องใช้ AI จริง') : show('empty', [{ kind: 'says', ok: false, words: 'AI ตอบไม่ครบ', why: 'ในแอปจะบอกให้ลองอีกครั้ง' }]);
    const lost = lostIn(given.text, english);
    return show('done', [{ kind: 'text', name: 'คำสั่งภาษาอังกฤษ', text: english }, { kind: 'text', name: 'สรุปภาษาไทย', text: says }, ...(lost.length ? [{ kind: 'list' as const, name: 'คำที่หายไปตอนแปลง', items: lost }] : [])]);
  },
  'brain-ask': async (llm, agent, { given, before }) => {
    // as in the app: a follow-up is looked for together with the question before it (brainAsk.ts)
    const notes = scoped(given.notes), history = (before?.past ?? []).slice(-3), first = searchScoped(notes, given.question), sent = notesNamed(notes, first.length || !history.length || !isFollowUp(given.question) ? first : searchScoped(notes, `${history.at(-1)!.question} ${given.question}`));
    if (!sent.length) return show('not-found', [{ kind: 'says', ok: null, words: NOT_IN_BRAIN, why: 'โค้ดค้นไม่เจอโน้ตที่เกี่ยวข้อง จึงไม่ได้ถาม AI เหมือนในแอป' }]);
    const { answer } = await llm.ask({ ...ofAgent(agent), recordKey: '', ...brainAskWords(agent, { question: given.question, sent, scope: PLACE.id, history }) }), cited = checkCitations(answer.usedNotes, sent), dropped = notSent(cited.dropped);
    if (answer.found === true && cited.kept.length) return show('found', [{ kind: 'text', name: '', text: String(answer.answer) }, ...NAMED(cited.kept)], { dropped });
    return show('not-found', [{ kind: 'says', ok: null, words: NOT_IN_BRAIN, why: answer.found === true ? 'AI ตอบโดยไม่อ้างโน้ตที่ตรวจได้ โค้ดจึงไม่ใช้คำตอบนั้น' : 'AI บอกว่าโน้ตไม่มีเรื่องนี้' }], { dropped });
  },
  'brain-quiz': async (llm, agent, { given, said, before }) => {
    const notes = scoped(given.notes), target = notes[0], hits: Hit[] = [target.key, ...target.links.slice(0, 3)].map((name) => ({ name, reason: 'found', coverage: 1 })), sent = notesNamed(notes, hits);
    if (!said.length || !before?.form) {
      const { answer } = await llm.ask({ ...ofAgent(agent), recordKey: '', ...quizWords(agent, sent) }), cited = checkCitations(answer.usedNotes, sent);
      return show('asked', [], { behind: [{ kind: 'list', name: 'ประเด็นที่คำตอบดี ๆ ต้องมี', items: words(answer.keyPoints) }, ...NAMED(cited.kept)], asks: [String(answer.question)], dropped: notSent(cited.dropped) });
    }
    const { answer } = await llm.ask({ ...ofAgent(agent), recordKey: '', ...gradeWords(agent, { sent, question: said[0].q, keyPoints: words(before.form?.keyPoints), answer: said[0].a }) }), cited = checkCitations(answer.usedNotes, sent), verdict = String(answer.verdict);
    if (!['right', 'partly', 'wrong'].includes(verdict)) return none('แบบที่เตรียมไว้ตรวจคำตอบไม่ได้ ต้องใช้ AI จริง');
    const list = (name: string, xs: unknown): Piece[] => (words(xs).length ? [{ kind: 'list', name, items: words(xs) }] : []);
    return show(verdict, [{ kind: 'says', ok: verdict === 'right' ? true : verdict === 'wrong' ? false : null, words: verdictText(verdict), why: '' }, ...list('ถูก', answer.right), ...list('ขาด', answer.missing), ...list('ผิด', answer.wrong), ...NAMED(cited.kept)], { dropped: notSent(cited.dropped) });
  },
  async propose(llm, agent, { given }) {
    const notes = noteBlocks(given.notes), returns = linesOf(given.reasons).map((reason, i) => ({ job: `J-${i + 1}`, message: given.message, draft: given.draft, reason, door: 'web' as const }));
    const { given: all, good } = readProposals((await llm.ask({ ...ofAgent(agent), recordKey: '', ...proposeAsk(agent, returns, notes) })).answer, notes, new Set(returns.map((r) => r.job))), out = all.length - good.length, dropped = out ? [`ข้อเสนอ ${out} ข้อที่ใช้ไม่ได้ เช่น ไม่บอกโน้ต ไม่บอกงาน หรือคำเหมือนเดิม`] : [];
    return good.length ? show('proposed', good.map((p) => ({ kind: 'change', name: p.name, before: p.old ? p.old.text.trim() : null, after: p.after, why: p.why })), { dropped }) : show('nothing', [{ kind: 'says', ok: null, words: 'ไม่มีข้อเสนอที่ใช้ได้', why: '' }], { dropped });
  },
  async group(llm, agent, { given }) {
    const lines = linesOf(given.reasons).map((reason, id) => ({ id, reason }));
    if (lines.length < 2) throw new Refusal('ต้องมีเหตุผลอย่างน้อย 2 บรรทัดจึงจะรวมได้');
    const groups = readGroups((await llm.ask({ ...ofAgent(agent), recordKey: '', ...groupAsk(agent, lines.map((l) => l.reason)) })).answer, lines);
    return show(groups.some((g) => g.returns.length > 1) ? 'grouped' : 'nothing', groups.map((g) => ({ kind: 'list', name: g.name, items: g.returns.map((id) => lines[id].reason) })));
  },
  async judge(llm, agent, { given }) {
    const notes = byName(given.notes ?? ''), model = JOB_MODEL, said = (a: Record<string, unknown>): Shown => (a.result === 'pass' || a.result === 'flagged' ? show(a.result, [{ kind: 'says', ok: a.result === 'pass', words: a.result === 'pass' ? 'ผ่าน' : 'ไม่ผ่าน', why: String(a.reason ?? '') || 'AI ไม่ได้บอกเหตุผล' }]) : none(a.result === 'not judged' ? 'แบบที่เตรียมไว้ตัดสินไม่ได้ ต้องใช้ AI จริง' : 'AI ไม่ได้บอกว่าผ่านหรือไม่ผ่าน'));
    if (given.where === 'reply') { const { ask } = await judgeReply(llm as Llm, { message: given.message, reply: given.reply, rule: given.rule, notes, model, effort: agent.effort, agent }); return said(ask!.answer); }
    if (given.where === 'compare') return said((await byAi(llm as Llm, { message: given.message, must: [], not: [] } as unknown as Parameters<typeof byAi>[1], { answer: given.reply } as Parameters<typeof byAi>[2], { config: { aiCheck: true, aiRule: given.rule }, notes } as unknown as Version, { model, route: undefined as never }, agent)).ask.answer);
    const block = Object.entries(notes).map(([n, x]) => `[[${n}]]\n${x.text.trim()}`).join('\n\n');
    return said((await llm.ask({ purpose: 'judge', ...ofAgent(agent, { model }), recordKey: '', system: FRAME('th'), schema: JUDGE_STEP, prompt: judgeStepParts(agent, { rule: given.rule, notes: block ? fence('notes', block) : null, input: fence('input', given.message), reply: given.reply }).filter(Boolean).join('\n\n') })).answer);
  },
  // the two agents of a made tool, asked as the core asks them (made/agents.ts): the spec is given as JSON, what the work needs as words. The stand-in answers by code and says so
  [BUILDER]: async (llm, agent, { given }) => {
    const spec = specGiven(given.spec), ask = await llm.ask({ ...ofAgent(agent), recordKey: '', ...builderAsk(agent, { spec, requirement: given.requirement }) } as Parameters<Llm['ask']>[0]), simulated = ask.mode === 'stand-in';
    const b = readBuilt(simulated ? standInBuilder(spec, null) : ask.answer, spec, null);
    if (b.wrong) return show('wrong', [{ kind: 'says', ok: false, words: 'ตอบไม่ครบตามแบบ', why: b.wrong }]);
    return show(simulated ? 'none' : 'written', [...(simulated ? [{ kind: 'says' as const, ok: null, words: 'ยังไม่ตัดสิน', why: 'ตัวแทนในเครื่องไม่ได้เขียนโค้ดที่ทำงานได้ ต้องใช้ AI จริง' }] : []), { kind: 'text', name: 'โค้ด', text: b.code }, testsPiece('การทดสอบของผู้สร้าง', b.tests)]);
  },
  [EVALUATOR]: async (llm, agent, { given }) => {
    const spec = specGiven(given.spec), ask = await llm.ask({ ...ofAgent(agent), recordKey: '', ...evaluatorAsk(agent, { spec, requirement: given.requirement }) } as Parameters<Llm['ask']>[0]), simulated = ask.mode === 'stand-in';
    const t = readTests((simulated ? standInEvaluator(spec) : ask.answer).tests, spec, 'evaluator'), lack = t.wrong ?? evaluatorLacks(t.tests, t.sorts);
    if (lack) return show('wrong', [{ kind: 'says', ok: false, words: 'ตอบไม่ครบตามแบบ', why: lack }]);
    return show(simulated ? 'none' : 'written', [...(simulated ? [{ kind: 'says' as const, ok: null, words: 'ยังไม่ตัดสิน', why: 'ตัวแทนในเครื่องวางการทดสอบจากชนิดของช่องเท่านั้น ไม่ได้อ่านความต้องการ' }] : []), testsPiece('การทดสอบของผู้ตรวจ', t.tests)]);
  },
  async risk(llm, agent, { given }) {
    const first = ordersToAi(given.message), ask = first ? null : await askRisk(llm as Llm, agent, given.message, { model: JOB_MODEL });
    if (!ask) return show('high', [{ kind: 'says', ok: false, words: 'ส่งให้คนดู', why: `${first!.why} โค้ดตัดสินก่อน จึงไม่ได้ถาม AI เหมือนในงานจริง` }]);
    if (ask.mode === 'stand-in') return none('แบบที่เตรียมไว้อ่านความเสี่ยงไม่ได้ ในงานจริงจะส่งให้คนดูไว้ก่อน');
    const normal = ask.answer.risk === 'normal'; // anything else goes the strict way, as in a job
    return show(normal ? 'normal' : 'high', [{ kind: 'says', ok: normal, words: normal ? 'ไปทางปกติ' : 'ส่งให้คนดู', why: String(ask.answer.reason ?? '') }]);
  },
};

/** the spec a person gave in the Playground, read as the core reads one; what is wrong is said in its words */
function specGiven(text: string) {
  let raw: unknown; try { raw = JSON.parse(text || '{}'); } catch { throw new Refusal('สเปกของเครื่องมือต้องเป็น JSON'); }
  const read = specOf(raw, 'may'); if (read.wrong !== null) throw new Refusal(`สเปกของเครื่องมือ: ${read.wrong}`);
  return specOnly(read.spec!);
}
const testsPiece = (name: string, tests: Test[]): Piece => ({ kind: 'list', name, items: tests.map((t) => `${t.name} · ให้ ${JSON.stringify(t.given)} · คาดว่า ${t.expect.map((e) => `${e.of} ${e.is}${e.value === undefined ? '' : ` ${JSON.stringify(e.value)}`}`).join(', ')}`) });
export const sheetOf = (id: string): Sheet | null => (Object.hasOwn(TRIERS, id) ? SHEETS.get(id) ?? null : null);
export const endWords = (sheet: Sheet | null, end: string): string => sheet?.ends.find(([e]) => e === end)?.[1] ?? 'ยังไม่ตัดสิน';

const MOST = 8000;
/** what somebody typed, held against the fields of the agent; what is wrong is said by the name of the field */
export function givenFor(sheet: Sheet | null, raw: unknown): Given {
  const from = raw && typeof raw === 'object' ? raw as Record<string, unknown> : {};
  if (!sheet) throw new Refusal('agent นี้ยังลองที่นี่ไม่ได้', 404);
  return Object.fromEntries(sheet.fields.map((f) => {
    const v = typeof from[f.id] === 'string' ? (from[f.id] as string).replaceAll('\r\n', '\n').trim() : '';
    if (f.must && !v) throw new Refusal(f.id === sheet.says ? 'พิมพ์ข้อความก่อน' : `ใส่ "${f.name}" ก่อน`);
    if ([...v].length > MOST) throw new Refusal(`"${f.name}" ยาวเกิน ${MOST.toLocaleString('en')} ตัวอักษร`, 413);
    if (f.kind === 'choice' && !f.options!.some(([o]) => o === v)) throw new Refusal(`เลือก "${f.name}" ก่อน`);
    if (f.kind === 'notes' && v && !noteBlocks(v).length) throw new Refusal(`"${f.name}" ต้องขึ้นต้นด้วย # แล้วตามด้วยชื่อ`);
    return [f.id, v];
  }));
}

/** one question to one version, along one way. sent, form: exactly what went out and what came back; calls 0: code answered by itself */
export type Tried = { shown: Shown; form: Record<string, unknown> | null; sent: { system: string; prompt: string } | null; asks: AskResult[] };
export async function tryAgent(llm: Llm, route: Parameters<Llm['ask']>[0]['route'], agent: Agent, turn: Turn, onAsk: (a: AskResult) => void = () => {}, trace?: Trace, means: Means | null = null): Promise<Tried> {
  if (agent.id === 'architect') return tryArchitect(llm, route!, agent, aboutOf('architect')!.name, {}, 0, turn, () => {}, onAsk, trace, false, means);
  const asks: AskResult[] = [], listening = { ask: async (r: Parameters<Llm['ask']>[0]) => { const got = await llm.ask({ ...r, route, recordKey: '', recordedDir: '' }); asks.push(got); onAsk(got); return got; } };
  const shown = await TRIERS[agent.id](listening, agent, turn), got = asks.at(-1);
  return { shown, form: got?.answer ?? null, sent: got?.sent ?? null, asks };
}

/** the draft a result shows, for a change that goes on from it */
export const draftIn = (s: Shown): Shape | null => (s.pieces.find((p) => p.kind === 'draft') as { draft: Shape } | undefined)?.draft ?? null;
/** every word a person would read of a result: what a case looks for its words in */
export const wordsOf = (s: Shown): string => [...s.pieces.flatMap((p) => (p.kind === 'says' ? [p.words, p.why] : p.kind === 'text' ? [p.text] : p.kind === 'list' ? [p.name, ...p.items] : p.kind === 'change' ? [p.name, p.after, p.why]
  : [p.draft.name, p.draft.summary, ...p.draft.steps.flatMap((x) => [x.name, x.does, (x.thai as { says?: string } | undefined)?.says, x.check && JSON.stringify(x.check), x.asks && JSON.stringify(x.asks)]), ...p.draft.fields.map((f) => f.name), ...p.draft.cases.map((c) => c.name)])), ...s.asks].map((x) => String(x ?? '')).filter(Boolean).join('\n');

type Before = { state: string; given: Given; said: Said[]; form: Record<string, any> | null; shown: Shown | null };
/** what a message is, after what was said before it: an answer to what was asked back, a change of the result, or the next thing to do. Turns that failed are passed over: the message goes to where the talk stood */
export function nextTurn(sheet: Sheet, seen: Given, message: string, turns: Before[]): Turn {
  const done = turns.filter((t) => t.state === 'done' && t.shown), last = done.at(-1), chat = sheet.says;
  if (last?.shown!.asks.length) return { given: { ...seen, ...(chat ? { [chat]: last.given[chat] } : {}) }, said: [...last.said, { q: last.shown!.asks.join('\n'), a: message }], before: { form: last.form } };
  if (last && sheet.mends && last.shown!.end !== 'cannot' && last.form) return { given: { ...seen, ...(chat ? { [chat]: last.given[chat] } : {}) }, said: last.said, before: { form: last.form, change: message, draft: draftIn(last.shown!) } };
  const past = chat ? done.map((t) => ({ question: t.given[chat] ?? '', answer: wordsOf(t.shown!) })) : [];
  return { given: { ...seen, ...(chat ? { [chat]: message } : {}) }, said: [], before: past.length ? { past } : null };
}
