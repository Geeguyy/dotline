// Which models each brand offers and which effort levels each model takes. Nothing here is typed into code:
//   Claude  config/claude-models.json (Claude Code cannot list models; the file says where it was checked and when)
//   Codex   "codex debug models", as the CLI on this Mac lists them; the API way keeps only models marked supported_in_api
import fs from 'node:fs';
import path from 'node:path';
import { ROOT } from '../config.ts';
import type { CodexModel } from './codexAccount.ts';
import type { Brand, Way } from './types.ts';

export type ModelOption = { id: string; name: string; efforts: string[]; defaultEffort: string; priceIn: number | null; priceOut: number | null };
export type Catalog = { models: ModelOption[]; source: string; checkedAt: string | null; reason?: string };

const CLAUDE_FILE = path.join(ROOT, 'config', 'claude-models.json');

export function claudeCatalog(): Catalog {
  const file = JSON.parse(fs.readFileSync(CLAUDE_FILE, 'utf8'));
  return { models: file.models.map((m: any) => ({ ...m, priceIn: m.priceIn ?? null, priceOut: m.priceOut ?? null })), source: file.source, checkedAt: file.checkedAt };
}

const effortOf = (level: { effort: string } | string): string => (typeof level === 'string' ? level : level.effort);

/** Codex lists its own models; OpenAI's API prices are not checked yet, so they stay unknown (null) */
export function codexCatalog(list: CodexModel[], way: Way): Catalog {
  const models = list
    .filter((m) => m.visibility === 'list' && (way !== 'api' || m.supported_in_api === true))
    .map((m) => {
      const efforts = (m.supported_reasoning_levels ?? []).map(effortOf);
      return { id: m.slug, name: m.display_name ?? m.slug, efforts, defaultEffort: m.default_reasoning_level ?? efforts[0] ?? 'medium', priceIn: null, priceOut: null };
    });
  return { models, source: 'codex debug models (Codex CLI บนเครื่องนี้)', checkedAt: null };
}

export async function catalogFor(brand: Brand, way: Way, codexModels: () => Promise<CodexModel[]>): Promise<Catalog> {
  if (brand === 'claude') return claudeCatalog();
  try {
    return codexCatalog(await codexModels(), way);
  } catch (error) {
    return { models: [], source: 'codex debug models', checkedAt: null, reason: `อ่านรายการ model ของ Codex ไม่ได้: ${(error as Error).message}` };
  }
}

/** USD per million tokens for a model, or null when its price is not known */
export function priceOf(model: string): { input: number; output: number } | null {
  const found = claudeCatalog().models.find((m) => m.id === model);
  return found && found.priceIn !== null && found.priceOut !== null ? { input: found.priceIn, output: found.priceOut } : null;
}
