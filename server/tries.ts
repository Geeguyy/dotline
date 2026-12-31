// Wrong passwords and wrong setup secrets: after five for one name in five minutes, that name waits, also with the right one. A name nobody has is counted the same, so waiting tells nothing about who is here.
// Kept in memory, for the one process that serves the app.
import type { Db } from './db.ts';
import { Refusal } from './util.ts';

export const MOST = 5, WINDOW_MS = 5 * 60_000;
const all = new WeakMap<Db, Map<string, number[]>>();
const of = (db: Db): Map<string, number[]> => { let m = all.get(db); if (!m) all.set(db, m = new Map()); return m; };
const lately = (db: Db, name: string): number[] => (of(db).get(name) ?? []).filter((t) => t > Date.now() - WINDOW_MS);
export function mayTry(db: Db, name: string): void {
  const at = lately(db, name);
  if (at.length < MOST) return;
  const wait = Math.max(1, Math.ceil((at[0] + WINDOW_MS - Date.now()) / 60_000));
  throw new Refusal(`Too many wrong tries. Wait ${wait} minute${wait === 1 ? '' : 's'}, then try again.`, 429, { code: 'too_many_tries' });
}
export function countTry(db: Db, name: string): void {
  const m = of(db);
  if (m.size > 1000) for (const k of m.keys()) if (!lately(db, k).length) m.delete(k); // names somebody made up do not pile up
  m.set(name, [...lately(db, name), Date.now()]);
}
export const clearTries = (db: Db, name: string): void => { of(db).delete(name); };
