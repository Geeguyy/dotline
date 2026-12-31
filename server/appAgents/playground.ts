// Playground: the owner of the app tries one of the app's own agents by hand, in one version or two beside each other, also one that the app does not use yet. What goes in is what the owner
// types; nothing of a company is offered or read here, and no company sees a try. How each agent is asked and read is in tries.ts.
// Which AI answers is chosen again at every press: the stand-in of this machine, or the owner's own account. The account answers only when whoever started the app said how many calls it may make (ai/realCalls.ts).
import { meansPlain } from '../architect/means.ts';
import { shareLeft } from '../ai/realCalls.ts';
import type { User } from '../auth.ts';
import type { AppContext } from '../context.ts';
import type { Db } from '../db.ts';
import { wasAsked, type AskResult, type Route } from '../llm.ts';
import { costOf, priceForAnswer } from '../settings.ts';
import { newId, nowIso, Refusal } from '../util.ts';
import { messageOf } from '../workflow.ts';
import { agentAt, identityOf, stopOf, versionFor } from './door.ts';
import { openRun } from './trace.ts';
import { evidenceOf, writeIdentity } from '../architect/runtime.ts';
import { modelName } from './manage.ts';
import { agentOfSeat, draftOf, seatOf, setInUse, setSeen } from './sets.ts';
import { aboutOf, agentsHere, versionsOf } from './shelf.ts';
import { helpersOf, subAt, subsHere, subVersions } from './subs.ts';
import { callsAtMost, MAIN, TEAM, teamSheet, slotSheet, trySub, tryTeam, type PartView } from './whole.ts';
import { endWords, givenFor, JOB_MODEL, nextTurn, sheetOf, tryAgent, wordsOf, type Given, type Sheet, type Said, type Shown, type Thread, type Turn } from './tries.ts';

export const KEEP_DAYS = 30;
const WAYS: Record<string, Route> = { 'stand-in': { brand: 'claude', way: 'stand-in' }, account: { brand: 'claude', way: 'account' } };
const MOST_TURNS = 20, AT_ONCE = 4;
type TryRow = { id: string; agent: string; versions: string; given: string; way: string; by: string; at: string };
type TurnRow = { id: number; version: number; turn: number; message: string; given: string; thread: string | null; said: string; state: string; told: string; shown: string | null; form: string | null; sent: string | null; parts: string | null; mode: string | null; model: string | null; calls: number; tokens_in: number; tokens_out: number; cost_usd: number; ms: number; run_id: string | null };
export type Wants = { end: string; must: string[]; never: string[] };
export type Kept = { id: string; name: string; given: Given; said: Said[]; before: Thread | null; wants: Wants };

const alive = new Set<number>();
/** for tests, and for an app that closes */
export const quietTries = async (): Promise<void> => { while (alive.size) await new Promise((r) => setTimeout(r, 10)); };
/** a try is of use for a while and then only takes room: the app takes it away by itself (called with every look around, notices.ts) */
export const forgetTries = (db: Db): void => void db.prepare('DELETE FROM app_agent_tries WHERE at < ?').run(new Date(Date.now() - KEEP_DAYS * 86_400_000).toISOString());

const turnsOf = (db: Db, tryId: string): TurnRow[] => db.prepare('SELECT * FROM app_agent_try_turns WHERE try_id = ? ORDER BY version, turn').all(tryId) as TurnRow[];
const rowOf = (db: Db, id: unknown): TryRow => { const r = db.prepare('SELECT app_agent_tries.*, users.display_name AS by FROM app_agent_tries JOIN users ON users.id = by_user WHERE app_agent_tries.id = ?').get(String(id)) as TryRow | undefined; if (!r) throw new Refusal('ไม่พบการลองนี้ อาจเกิน 30 วันแล้ว', 404); return r; };

function viewOf(db: Db, r: TryRow) {
  const turns = turnsOf(db, r.id).map((t) => { const gone = t.state === 'running' && !alive.has(t.id), shown = t.shown ? JSON.parse(t.shown) as Shown : null; return { version: t.version, turn: t.turn, runId: t.run_id, message: t.message, said: JSON.parse(t.said) as Said[], state: gone ? 'failed' : t.state, told: gone ? 'แอปถูกปิดระหว่างลอง ลองอีกครั้งได้' : t.told, shown, end: shown && endWords(sheetFor(db, r.agent), shown.end), form: t.form && JSON.parse(t.form), sent: t.sent && JSON.parse(t.sent), parts: t.parts && JSON.parse(t.parts), mode: t.mode, model: modelName(t.model), calls: t.calls, tokens: t.tokens_in + t.tokens_out, usd: t.cost_usd, ms: t.ms }; });
  return { id: r.id, given: JSON.parse(r.given) as Given, way: r.way, by: r.by, at: r.at, versions: (JSON.parse(r.versions) as number[]).map((version) => ({ version, turns: turns.filter((t) => t.version === version) })) };
}

/** whoever one can talk to: a whole team, one of the eight, a subagent */
const sheetFor = (db: Db, id: string): Sheet | null => { if (id === TEAM) return teamSheet(); const own = sheetOf(id); if (own) return own; const sub = subVersions(db, id).at(-1); return sub ? slotSheet(sub) : null; };
const mustTalk = (db: Db, id: string): Sheet => { const s = sheetFor(db, id); if (!s) throw new Refusal('agent นี้ยังลองที่นี่ไม่ได้', 404); return s; };
const helpWords = (n: number): string => (n ? `Architect + ${n} ผู้ช่วย` : 'Architect'), orderWords = (n: number): string => (n ? 'ทำตามลำดับ' : 'ทำคนเดียว');

/** agents to talk to. A team works as it stands on the map, in the draft when there is one; the others in the version one picks: what the app uses, and beside it those that are not in use */
export async function playground(context: AppContext, query: URLSearchParams) {
  const { db } = context, eight = agentsHere().filter((a) => sheetOf(a.id)), subs = subsHere(db), known = [TEAM, ...eight.map((a) => a.id), ...subs.map((s) => s.id)], asked = query.get('agent') ?? '', id = known.includes(asked) ? asked : TEAM, sheet = mustTalk(db, id), about = aboutOf(id), sub = subs.find((s) => s.id === id), set = setSeen(db), helpers = helpersOf(db, set, stopOf), wanted = query.get('try'), account = await context.llm.status(WAYS.account), left = shareLeft(context.config, WAYS.account.brand);
  forgetTries(db);
  const n = Object.keys(helpers).length, used = (a: string) => Object.values(set.slots ?? {}).find((x) => x.agent === a)?.version ?? null, versions = id === TEAM ? [] : about ? versionsOf(db, id) : sub!.versions, inUse = id === TEAM ? 0 : about ? versionFor(db, id) : used(id) ?? versions.at(-1)!.version;
  const tries = db.prepare('SELECT app_agent_tries.*, users.display_name AS by, (SELECT message FROM app_agent_try_turns WHERE try_id = app_agent_tries.id ORDER BY turn LIMIT 1) AS first FROM app_agent_tries JOIN users ON users.id = by_user WHERE agent = ? ORDER BY at DESC, app_agent_tries.rowid DESC LIMIT 12').all(id) as (TryRow & { first: string | null })[];
  return {
    teams: [{ id: TEAM, name: helpWords(n), more: orderWords(n) }, { id: null, name: 'Orchestrator', more: 'ยังไม่มา' }],
    agents: [...eight.map((a) => ({ id: a.id, name: a.name, inUse: versionFor(db, a.id), others: versionsOf(db, a.id).map((v) => v.version).filter((v) => v !== versionFor(db, a.id)), idle: false })), ...subs.map((s) => ({ id: s.id, name: s.card.name, inUse: used(s.id) ?? s.versions.at(-1)!.version, others: s.versions.map((v) => v.version).filter((v) => v !== (used(s.id) ?? s.versions.at(-1)!.version)), idle: used(s.id) === null }))],
    agent: { id, name: id === TEAM ? helpWords(n) : about?.name ?? sub!.card.name, team: id === TEAM, order: orderWords(n), helpers: n, calls: id === TEAM ? callsAtMost(n) : 1, hello: sheet.hello, look: sheet.look, doing: sheet.doing, write: sheet.write, mends: sheet.mends === true, says: sheet.says, examples: sheet.examples, fields: sheet.fields.filter((f) => f.id !== sheet.says), ends: sheet.ends, keeps: Boolean(about), inUse, seen: id === TEAM ? 0 : about ? seatOf(set, id).version : inUse, versions: versions.map((v) => ({ version: v.version, changed: v.changed, model: modelName(v.model ?? JOB_MODEL), effort: v.effort, stopped: Boolean(stopOf(db, id, v.version)) })) },
    account: account.ok ? { ok: true, left: left.ok ? left.left : null, reason: null } : { ok: false, left: null, reason: account.reason },
    tries: tries.map((r) => ({ id: r.id, at: r.at, by: r.by, way: r.way, versions: JSON.parse(r.versions) as number[], first: r.first ?? '' })),
    shown: wanted ? viewOf(db, rowOf(db, wanted)) : null, cases: about ? casesOf(db, id).length : 0, days: KEEP_DAYS,
  };
}

function run(context: AppContext, r: { id: string; agent: string; way: string }, version: number, turn: number, message: string, t: Turn): void {
  const { db } = context, whole = r.agent === TEAM, seen = setSeen(db), helpers = whole ? Object.keys(helpersOf(db, seen, stopOf)).length : 0, by = (db.prepare('SELECT by_user FROM app_agent_tries WHERE id = ?').get(r.id) as { by_user: number } | undefined)?.by_user ?? null;
  // the number of the set in use, only when that set would have answered the same: the whole team with no draft waiting, or this agent in the version that works there. A draft or a version chosen by hand has none
  const used = setInUse(db), works = (id: string, v: number) => { const seat = seatOf(used.set, id); return agentOfSeat(id, seat) === id && seat.version === v && !seat.off && !seat.gone; };
  const set = (whole ? !draftOf(db) && works(MAIN, seatOf(used.set, MAIN).version) : aboutOf(r.agent) ? works(r.agent, version) : Object.values(helpersOf(db, used.set, stopOf)).some((x) => x.agent.id === r.agent && x.agent.version === version)) ? used.version : null;
  // the trace of this turn: the owner's own try, so its words are the owner's to read (trace.ts)
  const open = openRun(db, { place: 'playground', company: null, project: null, by, agent: whole ? MAIN : r.agent, version: whole ? seatOf(seen, MAIN).version : version, team: helpers ? setInUse(db).version : null, set, evidence: WAYS[r.way].way === 'stand-in' ? 'simulated' : 'live' }), traced = whole || r.agent === MAIN;
  const id = Number(db.prepare("INSERT INTO app_agent_try_turns (try_id, version, turn, message, given, thread, said, state, at, run_id) VALUES (?, ?, ?, ?, ?, ?, ?, 'running', ?, ?)").run(r.id, version, turn, message, JSON.stringify(t.given), t.before && JSON.stringify(t.before), JSON.stringify(t.said), nowIso(), open.id).lastInsertRowid), began = Date.now(), asks: AskResult[] = [];
  alive.add(id);
  const end = (state: string, told: string, more: { shown?: Shown; form?: unknown; sent?: unknown; calls: number }): void => {
    const sum = (f: (a: AskResult) => number) => asks.reduce((n, a) => n + f(a), 0), got = asks.at(-1), real = got && got.mode !== 'stand-in';
    db.prepare('UPDATE app_agent_try_turns SET state = ?, told = ?, shown = ?, form = ?, sent = ?, mode = ?, model = ?, calls = ?, tokens_in = ?, tokens_out = ?, cost_usd = ?, ms = ? WHERE id = ?').run(state, told, more.shown ? JSON.stringify(more.shown) : null, more.form ? JSON.stringify(more.form) : null, more.sent ? JSON.stringify(more.sent) : null,
      got?.mode ?? null, real ? got.model : null, more.calls, sum((a) => a.tokensIn), sum((a) => a.tokensOut), real ? sum((a) => costOf(priceForAnswer(db, a), a.tokensIn, a.tokensOut)) : 0, Date.now() - began, id);
  };
  // the Architect says its own steps through its runtime; any other agent's question is one step, said when it came back
  const heard = (a: AskResult) => { asks.push(a); if (!traced) open.trace.add({ kind: 'agent', name: r.agent, agent: r.agent, version, model: a.mode === 'stand-in' ? null : a.model, evidence: evidenceOf(a.mode), state: 'done', input: a.sent ? `${a.sent.system}\n\n${a.sent.prompt}` : null, output: JSON.stringify(a.answer), ms: Math.round(a.ms), tokensIn: a.tokensIn, tokensOut: a.tokensOut }); }, parts = (all: PartView[]) => void db.prepare('UPDATE app_agent_try_turns SET parts = ? WHERE id = ?').run(JSON.stringify(all), id), route = WAYS[r.way];
  const did = (who: { agent: string; version: number }[]) => void db.prepare('UPDATE app_agent_try_turns SET who = ? WHERE id = ?').run(JSON.stringify(who), id);
  const work = async () => {
    // who answers, as CONTRACT.md 9 says it, first in the trace: the set seen here, or this one version in its seat
    const evidence = WAYS[r.way].way === 'stand-in' ? 'simulated' as const : 'live' as const;
    if (r.agent === TEAM) { const set = setSeen(db), main = agentAt(db, MAIN, seatOf(set, MAIN).version); writeIdentity(open.trace, main, identityOf(db, MAIN, { set, evidence })); const all = await tryTeam(context.llm, route, main, aboutOf(MAIN)!.name, helpersOf(db, set, stopOf), setInUse(db).version, t, parts, heard, open.trace, meansPlain(context.config)); parts(all.parts); did(all.parts.length ? all.parts.filter((p) => p.state === 'done' && p.agent).map((p) => ({ agent: p.agent!, version: p.version! })) : [{ agent: MAIN, version: main.version }]); return all; }
    const agent = agentAt(db, r.agent, version), seen = setSeen(db); did([{ agent: r.agent, version }]);
    if (aboutOf(r.agent)) writeIdentity(open.trace, agent, identityOf(db, r.agent, { set: { ...seen, agents: { ...seen.agents, [r.agent]: { ...seatOf(seen, r.agent), version } } }, evidence })); return aboutOf(r.agent) ? tryAgent(context.llm, route, agent, t, heard, open.trace, meansPlain(context.config)) : trySub(context.llm, route, subAt(db, r.agent, version), t, heard);
  };
  void work()
    .then((got) => { end('done', '', { shown: got.shown, form: got.form, sent: got.sent, calls: asks.length }); open.finish('done'); })
    // an answer that code could not use is shown too: that is what the owner came to see
    .catch((error) => { end('failed', messageOf(error), { form: asks.at(-1)?.answer, sent: asks.at(-1)?.sent, calls: asks.length || (wasAsked(error) ? 1 : 0) }); open.finish('failed', messageOf(error)); })
    .catch((error) => console.error('เก็บผลของ Playground ไม่สำเร็จ:', error)).finally(() => alive.delete(id));
}
/** talks: how many at the same time · calls: how many questions this press may ask of a real AI at most, held against what is left before the first goes out */
const mayAsk = async (context: AppContext, way: string, talks: number, calls: number): Promise<void> => {
  if (!Object.hasOwn(WAYS, way)) throw new Refusal('เลือกก่อนว่าให้ใครตอบ');
  if (alive.size + talks > AT_ONCE) throw new Refusal('กำลังตอบอยู่ รอให้เสร็จก่อน', 409);
  const at = await context.llm.status(WAYS[way]); if (!at.ok) throw new Refusal(`ใช้ AI จริงไม่ได้ตอนนี้: ${at.reason}`, 409);
  const left = shareLeft(context.config, WAYS[way].brand); if (way === 'account' && left.ok && left.left < calls) throw new Refusal(`หนึ่งข้อความอาจเรียก AI ถึง ${calls} ครั้ง แต่เหลือ ${left.left} ครั้ง`, 409);
};
/** what of a company the agent sees beside the message: what the owner put there, else what the test company has */
function seenFor(sheet: Sheet, raw: unknown): Given {
  const from = raw && typeof raw === 'object' ? raw as Record<string, unknown> : {};
  return Object.fromEntries(sheet.fields.filter((f) => f.id !== sheet.says).map((f) => [f.id, typeof from[f.id] === 'string' ? from[f.id] as string : f.example]));
}
const wordsIn = (message: unknown): string => { const m = String(message ?? '').replaceAll('\r\n', '\n').trim(); if (!m) throw new Refusal('พิมพ์ข้อความก่อน'); if ([...m].length > 8000) throw new Refusal('ข้อความยาวเกิน 8,000 ตัวอักษร', 413); return m; };

/** a new conversation begins with its first message */
export async function startTry(context: AppContext, user: User, body: { agent?: unknown; versions?: unknown; given?: unknown; way?: unknown; message?: unknown }) {
  const { db } = context, id = String(body.agent ?? ''), sheet = mustTalk(db, id), seen = seenFor(sheet, body.given), message = wordsIn(body.message), way = String(body.way ?? 'stand-in'), set = setSeen(db), whole = id === TEAM, chosen = !whole && Array.isArray(body.versions), asked = chosen ? [...new Set((body.versions as unknown[]).map(Number))].sort((a, b) => a - b) : [whole ? 0 : aboutOf(id) ? seatOf(set, id).version : subVersions(db, id).at(-1)!.version];
  const first = nextTurn(sheet, seen, message, []); first.given = givenFor(sheet, first.given);
  if (!asked.length || asked.length > 2) throw new Refusal('เลือกหนึ่งหรือสองรุ่น');
  if (!whole) for (const v of asked) agentAt(db, id, v);
  // tried as it stands on the map: one that is off or taken out there answers nobody
  const stands = whole ? MAIN : id; if (!chosen && aboutOf(stands)) { const seat = seatOf(set, stands); if (seat.gone || seat.off) throw new Refusal(`${aboutOf(stands)!.name} ${seat.gone ? 'ถูกเอาออก' : 'ปิดอยู่'}บนผัง`, 409); }
  await mayAsk(context, way, asked.length, whole ? callsAtMost(Object.keys(helpersOf(db, set, stopOf)).length) : asked.length);
  const made = newId('P'); db.prepare('INSERT INTO app_agent_tries (id, agent, versions, given, way, by_user, at) VALUES (?, ?, ?, ?, ?, ?, ?)').run(made, id, JSON.stringify(asked), JSON.stringify(seen), way, user.id, nowIso());
  for (const v of asked) run(context, { id: made, agent: id, way }, v, 1, message, first);
  return { id: made };
}
/** the next message goes to every version of the conversation: for one it may answer a question, for the other it may change a draft */
export async function sayMore(context: AppContext, id: unknown, body: { message?: unknown; given?: unknown }) {
  const { db } = context, r = rowOf(db, id), sheet = mustTalk(db, r.agent), message = wordsIn(body.message), all = turnsOf(db, r.id), versions = JSON.parse(r.versions) as number[], seen = seenFor(sheet, body.given ?? JSON.parse(r.given));
  if (all.some((t) => alive.has(t.id))) throw new Refusal('กำลังตอบอยู่ รอให้เสร็จก่อน', 409);
  if (all.length >= MOST_TURNS * versions.length) throw new Refusal('คุยเรื่องนี้ยาวแล้ว เริ่มใหม่ได้เลย', 409);
  const next = versions.map((v) => { const mine = all.filter((t) => t.version === v), t = nextTurn(sheet, seen, message, mine.map((x) => ({ state: x.state, given: JSON.parse(x.given), said: JSON.parse(x.said), form: x.form ? JSON.parse(x.form) : null, shown: x.shown ? JSON.parse(x.shown) : null }))); t.given = givenFor(sheet, t.given); return { v, turn: (mine.at(-1)?.turn ?? 0) + 1, t }; });
  await mayAsk(context, r.way, versions.length, r.agent === TEAM ? callsAtMost(Object.keys(helpersOf(db, setSeen(db), stopOf)).length) : versions.length);
  db.prepare('UPDATE app_agent_tries SET given = ? WHERE id = ?').run(JSON.stringify(seen), r.id);
  for (const n of next) run(context, r, n.v, n.turn, message, n.t);
  return { id: r.id };
}

// ---------- the owner's own cases ----------

type CaseRow = { id: string; name: string; given: string; said: string; before: string | null; wants: string };
export const casesOf = (db: Db, agent: string): Kept[] => (db.prepare('SELECT * FROM app_agent_cases WHERE agent = ? AND gone_at IS NULL ORDER BY kept_at, rowid').all(agent) as CaseRow[]).map((c) => ({ id: c.id, name: c.name, given: JSON.parse(c.given), said: JSON.parse(c.said), before: c.before && JSON.parse(c.before), wants: JSON.parse(c.wants) }));
const list = (x: unknown): string[] => [...new Set((Array.isArray(x) ? x : String(x ?? '').split('\n')).map((w) => String(w).trim()).filter(Boolean))].slice(0, 12).map((w) => w.slice(0, 200));
/** what was given becomes a case of the agent, with what has to come. In the middle of a conversation the case begins there: with what was said before */
export function keepCase(context: AppContext, user: User, id: unknown, body: { version?: unknown; turn?: unknown; name?: unknown; end?: unknown; must?: unknown; never?: unknown }) {
  const { db } = context, r = rowOf(db, id), turns = turnsOf(db, r.id).filter((t) => t.version === Number(body.version)), last = body.turn === undefined ? turns.at(-1) : turns.find((t) => t.turn === Number(body.turn)), name = String(body.name ?? '').trim().slice(0, 80), wants: Wants = { end: String(body.end ?? ''), must: list(body.must), never: list(body.never) };
  if (!last) throw new Refusal('ไม่พบคำตอบนี้', 404);
  if (!aboutOf(r.agent)) throw new Refusal('เก็บข้อสอบได้จากการคุยทีละตัวกับ agent ของแอปก่อน', 409);
  if (!name) throw new Refusal('ตั้งชื่อข้อสอบก่อน');
  if (!sheetOf(r.agent)!.ends.some(([e]) => e === wants.end)) throw new Refusal('เลือกก่อนว่าต้องจบแบบไหน');
  if (casesOf(db, r.agent).some((c) => c.name === name)) throw new Refusal('มีข้อสอบชื่อนี้แล้ว ใช้ชื่ออื่น', 409);
  db.prepare('INSERT INTO app_agent_cases (id, agent, name, given, said, before, wants, kept_by, kept_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)').run(newId('K'), r.agent, name, last.given, last.said, last.thread, JSON.stringify(wants), user.id, nowIso());
  return { agent: r.agent, cases: casesOf(db, r.agent).length };
}
export function dropCase(context: AppContext, id: unknown) {
  if (!Number(context.db.prepare('UPDATE app_agent_cases SET gone_at = ? WHERE id = ? AND gone_at IS NULL').run(nowIso(), String(id)).changes)) throw new Refusal('ไม่พบข้อสอบนี้', 404);
  return { ok: true };
}
export const wantsWords = (agent: string, w: Wants): string => [`ต้อง${endWords(sheetOf(agent), w.end)}`, w.must.length ? `มีคำว่า ${w.must.join(', ')}` : '', w.never.length ? `ไม่มีคำว่า ${w.never.join(', ')}` : ''].filter(Boolean).join(' · ');
/** by code alone: how it ended, and the words; [] = right · null = nobody judged, so there is nothing to hold against it */
export function wrongFor(agent: string, w: Wants, s: Shown): string[] | null {
  if (s.end === 'none') return null;
  const read = wordsOf(s).toLowerCase(), has = (x: string) => read.includes(x.toLowerCase()), lost = w.must.filter((x) => !has(x)), had = w.never.filter(has);
  return [s.end === w.end ? '' : `ต้อง${endWords(sheetOf(agent), w.end)} แต่${endWords(sheetOf(agent), s.end)}`, lost.length ? `ไม่มีคำว่า ${lost.join(', ')}` : '', had.length ? `มีคำว่า ${had.join(', ')}` : ''].filter(Boolean);
}
