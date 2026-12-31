// Which AI the company may use, and what the ask page may offer. Kept in SQL settings, changed only by an admin.
//   allowedBrands   the brands this company allows (admin): Claude, Codex, or both
//   apiDailyCapUsd  money the API ways may spend in one day; 0 = the API ways are off (the start)
// For now admin means "this whole install"; when companies come (plan item 14) these move to one row per company.
import { countAgent } from './appAgents/door.ts';
import { record } from './audit.ts';
import type { User } from './auth.ts';
import type { Context } from './context.ts';
import { inTransaction, type Db } from './db.ts';
import { BRANDS, WAYS, type Brand, type Guard, type Way } from './llm.ts';
import { priceOf } from './ai/catalog.ts';
import { connectionOf } from './ai/connection.ts';
import { mayAsk } from './ai/operator.ts';
import { apiSpentTodayUsd, holdApiMoney, settleApiMoney } from './apiMoney.ts';
import { appRefuses, currentCompany, getCompanySetting, setCompanySetting } from './companyScope.ts';
import { employeesAi, saveEmployeesAi } from './companyAi.ts';
import type { Config } from './config.ts';
import { ownAccountFor } from './owner/labAi.ts';
import { DEFAULTS } from './settings.ts';
import { Refusal } from './util.ts';

const ALL_BRANDS: Brand[] = ['claude', 'codex'];

/** the brands this request's company allows (a company admin chooses), inside what the app offers (the owner) */
export function allowedBrands(db: Db): Brand[] {
  return getCompanySetting(db, 'allowedBrands', DEFAULTS.allowedBrands).split(',').filter((b): b is Brand => (ALL_BRANDS as string[]).includes(b));
}

export const apiCapUsd = (db: Db): number => Number(getCompanySetting(db, 'apiDailyCapUsd', DEFAULTS.apiDailyCapUsd)) || 0;

export const guardOf = (db: Db, config: Config): Guard => ({
  allowedBrands: () => allowedBrands(db),
  apiCapUsd: () => apiCapUsd(db),
  appRefuses: (route, model) => appRefuses(db, route.brand, route.way, model),
  apiSpentTodayUsd: () => apiSpentTodayUsd(db),
  apiPrice: (model) => priceOf(model), // only prices from a checked file; a typed-in guess is not enough to spend money
  holdApiMoney: (route, model, usd) => holdApiMoney(db, { route, model, usd, capUsd: apiCapUsd(db) }),
  settleApiMoney: (id, realUsd) => settleApiMoney(db, id, realUsd),
  signIn: (brand) => connectionOf({ config, db }).signIn(brand),
  operator: (key, company) => mayAsk({ config, db }, key, company),
  accountSaid: (route, model, error) => connectionOf({ config, db }).said(route, model, error),
  ownAccount: (company) => ownAccountFor(config, db, company),
  countAgent: (request, route, result, ms) => { try { countAgent(db, request, route, result, ms); } catch (error) { console.error('นับการใช้ agent ของแอปไม่ได้:', error); } }, // an answer that came is not lost over a count
});

/** for the ask bar: each allowed brand, each way, whether it works now (and why not), and its models with their efforts */
export async function aiOptions(context: Context) {
  const ways: Way[] = ['account', 'api', 'recorded'];
  const brands = await Promise.all(allowedBrands(context.db).map(async (brand) => ({
    id: brand,
    name: BRANDS[brand],
    ways: await Promise.all(ways.map(async (way) => {
      const status = await context.llm.status({ brand, way });
      const catalog = way === 'recorded' ? null : await context.llm.catalog(brand, way);
      return { id: way, name: WAYS[way], ok: status.ok, reason: status.ok ? null : status.reason, models: (catalog?.models ?? []).filter((m) => !appRefuses(context.db, brand, way, m.id)), source: catalog?.source ?? null, checkedAt: catalog?.checkedAt ?? null };
    })),
  })));
  return { brands, defaultRoute: context.llm.route, apiTried: false };
}

/** for the admin page: the same, plus the settings an admin may change */
export async function aiSettings(context: Context) {
  const all = ALL_BRANDS.map((b) => ({ id: b, name: BRANDS[b] }));
  return { ...(context.config.latest ? { employees: employeesAi(context, currentCompany()) } : {}), allBrands: all, allowed: allowedBrands(context.db), apiDailyCapUsd: apiCapUsd(context.db), apiSpentTodayUsd: apiSpentTodayUsd(context.db), options: await aiOptions(context) };
}

export function saveAiSettings(context: Context, user: User, input: { allowed?: unknown; apiDailyCapUsd?: unknown; employees?: { way?: unknown; key?: unknown } }) {
  // both are checked before either is kept, so what the log says is all that changed
  const now = () => ({ allowed: allowedBrands(context.db), apiDailyCapUsd: apiCapUsd(context.db) });
  const list = Array.isArray(input.allowed) ? input.allowed.filter((b): b is Brand => (ALL_BRANDS as unknown[]).includes(b)) : [];
  if (input.allowed !== undefined && !list.length) throw new Refusal('ต้องเปิดอย่างน้อยหนึ่งยี่ห้อ');
  const cap = Number(input.apiDailyCapUsd);
  if (input.apiDailyCapUsd !== undefined && (!Number.isFinite(cap) || cap < 0 || cap > 100)) throw new Refusal('เพดานเงิน API ต่อวันต้องอยู่ระหว่าง 0 ถึง 100 ดอลลาร์');
  const before = now(), way = () => employeesAi(context, currentCompany()), was = way();
  inTransaction(context.db, () => {
    if (input.allowed !== undefined) setCompanySetting(context.db, 'allowedBrands', [...new Set(list)].join(','), user.id);
    if (input.apiDailyCapUsd !== undefined) setCompanySetting(context.db, 'apiDailyCapUsd', String(cap), user.id);
    if (input.employees && context.config.latest) saveEmployeesAi(context, user, input.employees, currentCompany());
    record(context.db, user, 'ai.settings', 'AI ที่ใช้ได้', { from: { ...before, ...(input.employees ? { employees: was.way, key: was.hasKey } : {}) }, to: { ...now(), ...(input.employees ? { employees: way().way, key: way().hasKey } : {}) } });
  });
  return aiSettings(context);
}
