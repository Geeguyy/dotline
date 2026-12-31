// One door to the AI. Behind it, five ways, one file each in server/ai/:
//   recorded      answers saved from real calls earlier (the default: tests, and anyone with no account)
//   claude-local  the Claude account on this Mac       codex-local  the Codex (ChatGPT) account on this Mac
//   claude-api    Anthropic API key, paid per use      openai-api   OpenAI API key, paid per use
// The door checks, in order: is the brand allowed, does the way work now, does this model take this effort,
// and (API only) is today's money limit above zero, is the model's price known, and does the most this call
// could cost still fit under today's limit (held before the call, see apiMoney.ts). Any "no" stops with the reason.
// It never moves to another brand or way by itself: the person chooses again.
import type { Config, LlmMode } from './config.ts';
import type { SignIn } from './ai/connection.ts';
import { catalogFor, type Catalog } from './ai/catalog.ts';
import { claudeAccountProvider } from './ai/claudeAccount.ts';
import { claudeApiProvider } from './ai/claudeApi.ts';
import { codexAccount } from './ai/codexAccount.ts';
import { openaiApiProvider } from './ai/openaiApi.ts';
import { recordedProvider, saveRecording } from './ai/recorded.ts';
import { standInProvider } from './ai/standIn.ts';
import { BRANDS, NoRecording, RouteUnavailable, routeId, type AskRequest, type AskResult, type Brand, type Provider, type Route, type RouteId, type Way } from './ai/types.ts';
import { inputTokensAtMost, usdOf, type Hold, type Price } from './apiMoney.ts';
import { companyInHand } from './companyScope.ts';
import { Refusal } from './util.ts';

export { AiClosed, AiTimeout, BRANDS, NoRecording, RouteUnavailable, WAYS, routeId } from './ai/types.ts';
export { recordedKeys } from './ai/recorded.ts';
export type { AskRequest, AskResult, Brand, Route, RouteId, Way } from './ai/types.ts';

/** what the app knows that the door needs: which brands the company allows, the API money limit, and the money ledger */
export type Guard = {
  allowedBrands: () => Brand[];
  apiCapUsd: () => number;
  appRefuses: (route: Route, model?: string) => string | null; // the owner's layer: null = the app offers it
  apiSpentTodayUsd: () => number;
  apiPrice: (model: string) => Price | null;                        // null = not checked, so not called
  holdApiMoney: (route: Route, model: string, usd: number) => Hold; // check and hold in one step
  settleApiMoney: (id: number, realUsd: number | null) => void;     // null = failed: the held amount stays
  ownAccount?: (company: string | null) => Config | null; // the test room of the owner, when they turned their own account on for it (owner/labAi.ts): the settings with its own count
  signIn?: (brand: Brand) => SignIn | null; // the sign-in of AI Connection for this brand (ai/connection.ts)
  operator?: (key: object | undefined, company: string | null) => boolean; // the question is of the one engineer account joined to the owner of the sign-ins (ai/operator.ts), looked up now
  accountSaid?: (route: Route, model: string, error?: unknown) => unknown; // an account answered, or did not: written down, and the error to go on with
  countAgent?: (request: AskRequest, route: Route, result: Omit<AskResult, 'sent'> | null, ms: number) => void; // a call of one of the app's own agents (appAgents/door.ts)
};
const OPEN_GUARD: Guard = {
  allowedBrands: () => ['claude', 'codex'], apiCapUsd: () => 0, apiSpentTodayUsd: () => 0, appRefuses: () => null,
  apiPrice: () => null, holdApiMoney: () => ({ reason: 'ไม่มีบัญชีเงิน API' }), settleApiMoney: () => {},
};

export const OWNERS = 'บัญชี AI ของเครื่องนี้เป็นของเจ้าของแอป งานของบริษัทใช้ทางนี้ไม่ได้';

export type Llm = {
  mode: RouteId;   // the default way, from local/config.json
  route: Route;
  once?: true;     // every call counts against a number somebody typed: one that fails is not made again by itself
  made: Route;     // the way of a version that was made on the pages (it names none itself): the stand-in, until somebody says otherwise
  ask: (request: AskRequest) => Promise<AskResult>;
  status: (route: Route, operator?: object) => Promise<{ ok: true } | { ok: false; reason: string }>;
  catalog: (brand: Brand, way: Way) => Promise<Catalog>;
};

/**
 * The same AI, reading and saving recorded answers in one folder: the project of the request or the job.
 * A request that already names a folder (Brain questions across projects) keeps it.
 */
export function forRecordings(llm: Llm, dir: string): Llm {
  return { ...llm, ask: (request) => llm.ask({ ...request, recordedDir: request.recordedDir ?? dir }) };
}

/**
 * After an error: was the AI really asked? Nothing recorded, or a way or model refused before the call: no.
 * Anything else (no answer in time, an answer that cannot be used) was a call, and counts as one.
 */
export const wasAsked = (error: unknown): boolean => !(error instanceof NoRecording || error instanceof Refusal);

/** a person's own install: what is not answered by a real AI is not answered */
const NOTHING_PRETENDS = 'No AI answers this here. In an install of your own no simulated answer takes its place. Connect Claude Code or Codex on Platform Admin, AI Connection.';
export function defaultRoute(mode: LlmMode): Route {
  const routes: Record<LlmMode, Route> = {
    recorded: { brand: 'claude', way: 'recorded' }, 'stand-in': { brand: 'claude', way: 'stand-in' }, 'claude-local': { brand: 'claude', way: 'account' }, 'codex-local': { brand: 'codex', way: 'account' },
    api: { brand: 'claude', way: 'api' }, 'claude-api': { brand: 'claude', way: 'api' }, 'openai-api': { brand: 'codex', way: 'api' },
  };
  return routes[mode];
}

export function createLlm(config: Config, guard: Guard = OPEN_GUARD): Llm {
  const codex = codexAccount(config, () => guard.signIn?.('codex') ?? null);
  const providers: Record<RouteId, Provider> = {
    recorded: recordedProvider(),
    'stand-in': standInProvider(),
    'claude-local': claudeAccountProvider(config, () => guard.signIn?.('claude') ?? null),
    'codex-local': codex.provider,
    'claude-api': claudeApiProvider(config),
    'openai-api': openaiApiProvider(config),
  };
  /** the account of this machine for the test room, or null for everybody else */
  const ownFor = (route: Route): Provider | null => { const own = route.brand === 'claude' && route.way === 'account' ? guard.ownAccount?.(companyInHand()) : null; return own ? claudeAccountProvider(own) : null; };
  const catalog = (brand: Brand, way: Way) => catalogFor(brand, way, codex.listModels);

  async function status(route: Route, operator?: object): Promise<{ ok: true } | { ok: false; reason: string }> {
    if (config.aiOperator === 'own' && (route.way === 'stand-in' || route.way === 'recorded')) return { ok: false, reason: NOTHING_PRETENDS };
    // the account of this machine is its owner's: work of a company never goes there, whoever sends it (D01). A trial somebody opened the app for is the one exception, and that is said when it starts
    const own = ownFor(route);
    if (route.way === 'account' && companyInHand() !== null && !config.accountTrial && !own && !guard.operator?.(operator, companyInHand())) return { ok: false, reason: OWNERS };
    const offered = guard.appRefuses(route);
    if (offered) return { ok: false, reason: offered };
    if (!guard.allowedBrands().includes(route.brand)) return { ok: false, reason: `บริษัทนี้ยังไม่เปิดให้ใช้ ${BRANDS[route.brand]} (ผู้ดูแลเปิดได้ที่หน้า "AI ที่ใช้ได้")` };
    const way = await (own ?? providers[routeId(route)]).status();
    if (!way.ok || route.way !== 'api') return way;
    const cap = guard.apiCapUsd();
    if (cap <= 0) return { ok: false, reason: 'API ปิดอยู่: เพดานเงินต่อวันเป็น 0 (ยังไม่เคยลองของจริง)' };
    if (guard.apiSpentTodayUsd() >= cap) return { ok: false, reason: `ใช้เงิน API วันนี้ครบเพดาน $${cap} แล้ว` };
    return { ok: true };
  }

  async function ask(request: AskRequest): Promise<AskResult> {
    const route = request.route ?? defaultRoute(config.llmMode);
    const checked = await status(route, request.operator);
    if (!checked.ok) throw new RouteUnavailable(checked.reason);
    // an unpriced model is refused before anything else is asked of the brand: its cost could not be counted
    if (route.way === 'api' && !guard.apiPrice(request.model)) throw new RouteUnavailable(`ไม่ทราบราคาของ model ${request.model} ทาง API จึงไม่เรียก เพราะนับเงินไม่ได้ (ราคาต้องอยู่ในไฟล์ที่ตรวจแล้ว)`);
    if (route.way !== 'recorded' && route.way !== 'stand-in') await checkModel(route, request);
    const began = Date.now(); let result: Omit<AskResult, 'sent'>;
    try { result = route.way === 'api' ? await askPaid(route, request) : await (ownFor(route) ?? providers[routeId(route)]).ask({ ...request, route }); } catch (error) {
      if (request.agent && wasAsked(error)) guard.countAgent?.(request, route, null, Date.now() - began);
      throw route.way === 'account' && wasAsked(error) && !ownFor(route) ? guard.accountSaid?.(route, request.model, error) ?? error : error;
    }
    if (request.agent) guard.countAgent?.(request, route, result, Date.now() - began);
    if (route.way === 'account' && !ownFor(route)) guard.accountSaid?.(route, request.model);
    // a real answer is kept in the folder of the request's own project, never in another's
    if (config.recordAnswers && route.way !== 'recorded' && route.way !== 'stand-in' && request.recordedDir) saveRecording(request.recordedDir, request, result);
    return { ...result, sent: { system: request.system, prompt: request.prompt } };
  }

  /** an API way: the price must be known, the most it could cost is held first, and the real cost (or the hold, on failure) is kept */
  async function askPaid(route: Route, request: AskRequest) {
    const provider = providers[routeId(route)];
    const price = guard.apiPrice(request.model) as Price; // checked in ask()
    const most = usdOf(price, inputTokensAtMost(request), provider.maxOutputTokens ?? 0);
    const hold = guard.holdApiMoney(route, request.model, most);
    if ('reason' in hold) throw new RouteUnavailable(hold.reason);
    request.onHold?.(most);
    try {
      const result = await provider.ask({ ...request, route });
      guard.settleApiMoney(hold.id, usdOf(price, result.tokensIn, result.tokensOut));
      return result;
    } catch (error) {
      guard.settleApiMoney(hold.id, null);
      throw error;
    }
  }

  /** the model must be one this brand offers on this way, and the effort one that model takes */
  async function checkModel(route: Route, request: AskRequest): Promise<void> {
    const offered = guard.appRefuses(route, request.model);
    if (offered) throw new RouteUnavailable(offered);
    const list = await catalog(route.brand, route.way);
    const model = list.models.find((m) => m.id === request.model);
    if (!model) throw new Refusal(`${BRANDS[route.brand]} ไม่มี model ${request.model} ให้ใช้ทางนี้${list.reason ? ` (${list.reason})` : ''}`);
    if (!model.efforts.includes(request.effort)) throw new Refusal(`${model.name} ไม่มี effort ระดับ ${request.effort} (มี ${model.efforts.join(', ')})`);
  }

  const route = defaultRoute(config.llmMode);
  return { mode: routeId(route), route, made: defaultRoute(config.madeMode), ask, status, catalog };
}
