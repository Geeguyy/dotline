// The seat belt of the accounts on this machine, one for each provider: it answers only while the one who started the app said how many calls it may make, and stops at that number by itself.
// DOTLINE_REAL_CALL_SHARE is the number of each provider; DOTLINE_REAL_CALL_SHARE_CLAUDE and _CODEX go before it for their own.
// An own install (config.aiOperator "own") that was given no number has no limit of the app: the plan of the person has its own. Its calls are counted all the same.
// Every call counts, also one that fails. The count is a file of the data folder, <dataDir>/real-calls.json, so a restart does not begin again.
import fs from 'node:fs';
import path from 'node:path';
import type { Config } from '../config.ts';
import { BRANDS, RouteUnavailable, type Brand } from './types.ts';

const fileOf = (config: Config): string => path.join(config.dataDir, 'real-calls.json');
type Call = { at: string; by: Brand } | string; // when it went out and to whom; a bare time is from before the names
/** how many calls this provider may make in all; null: none was given; Infinity (null in JSON): no limit */
export const shareOf = (config: Config, brand: Brand): number | null => { const own = config.realCallShares?.[brand]; return (own === undefined ? config.realCallShare : own) ?? (own === undefined && config.aiOperator === 'own' ? Infinity : null); };
/** a count that cannot be read is not "none": then nothing is asked */
function read(config: Config): Call[] | null {
  const file = fileOf(config);
  if (!fs.existsSync(file)) return [];
  try { const c = JSON.parse(fs.readFileSync(file, 'utf8')) as { calls: Call[] }; return Array.isArray(c.calls) ? c.calls : null; } catch { return null; }
}
/** only a call that names another provider is left out: one that names none is counted against each, so never fewer than were made */
const isOf = (call: Call, brand: Brand): boolean => { const by = (call as { by?: unknown } | null)?.by; return by === brand || !Object.hasOwn(BRANDS, String(by)); };
export const realCallsMade = (config: Config, brand: Brand): number | null => read(config)?.filter((c) => isOf(c, brand)).length ?? null;

export function shareLeft(config: Config, brand: Brand): { ok: true; left: number } | { ok: false; reason: string } {
  const share = shareOf(config, brand), name = brand === 'claude' ? 'Claude' : 'Codex';
  if (share === null) return { ok: false, reason: `บัญชี ${name} ของเครื่องนี้ปิดอยู่ คนที่เปิดแอปต้องบอกก่อนว่าให้เรียกได้กี่ครั้ง (DOTLINE_REAL_CALL_SHARE หรือ DOTLINE_REAL_CALL_SHARE_${brand.toUpperCase()})` };
  const made = realCallsMade(config, brand);
  if (made === null) return { ok: false, reason: 'อ่านจำนวนครั้งที่เรียก AI จริงไปแล้วไม่ออก (real-calls.json) จึงไม่เรียกเพิ่ม' };
  return made < share ? { ok: true, left: share - made } : { ok: false, reason: `เรียก ${name} จริงครบ ${share} ครั้งที่ให้ไว้แล้ว` };
}
/** one call goes out now: written down first. Nothing waits between the look and the writing, so two at once cannot both be the last one */
export function takeRealCall(config: Config, brand: Brand): void {
  const left = shareLeft(config, brand);
  if (!left.ok) throw new RouteUnavailable(left.reason);
  const file = fileOf(config), half = `${file}.tmp-${process.pid}`, calls: Call[] = [...(read(config) as Call[]), { at: new Date().toISOString(), by: brand }];
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(half, `${JSON.stringify({ share: { claude: shareOf(config, 'claude'), codex: shareOf(config, 'codex') }, calls }, null, 2)}\n`);
  fs.renameSync(half, file);
}
