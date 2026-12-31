// GET /api/owner/runtime-health: how the Agent Lab, the AI, the set in use and the real runs stand, from records the app already keeps. It asks no AI, stores nothing, and never opens the file of the sign-in.
// facts are read here; healthOf() alone says what they mean, so every state is tested without a server. What cannot be read is unknown: never healthy, never 0. No word of a company goes out: only ids of the app's agents, kinds, counts and times.
import fs from 'node:fs';
import { connectionOf, NAMES, PROVIDERS, type State as SignInState } from '../ai/connection.ts';
import { shareLeft, shareOf } from '../ai/realCalls.ts';
import { routeId } from '../ai/types.ts';
import type { AppContext } from '../context.ts';
import type { Db } from '../db.ts';
import { hasSecret, secretOf } from '../secrets.ts';
import { agentIn, holderOf, stopOf } from './door.ts';
import { CONTRACT, getLink, jsonOf, type LinkState } from './link/client.ts';
import { shaOf, withdrawnInLab } from './link/marks.ts';
import { TOKEN } from './link/sync.ts';
import { planOf, seatOf, setAt } from './sets.ts';
import { agentsHere } from './shelf.ts';

export const DAYS = 7, FRESH_MS = 24 * 3600_000, LAB_MS = 2_000, LAB_KEPT_MS = 30_000;
export type State = 'healthy' | 'degraded' | 'offline' | 'unknown';
/** what a failure was, from the app's own sentences; null: it is not one of them, and then only that it failed is said */
export type Failure = 'calls' | 'route' | 'timeout' | 'signin' | 'form' | null;
type LabNow = 'ok' | Exclude<LinkState, 'connected' | 'not_connected'>;
export type LabFacts = { row: { state: LinkState; okAt: string | null; triedAt: string | null } | null; hasToken: boolean; now: { at: string; said: LabNow } | null };
/** setUp: off, real AI is not switched on here · missing, there is no sign-in to use · ready. answer: the last real question that was answered; failed: the last one that was asked and brought nothing */
export type AiFacts = { setUp: 'off' | 'missing' | 'ready'; callsLeft: number | null; answer: { at: string } | null; failed: { at: string; run: string | null; why: Failure } | null; joined?: Joined };
/** the providers of AI Connection (ai/connection.ts) that are connected, or set by hand on this machine; none of the others is named. checking: a look at a sign-in goes on */
export type Joined = { checking: boolean; providers: { id: string; name: string; state: 'connected' | 'by_hand'; route: string; checkedAt: string | null; verifiedAt: string | null }[] };
export type SetFacts = { version: number; at: string | null; agents: number; bad: { role: string; agent: string; version: number; why: 'stopped' | 'withdrawn' }[] };
export type RunFact = { id: string; agent: string; version: number; state: 'running' | 'done' | 'failed' | 'stopped'; ended: string; ms: number };
export type RunsFacts = { real: RunFact[]; simulated: number; recorded: number };
export type ErrorFact = { run: string; agent: string; version: number; at: string; step: { kind: string; agent: string | null; version: number | null } | null; why: Failure; againAt: string | null };
/** 'unread': the records of that part could not be read */
export type Facts = { lab: LabFacts | 'unread'; ai: AiFacts | 'unread'; set: SetFacts | 'unread'; runs: RunsFacts | 'unread'; error: ErrorFact | null | 'unread' };

// ---------- what the facts mean ----------
const old = (at: string, now: number): boolean => now - Date.parse(at) > FRESH_MS;
function labOf(f: Facts['lab'], now: number): { state: State; why: string; checkedAt: string | null; okAt: string | null; contract: string } {
  const row = f === 'unread' ? null : f.row, say = (state: State, why: string) => ({ state, why, checkedAt: f === 'unread' ? null : f.now?.at ?? null, okAt: row?.okAt ?? null, contract: CONTRACT });
  if (f === 'unread') return say('unknown', 'unread');
  if (!row) return say('unknown', 'never');
  if (!f.hasToken) return say('offline', 'not_connected');
  if (!f.now) return say('unknown', 'untried');
  if (f.now.said === 'unreachable') return say('offline', 'unreachable');
  if (f.now.said !== 'ok') return say('degraded', f.now.said);
  // it answers now, but the last sync was refused: that stands until a sync goes through. One that only found the Lab closed does not
  if (['unauthorized', 'contract_mismatch', 'bad_data'].includes(row.state)) return say('degraded', `sync_${row.state}`);
  if (!row.okAt) return say('degraded', 'no_sync');
  return old(row.okAt, now) ? say('degraded', 'old_sync') : say('healthy', 'ok');
}
type Known = { is: 'yes' | 'no' | 'unknown'; at: string | null }; // at: when it was seen so; of unknown, when it last was yes
function aiOf(f: Facts['ai'], now: number) {
  const none: Known = { is: 'unknown', at: null };
  if (f === 'unread') return { state: 'unknown' as State, why: 'unread', configured: none, signedIn: none, reachable: none, callsLeft: null, answerAt: null, failedAt: null, run: null, providers: null };
  const providers = f.joined?.providers ?? null;
  // no sign-in at all, and no other way to a real AI: nothing is wrong, nothing is there
  if (f.joined && !providers!.length && f.setUp === 'off') return { state: 'unknown' as State, why: f.joined.checking ? 'checking' : 'none', configured: none, signedIn: none, reachable: none, callsLeft: null, answerAt: null, failedAt: null, run: null, providers };
  const { answer, failed } = f, broke = failed && (!answer || failed.at > answer.at) ? failed : null, fresh = answer !== null && !old(answer.at, now);
  const seen: Known = answer ? { is: fresh && !broke ? 'yes' : 'unknown', at: answer.at } : none;
  const signedIn: Known = broke?.why === 'signin' ? { is: 'no', at: broke.at } : seen, reachable: Known = broke?.why === 'signin' ? { is: 'yes', at: broke.at } : broke?.why === 'timeout' ? { is: 'no', at: broke.at } : seen;
  const [state, why]: [State, string] = f.setUp === 'off' ? ['offline', 'off'] : f.setUp === 'missing' ? ['offline', 'missing'] : f.callsLeft !== null && f.callsLeft <= 0 ? ['degraded', 'calls'] : broke ? ['degraded', broke.why === 'signin' || broke.why === 'timeout' ? broke.why : 'failed'] : fresh ? ['healthy', 'ok'] : ['unknown', answer ? 'old' : 'never'];
  return { state, why, configured: { is: f.setUp === 'missing' ? 'no' : f.setUp === 'off' ? 'no' : 'yes', at: new Date(now).toISOString() } as Known, signedIn, reachable, callsLeft: f.callsLeft, answerAt: answer?.at ?? null, failedAt: broke?.at ?? null, run: broke?.run ?? null, providers };
}
const setOf = (f: Facts['set']) => (f === 'unread' ? { state: 'unknown' as State, version: null, at: null, agents: null, bad: [] } : { state: (f.bad.length ? 'degraded' : 'healthy') as State, ...f });
/** the middle one; of an even number, the mean of the two in the middle */
export const median = (xs: number[]): number | null => { const s = [...xs].sort((a, b) => a - b), m = s.length >> 1; return !s.length ? null : s.length % 2 ? s[m] : Math.round((s[m - 1] + s[m]) / 2); };
function runsOf(f: Facts['runs']) {
  if (f === 'unread') return { state: 'unknown' as State, why: 'unread', counts: null, running: null, median: null, slowest: null, failing: [], simulated: null, recorded: null };
  const n = (s: RunFact['state']) => f.real.filter((r) => r.state === s).length, ended = f.real.filter((r) => r.state !== 'running'), times = f.real.filter((r) => r.state === 'done').map((r) => r.ms);
  // what decides is the newest run of each agent that came to an end by itself: one that a person stopped says nothing of the agent
  const newest = new Map<string, RunFact>();
  for (const r of ended) if (r.state !== 'stopped' && (newest.get(r.agent)?.ended ?? '') < r.ended) newest.set(r.agent, r);
  const failing = [...newest.values()].filter((r) => r.state === 'failed').sort((a, b) => (a.ended < b.ended ? 1 : -1)).map((r) => ({ run: r.id, agent: r.agent, version: r.version, at: r.ended }));
  return { state: (failing.length ? 'degraded' : newest.size ? 'healthy' : 'unknown') as State, why: failing.length ? 'failing' : newest.size ? 'ok' : ended.length ? 'only_stopped' : 'none', counts: ended.length ? { done: n('done'), failed: n('failed'), stopped: n('stopped') } : null, running: n('running'), median: median(times), slowest: times.length ? Math.max(...times) : null, failing, simulated: f.simulated, recorded: f.recorded };
}
export function healthOf(f: Facts, now: number) {
  const lab = labOf(f.lab, now), ai = aiOf(f.ai, now), bad = ['unreachable', 'unauthorized', 'contract_mismatch', 'bad_data'];
  // the newest failed run; without one, the part that fails now
  const error = f.error === 'unread' ? { of: 'unread' as const } : f.error ? { of: 'run' as const, ...f.error } : bad.includes(lab.why.replace(/^sync_/, '')) ? { of: 'lab' as const, at: lab.checkedAt } : ai.failedAt ? { of: 'ai' as const, at: ai.failedAt, run: ai.run } : null;
  return { at: new Date(now).toISOString(), days: DAYS, lab, ai, set: setOf(f.set), runs: runsOf(f.runs), error };
}
export type Health = ReturnType<typeof healthOf>;

// ---------- reading ----------
type Ctx = Pick<AppContext, 'db' | 'config' | 'llm'>;
const kept = new WeakMap<Db, { key: string; began: number; said: Promise<{ at: string; said: LabNow }> }>();
/** one GET /health of the contract, at most one in 30 seconds for the same address, key and last sync. Kept in memory only: lab_link keeps what the last sync said */
function labNow(db: Db, base: string, token: string, tried: string | null): Promise<{ at: string; said: LabNow }> {
  const key = [base, token, tried].join('\n'), had = kept.get(db);
  if (had?.key === key && Date.now() - had.began < LAB_KEPT_MS) return had.said;
  const said = getLink(base, token, '/health', { ms: LAB_MS }).then((g) => { const body = g.kind === 'body' ? jsonOf(g.bytes) : null; return { at: new Date().toISOString(), said: g.kind === 'failed' ? g.failure.state : !body || typeof body !== 'object' ? 'bad_data' as const : body.contract !== CONTRACT ? 'contract_mismatch' as const : 'ok' as const }; });
  kept.set(db, { key, began: Date.now(), said });
  return said;
}
async function readLab({ db, config }: Ctx): Promise<LabFacts> {
  const r = db.prepare('SELECT base, state, ok_at, tried_at FROM lab_link WHERE id = 1').get() as { base: string; state: LinkState; ok_at: string | null; tried_at: string | null } | undefined, hasToken = hasSecret(config, TOKEN), token = r && hasToken ? secretOf(config, TOKEN) : null;
  return { row: r ? { state: r.state, okAt: r.ok_at, triedAt: r.tried_at } : null, hasToken: Boolean(token), now: r && token ? await labNow(db, r.base, token, r.tried_at) : null };
}

/** the words the app itself writes when an AI does not answer (ai/types.ts, ai/claudeAccount.ts, made/agents.ts), as a kind. The sentence stays here */
const NOT_ASKED = 'ทางที่เลือกใช้ไม่ได้ตอนนี้';
export function failureOf(error: string | null): Failure {
  const t = error ?? '';
  return t.startsWith(NOT_ASKED) ? (/ครบ \d+ ครั้งที่ให้ไว้แล้ว/.test(t) ? 'calls' : 'route') : /^Claude ตอบไม่ได้: .*(?:\b401\b|authentication|OAuth|\/login)/i.test(t) ? 'signin' : /^Claude ไม่ตอบ: หมดเวลา/.test(t) ? 'timeout' : /ตอบไม่ตรงแบบ \d+ ครั้ง/.test(t) ? 'form' : null;
}
/** when a row ended: its start and the time it took */
const ENDED = "strftime('%Y-%m-%dT%H:%M:%fZ', julianday(at) + ms / 86400000.0)";
async function readAi(context: Ctx): Promise<AiFacts> {
  const c = connectionOf(context), states = PROVIDERS.map((id): [typeof id, SignInState] => [id, c.stateOf(id)]); c.wake(); // the look goes on by itself, at most every five minutes, and asks no AI
  const shown = states.flatMap(([id, state]) => (state === 'connected' || state === 'by_hand' ? [{ id, state, record: c.record(id) }] : [])), own = shown.filter((p) => !c.hand(p.id));
  const joined: Joined = { checking: states.some(([, s]) => s === 'checking'), providers: shown.map(({ id, state, record: r }) => ({ id, name: NAMES[id], state, route: routeId({ brand: id, way: 'account' }), checkedAt: r.checkedAt, verifiedAt: r.verified?.at ?? null })) };
  if (!own.length) return { ...(await readUsual(context)), joined };
  // each provider has its own number: none is given only when none has one, and none is left only when no provider has any
  const calls = own.map((p) => c.calls(p.id)), left = calls.flatMap((x) => x.left ?? []), answers = own.flatMap((p) => p.record.verified?.at ?? []).sort(), broke = own.flatMap((p) => p.record.failed ?? []).sort((a, b) => (a.at < b.at ? 1 : -1))[0];
  return { setUp: calls.every((x) => x.code === 'calls_not_given') ? 'off' : 'ready', callsLeft: left.length && left.every(Number.isFinite) ? left.reduce((a, b) => a + b, 0) : null, answer: answers.length ? { at: answers.at(-1)! } : null, failed: broke ? { at: broke.at, run: null, why: broke.kind === 'failed' ? null : broke.kind } : null, joined };
}
/** the way the app was started with, as before AI Connection: a file set by hand, or a key */
async function readUsual({ db, config, llm }: Ctx): Promise<AiFacts> {
  const route = llm.made, real = !['stand-in', 'recorded'].includes(route.way);
  let setUp: AiFacts['setUp'] = 'off', callsLeft: number | null = null;
  if (real && route.way === 'account') {
    const file = route.brand === 'claude' ? config.claudeTokenFile : config.codexHome, left = route.brand === 'claude' ? shareLeft(config, 'claude') : null;
    // only that it is there: what stands in it is not looked at, and whether it works is known only from an answer
    setUp = !file || !fs.existsSync(file) ? 'missing' : route.brand === 'claude' && shareOf(config, 'claude') === null ? 'off' : 'ready';
    if (setUp === 'ready' && left) callsLeft = left.ok ? left.left : 0;
    // the owner's own switch for this way; not asked of Codex, whose status starts its program
    if (setUp === 'ready' && left?.ok && !(await llm.status(route)).ok) setUp = 'off';
  } else if (real) setUp = (await llm.status(route)).ok ? 'ready' : 'missing';
  const step = "FROM agent_run_steps WHERE kind = 'agent' AND evidence = 'live'";
  // an answer that came back in a wrong form is an answer: the AI was reached. A question that was never sent says nothing of it
  const answer = db.prepare(`SELECT ${ENDED} AS at ${step} AND (state = 'done' OR (state = 'failed' AND tokens_in > 0)) ORDER BY 1 DESC LIMIT 1`).get() as { at: string } | undefined;
  const failed = db.prepare(`SELECT ${ENDED} AS at, run_id AS run, error ${step} AND state = 'failed' AND tokens_in = 0 AND COALESCE(error, '') NOT LIKE ? ORDER BY 1 DESC LIMIT 1`).get(`${NOT_ASKED}%`) as { at: string; run: string; error: string | null } | undefined;
  return { setUp, callsLeft, answer: answer ?? null, failed: failed ? { at: failed.at, run: failed.run, why: failureOf(failed.error) } : null };
}

function readSet({ db }: Ctx): SetFacts {
  const last = db.prepare('SELECT version, at FROM app_agent_set_uses ORDER BY id DESC LIMIT 1').get() as { version: number; at: string } | undefined, version = last?.version ?? 1, set = setAt(db, version);
  if (!set) throw new Error(`set ${version} is not on record`);
  const seats = agentsHere().filter((a) => { const s = seatOf(set, a.id); return !s.off && !s.gone; }).map((a) => ({ role: a.id, ...holderOf(db, a.id, set)! }));
  for (const s of seats) agentIn(db, s.role, s); // a version that is not on the shelf cannot be spoken for: it throws, and the set is unknown
  const all = [...seats, ...planOf(set).positions.flatMap((p) => (p.agent && p.version && !p.off ? [{ role: p.id, agent: p.agent, version: p.version }] : []))];
  const bad = all.flatMap((s): SetFacts['bad'] => (stopOf(db, s.agent, s.version) ? [{ ...s, why: 'stopped' }] : withdrawnInLab(db, shaOf(db, s.agent, s.version)) ? [{ ...s, why: 'withdrawn' }] : []));
  return { version, at: last?.at ?? null, agents: new Set(all.map((s) => `${s.agent}~${s.version}`)).size, bad };
}

function readRuns({ db }: Ctx, now: number): RunsFacts {
  const since = new Date(now - DAYS * 86_400_000).toISOString(), other = (evidence: string) => (db.prepare("SELECT COUNT(*) AS n FROM agent_runs WHERE evidence = ? AND state <> 'running' AND at >= ?").get(evidence, since) as { n: number }).n;
  return { real: db.prepare(`SELECT id, agent, version, state, ms, ${ENDED} AS ended FROM agent_runs WHERE evidence = 'live' AND at >= ?`).all(since) as RunFact[], simulated: other('simulated'), recorded: other('recorded') };
}
/** the newest real run that failed, whenever that was. The step is the last one that failed before the run ended; what a person tested later is not it */
function readError({ db }: Ctx): ErrorFact | null {
  const r = db.prepare(`SELECT id, agent, version, ${ENDED} AS at FROM agent_runs WHERE evidence = 'live' AND state = 'failed' ORDER BY 4 DESC LIMIT 1`).get() as { id: string; agent: string; version: number; at: string } | undefined;
  if (!r) return null;
  const end = db.prepare("SELECT seq, error FROM agent_run_steps WHERE run_id = ? AND kind = 'check' AND name = 'จบไม่สำเร็จ' ORDER BY seq LIMIT 1").get(r.id) as { seq: number; error: string | null } | undefined;
  const step = db.prepare("SELECT kind, agent, version, error FROM agent_run_steps WHERE run_id = ? AND state = 'failed' AND seq < ? ORDER BY seq DESC LIMIT 1").get(r.id, end?.seq ?? 1e9) as { kind: string; agent: string | null; version: number | null; error: string | null } | undefined;
  const again = db.prepare(`SELECT MIN(${ENDED}) AS at FROM agent_runs WHERE evidence = 'live' AND state = 'done' AND agent = ? AND ${ENDED} > ?`).get(r.agent, r.at) as { at: string | null };
  return { run: r.id, agent: r.agent, version: r.version, at: r.at, step: step ? { kind: step.kind, agent: step.kind === 'agent' ? step.agent : null, version: step.kind === 'agent' ? step.version : null } : null, why: failureOf(step?.error ?? null) ?? failureOf(end?.error ?? null), againAt: again.at };
}
/** one part that cannot be read leaves the others as they are; the log says which, without what it held */
async function tried<T>(part: string, read: () => T | Promise<T>): Promise<T | 'unread'> { try { return await read(); } catch (e) { console.error(`runtime health: ${part} could not be read (${(e as Error)?.name ?? 'error'})`); return 'unread'; } }

export async function runtimeHealth(context: Ctx): Promise<Health> {
  const now = Date.now(), [lab, ai, set, runs, error] = await Promise.all([tried('lab', () => readLab(context)), tried('ai', () => readAi(context)), tried('set', () => readSet(context)), tried('runs', () => readRuns(context, now)), tried('error', () => readError(context))]);
  return healthOf({ lab, ai, set, runs, error }, now);
}
