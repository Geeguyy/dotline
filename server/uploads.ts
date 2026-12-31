// Files somebody gives with a form. Streamed to <data>/uploads/<id>, never through memory, never run, never sent as a page. What a file is, is read off its first bytes, not off its name.
// It belongs to whoever sent it; it goes into one job, and a script gets a copy (local/run.ts), so the file itself stays as it came: its hash is looked at again after each part.
import crypto from 'node:crypto';
import fs from 'node:fs';
import type { Readable } from 'node:stream';
import path from 'node:path';
import type { Config } from './config.ts';
import type { Db } from './db.ts';
import { copyFile } from './local/run.ts';
import { FILE_KINDS, shaOfFile, type Entry, type Given } from './local/allow.ts';
import { maskPersonalInfo } from './pii.ts';
import { newId, nowIso, Refusal } from './util.ts';

export type Accept = 'image' | 'video' | 'sound' | 'table';
const MB = 1024 ** 2;
export const MOST: Record<Accept, number> = { image: 10 * MB, table: 10 * MB, sound: 2048 * MB, video: 2048 * MB };
export const TYPES: Record<string, { of: Accept; type: string }> = {
  jpg: { of: 'image', type: 'image/jpeg' }, png: { of: 'image', type: 'image/png' }, webp: { of: 'image', type: 'image/webp' }, csv: { of: 'table', type: 'text/csv; charset=utf-8' },
  wav: { of: 'sound', type: 'audio/wav' }, mp3: { of: 'sound', type: 'audio/mpeg' }, mp4: { of: 'video', type: 'video/mp4' }, mov: { of: 'video', type: 'video/quicktime' },
};
export const KIND_WORDS: Record<Accept, string> = { image: 'ภาพ (jpg png webp)', table: 'ตาราง (csv)', sound: 'เสียง (wav mp3)', video: 'วิดีโอ (mp4 mov)' };

/** what a file is by its first bytes (a few KB of it); null: none of those the app takes */
export function kindOf(head: Buffer): string | null {
  const text = (from: number, to: number) => head.subarray(from, to).toString('latin1');
  if (head.length < 4) return null;
  if (head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff) return 'jpg';
  if (text(0, 8) === '\x89PNG\r\n\x1a\n') return 'png';
  if (text(0, 4) === 'RIFF') return text(8, 12) === 'WEBP' ? 'webp' : text(8, 12) === 'WAVE' ? 'wav' : null;
  if (text(0, 3) === 'ID3' || (head[0] === 0xff && (head[1] & 0xe6) === 0xe2)) return 'mp3';
  if (text(4, 8) === 'ftyp') return text(8, 12) === 'qt  ' ? 'mov' : /^(isom|iso[2-9]|mp4[12]|avc1|M4V |dash|MSNV)$/.test(text(8, 12)) ? 'mp4' : null;
  if (['moov', 'wide', 'mdat'].includes(text(4, 8))) return 'mov';
  // a table is text with a comma, a semicolon or a tab in its first line, and nothing a page or a program begins with
  if (head.includes(0)) return null;
  try { new TextDecoder('utf-8', { fatal: true }).decode(head.subarray(0, head.length - 3), { stream: true }); } catch { return null; }
  const first = head.toString('utf8').replace(/^\uFEFF/, '').split('\n')[0];
  return /[,;\t]/.test(first) && !/^\s*[<{%#!]/.test(first) ? 'csv' : null;
}

/** a table saved by a Thai Excel in its old way: letters of windows-874 are no UTF-8. A script would read it as rubbish, and the file is not changed for anybody, so whoever sent it saves it again */
function isOldThai(head: Buffer): boolean {
  if (head.includes(0) || !head.some((b) => b >= 0xa1)) return false;
  const text = new TextDecoder('windows-874').decode(head);
  return !/[\x80-\x84\x86-\x90\x98-\x9f\uFFFD]/.test(text) && /[\u0E01-\u0E5B]/.test(text) && /[,;\t]/.test(text.split('\n')[0]);
}
export const OLD_THAI = 'ตารางนี้เก็บอักษรไทยแบบเก่าของ Excel (windows-874) สคริปต์จะอ่านไม่ออก เปิดใน Excel เลือก บันทึกเป็น แบบ "CSV UTF-8" แล้วส่งใหม่';
export const uploadPath = (config: Pick<Config, 'dataDir'>, id: string): string => { if (!/^U-[2-9A-Z]{8}$/.test(id)) throw new Refusal('ไม่พบไฟล์นี้', 404); return path.join(config.dataDir, 'uploads', id); };
/** what still comes of a file that was refused is thrown away, so that the answer reaches the person; without an end in sight the line is cut */
function rest(body: Readable): void { let more = 0; body.on('data', (c: Buffer) => { more += c.length; if (more > 64 * MB) body.destroy(); }); body.on('error', () => {}); body.resume(); }
export type Upload = { id: string; project: string; user_id: number; job_id: string | null; field: string; name: string; kind: string; bytes: number; sha256: string; created_at: string };
const HEAD = 4096;

export async function receive(context: { config: Config; db: Db }, who: { project: string; user: number; field: string; name: string; accept: Accept; most?: number }, body: Readable): Promise<{ id: string; name: string; kind: string; bytes: number }> {
  const { config, db } = context, id = newId('U'), full = uploadPath(config, id), half = `${full}.half`, most = Math.min(who.most ?? Infinity, MOST[who.accept]), hash = crypto.createHash('sha256');
  clean(context);
  fs.mkdirSync(path.dirname(full), { recursive: true, mode: 0o700 });
  const room = fs.statfsSync(config.dataDir);
  if (room.bavail * room.bsize < config.leastFree) throw new Refusal('ที่ว่างในเครื่องเหลือน้อย จึงยังไม่รับไฟล์ บอกเจ้าของแอป', 507);
  const file = await fs.promises.open(half, 'wx', 0o600);
  let bytes = 0, head = Buffer.alloc(0), kind: string | null = null;
  try {
    const look = () => { kind = kindOf(head); if (!kind || TYPES[kind].of !== who.accept) throw new Refusal(who.accept === 'table' && isOldThai(head) ? OLD_THAI : `ช่องนี้รับ${KIND_WORDS[who.accept]} ไฟล์ที่ส่งมา${kind ? `เป็น ${kind}` : 'ไม่ใช่ชนิดนั้น'}`, 415); };
    for await (const chunk of body.iterator({ destroyOnReturn: false }) as AsyncIterable<Buffer>) {
      bytes += chunk.length;
      if (bytes > most) throw new Refusal(`ไฟล์ใหญ่เกิน ${most / MB >= 1024 ? `${most / MB / 1024} GB` : `${most / MB} MB`} ที่ช่องนี้รับได้`, 413);
      if (!kind) { head = Buffer.concat([head, chunk.subarray(0, HEAD - head.length)]); if (head.length >= HEAD) look(); }
      hash.update(chunk);
      await file.write(chunk);
    }
    if (!bytes) throw new Refusal('ไฟล์ว่าง');
    if (!kind) look();
    await file.close();
    fs.renameSync(half, full);
  } catch (error) {
    await file.close().catch(() => {});
    rest(body);
    fs.rmSync(half, { force: true });
    throw error;
  }
  const name = nameOf(who.name, kind as unknown as string);
  db.prepare('INSERT INTO uploads (id, project, user_id, field, name, kind, bytes, sha256, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)').run(id, who.project, who.user, who.field, name, kind, bytes, hash.digest('hex'), nowIso());
  return { id, name, kind: kind as unknown as string, bytes };
}
/** a name only to be read: plain letters, and the ending that fits what the file is */
const nameOf = (asked: string, kind: string): string => `${path.parse(path.basename(asked.normalize('NFC'))).name.replace(/[^\p{L}\p{M}\p{N} ._-]/gu, '').trim().slice(0, 60) || 'ไฟล์'}.${kind}`;

/** the upload somebody names for a field of a new job: their own, of this project, of this field, and in no job yet */
export function uploadFor(db: Db, who: { project: string; user: number; field: string }, id: string): Upload {
  const row = db.prepare('SELECT * FROM uploads WHERE id = ?').get(id) as Upload | undefined;
  if (!row || row.project !== who.project || row.user_id !== who.user || row.field !== who.field) throw new Refusal('ไม่พบไฟล์ที่ส่งมา เลือกไฟล์อีกครั้ง', 404);
  if (row.job_id) throw new Refusal('ไฟล์นี้ใช้กับงานอื่นไปแล้ว เลือกไฟล์อีกครั้ง', 409);
  return { ...row };
}
/** the name a file was sent under, for its owner and its field; whether it may still go into a job is asked of uploadFor */
export function nameOfUpload(db: Db, who: { project: string; user: number; field: string }, id: string): string | null {
  const row = db.prepare('SELECT name FROM uploads WHERE id = ? AND project = ? AND user_id = ? AND field = ?').get(id, who.project, who.user, who.field) as { name: string } | undefined;
  return row ? maskPersonalInfo(row.name).text : null;
}
export const putInJob = (db: Db, id: string, job: string): void => { if (Number(db.prepare('UPDATE uploads SET job_id = ? WHERE id = ? AND job_id IS NULL').run(job, id).changes) !== 1) throw new Refusal('ไฟล์นี้ใช้กับงานอื่นไปแล้ว เลือกไฟล์อีกครั้ง', 409); };
export const uploadsOf = (db: Db, job: string): Upload[] => (db.prepare('SELECT * FROM uploads WHERE job_id = ? ORDER BY created_at, id').all(job) as Upload[]).map((r) => ({ ...r }));

/** one that went into no job within a day goes away */
export function clean({ config, db }: { config: Pick<Config, 'dataDir'>; db: Db }, now = Date.now()): void {
  for (const { id } of db.prepare('SELECT id FROM uploads WHERE job_id IS NULL AND created_at < ?').all(new Date(now - 86_400_000).toISOString()) as { id: string }[]) {
    dropUpload({ config, db }, id);
  }
}
export function dropUpload({ config, db }: { config: Pick<Config, 'dataDir'>; db: Db }, id: string): void {
  if (Number(db.prepare('DELETE FROM uploads WHERE id = ? AND job_id IS NULL').run(id).changes)) fs.rmSync(uploadPath(config, id), { force: true });
}

export type GivenFile = { at: string; from: string; sha256: string };
/** the files of the form a script asks for, as copies in the folder of the job */
export async function givenTo({ config, db }: { config: Config; db: Db }, job: string, entry: Entry, dir: string): Promise<Record<string, GivenFile>> {
  const out: Record<string, GivenFile> = {}, mine = uploadsOf(db, job);
  for (const [field, { kind }] of Object.entries(entry.in) as [string, { kind: Given }][]) {
    if (!FILE_KINDS.includes(kind)) continue;
    const one = mine.find((u) => u.field === field);
    if (!one || TYPES[one.kind]?.of !== kind) throw new Refusal(`ช่อง "${field}" ที่สคริปต์ใช้ยังไม่มีไฟล์`, 409);
    const from = uploadPath(config, one.id), at = path.join(dir, `${field}.${one.kind}`);
    if (!fs.existsSync(from)) throw new Refusal(`ไฟล์ที่ให้มาในช่อง "${field}" ไม่อยู่ในเครื่องแล้ว`, 409);
    if (!fs.existsSync(at)) copyFile(from, at);
    if (await shaOfFile(at) !== one.sha256) throw new Refusal(`ไฟล์ที่ให้มาในช่อง "${field}" ไม่ตรงกับตอนที่ส่งมา จึงไม่ใช้`, 409);
    out[field] = { at: fs.realpathSync(at), from, sha256: one.sha256 };
  }
  return out;
}
