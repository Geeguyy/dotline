// A picture somebody has just sent for a form, given back to that person alone: the page draws a card or a banner from it, also after a reload.
import fs from 'node:fs';
import type http from 'node:http';
import type { User } from '../auth.ts';
import type { AppContext } from '../context.ts';
import { TYPES, uploadPath } from '../uploads.ts';
import { Refusal } from '../util.ts';

export function sendMyUpload({ db, config }: AppContext, user: User, id: string, res: http.ServerResponse, headers: Record<string, string>): void {
  const row = db.prepare('SELECT kind, bytes FROM uploads WHERE id = ? AND user_id = ?').get(id, user.id) as { kind: string; bytes: number } | undefined, file = row && TYPES[row.kind]?.of === 'image' ? uploadPath(config, id) : null;
  if (!row || !file || !fs.existsSync(file)) throw new Refusal('ไม่พบไฟล์นี้', 404);
  res.writeHead(200, { 'Content-Type': TYPES[row.kind].type, 'Content-Length': String(row.bytes), 'Cache-Control': 'no-store', ...headers });
  fs.createReadStream(file).once('error', () => res.destroy()).pipe(res);
}
