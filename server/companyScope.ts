// Which company the work in hand belongs to: a request (its person's company) or a queued job (its project's company).
// The AI door asks this for the company's brands and money limit, so no call site has to pass it along.
// Kept with AsyncLocalStorage: each request and each job carries its own, even when several overlap in time.
import { AsyncLocalStorage } from 'node:async_hooks';
import type { Db } from './db.ts';
import { FIRST_COMPANY } from './companies.ts';
import { nowIso } from './util.ts';

const store = new AsyncLocalStorage<string>();

export const inCompany = <T>(company: string, work: () => T): T => store.run(company, work);

/** the company of the request or job in hand, or null when there is none: a script, the app itself */
export const companyInHand = (): string | null => store.getStore() ?? null;
/** outside any request or job (a script, a test of the door alone): the first company */
export const currentCompany = (): string => store.getStore() ?? FIRST_COMPANY;

export function getCompanySetting(db: Db, key: string, fallback: string, company = currentCompany()): string {
  const row = db.prepare('SELECT value FROM company_settings WHERE company_id = ? AND key = ?').get(company, key) as { value: string } | undefined;
  return row?.value ?? fallback;
}

export function setCompanySetting(db: Db, key: string, value: string, userId: number, company = currentCompany()): void {
  db.prepare(`INSERT INTO company_settings (company_id, key, value, updated_by, updated_at) VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(company_id, key) DO UPDATE SET value = excluded.value, updated_by = excluded.updated_by, updated_at = excluded.updated_at`)
    .run(company, key, value, userId, nowIso());
}

/**
 * The owner's layer: is this brand, way (and model) offered by the app at all? A row for the exact model wins over '*'.
 * Recorded answers call no AI and are always offered. Returns the reason when not offered, else null.
 */
export function appRefuses(db: Db, brand: string, way: string, model?: string): string | null {
  if (way === 'recorded' || way === 'stand-in') return null; // no AI is called
  const rows = db.prepare("SELECT model, state FROM app_ai WHERE brand = ? AND way = ? AND model IN (?, '*')").all(brand, way, model ?? '*') as { model: string; state: string }[];
  const row = rows.find((r) => r.model === model) ?? rows.find((r) => r.model === '*');
  if (!row || row.state === 'added' || row.state === 'off') return `ปิดโดยผู้ดูแลแอป: ${model && row?.model === model ? `model ${model}` : 'ทางนี้'} ยังไม่เปิดให้บริษัทใช้`;
  return null;
}
