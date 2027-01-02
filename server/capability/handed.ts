// The input at the run: the person gives the real file to their own AI, and that AI says what it is (Handed, ../studio/missing.ts). dotline holds it against the kind and the limits of the field and keeps the record with the run.
// It takes neither the file nor its path. The record is a row of uploads like any other, with nothing on the disk: who asks for the bytes of it is told they are not here.
import fs from 'node:fs';
import type { Context } from '../context.ts';
import { MOST, TYPES, uploadPath, uploadsOf, type Accept } from '../uploads.ts';
import type { Handed } from '../studio/missing.ts';
import { newId, nowIso } from '../util.ts';
import type { FormField, Version } from '../versions.ts';
import { McpRefusal } from './refuse.ts';

const KEYS = ['name', 'kind', 'bytes', 'sha256'], GB = 1024 ** 3;
const endings = (of: Accept): string => Object.entries(TYPES).filter(([, t]) => t.of === of).map(([k]) => k).join(', ');
const size = (n: number): string => (n >= GB ? `${n / GB} GB` : `${n / 1024 ** 2} MB`);
const HOW = 'give { name, kind, bytes, sha256 }: name, kind, bytes and sha256 of the file the person gave you';
/** does a step that dotline does itself read this file? Then the file has to be here, and a record of it is not enough */
export const readHere = (version: Version, field: FormField): boolean => field.drawn === true || (version.flow?.steps ?? []).some((s) => { const x = s as { kind?: string; with?: Record<string, string> }; return x.kind === 'local-script' || (x.kind === 'tool' && Object.values(x.with ?? {}).includes(`field:${field.id}`)); });
/** the field as a client reads it. made: a step of the client makes the file; else the person gives it */
export const handedShape = ({ accept }: { accept?: Accept }, said: string, made = false) => ({ type: 'object', additionalProperties: false, required: KEYS, description: `${said}. A file: ${accept} (${endings(accept!)}), at most ${size(MOST[accept!])}. ${made ? 'Leave the file you made with the person' : 'Ask the person for it, keep it where it is'} and say here what it is. Do not send the file or its path.`,
  properties: { name: { type: 'string', description: 'The name with its ending, without the folder.' }, kind: { type: 'string', enum: [accept] }, bytes: { type: 'integer', minimum: 1, maximum: MOST[accept!] }, sha256: { type: 'string', description: 'Of the whole file, 64 hex digits, for example by: shasum -a 256 "<file>"' } } });

/** what does not hold, for the AI that has to mend it; null: it fits */
function wrong(f: { accept?: Accept }, x: unknown): string | null {
  if (!x || typeof x !== 'object' || Array.isArray(x)) return `takes a file: ${HOW}. Never the file itself or its path.`;
  const { name, kind, bytes, sha256 } = x as Record<string, unknown>, extra = Object.keys(x).find((k) => !KEYS.includes(k)), of = f.accept!;
  if (extra) return `has "${extra.slice(0, 40)}", which is not asked for: leave it out. ${HOW[0].toUpperCase()}${HOW.slice(1)}.`;
  if (typeof name !== 'string' || !name.trim() || name.length > 200) return 'needs the name of the file, with its ending.';
  if (/[/\\]/.test(name)) return 'has a path as its name. Give the name only, without the folder.';
  if (kind !== of) return `takes ${of}, not "${String(kind).slice(0, 40)}". Ask the person for a file of the kind ${of} (${endings(of)}).`;
  if (TYPES[ending(name)]?.of !== of) return `takes ${of} (${endings(of)}), and that name does not end so. Ask the person for another file, or change it to one of these and hand in what comes out.`;
  if (!Number.isSafeInteger(bytes) || (bytes as number) < 1) return 'needs its size in bytes, a whole number over 0. An empty file cannot be worked with.';
  if ((bytes as number) > MOST[of]) return `is too big: at most ${size(MOST[of])}. Ask the person for a smaller one.`;
  return typeof sha256 === 'string' && /^[0-9a-f]{64}$/i.test(sha256) ? null : 'needs the sha256 of the whole file, 64 hex digits, for example by: shasum -a 256 "<file>".';
}
const ending = (name: string): string => (/\.([a-z0-9]+)$/i.exec(name.trim())?.[1] ?? '').toLowerCase().replace(/^jpeg$/, 'jpg');

/** the same for the files a step gives, by the schema it was asked with; null: all fit */
export function wrongGiven(schema: unknown, answer: unknown): string | null {
  const asks = (schema as { properties?: { outputs?: { properties?: Record<string, { properties?: { sha256?: unknown; kind: { enum: Accept[] } } }> } } })?.properties?.outputs?.properties ?? {}, gave = (answer as { outputs?: Record<string, unknown> } | null)?.outputs ?? {};
  for (const [id, a] of Object.entries(asks)) { const why = a.properties?.sha256 ? wrong({ accept: a.properties.kind.enum[0] }, gave[id]) : null; if (why) return `answer.outputs.${id} ${why}`; }
  return null;
}

/** the inputs with a record in the place of each file that was handed in, by its id; all of them fit, or nothing is kept */
export function takeHanded({ db, project }: Context, user: number, version: Version, inputs: Record<string, unknown>, only: boolean): { inputs: Record<string, unknown>; made: string[] } {
  const out = { ...inputs }, rows: { id: string; field: string; x: Handed }[] = [];
  for (const f of version.form?.fields ?? []) {
    const x = inputs[f.id]; if (f.kind !== 'file' || x === undefined || x === null || x === '' || (typeof x === 'string' && !only)) continue; // words: the id of a file that was sent by file_slot
    if (!only && readHere(version, f)) throw new McpRefusal('bad_input', `The input “${f.name}” needs the file itself.`, `Input "${f.id}": dotline works on this file itself, so it needs the file. Call file_slot for this field.`);
    const why = wrong(f, x); if (why) throw new McpRefusal('bad_input', `The file for “${f.name}” cannot be used yet. Your AI can read why and send it again.`, `Input "${f.id}" (${f.name}) ${why}`);
    rows.push({ id: newId('U'), field: f.id, x: x as Handed });
  }
  for (const { id, field, x } of rows) { db.prepare('INSERT INTO uploads (id, project, user_id, field, name, kind, bytes, sha256, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)').run(id, project.id, user, field, x.name.trim(), ending(x.name), x.bytes, x.sha256.toLowerCase(), nowIso()); out[field] = id; }
  return { inputs: out, made: rows.map((r) => r.id) };
}
/** the files of a job that were handed in and are not here */
export const handedOf = ({ config, db }: Pick<Context, 'config' | 'db'>, job: string): { field: string; file: Handed }[] => uploadsOf(db, job).filter((u) => !fs.existsSync(uploadPath(config, u.id))).map((u) => ({ field: u.field, file: { name: u.name, kind: TYPES[u.kind].of, bytes: u.bytes, sha256: u.sha256 } }));
