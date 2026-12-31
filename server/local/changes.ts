// What the owner of the app said yes to, kept so that a later change can be shown to them: which files of local/ are other ones now, and which lines. One file for each script, <data>/allowed/<project>.<entry>.json,
// written when they allow it. No script can read it: the box closes the folder of the app's data.
import fs from 'node:fs';
import path from 'node:path';
import type { Config } from '../config.ts';
import { filesIn, shaOfFile, type Entry } from './allow.ts';

const MOST_TEXT = 256 * 1024, MOST_ALL = 4 * 1024 ** 2, MOST_LINES = 200, MOST_COMPARED = 1500;
type Seen = { entry: Entry; files: Record<string, { sha: string; bytes: number; text?: string }> };
export type Line = { sign: '+' | '-'; at: number; text: string };
export type Change = { name: string; how: 'changed' | 'new' | 'gone'; lines: Line[] | null; more: number }; // lines null: not text, or too large to have been kept

/** the text of a file, or null when it is none that a person reads: letters that are no UTF-8, or a zero in it */
export function textOf(file: string, most = MOST_TEXT): string | null {
  if (fs.statSync(file).size > most) return null;
  const bytes = fs.readFileSync(file);
  if (bytes.includes(0)) return null;
  try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes); } catch { return null; }
}
const placeOf = (config: Pick<Config, 'dataDir'>, project: string, entry: string): string => path.join(config.dataDir, 'allowed', `${project}.${entry}.json`);
export async function rememberAllowed(config: Pick<Config, 'dataDir'>, project: string, entry: Entry, dir: string): Promise<void> {
  const seen: Seen = { entry, files: {} }, to = placeOf(config, project, entry.id);
  let all = 0;
  for (const name of filesIn(dir)) {
    const at = path.join(dir, name), bytes = fs.statSync(at).size, text = all + bytes <= MOST_ALL ? textOf(at) : null;
    if (text !== null) all += bytes;
    seen.files[name] = { sha: await shaOfFile(at), bytes, ...(text === null ? {} : { text }) };
  }
  fs.mkdirSync(path.dirname(to), { recursive: true, mode: 0o700 });
  fs.writeFileSync(`${to}.half`, JSON.stringify(seen), { mode: 0o600 });
  fs.renameSync(`${to}.half`, to);
}

/** the lines that went and came between two texts, with their number in the text they are of */
export function linesBetween(was: string, now: string): Line[] {
  const a = was.split('\n'), b = now.split('\n');
  let head = 0, tail = 0;
  while (head < a.length && head < b.length && a[head] === b[head]) head += 1;
  while (tail < a.length - head && tail < b.length - head && a[a.length - 1 - tail] === b[b.length - 1 - tail]) tail += 1;
  const x = a.slice(head, a.length - tail), y = b.slice(head, b.length - tail), out: Line[] = [];
  if (x.length > MOST_COMPARED || y.length > MOST_COMPARED) return [...x.map((text, i): Line => ({ sign: '-', at: head + i + 1, text })), ...y.map((text, i): Line => ({ sign: '+', at: head + i + 1, text }))];
  const same = Array.from({ length: x.length + 1 }, () => new Uint16Array(y.length + 1));
  for (let i = x.length - 1; i >= 0; i--) for (let j = y.length - 1; j >= 0; j--) same[i][j] = x[i] === y[j] ? same[i + 1][j + 1] + 1 : Math.max(same[i + 1][j], same[i][j + 1]);
  for (let i = 0, j = 0; i < x.length || j < y.length;) {
    if (i < x.length && j < y.length && x[i] === y[j]) { i += 1; j += 1; } else if (i < x.length && (j >= y.length || same[i + 1][j] >= same[i][j + 1])) { out.push({ sign: '-', at: head + i + 1, text: x[i] }); i += 1; } else { out.push({ sign: '+', at: head + j + 1, text: y[j] }); j += 1; }
  }
  return out;
}
/** what is other now than when this script was allowed last; null: it never was, or that was not kept. entry: the lines of what steps.json says of it */
export async function changesSince(config: Pick<Config, 'dataDir'>, project: string, entry: Entry, dir: string): Promise<{ files: Change[]; entry: Line[] } | null> {
  let was: Seen;
  try { was = JSON.parse(fs.readFileSync(placeOf(config, project, entry.id), 'utf8')) as Seen; } catch { return null; }
  const names = filesIn(dir), files: Change[] = [], add = (name: string, how: Change['how'], lines: Line[] | null) => files.push({ name, how, lines: lines && lines.slice(0, MOST_LINES), more: Math.max(0, (lines?.length ?? 0) - MOST_LINES) });
  for (const name of names) {
    const at = path.join(dir, name), old = was.files[name];
    if (old?.sha === await shaOfFile(at)) continue;
    const text = textOf(at);
    if (!old) add(name, 'new', text === null ? null : linesBetween('', text).filter((l) => l.sign === '+')); else add(name, 'changed', text === null || old.text === undefined ? null : linesBetween(old.text, text));
  }
  for (const name of Object.keys(was.files)) if (!names.includes(name)) add(name, 'gone', was.files[name].text === undefined ? null : linesBetween(was.files[name].text as string, '').filter((l) => l.sign === '-'));
  return { files, entry: linesBetween(JSON.stringify(was.entry, null, 1), JSON.stringify(entry, null, 1)) };
}
