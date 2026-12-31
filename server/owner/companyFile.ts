// A company as one file of its own: a zip with its projects, uploads and outputs as they lie on the disk, its rows of every table as JSON, and a list with the hash of each. Written piece by piece, so that a long clip does not
// have to fit in memory; then read back from the disk and compared. No password, session or key is in it.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import type { Db } from '../db.ts';
import { Refusal } from '../util.ts';
import { ROWS_OF } from './lab.ts';

export type InFile = { name: string; from: string; bytes: number; changed: number }; // name: in the zip, with / · from: on the disk
export const MOST = 4 * 1024 ** 3 - 64 * 1024 ** 2, MOST_FILES = 60_000; // what a plain zip can say of itself
/** tables that are a way in, and columns that prove who somebody is */
const NOT_KEPT = ['sessions', 'mcp_keys', 'file_slots'];
export const PROVES = /password|secret|token_hash|key_hash/;

/** the rows of a company in every table that has them, as the text that goes into the file. The log and the people are in it too, though the log also stays where it is */
export function rowsOf(db: Db, company: string): Map<string, string> {
  const out = new Map<string, string>(), all: Record<string, string | null> = { ...ROWS_OF, companies: 'id = :c', users: 'company_id = :c', audit_log: 'company_id = :c' };
  for (const [table, where] of Object.entries(all)) {
    if (!where || NOT_KEPT.includes(table)) continue;
    const columns = (db.prepare(`PRAGMA table_info("${table}")`).all() as { name: string }[]).map((c) => c.name).filter((c) => !PROVES.test(c));
    const rows = db.prepare(`SELECT ${columns.map((c) => `"${c}"`).join(', ')} FROM "${table}" WHERE ${where} ORDER BY rowid`).all({ c: company });
    if (rows.length) out.set(table, `${JSON.stringify(rows, null, 1)}\n`);
  }
  return out;
}

const head = (size: number, words: string) => { const b = Buffer.alloc(size); b.write(words, 'latin1'); return b; };
const PIECE = 1024 * 1024;
async function* pieces(file: string): AsyncGenerator<Buffer> { for await (const b of fs.createReadStream(file, { highWaterMark: PIECE })) yield b as Buffer; }
type Said = { name: string; bytes: number; sha256: string };
/** writes the zip at `at` (a new file, for this user only) and gives what it holds. A file whose size is not what was counted ends it */
async function write(at: string, files: InFile[], texts: Map<string, string>, about: object): Promise<Said[]> {
  const out = await fs.promises.open(at, 'wx', 0o600), list: Buffer[] = [], said: Said[] = []; let offset = 0;
  const now = new Date(Date.now() + 7 * 3_600_000), time = (now.getUTCHours() << 11) | (now.getUTCMinutes() << 5) | (now.getUTCSeconds() >> 1), day = ((now.getUTCFullYear() - 1980) << 9) | ((now.getUTCMonth() + 1) << 5) | now.getUTCDate();
  const add = async (name: string, bytes: number, from: AsyncIterable<Buffer> | Iterable<Buffer>) => {
    const words = Buffer.from(name, 'utf8'), local = head(30, 'PK\x03\x04'), start = offset, sha = crypto.createHash('sha256'); let crc = 0, n = 0;
    local.writeUInt16LE(20, 4); local.writeUInt16LE(0x0800, 6); local.writeUInt16LE(time, 10); local.writeUInt16LE(day, 12); local.writeUInt16LE(words.length, 26);
    await out.write(Buffer.concat([local, words]), 0, null, start); offset += 30 + words.length;
    for await (const b of from) { await out.write(b, 0, b.length, offset); offset += b.length; n += b.length; crc = zlib.crc32(b, crc); sha.update(b); }
    if (n !== bytes) throw new Refusal('มีไฟล์ของบริษัทเปลี่ยนระหว่างที่ทำไฟล์แยก ยังไม่ได้ลบอะไร ลองอีกครั้ง', 409);
    const sums = Buffer.alloc(12); sums.writeUInt32LE(crc, 0); sums.writeUInt32LE(n, 4); sums.writeUInt32LE(n, 8); await out.write(sums, 0, 12, start + 14); // known only now
    const entry = head(46, 'PK\x01\x02'); entry.writeUInt16LE(20, 4); local.copy(entry, 6, 4, 14); sums.copy(entry, 16); entry.writeUInt16LE(words.length, 28); entry.writeUInt32LE(start, 42);
    list.push(entry, words); said.push({ name, bytes: n, sha256: sha.digest('hex') });
  };
  try {
    for (const f of files) await add(f.name, f.bytes, pieces(f.from));
    for (const [table, text] of texts) { const b = Buffer.from(text, 'utf8'); await add(`tables/${table}.json`, b.length, [b]); }
    const whole = Buffer.from(`${JSON.stringify({ ...about, files: said }, null, 1)}\n`, 'utf8'); await add('list.json', whole.length, [whole]);
    const middle = Buffer.concat(list), end = head(22, 'PK\x05\x06'); end.writeUInt16LE(said.length, 8); end.writeUInt16LE(said.length, 10); end.writeUInt32LE(middle.length, 12); end.writeUInt32LE(offset, 16);
    await out.write(Buffer.concat([middle, end]), 0, null, offset); await out.sync();
  } finally { await out.close(); }
  return said;
}
/** reads the zip from the disk by its own table of contents and hashes what is there */
export async function readBack(at: string): Promise<Said[]> {
  const file = await fs.promises.open(at, 'r'), read = async (from: number, n: number) => { const b = Buffer.alloc(n), { bytesRead } = await file.read(b, 0, n, from); if (bytesRead !== n) throw new Error('the file ends too early'); return b; };
  try {
    const { size } = await file.stat(), end = await read(size - 22, 22), out: Said[] = []; if (end.toString('latin1', 0, 4) !== 'PK\x05\x06') throw new Error('no table of contents');
    const middle = await read(end.readUInt32LE(16), end.readUInt32LE(12));
    for (let p = 0; p < middle.length;) {
      const bytes = middle.readUInt32LE(p + 24), words = middle.readUInt16LE(p + 28), start = middle.readUInt32LE(p + 42), name = middle.toString('utf8', p + 46, p + 46 + words), sha = crypto.createHash('sha256'), local = await read(start, 30); let crc = 0;
      if (local.toString('latin1', 0, 4) !== 'PK\x03\x04') throw new Error(`${name} is not where it should be`);
      for (let at2 = start + 30 + local.readUInt16LE(26), left = bytes; left > 0;) { const b = await read(at2, Math.min(PIECE, left)); at2 += b.length; left -= b.length; crc = zlib.crc32(b, crc); sha.update(b); }
      if (crc !== middle.readUInt32LE(p + 16)) throw new Error(`${name} is damaged`);
      out.push({ name, bytes, sha256: sha.digest('hex') }); p += 46 + words;
    }
    return out;
  } finally { await file.close(); }
}
/** written, read back and compared, and only then under its own name. Anything else leaves no file */
export async function makeFile(dir: string, name: string, files: InFile[], texts: Map<string, string>, about: object): Promise<string> {
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 }); const half = path.join(dir, `.half-${process.pid}-${crypto.randomBytes(4).toString('hex')}`);
  try {
    const said = await write(half, files, texts, about), there = await readBack(half);
    if (JSON.stringify(said) !== JSON.stringify(there)) throw new Error('what was read back is not what was written');
    let to = name; for (let n = 2; fs.existsSync(path.join(dir, to)); n += 1) to = name.replace(ENDS, `-${n}${ENDS}`);
    fs.renameSync(half, path.join(dir, to)); return to;
  } catch (error) { fs.rmSync(half, { force: true }); throw error; }
}
export const ENDS = '.dotline-company.zip';
