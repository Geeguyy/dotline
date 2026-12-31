// What somebody types into the Playground, read: one value a line, and notes that each begin with "# name".
import { linksOf, type Note } from '../brain.ts';
import { sha16 } from '../util.ts';

export const linesOf = (text: string | undefined): string[] => (text ?? '').split('\n').map((l) => l.trim()).filter(Boolean).slice(0, 60);
/** "# name" on a line of its own begins a note; what stands before the first one is no note */
export function noteBlocks(text: string | undefined): Note[] {
  const out: Note[] = [];
  for (const m of (text ?? '').matchAll(/^# (.+)\n([\s\S]*?)(?=^# |(?![\s\S]))/gm)) { const name = m[1].trim().normalize('NFC').replace(/[/\\]/g, ' '), body = m[2].trim(); if (body && !out.some((n) => n.name === name)) out.push({ name, text: body, body, hash: sha16(body), links: linksOf(body) }); }
  return out.slice(0, 20);
}
