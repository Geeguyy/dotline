// What would answer, and for whom. One resolver for Platform Admin and Engineering: a position of the active set → the agent version that fills it → the model and effort of that version → the provider that offers the model → its sign-in on AI Connection.
// Whatever is missing on the way is a reason. No other model, provider or way is ever taken instead.
// The single operator: one person who signed in as the owner of the app and as one engineer. They show it with a code made as the owner and typed as the engineer; it is looked up by user id at every question. That proves one person held both sign-ins, not who they are, so by
// itself it is enough only in an app started for a test. In an own install the two must also be the one identity that setup made (../operator.ts), looked up at every question.
import crypto from 'node:crypto';
import { agentIn, holderOf, stopOf } from '../appAgents/door.ts';
import { shaOf } from '../appAgents/link/marks.ts';
import { planOf, seatOf, setInUse } from '../appAgents/sets.ts';
import { agentsHere, printOf, type Agent } from '../appAgents/shelf.ts';
import { subAt } from '../appAgents/subs.ts';
import { allowedBrands } from '../aiSettings.ts';
import { record } from '../audit.ts';
import type { User } from '../auth.ts';
import { appRefuses, companyInHand } from '../companyScope.ts';
import type { Config } from '../config.ts';
import type { AppContext } from '../context.ts';
import { inTransaction, type Db } from '../db.ts';
import type { Llm, Route } from '../llm.ts';
import { nowIso, Refusal } from '../util.ts';
import { archivedOf, ownerIdOf } from '../access.ts';
import { asks } from '../appAgents/trace.ts';
import { claudeCatalog, type ModelOption } from './catalog.ts';
import { choiceOf, whyNotOffered, type Choice } from './choice.ts';
import { connectionOf, event, NAMES, REASONS, refuse, type Reason } from './connection.ts';
import { AiClosed, RouteUnavailable, routeId, type AskRequest, type Brand } from './types.ts';

type Ctx = Pick<AppContext, 'config' | 'db' | 'llm'>;
type Small = { config: Config; db: Db };
export type Resolved = {
  position: string; agent: string; version: number; packageSha: string | null; print: string | null; set: number;
  model: string | null; effort: string | null; provider: Brand | null; providerName: string | null; route: string | null; billing: 'subscription' | null;
  ready: boolean; code: Reason | null; reason: string | null;
};

// ---------- the resolver ----------
function seatsOf(db: Db): { set: number; seats: { position: string; agent: string; version: number; read: () => Agent }[] } {
  const { version, set } = setInUse(db);
  const app = agentsHere().filter((a) => { const s = seatOf(set, a.id); return !s.off && !s.gone; }).map((a) => { const held = holderOf(db, a.id, set)!; return { position: a.id, ...held, read: () => agentIn(db, a.id, held) }; });
  const team = planOf(set).positions.flatMap((p) => (p.agent && p.version && !p.off ? [{ position: `slot:${p.id}`, agent: p.agent, version: p.version, read: () => subAt(db, p.agent!, p.version!) }] : []));
  return { set: version, seats: [...app, ...team] };
}
/** now: do not wait for a look at a sign-in that goes on; what depends on it says so */
export async function resolveAll(context: Ctx, { now = false } = {}): Promise<{ set: number; positions: Resolved[] }> {
  const { db } = context, connection = connectionOf(context), { set, seats } = seatsOf(db);
  const claude = claudeCatalog().models;
  let codex: Promise<ModelOption[] | null> | null = null; // asked only when a model is not one of Claude: it starts the program of Codex
  const codexModels = () => (codex ??= context.llm.catalog('codex', 'account').then((c) => (c.reason ? null : c.models)));
  const positions = [];
  for (const seat of seats) positions.push(await one(seat));
  return { set, positions };

  async function one({ read, ...seat }: (typeof seats)[number]): Promise<Resolved> {
    const out: Resolved = { ...seat, packageSha: null, print: null, set, model: null, effort: null, provider: null, providerName: null, route: null, billing: null, ready: false, code: null, reason: null };
    const no = (code: Reason): Resolved => ({ ...out, code, reason: REASONS[code] });
    let agent: Agent;
    try { agent = read(); } catch { return no('agent_unread'); }
    Object.assign(out, { packageSha: shaOf(db, seat.agent, seat.version), print: printOf(agent), model: agent.model, effort: agent.effort });
    if (stopOf(db, seat.agent, seat.version)) return no('agent_stopped');
    if (!agent.model) return no('model_open');
    let brand: Brand = 'claude', model = claude.find((m) => m.id === agent.model);
    if (!model) { const list = await codexModels(); if (!list) return no('models_unread'); brand = 'codex'; model = list.find((m) => m.id === agent.model); }
    if (!model) return no('model_not_offered');
    const route: Route = { brand, way: 'account' };
    Object.assign(out, { provider: brand, providerName: NAMES[brand], route: routeId(route), billing: 'subscription' });
    if (!model.efforts.includes(agent.effort)) return no('effort_not_offered');
    if (appRefuses(db, brand, 'account', agent.model)) return no('provider_closed');
    if (companyInHand() !== null && !allowedBrands(db).includes(brand)) return no('provider_closed_company');
    if (!now) await connection.check(brand);
    const closed = connection.closed(brand);
    return closed ? no(closed) : { ...out, ready: true };
  }
}

// ---------- the choice of a project ----------
/** what is wrong with the agent itself: no choice of a model opens that */
const OF_AGENT: (Reason | null)[] = ['agent_unread', 'agent_stopped', 'model_open'];
/** who is asked for this position: what the agent version names, or what the owner of the project chose, looked up in the lists now. A code: nobody is */
export async function answering(context: Ctx, at: Resolved, choice: Choice | null): Promise<{ provider: Brand | null; model: string | null; effort: string | null; code: Reason | null }> {
  if (!choice || OF_AGENT.includes(at.code)) return { provider: at.provider, model: at.model, effort: at.effort, code: at.code };
  return { ...choice, code: await whyNotOffered(context, choice) };
}

// ---------- the one operator ----------
type Join = { id: number; owner: number; engineer: number; at: string; ended_at: string | null };
const CODE_MS = 5 * 60_000, TRIES = 5, LETTERS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const hashOf = (code: string): string => crypto.createHash('sha256').update(code).digest('hex');
const joinNow = (db: Db): Join | undefined => db.prepare('SELECT * FROM ai_operators WHERE ended_at IS NULL').get() as Join | undefined;
/** null: this account is joined to the owner of the sign-ins now, and both accounts are open. Else why not */
export function whyNotOperator({ config, db }: Small, engineer: number): Reason | null {
  if (!config.aiOperator) return 'operator_off';
  const user = db.prepare('SELECT role, active FROM users WHERE id = ?').get(engineer) as { role: string; active: number } | undefined;
  if (user?.role !== 'builder') return 'not_engineer';
  const last = db.prepare('SELECT * FROM ai_operators WHERE engineer = ? ORDER BY id DESC LIMIT 1').get(engineer) as Join | undefined;
  if (!last) return 'not_operator';
  const open = db.prepare("SELECT 1 FROM users AS e JOIN companies ON companies.id = e.company_id JOIN users AS o ON o.id = ? WHERE e.id = ? AND e.active = 1 AND companies.status = 'active' AND o.active = 1 AND o.role = 'owner'").get(last.owner, engineer);
  if (last.ended_at || !open) return 'operator_ended';
  return config.aiOperator === 'own' && !db.prepare('SELECT 1 FROM operators WHERE ended_at IS NULL AND owner = ? AND engineer = ?').get(last.owner, engineer) ? 'not_operator' : null;
}
/** a person in somebody else's place (the owner in the test room, a step of a journey) is not that somebody */
const notThemselves = (user: User): boolean => Boolean(user.walker || user.journey);
export function mustBeOperator(context: Small, user: User): void {
  const no = whyNotOperator(context, user.id) ?? (notThemselves(user) ? 'not_operator' : null);
  if (no) throw refuse(no, 403);
}
export function makeCode({ config, db }: Small, owner: User): { code: string; until: string } {
  if (!config.aiOperator) throw refuse('operator_off');
  if (joinNow(db)) throw new Refusal('One engineer account is joined already. End that first.', 409);
  const plain = Array.from({ length: 8 }, () => LETTERS[crypto.randomInt(LETTERS.length)]).join(''), until = new Date(Date.now() + CODE_MS).toISOString();
  inTransaction(db, () => {
    db.prepare('UPDATE ai_operator_codes SET closed_at = ? WHERE closed_at IS NULL').run(nowIso());
    db.prepare('INSERT INTO ai_operator_codes (code_hash, owner, made_at, until) VALUES (?, ?, ?, ?)').run(hashOf(plain), owner.id, nowIso(), until);
    event(db, owner.id, 'code', null, true);
  });
  return { code: `${plain.slice(0, 4)}-${plain.slice(4)}`, until };
}
/** the engineer types the code while signed in as the engineer */
export function takeCode(context: Small, user: User, typed: unknown): void {
  const { config, db } = context, no = (code: Reason): never => { event(db, user.id, 'operator', null, false, code); throw refuse(code, code === 'code_tries' ? 429 : 403); };
  if (!config.aiOperator) throw refuse('operator_off', 403);
  if (user.role !== 'builder' || notThemselves(user)) no('not_engineer');
  const { n } = db.prepare("SELECT COUNT(*) AS n FROM ai_events WHERE by_user = ? AND what = 'operator' AND ok = 0 AND at > ?").get(user.id, new Date(Date.now() - CODE_MS).toISOString()) as { n: number };
  if (n >= TRIES) no('code_tries');
  const row = db.prepare('SELECT * FROM ai_operator_codes WHERE code_hash = ? ORDER BY id DESC LIMIT 1').get(hashOf(String(typed ?? '').toUpperCase().replace(/[^A-Z0-9]/g, ''))) as { id: number; owner: number; until: string; closed_at: string | null } | undefined;
  if (!row) return no('code_wrong');
  if (row.closed_at || row.until <= nowIso() || joinNow(db)) no('code_old');
  inTransaction(db, () => {
    db.prepare('UPDATE ai_operator_codes SET closed_at = ? WHERE id = ?').run(nowIso(), row.id);
    db.prepare('INSERT INTO ai_operators (owner, engineer, at) VALUES (?, ?, ?)').run(row.owner, user.id, nowIso());
    event(db, user.id, 'operator', null, true); record(db, user, 'ai.operator', 'joined'); // in the log of their company, which also keeps their number from being given to somebody else
  });
}
export function endOperator({ db }: Small, by: User): void {
  const now = joinNow(db);
  if (!now) throw new Refusal('No engineer account is joined.', 409);
  db.prepare('UPDATE ai_operators SET ended_at = ? WHERE id = ?').run(nowIso(), now.id); event(db, by.id, 'operator_end', null, true);
}
export function operatorView(context: Small) {
  const { config, db } = context, now = joinNow(db), code = db.prepare('SELECT until FROM ai_operator_codes WHERE closed_at IS NULL AND until > ?').get(nowIso()) as { until: string } | undefined;
  const who = now ? db.prepare('SELECT users.username, users.display_name AS name, companies.name AS company FROM users LEFT JOIN companies ON companies.id = users.company_id WHERE users.id = ?').get(now.engineer) as { username: string; name: string; company: string | null } : null;
  return { on: config.aiOperator !== null, joined: now && who ? { ...who, at: now.at, works: whyNotOperator(context, now.engineer) === null } : null, code: code ?? null };
}

// ---------- the question of an engineer ----------
/** what lets one question of this engineer past the wall between the owner's sign-in and the companies (llm.ts OWNERS). It is made here for one request, cannot be written by a request, and is looked up again at every question */
const keys = new WeakMap<object, number>();
export function mayAsk(context: Small, key: object | undefined, company: string | null): boolean {
  const engineer = key ? keys.get(key) : undefined;
  return engineer !== undefined && whyNotOperator(context, engineer) === null && (context.db.prepare('SELECT company_id AS c FROM users WHERE id = ?').get(engineer) as { c: string }).c === company;
}
/** the addresses where agents of the active set work for an engineer on a press of theirs. The steps of a workflow have their own (STEPS); its jobs are in neither: they go the way of the company, as before */
const WORKS = /^\/api\/(?:(?:architect|made|proposals)(?:\/|$)|studio\/projects\/:project\/answers$)/, NOT = /^\/api\/architect\/test$/;
/** the two presses of a project where the choice of its owner counts (ai/choice.ts). Everywhere else the version's own model answers */
const CHOSEN = ['/api/architect/talk', '/api/architect/propose', '/api/architect/ask', '/api/studio/projects/:project/answers'];
/** the presses that try or test the draft of a project by hand: the steps of its workflow ask */
const STEPS = /^\/api\/(?:draft\/(?:try|test)$|studio\/projects\/:project\/tests(?:\/|$))/;
/** the steps of a workflow, on a try or a test that its owner, the operator, pressed. Every step asks the one the project chose, else the one the active Architect version names: what a step or a version names is not asked. Looked up again at
 *  every question, also long after the press: still the operator, still their project, still there. A closed way stops the round (AiClosed): it is no fault of the step, so no other way of the step is taken */
function stepsAsk(context: Ctx, llm: Llm, user: User, project: string): Llm {
  const key = {}; keys.set(key, user.id);
  const closed = (code: Reason) => new AiClosed(REASONS[code], 503, { code });
  const who = async () => {
    if (whyNotOperator(context, user.id) || ownerIdOf(context.db, project) !== user.id || archivedOf(context.db, project)) throw closed('not_operator');
    const choice = choiceOf(context.db, project, user.id);
    if (choice) return { ...choice, code: await whyNotOffered(context, choice) };
    const at = (await resolveAll(context)).positions.find((p) => p.position === 'architect');
    return at ? { provider: at.provider, model: at.model, effort: at.effort, code: at.code } : { provider: null, model: null, effort: null, code: 'position_unknown' as Reason };
  };
  return { ...llm, made: { brand: 'claude', way: 'account' }, once: true,
    status: async (route) => { if (route.way !== 'account') return llm.status(route); try { const { code } = await who(); return code ? { ok: false, reason: REASONS[code] } : { ok: true }; } catch (e) { if (e instanceof AiClosed) return { ok: false, reason: e.message }; throw e; } },
    ask: async (request: AskRequest) => {
      const at = await who();
      if (at.provider) request.onWho?.({ provider: at.provider, model: at.model!, effort: at.effort! });
      if (at.code) throw closed(at.code);
      try { return await llm.ask({ ...request, model: at.model!, effort: at.effort!, route: { brand: at.provider!, way: 'account' }, operator: key }); } catch (error) {
        const code = connectionOf(context).closed(at.provider!); // the sign-in ended, or another question took the last call, while this one was asked
        if (code === 'signin_refused' || code === 'signin_ended' || error instanceof RouteUnavailable) throw code ? closed(code) : new AiClosed((error as Error).message, 503);
        throw error;
      }
    } };
}
/** the AI as it was before the agents of the active set were laid over it (withOperatorAi) */
const plain = new WeakMap<object, Llm>();
/** a test begun by words in the talk (studio/live.ts talkIn), or over MCP by the key of the engineer (capability/engineer.ts), whose address gave it no AI of its own: its steps ask as those of a test begun by its own press (STEPS), under the same rules, looked up again at every question */
export const asSteps = (context: Ctx & { llm: Llm }, user: User, project: string): Llm => { const llm = plain.get(context.llm) ?? (context.config.aiOperator && !notThemselves(user) && !whyNotOperator(context, user.id) ? context.llm : undefined); return llm && ownerIdOf(context.db, project) === user.id ? stepsAsk(context, llm, user, project) : context.llm; };
/** for the engineer who is the operator: the agents of the active set are answered by what AI Connection has for them, or refused with the reason. Everybody else, and every other address, gets the AI they had */
export function withOperatorAi(context: Ctx, llm: Llm, user: User, address: string, project: string): Llm {
  const steps = STEPS.test(address);
  if (!context.config.aiOperator || !(steps || WORKS.test(address)) || NOT.test(address) || notThemselves(user) || whyNotOperator(context, user.id)) return llm;
  if (steps) return ownerIdOf(context.db, project) === user.id ? stepsAsk(context, llm, user, project) : llm;
  const key = {}; keys.set(key, user.id);
  const choice = CHOSEN.includes(address) ? choiceOf(context.db, project, user.id) : null; // one for the whole press: a choice made while it is answered counts from the next one
  const main = address.startsWith('/api/made') ? 'tool-builder' : 'architect', closed = (code: Reason) => refuse(code, 503);
  const over: Llm = { ...llm, made: { brand: 'claude', way: 'account' }, once: true, // the brand here is only a name for "an account": which one answers is resolved at each question
    status: async (route) => {
      if (route.way !== 'account') return llm.status(route);
      const at = (await resolveAll(context)).positions.find((p) => p.position === main);
      const code = at ? (await answering(context, at, choice)).code : 'position_unknown';
      return code ? { ok: false, reason: REASONS[code] } : { ok: true };
    },
    ask: async (request: AskRequest) => {
      if (request.route?.way !== 'account') return llm.ask(request);
      const at = (await resolveAll(context)).positions.find((p) => p.agent === request.agent?.id && p.version === request.agent?.version);
      if (!at) throw closed('agent_not_in_set');
      const who = await answering(context, at, choice);
      if (who.provider) asks(context.db, { provider: who.provider, model: who.model!, effort: who.effort! }); // written before it is asked, so a run that fails says who it was too
      if (who.code) throw closed(who.code);
      if (request.model !== at.model || request.effort !== at.effort) throw closed('choice_not_allowed');
      return llm.ask({ ...request, model: who.model!, effort: who.effort!, route: { brand: who.provider!, way: 'account' }, operator: key });
    } };
  plain.set(over, llm); return over;
}
