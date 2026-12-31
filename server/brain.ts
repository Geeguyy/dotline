// Brain = knowledge as Markdown files that Obsidian can open too. Two layers:
//   shop    the made-up shop's policy and how-tos (projects/<project>/brain), for everyone
//   system  how this app works (docs/brain), for builders and admins only
import fs from 'node:fs';
import path from 'node:path';
import { ROOT } from './config.ts';
import { Refusal, sha16 } from './util.ts';

// text = the whole file; body = without the front matter. The hash is of the body, because the body is what the AI reads.
export type Note = { name: string; text: string; body: string; hash: string; links: string[] };

export const SYSTEM_DIR = path.join(ROOT, 'docs', 'brain');

/** [[name]] inside a note; [[name|label]] counts as name */
export function linksOf(body: string): string[] {
  return [...new Set([...body.matchAll(/\[\[([^\]|]+)(?:\|[^\]]*)?\]\]/g)].map((m) => m[1].trim()))];
}

export function listNotes(brainDir: string): Note[] {
  if (!fs.existsSync(brainDir)) return []; // a project without a Brain
  const inside = fs.realpathSync(brainDir) + path.sep;
  return fs.readdirSync(brainDir)
    // only real notes of this folder: not a folder with such a name, nor a link that points out of it
    .filter((f) => { const file = path.join(brainDir, f); return f.endsWith('.md') && fs.statSync(file, { throwIfNoEntry: false })?.isFile() && fs.realpathSync(file).startsWith(inside); })
    .sort()
    .map((f) => {
      const text = fs.readFileSync(path.join(brainDir, f), 'utf8');
      const body = noteBody(text);
      return { name: f.slice(0, -3), text, body, hash: sha16(body), links: linksOf(body) };
    });
}

export function readNote(brainDir: string, name: string): Note {
  const note = listNotes(brainDir).find((n) => n.name === name);
  if (!note) throw new Refusal('ไม่พบโน้ตนี้ใน Brain', 404);
  return note;
}

/** the note without its front matter (the --- block on top), as the AI reads it */
export function noteBody(text: string): string {
  return text.replace(/^---\n[\s\S]*?\n---\n/, '');
}
