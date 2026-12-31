// The money limit for the paid API ways, kept in SQL (table api_money). Three rules:
//   1. a model with no checked price is not called: the cost could not be counted
//   2. before a call, hold the most it could cost (the text sent, counted high, plus the answer's token limit);
//      if what is already spent or held today plus this would pass today's limit, the call does not go out.
//      Checking and holding happen in one step, so two questions at the same moment cannot both slip under the limit
//   3. after the call, an answer replaces the held amount with its real cost; a failure or time-out keeps the held amount
import type { Db } from './db.ts';
import { inTransaction } from './db.ts';
import type { AskRequest, Route } from './ai/types.ts';
import { routeId } from './ai/types.ts';
import { currentCompany } from './companyScope.ts';
import { nowIso } from './util.ts';

export type Price = { input: number; output: number }; // USD per million tokens

/**
 * Tokens the text could be, counted high on purpose: one token per character.
 * Real Thai and English text is fewer tokens than characters, so the hold is never too small.
 */
export function inputTokensAtMost(request: Pick<AskRequest, 'system' | 'prompt' | 'schema'>): number {
  const chars = [...request.system].length + [...request.prompt].length + JSON.stringify(request.schema).length;
  return chars + 200; // room for the message wrapping each API adds
}

export const usdOf = (price: Price, tokensIn: number, tokensOut: number): number => (tokensIn * price.input + tokensOut * price.output) / 1_000_000;

/** the start of today on this machine's clock */
function midnightIso(): string {
  const midnight = new Date();
  midnight.setHours(0, 0, 0, 0);
  return midnight.toISOString();
}

/** money spent or held today: answered calls at their real cost, everything else at the amount held */
export function apiSpentTodayUsd(db: Db): number {
  // each company's own money: its limit counts only its own calls
  const row = db.prepare('SELECT COALESCE(SUM(usd), 0) AS usd FROM api_money WHERE created_at >= ? AND company_id = ?').get(midnightIso(), currentCompany()) as { usd: number };
  return row.usd;
}

export type Hold = { id: number } | { reason: string };

/** check and hold in one step: the row id, or the reason when the hold would pass today's limit */
export function holdApiMoney(db: Db, x: { route: Route; model: string; usd: number; capUsd: number }): Hold {
  return inTransaction(db, () => {
    const spent = apiSpentTodayUsd(db);
    if (spent + x.usd > x.capUsd) {
      return { reason: `เงิน API วันนี้ไม่พอสำหรับครั้งนี้ (ใช้และกันไว้แล้ว $${spent.toFixed(4)} · ครั้งนี้อาจใช้ถึง $${x.usd.toFixed(4)} · เพดาน $${x.capUsd})` };
    }
    const r = db.prepare('INSERT INTO api_money (route, model, held_usd, usd, state, created_at, company_id) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .run(routeId(x.route), x.model, x.usd, x.usd, 'held', nowIso(), currentCompany());
    return { id: Number(r.lastInsertRowid) };
  });
}

/** the real cost after an answer, or null when the call failed or timed out (the held amount stays) */
export function settleApiMoney(db: Db, id: number, realUsd: number | null): void {
  if (realUsd === null) db.prepare("UPDATE api_money SET state = 'failed', settled_at = ? WHERE id = ?").run(nowIso(), id);
  else db.prepare("UPDATE api_money SET state = 'done', usd = ?, settled_at = ? WHERE id = ?").run(realUsd, nowIso(), id);
}

/** rows still "held" when the app starts belong to calls cut off by a stop: they keep the held amount, as failures */
export function closeOpenHolds(db: Db): void {
  db.prepare("UPDATE api_money SET state = 'failed', settled_at = ? WHERE state = 'held'").run(nowIso());
}
