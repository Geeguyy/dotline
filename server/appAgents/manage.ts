// Agent of the owner of the app: the map of the app's own agents, what waits in the draft, and the presses. A change goes into the draft; ใช้ทั้งแอป puts the whole draft in use for everybody at once, and an
// earlier set is brought back the same way (sets.ts). Stopping a version for safety is beside all that and works at once.
// Counts and names of companies only: no project, no person of a company, no word of a company goes out here.
import type { User } from '../auth.ts';
import { claudeCatalog } from '../ai/catalog.ts';
import type { AppContext } from '../context.ts';
import { inTransaction, type Db } from '../db.ts';
import { sentence } from '../reviews.ts';
import { nowIso, Refusal } from '../util.ts';
import { stopOf } from './door.ts';
import { holdersOf } from './holders.ts';
import { evidenceWords, modelsHeld, packs, wrongOrders, wrongSettings } from './inbox.ts';
import { draftOf, movedBetween, planOf, seatOf, setAt, setInUse, setSeen, slotsMoved, slotsOfPlan, teamMoved, tidy, usesOf, type AgentSet, type Moved, type Seat, type SlotMoved, type SlotSeat } from './sets.ts';
import { CEILING_OF_TEAM, defaultTeam, KIND_OF, MOST_ROUNDS, mostCalls, orderOf, teamProblems, WHENS, type Position, type PositionKind, type TeamPlan, type When } from './slots.ts';
import { aboutOf, agentsHere, MAP, printOf as printOfVersion, roleVersions, versionsOf, type About, type Agent } from './shelf.ts';
import { lastExam } from './measure.ts';
import { labProofOf, labProofWords, whyNotActivate, type LabProof } from './link/marks.ts';
import { slotOf } from './slots.ts';
import { anyVersions, nameHere, SUB_ID, subAt, subsHere, subVersions, whyNotSlot } from './subs.ts';

const DAY = 86_400_000, DAYS = 30;
type Company = { id: string; name: string };
const companiesOf = (db: Db): Company[] => db.prepare("SELECT id, name FROM companies WHERE status = 'active' ORDER BY created_at, rowid").all() as Company[];
export const modelName = (model: string | null): string | null => (model ? claudeCatalog().models.find((m) => m.id === model)?.name ?? model : null);
const mustKnow = (id: unknown): About => { const a = aboutOf(String(id)); if (!a) throw new Refusal('ไม่พบ agent นี้', 404); return a; };
const nameOf = (id: string): string => aboutOf(id)?.name ?? id;

// ---------- how much, how often it failed, what it cost ----------

/** real: calls a real AI answered or should have · other: replayed, or by the stand-in of this machine, which cost nothing and prove nothing */
export type Sums = { calls: number; failed: number; real: number; other: number; usd: number; ms: number | null };
const SUMS = `COUNT(*) AS calls, COALESCE(SUM(ok = 0), 0) AS failed, COALESCE(SUM(mode NOT IN ('recorded', 'stand-in')), 0) AS real, COALESCE(SUM(mode IN ('recorded', 'stand-in')), 0) AS other, COALESCE(SUM(cost_usd), 0) AS usd, CAST(AVG(CASE WHEN ok = 1 AND mode NOT IN ('recorded', 'stand-in') THEN ms END) AS INTEGER) AS ms`;
export const sumsOf = (db: Db, agent: string, from: string, where = 'company_id IS NOT NULL', ...values: (string | number)[]): Sums => ({ ...db.prepare(`SELECT ${SUMS} FROM app_agent_calls WHERE agent = ? AND at >= ? AND ${where}`).get(agent, from, ...values) as Sums });
/** the main agent with everybody who stood in its slots: what a company pays for one draft */
export const teamSums = (db: Db, main: string, from: string, company: string): Sums => ({ ...db.prepare(`SELECT ${SUMS} FROM app_agent_calls WHERE (agent = ? OR slot IS NOT NULL) AND at >= ? AND company_id = ?`).get(main, from, company) as Sums });
export const daysAgo = (n: number): string => { const d = new Date(Date.now() - (n - 1) * DAY); d.setHours(0, 0, 0, 0); return d.toISOString(); };
/** day by day, with the days on which another version began */
function seriesOf(db: Db, agent: string, began: { at: string; version: number }[]) {
  const dayOf = (ms: number) => new Date(ms).toLocaleDateString('sv-SE'), first = Date.parse(daysAgo(DAYS)), rows = db.prepare('SELECT at, ok, cost_usd AS usd FROM app_agent_calls WHERE agent = ? AND at >= ? AND company_id IS NOT NULL').all(agent, new Date(first).toISOString()) as { at: string; ok: number; usd: number }[];
  return Array.from({ length: DAYS }, (_, i) => { const day = dayOf(first + i * DAY + DAY / 2), mine = rows.filter((r) => dayOf(Date.parse(r.at)) === day); return { day, calls: mine.length, failed: mine.filter((r) => !r.ok).length, usd: mine.reduce((n, r) => n + r.usd, 0), versions: [...new Set(began.filter((b) => dayOf(Date.parse(b.at)) === day).map((b) => b.version))] }; });
}

// ---------- was a version tried, and how did it do ----------

/** tried: by hand or on the exam, whoever answered · real: a real AI answered · score: the last exam a real AI sat, or null. What the stand-in answered is no score · lab: with no score here, what Lab measured of the same bytes with a real AI */
export type Proof = { tried: boolean; real: boolean; score: { right: number; of: number } | null; lab: LabProof | null };
export function proofOf(db: Db, id: string, version: number): Proof {
  const runs = (db.prepare("SELECT id, setup FROM app_agent_measures WHERE agent = ? AND state = 'done' ORDER BY run_at DESC, rowid DESC").all(id) as { id: string; setup: string }[]).map((r) => ({ id: r.id, ...JSON.parse(r.setup) as { versions: number[]; way: string } })).filter((r) => r.versions.includes(version)), exam = runs.find((r) => r.way !== 'stand-in' && r.way !== 'recorded');
  const hand = db.prepare("SELECT COUNT(*) AS n, COALESCE(SUM(mode <> 'stand-in'), 0) AS real FROM app_agent_try_turns WHERE state = 'done' AND EXISTS (SELECT 1 FROM json_each(who) AS w WHERE w.value ->> 'agent' = ? AND w.value ->> 'version' = ?)").get(id, version) as { n: number; real: number };
  const score = exam ? db.prepare("SELECT COALESCE(SUM(verdict = 'right'), 0) AS right, COUNT(*) AS 'of' FROM app_agent_measure_cells WHERE measure_id = ? AND version = ?").get(exam.id, version) as { right: number; of: number } : null;
  return { tried: runs.length > 0 || hand.n > 0, real: Boolean(exam) || hand.real > 0, score: score?.of ? { ...score } : null, lab: score?.of ? null : labProofOf(db, id, version) };
}

// ---------- the map ----------

const seatWords = (s: Seat): string => { const v = `${s.agent ? `${s.agent} ` : ''}รุ่น ${s.version}`; return s.gone ? 'เอาออก' : s.off ? `${v} ปิดอยู่` : v; };
const movedWords = (m: Moved): string => (m.now.gone && !m.was.gone ? `เอา ${nameOf(m.agent)} ออก` : m.was.gone && !m.now.gone ? `เอา ${nameOf(m.agent)} กลับมา ${seatWords(m.now)}` : m.was.version === m.now.version && (m.was.agent ?? m.agent) === (m.now.agent ?? m.agent) ? `${m.now.off ? 'ปิด' : 'เปิด'} ${nameOf(m.agent)}` : `${nameOf(m.agent)} ${seatWords(m.was)} → ${seatWords(m.now)}`);
const seatedWords = (db: Db, x: SlotSeat | null): string => (x ? `${nameHere(db, x.agent)} รุ่น ${x.version}` : 'Architect ทำเอง');
const slotWords = (db: Db, m: SlotMoved): string => `${slotOf(m.slot)?.name ?? m.slot}: ${seatedWords(db, m.was)} → ${seatedWords(db, m.now)}`;
/** a slot whose subagent was never talked to */
const slotUntried = (db: Db, m: SlotMoved): boolean => Boolean(m.now) && !proofOf(db, m.now!.agent, m.now!.version).tried;
/** another version comes into use that no real AI ever sat an exam with: said before ใช้ทั้งแอป, and ticked */
const comes = (m: Moved): boolean => !m.now.gone && !m.now.off && (m.now.version !== m.was.version || (m.now.agent ?? m.agent) !== (m.was.agent ?? m.agent));
/** of the agent that sits there, which may have another id than the role */
const proofOfMoved = (db: Db, m: Moved): Proof => proofOf(db, m.now.agent ?? m.agent, m.now.version);
const unexamined = (db: Db, m: Moved): boolean => comes(m) && !proofOfMoved(db, m).score;
/** what a press will do that nobody sees on the map: said before it, never after */
function stopsBy(context: AppContext, m: Moved): string | null {
  const a = aboutOf(m.agent)!, held = a.kind === 'job' ? holdersOf(context).filter((h) => h.agent === a.id && h.live).length : 0;
  if (m.now.gone && !m.was.gone) return a.kind === 'job' ? `workflow ใหม่ใช้ "${a.name}" ไม่ได้${held ? ` ${held} workflow ที่อนุมัติแล้วใช้ต่อ` : ''}` : `หายไปจาก "${a.where}" ทุกบริษัท`;
  if (m.now.off && !m.was.off) return a.kind === 'job' ? `งานที่ต้องใช้ "${a.name}" จะส่งให้คนอ่านแทน${held ? ` ${held} workflow ใช้อยู่` : ''}` : `ใช้ไม่ได้ที่ "${a.where}" ทุกบริษัท`;
  return a.kind === 'job' && m.now.version !== m.was.version && held ? `${held} workflow ที่อนุมัติแล้วใช้รุ่นเดิมต่อ จนกว่าผู้สร้างจะเลือกรุ่นใหม่` : null;
}

export function mapPage(context: AppContext) {
  const { db } = context, now = setInUse(db), draft = draftOf(db), seen = draft?.set ?? now.set, waiting = packs(context).filter((p) => !p.taken), uses = usesOf(db), from = daysAgo(DAYS), placed = new Set(MAP.flatMap((r) => r.spots.map((s) => s.agent)));
  const node = (a: About, does: string, main = false) => {
    const seat = seatOf(seen, a.id), all = versionsOf(db, a.id), newest = all.findLast((v) => v.from !== 'hand')!.version, used = new Set([1, ...uses.flatMap((u) => u.moved.filter((m) => m.agent === a.id).map((m) => m.now.version))]), stop = stopOf(db, a.id, seat.version), pack = waiting.find((p) => p.agent === a.id && p.whole);
    return { agent: a.id, name: a.name, kind: a.kind, main, does, version: seat.version, using: seatOf(now.set, a.id).version, off: seat.off === true, gone: seat.gone === true, stopped: stop?.why ?? null, changed: movedBetween(now.set, seen).some((m) => m.agent === a.id), proof: proofOf(db, seat.agent ?? a.id, seat.version),
      // a version from the lab that nobody used yet, or one that waits at the door. What the owner wrote needs no word: they were there
      fresh: newest > seat.version && !used.has(newest) ? newest : pack && pack.version! > seat.version ? pack.version! : null, sums: sumsOf(db, a.id, from),
      where: a.where, reads: a.reads, ifOff: stopsBy(context, { agent: a.id, was: { version: 1 }, now: { version: 1, off: true } }), ifGone: stopsBy(context, { agent: a.id, was: { version: 1 }, now: { version: 1, gone: true } }),
      versions: [...all].reverse().map((v) => ({ version: v.version, changed: v.version === 1 ? 'มากับแอป' : v.changed, from: v.from, example: v.example === true, inUse: seatOf(now.set, a.id).version === v.version, stopped: Boolean(stopOf(db, a.id, v.version)), proof: proofOf(db, a.id, v.version) })) };
  };
  const subs = subsHere(db), slotChanged = new Set(slotsMoved(now.set, seen).map((m) => m.slot));
  /** a part of the main agent's work: who does it, and everybody who could, each with how it did */
  const slotNode = (id: string, does: string) => {
    const s = slotOf(id)!, at = seen.slots?.[id] ?? null, fits = subs.map((x) => ({ agent: x.id, name: x.card.name, does: x.card.does, versions: [...x.versions].reverse().filter((v) => !whyNotSlot(v, id)).map((v) => ({ version: v.version, changed: v.changed, from: v.from, example: v.example === true, stopped: Boolean(stopOf(db, x.id, v.version)), inUse: now.set.slots?.[id]?.agent === x.id && now.set.slots[id].version === v.version, proof: proofOf(db, x.id, v.version) })) })).filter((x) => x.versions.length), mine = at ? fits.find((x) => x.agent === at.agent) : null;
    const used = now.set.slots?.[id] ?? null;
    return { slot: id, company: false as const, name: s.name, does, given: s.given, gives: s.gives, closed: s.closed ?? null, changed: slotChanged.has(id), using: used ? { name: nameHere(db, used.agent), version: used.version } : null, who: at && mine ? { agent: at.agent, name: mine.name, version: at.version, proof: proofOf(db, at.agent, at.version), stopped: stopOf(db, at.agent, at.version)?.why ?? null } : null, fits };
  };
  const rows = MAP.map((r) => ({ id: r.id, name: r.name, flow: r.flow, cols: r.cols, from: r.from ?? null, to: r.to ?? null, back: r.back ?? null, nodes: ([...r.spots, ...(MAP.findLast((x) => x.kind === r.kind) === r ? agentsHere().filter((a) => a.kind === r.kind && !placed.has(a.id)).map((a) => ({ agent: a.id, does: a.does })) : [])]
    .map((s) => (s.agent ? node(aboutOf(s.agent)!, s.does, 'main' in s && s.main === true) : 'slot' in s && s.slot ? slotNode(s.slot, s.does) : { slot: null, company: true, name: 'name' in s ? s.name : '', does: s.does })) as (ReturnType<typeof node> | ReturnType<typeof slotNode> | { slot: null; company: true; name?: string; does: string })[]).filter((n) => !('agent' in n) || !n.gone || n.changed) }));
  const nodes = rows.flatMap((r) => r.nodes), mine = nodes.filter((n): n is ReturnType<typeof node> => 'agent' in n), slots = nodes.filter((n): n is ReturnType<typeof slotNode> => 'slot' in n && n.slot !== null), working = mine.filter((n) => !n.off && !n.gone && !n.stopped).length + slots.filter((n) => n.who && !n.who.stopped).length, needs: { words: string; agent: string | null; to: string }[] = [];
  for (const n of mine) if (n.stopped) needs.push({ words: `${n.name} รุ่น ${n.version} หยุดอยู่`, agent: n.agent, to: 'node' });
  for (const n of mine) if (n.sums.calls >= 10 && n.sums.failed / n.sums.calls >= 0.2) needs.push({ words: `${n.name} ไม่ได้คำตอบ ${n.sums.failed} จาก ${n.sums.calls} ครั้ง`, agent: n.agent, to: 'node' });
  if (waiting.length) needs.push({ words: `มีรุ่นใหม่รอ import ${waiting.length} ตัว`, agent: null, to: 'inbox' });
  for (const n of mine) if (n.fresh && !waiting.some((p) => p.whole && p.agent === n.agent)) needs.push({ words: `${n.name} มีรุ่น ${n.fresh} ที่ยังไม่ได้ใช้`, agent: n.agent, to: 'node' });
  const moved = movedBetween(now.set, seen);
  return { rows, working, empty: slots.filter((n) => !n.who).length, helpers: slots.filter((n) => n.who).length, needs, days: DAYS, store: agentsHere().filter((a) => seatOf(seen, a.id).gone).map((a) => ({ id: a.id, name: a.name, version: seatOf(seen, a.id).version })),
    set: { version: now.version, at: uses[0]?.at ?? null, by: uses[0]?.by ?? null }, draft: draft ? { by: draft.by, at: draft.at, old: draft.base !== now.version, print: printOf(draft.set), changes: [...moved.map((m) => ({ agent: m.agent as string | null, slot: null as string | null, words: movedWords(m), stops: stopsBy(context, m), untried: comes(m) && !proofOfMoved(db, m).tried, unexamined: unexamined(db, m), lab: unexamined(db, m) ? proofOfMoved(db, m).lab : null })), ...slotsMoved(now.set, seen).map((m) => ({ agent: m.now?.agent ?? null, slot: m.slot, words: slotWords(db, m), stops: null, untried: slotUntried(db, m), unexamined: Boolean(m.now) && !proofOf(db, m.now!.agent, m.now!.version).score, lab: m.now ? proofOf(db, m.now.agent, m.now.version).lab : null })), ...teamWords(db, now.set, seen).map((words) => ({ agent: null, slot: null, team: true, words, stops: null, untried: false, unexamined: false, lab: null as LabProof | null })), ...teamBlind(db, now.set, seen).map((p) => ({ agent: p.agent, slot: p.id, team: true, words: `"${p.name || p.id}": ${nameHere(db, p.agent!)} รุ่น ${p.version}`, stops: null, untried: !proofOf(db, p.agent!, p.version!).tried, unexamined: true, lab: proofOf(db, p.agent!, p.version!).lab }))] } : null,
    team: teamView(db, now.set, seen),
    // the sets there were, newest first: each with what it is beside the one in use, so that going back is read before it is pressed
    sets: [...new Map<number, { version: number; by: string | null; at: string | null }>([...uses.map((u): [number, { version: number; by: string | null; at: string | null }] => [u.version, u]).reverse(), [1, { version: 1, by: null, at: null }]]).values()].filter((u) => u.version !== now.version).sort((a, b) => b.version - a.version).slice(0, 20).map((u) => ({ version: u.version, by: u.by, at: u.at, changes: [...movedBetween(now.set, setAt(db, u.version)!).map(movedWords), ...slotsMoved(now.set, setAt(db, u.version)!).map((m) => slotWords(db, m)), ...teamWords(db, now.set, setAt(db, u.version)!)] })) };
}
const printOf = (set: AgentSet): string => JSON.stringify(tidy(set));
/** tools or skills a version names, by name; a version names none today, and then the page says none */
const listOf = (v: Agent, key: 'tools' | 'skills'): string[] => { const x = (v as Agent & Record<string, unknown>)[key]; return Array.isArray(x) ? x.map((t) => (typeof t === 'string' ? t : String((t as { name?: unknown })?.name ?? ''))).filter(Boolean) : []; };

// ---------- one agent: its orders, versions, use, history ----------

/** a subagent as the page of an agent shows it. kind sub: it works where its slot is */
type Shown = Omit<About, 'kind'> & { kind: About['kind'] | 'sub'; slots?: { id: string; name: string }[] };
function shownOf(db: Db, id: unknown): Shown {
  const a = aboutOf(String(id)); if (a) return a;
  const sub = subVersions(db, String(id)).at(-1); if (!sub) throw new Refusal('ไม่พบ agent นี้', 404);
  const slots = Object.keys(sub.slots).map((s) => ({ id: s, name: slotOf(s)?.name ?? s }));
  return { id: sub.id, name: sub.card.name, does: sub.card.does, reads: sub.card.reads, where: slots.map((s) => `ช่อง ${s.name}`).join(', '), kind: 'sub', order: 0, contract: 1, parts: ['system'], slots };
}
/** the seat of any agent in a set. A subagent that stands in no slot has none: gone, as far as the work is concerned */
const seatIn = (set: AgentSet, about: Shown, newest: number): Seat => { if (about.kind !== 'sub') return seatOf(set, about.id); const at = Object.values(set.slots ?? {}).find((x) => x.agent === about.id); return at ? { version: at.version } : { version: newest, gone: true }; };
export function agentPage(context: AppContext, id: unknown) {
  const { db } = context, about = shownOf(db, id), all = anyVersions(db, about.id), last = all.at(-1)!.version, now = seatIn(setInUse(db).set, about, last), seen = seatIn(setSeen(db), about, last), holders = about.kind === 'job' ? holdersOf(context).filter((h) => h.agent === about.id) : [], uses = usesOf(db).flatMap((u) => u.moved.filter((m) => m.agent === about.id).map((m) => ({ ...m, at: u.at, by: u.by, back: u.back === 1, set: u.version }))), stood = usesOf(db).flatMap((u) => u.slots.filter((m) => m.was?.agent === about.id || m.now?.agent === about.id).map((m) => ({ at: u.at, by: u.by, words: `${slotWords(db, m)}${u.back ? ' (ย้อนกลับ)' : ''}` }))), pack = packs(context).find((p) => p.agent === about.id && p.whole && !p.taken);
  const versions = all.map((v) => { const held = holders.filter((h) => h.version === v.version), proof = proofOf(db, about.id, v.version);
    return { version: v.version, from: v.from, example: v.example === true, model: modelName(v.model), modelId: v.model, effort: v.effort, limits: v.limits, parts: v.parts, changed: v.changed, takenAt: v.takenAt, takenBy: v.takenBy, print: printOfVersion(v), tools: listOf(v, 'tools'), skills: listOf(v, 'skills'), ...(v.from === 'lab' ? evidenceWords(v.evidence, { kind: about.kind === 'job' ? 'job' : 'building', model: v.model, effort: v.effort }, modelsHeld(holders, about.id)) : { evidence: [], missing: [] }),
      proof, inUse: v.version === now.version && !now.gone, stop: stopOf(db, about.id, v.version), held: held.length, sums: sumsOf(db, about.id, daysAgo(DAYS), 'company_id IS NOT NULL AND version = ?', v.version) }; }), newest = versions.at(-1)!, usedOnce = new Set([1, ...uses.map((u) => u.now.version)]);
  const stops = db.prepare('SELECT version, stopped, why, users.display_name AS by, at FROM app_agent_stops JOIN users ON users.id = by_user WHERE agent = ? ORDER BY app_agent_stops.id DESC LIMIT 20').all(about.id) as { version: number; stopped: number; why: string; by: string; at: string }[];
  // whom it may hand a part of its work to: the slots of the row it leads, each with who does it in the set in use. Nobody else hands work on
  const lead = MAP.find((r) => r.spots.some((x) => x.agent === about.id && x.main)), inUse = setInUse(db).set, hands = lead ? lead.spots.filter((x) => x.slot).map((x) => ({ slot: x.slot!, name: slotOf(x.slot!)?.name ?? x.slot!, who: seatedWords(db, inUse.slots?.[x.slot!] ?? null) })) : [];
  return { ...about, versions, now, seen, hands, exam: lastExam(db, about.id, now.version), sums: sumsOf(db, about.id, daysAgo(DAYS)), days: seriesOf(db, about.id, uses.filter((u) => u.now.version !== u.was.version).map((u) => ({ at: u.at, version: u.now.version }))),
    companies: companiesOf(db).map((c) => ({ name: c.name, sums: sumsOf(db, about.id, daysAgo(DAYS), 'company_id = ?', c.id) })),
    // มาถึง, import, ลองและวัดผล, ใช้ทั้งแอป: the step a new version waits at, 1 to 3; null: none is on its way
    way: about.kind === 'sub' ? null : pack ? { version: pack.version, at: 1, folder: pack.folder } : newest.version > now.version && !usedOnce.has(newest.version) ? { version: newest.version, at: newest.proof.tried ? 3 : 2, folder: null } : null,
    models: claudeCatalog().models.map((m) => ({ id: m.id, name: m.name, efforts: m.efforts })),
    log: [...stood, ...uses.map((u) => ({ at: u.at, by: u.by, words: `${movedWords(u)}${u.back ? ' (ย้อนกลับ)' : ''}` })), ...stops.map((s) => ({ at: s.at, by: s.by, words: s.stopped ? `หยุดรุ่น ${s.version}: ${s.why}` : `เลิกหยุดรุ่น ${s.version}` }))].sort((a, b) => (a.at < b.at ? 1 : -1)).slice(0, 30) };
}

// ---------- the presses: all but the last go into the draft ----------

/** a whole set as the draft, as one change (a team from a Lab, link/import.ts) */
export const putDraft = (db: Db, user: User, set: AgentSet): void => keepDraft(db, user, set);
/** what a press that puts this set in use would bring in that may not come: each in words */
function blockedIn(db: Db, now: AgentSet, next: AgentSet): string[] {
  const agents = movedBetween(now, next).filter((m) => !m.now.gone && !m.now.off && (m.now.version !== m.was.version || (m.now.agent ?? m.agent) !== (m.was.agent ?? m.agent))).map((m) => whyNotActivate(db, m.now.agent ?? m.agent, m.now.version, nameOf(m.agent)));
  const slots = slotsMoved(now, next).filter((m) => m.now).map((m) => whyNotActivate(db, m.now!.agent, m.now!.version, nameHere(db, m.now!.agent)));
  return [...agents, ...slots].filter((x): x is string => x !== null);
}
function keepDraft(db: Db, user: User, set: AgentSet): void {
  const now = setInUse(db), had = draftOf(db);
  if (!movedBetween(now.set, set).length && !slotsMoved(now.set, set).length && !teamMoved(now.set, set)) { db.prepare('DELETE FROM app_agent_set_draft').run(); return; } // back to what is in use: there is no draft
  db.prepare('INSERT INTO app_agent_set_draft (id, what, base, by_user, at) VALUES (1, ?, ?, ?, ?) ON CONFLICT (id) DO UPDATE SET what = excluded.what, by_user = excluded.by_user, at = excluded.at').run(JSON.stringify(tidy(set)), had?.base ?? now.version, user.id, nowIso());
}
/** one change of one agent: another version, off or on, out or back */
export function changeDraft(context: AppContext, user: User, body: { agent?: unknown; version?: unknown; off?: unknown; gone?: unknown; slot?: unknown; fill?: unknown }) {
  if (body.slot !== undefined) return changeSlot(context, user, String(body.slot), body);
  const about = mustKnow(body.agent), { db } = context, set = setSeen(db), seat: Seat = { ...seatOf(set, about.id) };
  // fill: an agent of another id made for this role (one from a Lab under its own id)
  if (body.fill !== undefined && body.fill !== about.id) {
    const v = Number(body.version), found = roleVersions(db, about.id).find((x) => x.id === String(body.fill) && x.version === v);
    if (!found) throw new Refusal('ไม่มีรุ่นนี้สำหรับบทบาทนี้', 404);
    const stop = stopOf(db, found.id, v); if (stop) throw new Refusal(`รุ่น ${v} หยุดอยู่: ${stop.why}`, 409);
    seat.agent = found.id; seat.version = v;
  } else if (body.version !== undefined) { const v = Number(body.version); if (!versionsOf(db, about.id).some((x) => x.version === v)) throw new Refusal('ไม่มีรุ่นนี้', 404); const stop = stopOf(db, about.id, v); if (stop) throw new Refusal(`รุ่น ${v} หยุดอยู่: ${stop.why}`, 409); seat.version = v; delete seat.agent; } // a version of its own: the role is filled by the agent of its id again
  if (typeof body.off === 'boolean') { if (body.off) seat.off = true; else delete seat.off; }
  if (typeof body.gone === 'boolean') { if (body.gone) { seat.gone = true; delete seat.off; } else delete seat.gone; }
  keepDraft(db, user, { ...set, agents: { ...set.agents, [about.id]: seat } });
  return mapPage(context);
}
/** who does a part of the main agent's work: a subagent that fits, or nobody, and then the main one does it itself */
function changeSlot(context: AppContext, user: User, slot: string, body: { agent?: unknown; version?: unknown }) {
  const { db } = context, set = setSeen(db), here = slotOf(slot), slots = { ...set.slots };
  if (!here) throw new Refusal('ไม่มีช่องนี้', 404);
  if (!body.agent) delete slots[slot];
  else {
    const s = subAt(db, String(body.agent), Number(body.version)), why = whyNotSlot(s, slot), stop = stopOf(db, s.id, s.version);
    if (why) throw new Refusal(why, 409);
    if (stop) throw new Refusal(`${s.card.name} รุ่น ${s.version} หยุดอยู่: ${stop.why}`, 409);
    slots[slot] = { agent: s.id, version: s.version };
  }
  // with a plan of its own, the position of the same id is that seat
  const team = set.team ? { ...set.team, positions: set.team.positions.map((p) => (p.id === slot ? { ...p, agent: slots[slot]?.agent ?? null, version: slots[slot]?.version ?? null } : p)) } : undefined;
  keepDraft(db, user, { ...set, slots, ...(team ? { team } : {}) });
  return mapPage(context);
}
export function dropDraft(context: AppContext) { context.db.prepare('DELETE FROM app_agent_set_draft').run(); return mapPage(context); }
function put(context: AppContext, user: User, version: number, moved: (Moved | SlotMoved)[], back: boolean): void {
  context.db.prepare('INSERT INTO app_agent_set_uses (version, back, moved, by_user, at) VALUES (?, ?, ?, ?, ?)').run(version, back ? 1 : 0, JSON.stringify(moved), user.id, nowIso());
}
/** ใช้ทั้งแอป. seen: the draft as it was read; another one by now was not read by whoever presses */
export function useDraft(context: AppContext, user: User, body: { seen?: unknown; sure?: unknown }) {
  const { db } = context, draft = draftOf(db), now = setInUse(db);
  if (!draft) throw new Refusal('ไม่มีอะไรเปลี่ยน', 409);
  if (draft.base !== now.version) throw new Refusal('ชุดที่ใช้อยู่เปลี่ยนไปหลังเริ่มร่างนี้ ยกเลิกร่างแล้วเริ่มใหม่', 409);
  if (body.seen !== printOf(draft.set)) throw new Refusal('ร่างเปลี่ยนไปหลังเปิดหน้านี้ อ่านใหม่ก่อนกด', 409);
  const moved = movedBetween(now.set, draft.set), stopped = moved.find((m) => !m.now.gone && !m.now.off && stopOf(db, m.agent, m.now.version));
  if (stopped) throw new Refusal(`${nameOf(stopped.agent)} รุ่น ${stopped.now.version} หยุดอยู่`, 409);
  const no = blockedIn(db, now.set, draft.set); if (no.length) throw new Refusal(no.join(' · '), 409);
  const wrong = teamProblems(planOf(draft.set)); if (wrong.length) throw new Refusal(`ทีมสร้าง workflow ยังมีเรื่องต้องแก้: ${wrong.map((x) => x.words).join(' · ')}`, 409);
  const blind = [...teamBlind(db, now.set, draft.set).map((p) => ({ words: `${nameHere(db, p.agent!)} รุ่น ${p.version}`, lab: proofOf(db, p.agent!, p.version!).lab })), ...moved.filter((m) => unexamined(db, m)).map((m) => ({ words: `${nameOf(m.agent)} รุ่น ${m.now.version}`, lab: proofOfMoved(db, m).lab })), ...slotsMoved(now.set, draft.set).filter((m) => m.now && !proofOf(db, m.now.agent, m.now.version).score).map((m) => ({ words: `${nameHere(db, m.now!.agent)} รุ่น ${m.now!.version}`, lab: proofOf(db, m.now!.agent, m.now!.version).lab }))];
  const none = blind.filter((b) => !b.lab).map((b) => b.words), inLab = blind.filter((b) => b.lab).map((b) => `${b.words} ${labProofWords(b.lab!)} แต่ยังไม่มีผลสอบในแอปนี้`);
  if (blind.length && body.sure !== true) throw new Refusal(`${[...(none.length ? [`${none.join(', ')} ยังไม่มีผลสอบกับ AI จริง`] : []), ...inLab].join(' · ')} ติ๊กว่ารู้แล้วก่อนใช้ทั้งแอป`, 409);
  inTransaction(db, () => {
    const version = (db.prepare('SELECT COALESCE(MAX(version), 1) + 1 AS n FROM app_agent_sets').get() as { n: number }).n;
    db.prepare('INSERT INTO app_agent_sets (version, what, made_by, made_at) VALUES (?, ?, ?, ?)').run(version, JSON.stringify(tidy(draft.set)), user.id, nowIso());
    put(context, user, version, [...moved, ...slotsMoved(now.set, draft.set), ...teamWords(db, now.set, draft.set).map((words) => ({ team: words }))], false); db.prepare('DELETE FROM app_agent_set_draft').run();
  });
  return mapPage(context);
}
/** an earlier set, whole, in use again. A draft that waits is for another set: it is said, and not thrown away for the owner */
export function backTo(context: AppContext, user: User, asked: unknown) {
  const { db } = context, version = Number(asked), set = setAt(db, version), now = setInUse(db);
  if (!set || (version !== 1 && !usesOf(db).some((u) => u.version === version))) throw new Refusal('ไม่พบชุดนี้', 404);
  if (version === now.version) throw new Refusal('ใช้ชุดนี้อยู่แล้ว', 409);
  if (draftOf(db)) throw new Refusal('มีร่างที่ยังไม่ได้ใช้ ใช้หรือยกเลิกร่างก่อน', 409);
  const moved = movedBetween(now.set, set), stopped = moved.find((m) => !m.now.gone && !m.now.off && stopOf(db, m.agent, m.now.version));
  if (stopped) throw new Refusal(`${nameOf(stopped.agent)} รุ่น ${stopped.now.version} หยุดอยู่ ชุดนี้จึงใช้ไม่ได้`, 409);
  const no = blockedIn(db, now.set, set); if (no.length) throw new Refusal(`ชุดนี้ใช้ไม่ได้: ${no.join(' · ')}`, 409);
  put(context, user, version, [...moved, ...slotsMoved(now.set, set), ...teamWords(db, now.set, set).map((words) => ({ team: words }))], true);
  return mapPage(context);
}
function same(a: Pick<Agent, 'model' | 'effort' | 'limits' | 'parts'>, b: Agent): void { if (JSON.stringify([a.model, a.effort, a.limits, a.parts]) === JSON.stringify([b.model, b.effort, b.limits, b.parts])) throw new Refusal('ยังไม่ได้แก้อะไร'); }
/** แก้เป็นรุ่นใหม่: the owner's own words as the next version. They pass the checks of a package, and wait in the draft like any other */
export function makeVersion(context: AppContext, user: User, id: unknown, body: { from?: unknown; parts?: unknown; model?: unknown; effort?: unknown; seconds?: unknown; changed?: unknown }) {
  const { db } = context, about = shownOf(db, id), all = anyVersions(db, about.id), last = all.at(-1)!.version, from = all.find((v) => v.version === Number(body.from)), raw = body.parts && typeof body.parts === 'object' && !Array.isArray(body.parts) ? body.parts as Record<string, unknown> : {};
  if (!from) throw new Refusal('ไม่มีรุ่นที่จะเริ่มแก้', 404);
  const parts = Object.fromEntries(about.parts.map((p) => [p, String(raw[p] ?? '').replaceAll('\r\n', '\n').trim()])), changed = sentence(body.changed, 'บอกก่อนว่าเปลี่ยนอะไร ผู้ดูแลของบริษัทจะอ่าน'), seconds = body.seconds === undefined || body.seconds === '' || body.seconds === null ? null : Number(body.seconds);
  const next: Pick<Agent, 'model' | 'effort' | 'limits' | 'parts'> = { model: about.kind === 'job' ? null : String(body.model ?? from.model ?? ''), effort: String(body.effort ?? from.effort), limits: seconds === null ? {} : { seconds }, parts }, wrong = [...wrongOrders(about, parts), ...wrongSettings(about, next.model, next.effort, seconds)];
  if (wrong.length) throw new Refusal(wrong.join(' · '));
  if (about.kind === 'sub') {
    const was = subAt(db, about.id, from.version); same(next, from);
    db.prepare("INSERT INTO app_subagents (agent, version, card, slots, model, effort, limits, orders, changed, evidence, made, source, taken_by, taken_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'null', 'hand', ?, ?, ?)").run(about.id, last + 1, JSON.stringify(was.card), JSON.stringify(was.slots), next.model, next.effort, JSON.stringify(next.limits), `## part: system\n${parts.system}\n`, changed, `รุ่น ${from.version}`, user.id, nowIso());
    subVersions(db, about.id); const slot = Object.entries(setSeen(db).slots ?? {}).find(([, x]) => x.agent === about.id)?.[0]; if (slot) changeSlot(context, user, slot, { agent: about.id, version: last + 1 });
    return { version: last + 1 };
  }
  same(next, from);
  const version = last + 1, orders = about.parts.map((p) => `## part: ${p}\n${parts[p]}`).join('\n\n');
  db.prepare("INSERT INTO app_agent_versions (agent, version, contract, model, effort, limits, orders, changed, evidence, made, source, taken_by, taken_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'null', 'hand', ?, ?, ?)").run(about.id, version, about.contract, next.model, next.effort, JSON.stringify(next.limits), `${orders}\n`, changed, `รุ่น ${from.version}`, user.id, nowIso());
  versionsOf(db, about.id); // from now on its words are known, and no page of a company quotes them
  changeDraft(context, user, { agent: about.id, version });
  return { version };
}
/** for safety, at once, also where approved work holds it: a step that needs it hands its job to a person until this is over (door.ts inJob) */
export function stopVersion(context: AppContext, user: User, id: unknown, body: { version?: unknown; why?: unknown; on?: unknown }) {
  const { db } = context, about = shownOf(db, id), version = Number(body.version), on = body.on === true, stopped = stopOf(db, about.id, version);
  if (!anyVersions(db, about.id).some((v) => v.version === version)) throw new Refusal('ไม่มีรุ่นนี้', 404);
  if (on ? !stopped : stopped) throw new Refusal(on ? 'รุ่นนี้ไม่ได้หยุดอยู่' : 'รุ่นนี้หยุดอยู่แล้ว', 409);
  db.prepare('INSERT INTO app_agent_stops (agent, version, stopped, why, by_user, at) VALUES (?, ?, ?, ?, ?, ?)').run(about.id, version, on ? 0 : 1, on ? '' : sentence(body.why, 'บอกเหตุผลก่อน ผู้ดูแลของบริษัทจะอ่านเหตุผลนี้'), user.id, nowIso());
  return agentPage(context, about.id);
}
/** a new subagent in the owner's own words: a name, the part it does, its orders. It passes the checks of a package, begins as version 1, and stands in its slot in the draft */
export function makeSub(context: AppContext, user: User, body: { slot?: unknown; name?: unknown; orders?: unknown; model?: unknown; effort?: unknown }) {
  const { db } = context, slot = slotOf(String(body.slot ?? '')), name = String(body.name ?? '').trim().slice(0, 60), parts = { system: String(body.orders ?? '').replaceAll('\r\n', '\n').trim() }, model = String(body.model ?? ''), effort = String(body.effort ?? '');
  if (!slot || slot.closed) throw new Refusal(slot?.closed ?? 'เลือกก่อนว่าทำส่วนไหน');
  if (!name) throw new Refusal('ตั้งชื่อก่อน');
  if (!parts.system) throw new Refusal('เขียนคำสั่งก่อน');
  if ([...agentsHere().map((a) => a.name), ...subsHere(db).map((s) => s.card.name)].some((n) => n.toLowerCase() === name.toLowerCase())) throw new Refusal('มี agent ชื่อนี้แล้ว ใช้ชื่ออื่น', 409);
  const wrong = [...wrongOrders({ id: 'sub', parts: ['system'] }, parts), ...wrongSettings({ kind: 'sub' }, model, effort, null)]; if (wrong.length) throw new Refusal(wrong.join(' · '));
  const base = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^[^a-z]+|-+$/g, '') || 'helper', free = (x: string) => SUB_ID.test(x) && !aboutOf(x) && !subVersions(db, x).length;
  let id = base.slice(0, 36); for (let n = 2; !free(id); n++) id = `${base.slice(0, 34)}-${n}`;
  db.prepare("INSERT INTO app_subagents (agent, version, card, slots, model, effort, limits, orders, changed, evidence, made, source, taken_by, taken_at) VALUES (?, 1, ?, ?, ?, ?, '{}', ?, 'เขียนเอง', 'null', 'hand', 'เขียนเอง', ?, ?)").run(id, JSON.stringify({ name, does: slot.gives, reads: `อ่าน${slot.given}` }), JSON.stringify({ [slot.id]: slot.contract }), model, effort, `## part: system\n${parts.system}\n`, user.id, nowIso());
  changeSlot(context, user, slot.id, { agent: id, version: 1 });
  return { agent: id };
}

// ---------- the build team: positions, their order and when each works (lab-link SCOPE-MAP.md). Every press goes into the draft ----------

const KIND_WORDS: Record<PositionKind, string> = { ask: 'คุยและถามกลับ', brain: 'ค้น Brain', layout: 'วางผัง', main: 'Architect ร่าง', write: 'เขียนคำสั่ง', cases: 'ทำเคสทดสอบ', check: 'ตรวจร่าง', mend: 'Architect แก้ตามที่ตรวจ' };
const WHEN_WORDS: Record<When, string> = { always: 'ทุกครั้ง', 'found-something': 'เมื่อตำแหน่งก่อนหน้าเจออะไร', 'no-notes': 'เมื่อโปรเจกต์ไม่มีโน้ต', 'has-notes': 'เมื่อโปรเจกต์มีโน้ต', 'brief-is-skill': 'เมื่อโจทย์เป็น skill' };
/** when a position works: the condition of the way into it; the first one has none */
const whenOf = (plan: TeamPlan, id: string): When | null => plan.route.find((r) => r.to === id)?.when ?? null;
/** the route of a plan whose positions stand in this order: one after another, each keeping the condition it had. Positions that are off stay in the plan, out of the route */
function chained(plan: TeamPlan, order: Position[]): TeamPlan {
  const on = order.filter((p) => !p.off), route = on.slice(1).map((p, i) => ({ from: on[i].id, to: p.id, when: whenOf(plan, p.id) ?? (p.kind === 'mend' ? 'found-something' as const : 'always' as const) }));
  return { ...plan, positions: order, route };
}
/** where a position of this kind stands when it comes in: after the last of its side, so that it reads what it needs */
function placeFor(order: Position[], kind: PositionKind): number {
  const side = KIND_OF[kind].side, main = order.findIndex((x) => x.kind === 'main'), mend = order.findIndex((x) => x.kind === 'mend');
  return side === 'before' ? (main < 0 ? 0 : main) : side === 'mend' ? order.length : mend < 0 ? order.length : mend;
}
const nameOfPosition = (p: Position): string => p.name || KIND_WORDS[p.kind] || p.id;
/** the team of a set in words beside the one before it: what was added, taken out, moved, filled, and when it works */
function teamWords(db: Db, a: AgentSet, b: AgentSet): string[] {
  if (!teamMoved(a, b)) return [];
  const x = planOf(a), y = planOf(b), out: string[] = [], who = (p: Position) => (p.agent ? `${nameHere(db, p.agent)} รุ่น ${p.version}` : 'Architect ทำเอง');
  for (const p of y.positions) {
    const q = x.positions.find((z) => z.id === p.id);
    if (!q) { out.push(`เพิ่มตำแหน่ง "${nameOfPosition(p)}"`); continue; }
    if (q.name !== p.name) out.push(`เปลี่ยนชื่อ "${nameOfPosition(q)}" เป็น "${nameOfPosition(p)}"`);
    if ((q.agent !== p.agent || q.version !== p.version) && KIND_OF[p.kind]?.slot !== p.id) out.push(`"${nameOfPosition(p)}": ${who(q)} → ${who(p)}`);
    if (!q.off !== !p.off) out.push(`${p.off ? 'ปิด' : 'เปิด'} "${nameOfPosition(p)}"`);
    const w = whenOf(y, p.id); if (w && whenOf(x, p.id) && whenOf(x, p.id) !== w) out.push(`"${nameOfPosition(p)}" ทำ${WHEN_WORDS[w]}`);
  }
  for (const q of x.positions) if (!y.positions.some((p) => p.id === q.id)) out.push(`เอา "${nameOfPosition(q)}" ออก`);
  const both = (p: TeamPlan) => orderOf(p).map((z) => z.id).filter((id) => x.positions.some((q) => q.id === id) && y.positions.some((q) => q.id === id)).join();
  if (both(x) !== both(y)) out.push('สลับลำดับตำแหน่ง');
  if (x.rounds !== y.rounds) out.push(`ส่งกลับไปแก้ได้ ${y.rounds} รอบ`);
  return out.length ? out : ['เปลี่ยนทีมสร้าง workflow'];
}
/** positions of another id than their kind that a draft fills with a version no real AI examined: said before ใช้ทั้งแอป, and ticked, as any other */
const teamBlind = (db: Db, a: AgentSet, b: AgentSet): Position[] => planOf(b).positions.filter((p) => p.agent && p.version && !p.off && KIND_OF[p.kind]?.slot !== p.id && !planOf(a).positions.some((q) => q.id === p.id && q.agent === p.agent && q.version === p.version) && !proofOf(db, p.agent, p.version).score);
/** what the map shows of the team: each position in order with who stands in it and what is wrong with it, beside it; the most calls; the kinds that can be added */
function teamView(db: Db, now: AgentSet, seen: AgentSet) {
  const plan = planOf(seen), used = planOf(now), problems = teamProblems(plan), subs = subsHere(db), order = orderOf(plan);
  const fitsOf = (kind: PositionKind) => { const slot = KIND_OF[kind]?.slot; return slot ? subs.map((x) => ({ agent: x.id, name: x.card.name, does: x.card.does, versions: [...x.versions].reverse().filter((v) => !whyNotSlot(v, slot)).map((v) => ({ version: v.version, changed: v.changed, stopped: Boolean(stopOf(db, x.id, v.version)), proof: proofOf(db, x.id, v.version) })) })).filter((x) => x.versions.length) : []; };
  const view = (p: Position) => {
    const was = used.positions.find((q) => q.id === p.id) ?? null, slot = KIND_OF[p.kind]?.slot ? slotOf(KIND_OF[p.kind].slot!) : null, w = whenOf(plan, p.id);
    return { id: p.id, kind: p.kind, name: nameOfPosition(p), ownName: p.name, does: p.does || slot?.gives || '', kindName: KIND_WORDS[p.kind] ?? p.kind, off: p.off === true, place: order.findIndex((x) => x.id === p.id), when: w, whenWords: w ? WHEN_WORDS[w] : 'เริ่มที่นี่', main: p.kind === 'main' || p.kind === 'mend', readsNotes: p.kind === 'brain',
      who: p.agent ? { agent: p.agent, name: nameHere(db, p.agent), version: p.version, stopped: stopOf(db, p.agent, p.version!)?.why ?? null, proof: proofOf(db, p.agent, p.version!) } : null,
      problems: problems.filter((x) => x.at === p.id).map((x) => x.words), changed: !was || JSON.stringify(was) !== JSON.stringify(p) || whenOf(used, p.id) !== w,
      fits: fitsOf(p.kind), given: slot?.given ?? 'โจทย์และสิ่งที่ตำแหน่งก่อนหน้าให้', gives: slot?.gives ?? 'ร่าง workflow' };
  };
  return {
    positions: [...order, ...plan.positions.filter((p) => p.off)].map(view),
    problems: problems.filter((x) => x.at === null || !plan.positions.some((p) => p.id === x.at)).map((x) => x.words), most: mostCalls(plan), ceiling: CEILING_OF_TEAM, rounds: plan.rounds, mostRounds: MOST_ROUNDS, own: Boolean(seen.team),
    // Lab measures a team on the harness's own route (CONTRACT.md 4): positions or a route of our own were never measured there
    unmeasured: teamMoved({ agents: {}, slots: seen.slots }, seen),
    out: (seen.teamOut ?? []).map((p) => ({ id: p.id, name: nameOfPosition(p), kind: p.kind })),
    kinds: (Object.keys(KIND_OF) as PositionKind[]).filter((k) => k !== 'main').map((k) => ({ kind: k, name: KIND_WORDS[k], many: KIND_OF[k].many, can: (KIND_OF[k].many || !plan.positions.some((p) => p.kind === k)) && !(KIND_OF[k].slot && slotOf(KIND_OF[k].slot!)?.closed), gives: KIND_OF[k].slot ? slotOf(KIND_OF[k].slot!)?.gives ?? '' : 'ร่างที่แก้แล้ว' })),
    whens: WHENS.map((w) => ({ id: w, words: WHEN_WORDS[w] })),
  };
}
const shortWords = (x: unknown, most: number, what: string): string => { const t = String(x ?? '').trim().slice(0, most); if (!t) throw new Refusal(`ใส่${what}ก่อน`); return t; };
/** one press on the team: add, name, fill, move, when, off, out (take out), back (bring back), rounds, reset. op says which */
export function changeTeam(context: AppContext, user: User, body: Record<string, unknown>) {
  const { db } = context, set = setSeen(db), plan = structuredClone(planOf(set)), out = structuredClone(set.teamOut ?? []), op = String(body.op ?? ''), id = String(body.id ?? '');
  const find = (): Position => { const p = plan.positions.find((x) => x.id === id); if (!p) throw new Refusal('ไม่มีตำแหน่งนี้', 404); return p; };
  const offOnes = () => plan.positions.filter((x) => x.off);
  let next: TeamPlan = plan;
  if (op === 'add') {
    const kind = String(body.kind ?? '') as PositionKind, k = KIND_OF[kind];
    if (!k || kind === 'main') throw new Refusal('ตำแหน่งชนิดนี้เพิ่มไม่ได้ ชนิดที่ให้คำตอบแบบใหม่ต้องเขียนโค้ดก่อน');
    if (k.slot && slotOf(k.slot)?.closed) throw new Refusal(slotOf(k.slot)!.closed!);
    if (!k.many && plan.positions.some((p) => p.kind === kind)) throw new Refusal(`ตำแหน่งชนิด "${KIND_WORDS[kind]}" มีได้ตำแหน่งเดียว`, 409);
    let n = 2, pid: string = kind; while (plan.positions.some((p) => p.id === pid) || out.some((p) => p.id === pid)) pid = `${kind}-${n++}`;
    const p: Position = { id: pid, kind, name: shortWords(body.name ?? KIND_WORDS[kind], 60, 'ชื่อ'), does: String(body.does ?? '').trim().slice(0, 200), agent: null, version: null };
    const order = orderOf(plan); order.splice(placeFor(order, kind), 0, p);
    next = chained(plan, [...order, ...offOnes()]);
  } else if (op === 'name') { const p = find(); p.name = shortWords(body.name, 60, 'ชื่อ'); if (body.does !== undefined) p.does = String(body.does).trim().slice(0, 200); }
  else if (op === 'fill') {
    const p = find(), slot = KIND_OF[p.kind]?.slot;
    if (!slot) throw new Refusal('รุ่นของ Architect เลือกที่กล่องของ Architect บนผัง');
    if (!body.agent) { p.agent = null; p.version = null; } else {
      const sub = subAt(db, String(body.agent), Number(body.version)), why = whyNotSlot(sub, slot), stop = stopOf(db, sub.id, sub.version);
      if (why) throw new Refusal(why, 409);
      if (stop) throw new Refusal(`${sub.card.name} รุ่น ${sub.version} หยุดอยู่: ${stop.why}`, 409);
      p.agent = sub.id; p.version = sub.version;
    }
  } else if (op === 'move') {
    if (!Number.isInteger(Number(body.to))) throw new Refusal('บอกตำแหน่งที่จะย้ายไป');
    const order = orderOf(plan), from = order.findIndex((x) => x.id === find().id), to = Math.max(0, Math.min(order.length - 1, Number(body.to)));
    order.splice(to, 0, ...order.splice(from, 1));
    next = chained(plan, [...order, ...offOnes()]);
  } else if (op === 'when') {
    const p = find(), when = String(body.when) as When;
    if (!(WHENS as readonly string[]).includes(when)) throw new Refusal('เลือกเงื่อนไขจากรายการ');
    const into = plan.route.filter((r) => r.to === p.id); if (!into.length) throw new Refusal('ตำแหน่งแรกทำทุกครั้ง ไม่มีเงื่อนไข');
    for (const r of into) r.when = when;
  } else if (op === 'off') {
    const p = find(); if (p.kind === 'main') throw new Refusal('Architect ปิดไม่ได้ ทีมต้องมีตัวหลัก');
    const order = orderOf({ ...plan, positions: plan.positions.map((x) => ({ ...x, off: undefined })) }).map((x) => plan.positions.find((y) => y.id === x.id)!);
    if (body.off) p.off = true; else delete p.off;
    next = chained(plan, [...order.filter((x) => !x.off), ...order.filter((x) => x.off)]);
  } else if (op === 'out') {
    const p = find(); if (p.kind === 'main') throw new Refusal('Architect เอาออกไม่ได้ ทีมต้องมีตัวหลัก');
    out.push(p); next = chained(plan, [...orderOf(plan).filter((x) => x.id !== p.id), ...offOnes().filter((x) => x.id !== p.id)]);
  } else if (op === 'back') {
    const p = out.find((x) => x.id === id); if (!p) throw new Refusal('ไม่มีตำแหน่งนี้ในที่เก็บ', 404);
    if (!KIND_OF[p.kind].many && plan.positions.some((x) => x.kind === p.kind)) throw new Refusal(`มีตำแหน่งชนิด "${KIND_WORDS[p.kind]}" อยู่แล้ว`, 409);
    out.splice(out.indexOf(p), 1); const order = orderOf(plan); order.splice(placeFor(order, p.kind), 0, p);
    next = chained(plan, [...order, ...offOnes()]);
  } else if (op === 'rounds') { const n = Number(body.rounds); if (!Number.isInteger(n) || n < 0 || n > MOST_ROUNDS) throw new Refusal(`รอบที่ส่งกลับไปแก้ต้องเป็น 0 ถึง ${MOST_ROUNDS}`); plan.rounds = n; }
  else if (op === 'reset') { next = defaultTeam(slotsOfPlan(plan)); out.length = 0; }
  else throw new Refusal('ไม่รู้ว่าจะเปลี่ยนอะไร');
  keepDraft(db, user, { ...set, team: next, teamOut: out, slots: slotsOfPlan(next) });
  return mapPage(context);
}
