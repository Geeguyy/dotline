// Which AI does the work employees send in the web page and in batches (AI ที่ใช้ได้): the stand-in of this machine until the admin gives the API key of the company and says so. The key is kept in
// secrets.json (secrets.ts), never in SQL and never shown again; the most it may cost a day is the limit of apiMoney.ts.
import type { AppContext } from './context.ts';
import { companyInHand, getCompanySetting, setCompanySetting } from './companyScope.ts';
import type { Config } from './config.ts';
import type { User } from './auth.ts';
import { apiCapUsd } from './aiSettings.ts';
import { withLabAi } from './owner/labAi.ts';
import { hasSecret, keepSecret, secretOf } from './secrets.ts';
import { Refusal } from './util.ts';
import type { Llm, Route } from './llm.ts';

const nameOf = (company: string): string => `ai:${company}:claude`;
export const companyKey = (config: Pick<Config, 'localDir'>, company = companyInHand()): string | null => (company ? secretOf(config, nameOf(company)) : null);
/** a machine that was started for a trial of its own (DOTLINE_MADE_MODE) keeps that; else what the admin of this company chose */
export function routeOf({ db, config }: Pick<AppContext, 'db' | 'config'>, usual: Route, company: string): Route { return usual.way !== 'stand-in' || getCompanySetting(db, 'employeeAi', 'stand-in', company) !== 'claude-api' ? usual : { brand: 'claude', way: 'api' }; }
export const withCompanyAi = (context: Pick<AppContext, 'db' | 'config'>, llm: Llm, company: string): Llm => withLabAi(context, { ...llm, made: routeOf(context, llm.made, company) }, company);

export const employeesAi = ({ db, config }: AppContext, company: string) => ({ way: getCompanySetting(db, 'employeeAi', 'stand-in', company), hasKey: hasSecret(config, nameOf(company)), since: getCompanySetting(db, 'employeeAiKeyAt', '', company) || null });
export function saveEmployeesAi(context: AppContext, admin: User, asked: { way?: unknown; key?: unknown }, company: string): void {
  const { db, config } = context, key = typeof asked.key === 'string' ? asked.key.trim() : null;
  if (key) { if (!/^[\x21-\x7e]{20,300}$/.test(key)) throw new Refusal('รหัส API ไม่ถูกรูปแบบ คัดลอกมาใหม่ทั้งบรรทัด'); keepSecret(config, nameOf(company), key); setCompanySetting(db, 'employeeAiKeyAt', new Date().toISOString(), admin.id, company); }
  if (asked.key === '') { keepSecret(config, nameOf(company), null); setCompanySetting(db, 'employeeAi', 'stand-in', admin.id, company); setCompanySetting(db, 'employeeAiKeyAt', '', admin.id, company); return; } // no key, no paid AI: back to the stand-in at once
  if (asked.way === undefined) return;
  if (!['stand-in', 'claude-api'].includes(String(asked.way))) throw new Refusal('เลือกก่อนว่าให้พนักงานได้ AI ทางไหน');
  if (asked.way === 'claude-api' && !hasSecret(config, nameOf(company))) throw new Refusal('ใส่รหัส API ของบริษัทก่อน', 409);
  if (asked.way === 'claude-api' && apiCapUsd(db) <= 0) throw new Refusal('ตั้งเพดานเงินต่อวันให้มากกว่า 0 ก่อน ไม่อย่างนั้นทุกงานจะหยุด', 409);
  setCompanySetting(db, 'employeeAi', String(asked.way), admin.id, company);
}
