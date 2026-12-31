// The addresses of AI Connection (../ai/connection.ts, ../ai/operator.ts): the owner of the app connects a provider once, and the engineer account joined to them asks what would answer. No answer here holds a token, a code of a sign-in, an e-mail or a word a program said.
import { companyInHand } from '../companyScope.ts';
import type { AppContext, Context } from '../context.ts';
import type { User } from '../auth.ts';
import type { Request, Route } from '../routes.ts';
import { connectionOf, event, NAMES, PROVIDERS, REASONS, refuse, type Reason } from '../ai/connection.ts';
import { endOperator, makeCode, mustBeOperator, operatorView, resolveAll, takeCode } from '../ai/operator.ts';
import { routeId, type Brand } from '../ai/types.ts';
import { nowIso, Refusal } from '../util.ts';

const brandOf = (x: unknown): Brand => { if (!(PROVIDERS as unknown[]).includes(x)) throw new Refusal('There is no such provider.', 404); return x as Brand; };

/** the page. It starts a look at the sign-ins when the last one is old, and does not wait for it */
export async function connectionPage(context: AppContext) {
  const { db } = context, c = connectionOf(context); c.wake();
  const { set, positions } = await resolveAll(context, { now: true });
  const providers = await Promise.all(PROVIDERS.map(async (id) => {
    const state = c.stateOf(id), used = positions.filter((p) => p.provider === id), hand = Boolean(c.hand(id));
    const list = (id === 'claude' || ['connected', 'disconnected', 'ended'].includes(state)) ? await context.llm.catalog(id, 'account') : null;
    const models = (list?.models ?? []).map((m) => ({ id: m.id, name: m.name, inSet: used.some((p) => p.model === m.id), canTest: m.efforts.includes('medium') })), first = models.find((m) => m.canTest && m.id === used[0]?.model) ?? models.find((m) => m.canTest) ?? null; // the model of the first position, the Architect
    const code: Reason | 'no_agent_uses' | null = c.closed(id) ?? used.find((p) => !p.ready)?.code ?? (used.length ? null : 'no_agent_uses');
    return { id, name: NAMES[id], state, hand, route: routeId({ brand: id, way: 'account' }), ...c.record(id), calls: c.calls(id), ready: { is: code === null, code, reason: code && code !== 'no_agent_uses' ? REASONS[code] : null }, models, modelsFrom: id === 'claude' ? 'app' : 'program', modelsAsOf: list?.checkedAt ?? null, test: first && ['connected', 'by_hand'].includes(state) && !c.calls(id).code ? { model: first.id, name: first.name } : null };
  }));
  const events = db.prepare('SELECT ai_events.id, at, users.display_name AS by, what, provider, ok, why FROM ai_events JOIN users ON users.id = by_user ORDER BY ai_events.id DESC LIMIT 12').all();
  return { at: nowIso(), testStart: c.test, set, positions, providers, operator: operatorView(context), events: events.map((e) => ({ ...e, ok: e.ok === 1 })) };
}
const press = async (c: AppContext, work: (x: ReturnType<typeof connectionOf>) => unknown) => { await work(connectionOf(c)); return connectionPage(c); };

/** one real question of the owner's own, on a press: a made-up sentence, no word of a company. The model is one of the provider's list, chosen before the press; it changes no agent */
async function testAi(context: AppContext, r: Request) {
  const brand = brandOf(r.body.provider), now = (await connectionPage(context)).providers.find((p) => p.id === brand)!, no = connectionOf(context).closed(brand);
  if (no && no !== 'signin_refused') { event(context.db, r.user.id, 'test', brand, false, no); throw refuse(no); }
  if (!now.test) throw new Refusal('This provider lists no model to test with.', 409);
  const chosen = now.models.find((m) => m.id === r.body.model && m.canTest);
  if (!chosen) throw new Refusal('This provider does not list that model for a test. Read the page again.', 409);
  try {
    await context.llm.ask({ purpose: 'bare', system: 'You answer a connection test. Give back the word you are asked for and nothing else.', prompt: 'Connection test. Put the word "ready" in the field "word".', schema: { type: 'object', properties: { word: { type: 'string' } }, required: ['word'], additionalProperties: false }, model: chosen.id, effort: 'medium', recordKey: '', recordedDir: '', route: { brand, way: 'account' } });
  } catch (error) {
    if (error instanceof Refusal) { event(context.db, r.user.id, 'test', brand, false, 'not_asked'); throw error; }
    event(context.db, r.user.id, 'test', brand, false, connectionOf(context).record(brand).failed?.kind ?? 'failed');
    return { ...(await connectionPage(context)), answered: false };
  }
  event(context.db, r.user.id, 'test', brand, true);
  return { ...(await connectionPage(context)), answered: true };
}

// ---------- Engineering: RUNTIME-CONTRACT.md ----------
async function runtimeOf(context: Context, user: User) { mustBeOperator(context, user); return { at: nowIso(), company: companyInHand(), ...(await resolveAll(context)) }; }
async function checkOne(context: Context, r: Request) {
  mustBeOperator(context, r.user);
  if (Object.keys(r.body).some((k) => k !== 'position')) throw refuse('choice_not_allowed', 400);
  const { positions } = await resolveAll(context), found = positions.find((p) => p.position === r.body.position);
  if (!found) throw refuse('position_unknown', 404);
  return found;
}

const own = { latestOnly: true, needs: 'agent.manage' } as const, engineer = { company: true, latestOnly: true, needs: 'engineer.read' } as const, AT = '/api/owner/ai-connection';
export const AI_OWNER_ROUTES: Route[] = [
  { method: 'GET', path: AT, ...own, handle: (c) => connectionPage(c) },
  { method: 'POST', path: `${AT}/refresh`, ...own, handle: (c) => press(c, (x) => Promise.all(PROVIDERS.map((p) => x.check(p, true)))) },
  { method: 'POST', path: `${AT}/connect`, ...own, handle: (c, r) => press(c, (x) => x.connect(brandOf(r.body.provider), r.user.id, r.body.again === true)) },
  { method: 'POST', path: `${AT}/cancel`, ...own, handle: (c, r) => press(c, (x) => x.cancel(brandOf(r.body.provider), r.user.id)) },
  { method: 'POST', path: `${AT}/disconnect`, ...own, handle: (c, r) => press(c, (x) => x.disconnect(brandOf(r.body.provider), r.user.id)) },
  { method: 'POST', path: `${AT}/test`, ...own, handle: (c, r) => testAi(c, r) },
  { method: 'POST', path: `${AT}/code`, ...own, handle: (c, r) => makeCode(c, r.user) },
  { method: 'POST', path: `${AT}/end`, ...own, handle: (c, r) => press(c, () => endOperator(c, r.user)) },
];
export const AI_ROUTES: Route[] = [
  { method: 'GET', path: '/api/ai/runtime', ...engineer, handle: (c, r) => runtimeOf(c, r.user) },
  { method: 'POST', path: '/api/ai/runtime/check', ...engineer, handle: (c, r) => checkOne(c, r) },
  { method: 'POST', path: '/api/ai/operator', ...engineer, handle: (c, r) => { takeCode(c, r.user, r.body.code); return runtimeOf(c, r.user); } },
];
