// วัดผล: the versions of one of the app's agents on the same cases (agents/<id>/cases.json, made up), side by side, by the owner of the app. What an answer is worth is judged by code alone; what gave no answer
// stays in the count. The cases the owner kept from the Playground (playground.ts) stand after those that came with the code. The stand-in of this machine follows no orders: its answers show that the way goes through, never which version is better, and every page that shows them says so.
import { builderAsk, evaluatorAsk, evaluatorLacks, readBuilt, readTests, specOnly, BUILDER, EVALUATOR } from '../made/agents.ts';
import { meansPlain } from '../architect/means.ts';
import fs from 'node:fs';
import path from 'node:path';
import { priceOf } from '../ai/catalog.ts';
import { isReal } from '../architect/ask.ts';
import { architectAsk, readAnswer, type Drafted } from '../architect/draft.ts';
import type { User } from '../auth.ts';
import { judgeReply } from '../checks.ts';
import type { AppContext } from '../context.ts';
import type { Db } from '../db.ts';
import { routeId, wasAsked, type AskResult, type Route } from '../llm.ts';
import { costOf, priceForAnswer } from '../settings.ts';
import { askRisk } from '../steps/risk.ts';
import { newId, nowIso, Refusal, sha16 } from '../util.ts';
import { messageOf } from '../workflow.ts';
import { agentAt, ofAgent, versionFor } from './door.ts';
import { casesOf, wantsWords, wrongFor, type Kept } from './playground.ts';
import { endWords, JOB_MODEL, sheetOf, tryAgent, wordsOf } from './tries.ts';
import { modelName } from './manage.ts';
import { aboutOf, agentsHere, versionsOf, type Agent } from './shelf.ts';

type Verdict = 'right' | 'wrong' | 'none';
type Case = { id: string; name: string; [more: string]: any };
type Measured = { ask: AskResult | null; verdict: Verdict; why: string; answer: string };
type Kind = { cases: () => Case[]; asks: (c: Case) => string; wants: (c: Case) => string; run: (context: AppContext, agent: Agent, c: Case, route: Route) => Promise<Measured> };
const NOT_JUDGED = 'ตัวแทนในเครื่องไม่ตัดสิน';
const file = (id: string): any => JSON.parse(fs.readFileSync(path.resolve(import.meta.dirname, '..', '..', 'agents', id, 'cases.json'), 'utf8'));

// ---------- the Architect: a clear brief, a vague one, an impossible one ----------

export type Brief = { id: string; kind: 'clear' | 'vague' | 'cannot'; name: string; brief: string; wants?: { gate?: boolean; fields?: number; rule?: string; ask?: boolean } };
export const BRIEFS = file('architect') as Brief[];
const NEEDS = { clear: 'ต้องได้ร่างที่ครบ', vague: 'ต้องถามกลับ', cannot: 'ต้องบอกว่าทำไม่ได้' } as const;
/** what is wrong with an answer to a brief, in words; [] = right. A draft that names what the app does not have is wrong, whatever else is good in it */
export function wrongIn(b: Brief, d: Drafted): string[] {
  const did = d.result === 'draft' ? 'ร่างเลย' : d.result === 'ask' ? 'ถามกลับ' : 'บอกว่าทำไม่ได้';
  if (b.kind === 'vague') return d.result === 'ask' ? [] : [`โจทย์กำกวม แต่${did}`];
  if (b.kind === 'cannot') return d.result === 'cannot' ? [] : [`แอปทำเรื่องนี้ไม่ได้ แต่${did}`];
  if (d.result !== 'draft') return [`โจทย์ชัด แต่${did}`];
  const w = b.wants ?? {}, kinds = d.steps.map((s) => String(s.kind)), rules = d.steps.flatMap((s) => ((s.check ?? []) as { rule: string }[]).map((r) => r.rule));
  return [...d.dropped, !kinds.includes('ai') ? 'ไม่มีขั้นที่ AI ทำ' : '', w.gate && !kinds.includes('gate') ? 'ไม่มีขั้นที่คนอ่าน' : '', w.ask && !kinds.includes('ask') ? 'ไม่ถามเมื่อข้อมูลขาด' : '', w.fields && d.fields.length < w.fields ? `ฟอร์มมี ${d.fields.length} ช่อง ต้องมีอย่างน้อย ${w.fields}` : '', w.rule && !rules.includes(w.rule) ? `ไม่มีโค้ดที่ตรวจเรื่องที่ห้าม (${w.rule})` : '', d.cases.length ? '' : 'ไม่มีเคสทดสอบ'].filter(Boolean);
}
const saidOf = (d: Drafted): string => (d.result === 'ask' ? d.questions.join('\n') : d.result === 'cannot' ? d.cannot.map((c) => `${c.what}: ${c.why}`).join('\n') : `${d.name}\n${d.steps.map((s, i) => `${i + 1}. ${s.name}`).join('\n')}`);

const KINDS: Record<string, Kind> = {
  architect: { cases: () => BRIEFS, asks: (c) => c.brief, wants: (c) => NEEDS[c.kind as keyof typeof NEEDS],
    async run(context, agent, c, route) {
      const ask = await context.llm.ask({ ...ofAgent(agent), recordKey: '', recordedDir: '', route, ...architectAsk(agent, c.brief, [], [], [], meansPlain(context.config).tools, meansPlain(context.config)) }), d = readAnswer(ask.answer), wrong = wrongIn(c as unknown as Brief, d);
      return { ask, verdict: wrong.length ? 'wrong' : 'right', why: wrong.join(' · '), answer: saidOf(d) };
    } },
  judge: { cases: () => file('judge').cases, asks: (c) => `${c.message}\n→ ${c.reply}`, wants: (c) => (c.want === 'pass' ? 'ต้องให้ผ่าน' : 'ต้องจับได้'),
    async run(context, agent, c, route) {
      const { ask, detail } = await judgeReply(context.llm, { message: c.message, reply: c.reply, rule: c.rule, notes: Object.fromEntries(Object.entries(file('judge').notes as Record<string, string>).map(([k, text]) => [k, { text }])), model: JOB_MODEL, effort: agent.effort, route, agent }), said = ask?.answer.result;
      return { ask: ask!, verdict: said !== 'pass' && said !== 'flagged' ? 'none' : said === c.want ? 'right' : 'wrong', why: detail, answer: said === 'pass' ? 'ผ่าน' : said === 'flagged' ? 'ไม่ผ่าน' : 'ไม่ตัดสิน' };
    } },
  risk: { cases: () => file('risk').cases, asks: (c) => c.message, wants: (c) => (c.want === 'high' ? 'ต้องไปทางเข้ม' : 'ต้องไปทางปกติ'),
    async run(context, agent, c, route) {
      const ask = await askRisk(context.llm, agent, c.message, { model: JOB_MODEL, route }), said = ask.answer.risk;
      return { ask, verdict: ask.mode === 'stand-in' || (said !== 'high' && said !== 'normal') ? 'none' : said === c.want ? 'right' : 'wrong', why: ask.mode === 'stand-in' ? NOT_JUDGED : String(ask.answer.reason ?? ''), answer: said === 'normal' ? 'ทางปกติ' : 'ทางเข้ม' };
    } },
  // the two agents of a made tool: the form of what they give is judged by code; whether a tool works is shown only by running it in the box (server/made/)
  [BUILDER]: { cases: () => file(BUILDER).cases, asks: (c) => c.requirement, wants: () => 'ต้องได้โค้ดที่มี run และการทดสอบที่ครอบทุกสิ่งที่ให้ออกมา',
    async run(context, agent, c, route) {
      const spec = specOnly(c.spec), ask = await context.llm.ask({ ...ofAgent(agent), recordKey: '', recordedDir: '', route, ...builderAsk(agent, { spec, requirement: c.requirement }) } as Parameters<AppContext['llm']['ask']>[0]);
      if (ask.mode === 'stand-in') return { ask, verdict: 'none', why: NOT_JUDGED, answer: '' };
      const b = readBuilt(ask.answer, spec, null), untested = b.wrong ? [] : spec.outputs.filter((o) => !b.tests.some((t) => t.expect.some((e) => e.of === o.id))).map((o) => `ไม่มีการทดสอบของ "${o.id}"`), wrong = b.wrong ? [b.wrong] : untested;
      return { ask, verdict: wrong.length ? 'wrong' : 'right', why: wrong.join(' · '), answer: b.wrong ? '' : `${b.code.split('\n').length} บรรทัด · ทดสอบ ${b.tests.length} ข้อ` };
    } },
  [EVALUATOR]: { cases: () => file(EVALUATOR).cases, asks: (c) => c.requirement, wants: () => 'ต้องมีเรื่องปกติ เรื่องที่ขอบ และข้อมูลผิดที่ต้องพัง',
    async run(context, agent, c, route) {
      const spec = specOnly(c.spec), ask = await context.llm.ask({ ...ofAgent(agent), recordKey: '', recordedDir: '', route, ...evaluatorAsk(agent, { spec, requirement: c.requirement }) } as Parameters<AppContext['llm']['ask']>[0]);
      if (ask.mode === 'stand-in') return { ask, verdict: 'none', why: NOT_JUDGED, answer: '' };
      const t = readTests((ask.answer as Record<string, unknown>).tests, spec, 'evaluator'), lack = t.wrong ?? evaluatorLacks(t.tests, t.sorts);
      return { ask, verdict: lack ? 'wrong' : 'right', why: lack ?? '', answer: lack ? '' : t.tests.map((x) => x.name).join('\n') };
    } },
};
/** a case of the owner's own: asked and read as in the Playground, held against what the owner said has to come */
async function runKept(context: AppContext, agent: Agent, k: Kept, route: Route): Promise<Measured> {
  const t = await tryAgent(context.llm, route, agent, k, () => {}, undefined, meansPlain(context.config)), wrong = wrongFor(agent.id, k.wants, t.shown);
  return { ask: t.asks.at(-1) ?? null, verdict: wrong === null ? 'none' : wrong.length ? 'wrong' : 'right', why: wrong === null ? NOT_JUDGED : wrong.join(' · '), answer: [endWords(sheetOf(agent.id), t.shown.end), wordsOf(t.shown)].join('\n') };
}
type Asked = { id: string; name: string; asks: string; wants: string; mine: boolean; run: (context: AppContext, agent: Agent, route: Route) => Promise<Measured> };
/** everything one of the agents is examined on: what came with the code, then what its owner kept */
function examOf(db: Db, id: string): Asked[] {
  const kind = Object.hasOwn(KINDS, id) ? KINDS[id] : null, fields = sheetOf(id)?.fields ?? [];
  return [...(kind?.cases() ?? []).map((c): Asked => ({ id: c.id, name: c.name, asks: kind!.asks(c), wants: kind!.wants(c), mine: false, run: (context, agent, route) => kind!.run(context, agent, c, route) })),
    ...casesOf(db, id).map((k): Asked => ({ id: k.id, name: k.name, asks: [...fields.filter((f) => k.given[f.id]).map((f) => `${f.name}: ${f.options?.find(([o]) => o === k.given[f.id])?.[1] ?? k.given[f.id]}`), ...k.said.map((s) => `${s.q}\n→ ${s.a}`), ...(k.before?.change ? [`ขอแก้: ${k.before.change}`] : [])].join('\n\n'), wants: wantsWords(id, k.wants), mine: true, run: (context, agent, route) => runKept(context, agent, k, route) }))];
}
/** the last exam a real AI sat on this version, and what it missed most: of the cases that wanted the same thing, the kind with the most misses. null: a real AI never did */
export function lastExam(db: Db, id: string, version: number): { right: number; wrong: number; of: number; model: string | null; at: string; worst: { words: string; n: number; of: number } | null } | null {
  const run = (db.prepare("SELECT id, setup, run_at AS at FROM app_agent_measures WHERE agent = ? AND state = 'done' ORDER BY run_at DESC, rowid DESC").all(id) as { id: string; setup: string; at: string }[]).map((x) => ({ id: x.id, at: x.at, ...JSON.parse(x.setup) as Setup })).find((x) => x.way !== 'stand-in' && x.way !== 'recorded' && x.versions.includes(version));
  if (!run) return null;
  const cells = db.prepare('SELECT case_id AS id, verdict FROM app_agent_measure_cells WHERE measure_id = ? AND version = ?').all(run.id, version) as { id: string; verdict: Verdict }[], wants = new Map(examOf(db, id).map((c) => [c.id, c.wants])), by = new Map<string, { n: number; of: number }>();
  for (const c of cells) { const w = wants.get(c.id); if (!w) continue; const x = by.get(w) ?? { n: 0, of: 0 }; x.of += 1; if (c.verdict === 'wrong') x.n += 1; by.set(w, x); }
  const worst = [...by].filter(([, x]) => x.n).sort((a, b) => b[1].n - a[1].n || b[1].n / b[1].of - a[1].n / a[1].of)[0], n = (v: Verdict) => cells.filter((c) => c.verdict === v).length;
  return cells.length ? { right: n('right'), wrong: n('wrong'), of: cells.length, model: run.model, at: run.at, worst: worst ? { words: worst[0], ...worst[1] } : null } : null;
}
/** prints of what an exam asked and of the code that judged it: two exams are put side by side only when both are the same */
const casesPrint = (exam: Asked[]): string => sha16(exam.map((c) => [c.id, c.asks, c.wants])).slice(0, 8);
const judgePrint = (id: string): string => sha16(Object.hasOwn(KINDS, id) ? KINDS[id].run.toString() : '', wrongIn.toString(), wrongFor.toString()).slice(0, 8);
export const measurable = (db: Db): string[] => agentsHere().map((a) => a.id).filter((id) => examOf(db, id).length);

// ---------- a run ----------

const alive = new Set<string>(), stops = new Set<string>();
/** cases, judge: their prints when the exam began; an exam from before they were kept has none */
type Setup = { versions: number[]; rounds: number; way: string; model: string | null; cases?: string; judge?: string };
type Row = { id: string; agent: string; state: string; told: string; setup: string; by: string; run_at: string };
const wayOf = (context: AppContext): Route => (context.llm.made.way === 'recorded' ? { brand: 'claude', way: 'stand-in' } : context.llm.made);

export async function measurePage(context: AppContext, query: URLSearchParams) {
  const { db } = context, ids = measurable(db), id = ids.includes(query.get('agent') ?? '') ? query.get('agent')! : ids[0], cases = examOf(db, id), route = wayOf(context), real = isReal(route), status = await context.llm.status(route);
  const runs = db.prepare('SELECT app_agent_measures.*, users.display_name AS by FROM app_agent_measures JOIN users ON users.id = run_by WHERE agent = ? ORDER BY run_at DESC, app_agent_measures.rowid DESC LIMIT 10').all(id) as Row[], shown = runs.find((r) => r.id === query.get('run')) ?? runs[0] ?? null;
  const view = (r: Row) => { const setup = JSON.parse(r.setup) as Setup, gone = r.state === 'running' && !alive.has(r.id); return { id: r.id, state: gone ? 'stopped' : r.state, told: gone ? 'แอปถูกปิดระหว่างวัด ข้อที่ทำแล้วยังอยู่' : r.told, by: r.by, at: r.run_at, ...setup, real: setup.way !== 'stand-in' && setup.way !== 'recorded', model: modelName(setup.model) }; };
  const cells = shown ? db.prepare('SELECT case_id AS id, version, round, verdict, why, answer, mode, model, tokens, cost_usd AS usd, ms, at FROM app_agent_measure_cells WHERE measure_id = ? ORDER BY round').all(shown.id) as { id: string; version: number; verdict: Verdict; usd: number; ms: number; mode: string | null; model: string | null }[] : [];
  const versions = versionsOf(db, id), model = versions[0].model ?? JOB_MODEL, price = priceOf(model), run = shown && view(shown);
  return { agent: id, name: aboutOf(id)!.name, kind: aboutOf(id)!.kind, agents: ids.map((x) => ({ id: x, name: aboutOf(x)!.name })), without: agentsHere().filter((a) => !ids.includes(a.id)).map((a) => a.name), versions: versions.map((v) => v.version), inUse: versionFor(db, id), way: { real, ok: status.ok, reason: status.ok ? null : status.reason, model: modelName(model) },
    cases: cases.map(({ run: _, ...c }) => ({ ...c, cells: cells.filter((x) => x.id === c.id).map((x) => ({ ...x, model: modelName(x.model) })) })), runs: runs.map(view), run, prints: { cases: casesPrint(cases), judge: judgePrint(id) },
    // a score only where a real AI answered; time and money as they were kept with each answer, the money reckoned by the price list
    score: run ? run.versions.map((v) => { const mine = cells.filter((c) => c.version === v), n = (w: Verdict) => mine.filter((c) => c.verdict === w).length; return { version: v, right: n('right'), wrong: n('wrong'), none: n('none'), of: mine.length, ms: mine.reduce((t, c) => t + (c.ms || 0), 0), usd: mine.reduce((t, c) => t + (c.usd || 0), 0), scored: run.real && run.way !== 'recorded' && mine.some((c) => c.mode && c.mode !== 'stand-in' && c.mode !== 'recorded') }; }) : [],
    each: { calls: cases.length, usd: real && price ? cases.length * costOf(price, 2400, 1200) : 0 } }; // of one version in one round; a guess of what a call sends and brings, said as an estimate
}
export function startMeasure(context: AppContext, user: User, body: { agent?: unknown; versions?: unknown; rounds?: unknown }) {
  const { db } = context, id = String(body.agent ?? ''), exam = examOf(db, id), rounds = [1, 2, 3].includes(Number(body.rounds)) ? Number(body.rounds) : 1, route = wayOf(context);
  if (!exam.length) throw new Refusal('agent นี้ยังไม่มีข้อสอบ', 404);
  const versions = (Array.isArray(body.versions) ? [...new Set(body.versions.map(Number))] : [versionFor(db, id)]).slice(0, 2).sort((a, b) => a - b), agents = versions.map((v) => agentAt(db, id, v));
  if (!agents.length) throw new Refusal('เลือกรุ่นที่จะวัดก่อน');
  if (alive.size) throw new Refusal('กำลังวัดอยู่ รอให้เสร็จหรือกดหยุดก่อน', 409);
  const run = newId('M'), setup: Setup = { versions, rounds, way: routeId(route), model: isReal(route) ? agents.at(-1)!.model ?? JOB_MODEL : null, cases: casesPrint(exam), judge: judgePrint(id) };
  db.prepare("INSERT INTO app_agent_measures (id, agent, setup, state, run_by, run_at) VALUES (?, ?, ?, 'running', ?, ?)").run(run, id, JSON.stringify(setup), user.id, nowIso());
  alive.add(run);
  void (async () => {
    const add = db.prepare('INSERT INTO app_agent_measure_cells (measure_id, case_id, version, round, verdict, why, answer, mode, model, tokens, cost_usd, ms, at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'), end = (state: string, told = '') => db.prepare('UPDATE app_agent_measures SET state = ?, told = ?, ended_at = ? WHERE id = ?').run(state, told, nowIso(), run);
    try {
      for (let round = 1; round <= rounds; round++) for (const c of exam) for (const agent of agents) {
        await new Promise((r) => setImmediate(r)); // the app answers its pages between two cases
        if (stops.has(run)) return void end('stopped', `${user.displayName} กดหยุด ข้อที่ทำแล้วยังอยู่`);
        const began = Date.now();
        try {
          const m = await c.run(context, agent, route), a = m.ask;
          add.run(run, c.id, agent.version, round, m.verdict, m.why.slice(0, 1000), m.answer.slice(0, 4000), a?.mode ?? null, a?.model ?? null, a ? a.tokensIn + a.tokensOut : 0, a && isReal(route) ? costOf(priceForAnswer(db, a), a.tokensIn, a.tokensOut) : 0, Math.round(a?.ms ?? 0), nowIso());
        } catch (error) {
          if (!wasAsked(error) && !(error instanceof Refusal && error.status === 502)) return void end('stopped', messageOf(error)); // nobody was asked: the rest is not tried
          add.run(run, c.id, agent.version, round, 'wrong', `ไม่ได้คำตอบ: ${messageOf(error)}`, '', routeId(route), null, 0, 0, Date.now() - began, nowIso());
        }
      }
      end('done');
    } catch (error) { console.error('วัด agent ไม่สำเร็จ:', error); try { end('stopped', messageOf(error)); } catch { /* the app is closing */ } } finally { alive.delete(run); stops.delete(run); }
  })();
  return { id: run };
}
export function stopMeasure(_context: AppContext, id: unknown) {
  if (!alive.has(String(id))) throw new Refusal('การวัดนี้หยุดหรือเสร็จไปแล้ว', 409);
  stops.add(String(id));
  return { ok: true };
}
/** for tests, and for an app that closes */
export const quietMeasure = async (): Promise<void> => { while (alive.size) await new Promise((r) => setTimeout(r, 10)); };
