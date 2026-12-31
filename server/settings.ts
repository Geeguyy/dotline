// Settings live in SQL so they change without touching code. Defaults are shown with a label that they are guesses.
import { priceOf } from './ai/catalog.ts';
import type { Db } from './db.ts';
import { nowIso } from './util.ts';

export const DEFAULTS = {
  // USD per million tokens. A starting guess, not checked against a real bill: the settings page says so.
  priceInputPerMTok: '3',
  priceOutputPerMTok: '15',
  // how many jobs may wait in the queue before "the queue is full" shows 100%
  queueCapacity: '20',
  // which AI brands this company may use (aiSettings.ts), and the API money limit per day: 0 = the API ways are off
  allowedBrands: 'claude,codex',
  apiDailyCapUsd: '0',
} as const;

export type SettingKey = keyof typeof DEFAULTS;

export function getSetting(db: Db, key: SettingKey): string {
  const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(key) as { value: string } | undefined;
  return row?.value ?? DEFAULTS[key];
}

export function isDefault(db: Db, key: SettingKey): boolean {
  return !db.prepare('SELECT 1 FROM settings WHERE key = ?').get(key);
}

export function setSetting(db: Db, key: SettingKey, value: string, userId: number): void {
  db.prepare(`
    INSERT INTO settings (key, value, updated_by, updated_at) VALUES (?, ?, ?, ?)
    ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_by = excluded.updated_by, updated_at = excluded.updated_at
  `).run(key, value, userId, nowIso());
}

/** USD per million tokens, as set now */
export function currentPrices(db: Db): { input: number; output: number } {
  return { input: Number(getSetting(db, 'priceInputPerMTok')), output: Number(getSetting(db, 'priceOutputPerMTok')) };
}

/**
 * USD per million tokens for one answer: the model's price from the checked list (config/claude-models.json),
 * the typed-in default for a Claude model not on it, or null when the price is not known (Codex and OpenAI models for now).
 * On an account way the money is not paid per use: the page calls it "included in the plan", with this as the equivalent.
 */
export function priceForAnswer(db: Db, ask: { brand: string; model: string }): { input: number; output: number } | null {
  return priceOf(ask.model) ?? (ask.brand === 'claude' ? currentPrices(db) : null);
}

export const costOf = (price: { input: number; output: number } | null, tokensIn: number, tokensOut: number): number =>
  price ? (tokensIn * price.input + tokensOut * price.output) / 1_000_000 : 0;

/** money is always an estimate: tokens × the price someone typed in */
export function estimateUsd(db: Db, tokensIn: number, tokensOut: number): number {
  const priceIn = Number(getSetting(db, 'priceInputPerMTok'));
  const priceOut = Number(getSetting(db, 'priceOutputPerMTok'));
  return (tokensIn * priceIn + tokensOut * priceOut) / 1_000_000;
}
