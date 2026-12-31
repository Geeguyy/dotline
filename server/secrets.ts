// What the app must know and nobody may read: the key of a company system, the API key of a company. One file on this machine, <localDir>/secrets.json, for its owner only (600).
// It is never in SQL, in a page, in a log, in an error or in what an AI is given: the pages are told only that there is one, and since when.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { Config } from './config.ts';
import { Refusal } from './util.ts';

type Place = Pick<Config, 'localDir'>;
const fileOf = (config: Place): string => path.join(config.localDir, 'secrets.json');
function all(config: Place): Record<string, string> {
  const file = fileOf(config);
  if (!fs.existsSync(file)) return {};
  try { const x = JSON.parse(fs.readFileSync(file, 'utf8')) as Record<string, string>; if (x && typeof x === 'object' && !Array.isArray(x)) return x; } catch { /* said below: never written over */ }
  throw new Refusal('อ่านไฟล์รหัสของเครื่องนี้ (secrets.json) ไม่ออก บอกเจ้าของแอป', 409);
}
export const secretOf = (config: Place, name: string): string | null => all(config)[name] ?? null;
export const hasSecret = (config: Place, name: string): boolean => { try { return secretOf(config, name) !== null; } catch { return false; } };
/** the names alone, for the one who clears the test room (owner/lab.ts) */
export const secretNames = (config: Place): string[] => { try { return Object.keys(all(config)); } catch { return []; } };
/** null takes it away. Written whole or not at all */
export function keepSecret(config: Place, name: string, value: string | null): void {
  const now = all(config), file = fileOf(config), half = `${file}.half-${process.pid}-${crypto.randomBytes(4).toString('hex')}`;
  if (value === null) delete now[name]; else now[name] = value;
  fs.mkdirSync(config.localDir, { recursive: true, mode: 0o700 });
  fs.writeFileSync(half, `${JSON.stringify(now, null, 2)}\n`, { flag: 'wx', mode: 0o600 });
  fs.renameSync(half, file);
}
/** a system may say a key back to whoever asks: it is taken out of everything that came from there */
export function without(text: string, secret: string | null): string {
  if (!secret || secret.length < 4) return text;
  return [secret, encodeURIComponent(secret), Buffer.from(secret).toString('base64'), JSON.stringify(secret).slice(1, -1)].reduce((t, s) => t.replaceAll(s, '[ปิดไว้]'), text);
}
