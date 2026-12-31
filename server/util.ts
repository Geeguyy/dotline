// Small helpers used everywhere: ids, hashes, time, and the error a person can read.
import crypto from 'node:crypto';

export const nowIso = (): string => new Date().toISOString();

/** short readable id, e.g. J-7K2M9QXA */
export function newId(prefix: string): string {
  const letters = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
  const bytes = crypto.randomBytes(8);
  let id = '';
  for (const b of bytes) id += letters[b % letters.length];
  return `${prefix}-${id}`;
}

export function sha16(...parts: unknown[]): string {
  const hash = crypto.createHash('sha256');
  for (const part of parts) {
    hash.update(typeof part === 'string' ? part : JSON.stringify(part ?? null));
    hash.update('\u0000');
  }
  return hash.digest('hex').slice(0, 16);
}

/** a text from an address or a header, %-decoded; a badly written one is the sender's mistake (400), never the server's (500) */
export function decoded(text: string): string {
  try { return decodeURIComponent(text); } catch { throw new Refusal('ที่อยู่หรือหัวคำขอเขียนไม่ถูกรูปแบบ'); }
}

/** an error meant for the person on the screen, with the HTTP status that fits it. more: what the page needs beside the words, e.g. the file as it is now */
export class Refusal extends Error {
  status: number;
  more: Record<string, unknown>;
  constructor(message: string, status = 400, more: Record<string, unknown> = {}) {
    super(message);
    this.status = status;
    this.more = more;
  }
}
