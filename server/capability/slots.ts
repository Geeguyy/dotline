// Files in and out of a job that is done from somebody's own AI. A tool of MCP carries no file: it gives an address on this machine that works once, for ten minutes, and the client sends the file there or fetches it.
// The address holds a secret of its own, never the key; only its hash is kept. Used or late, or its key cancelled since, it is not found.
import { rests, RESTS } from '../owner/companies.ts';
import crypto from 'node:crypto';
import type http from 'node:http';
import { inCompany } from '../companyScope.ts';
import { companyContext } from '../access.ts';
import type { User } from '../auth.ts';
import type { AppContext } from '../context.ts';
import { sendJobFile, takeUpload } from '../routes/m2-local.ts';
import { getLive, getVersion } from '../versions.ts';
import { decoded, nowIso, Refusal } from '../util.ts';
import { McpRefusal } from './refuse.ts';
import { appFor, filesOf, type Caller } from './run.ts';

export const LASTS = 10 * 60_000;
const AT = '/api/mcp-file/', hash = (token: string): string => crypto.createHash('sha256').update(token).digest('hex');
type Slot = { token_hash: string; user_id: number; way: 'in' | 'out'; project: string; field: string | null; job_id: string | null; name: string };

function open(context: AppContext, who: Caller, slot: Omit<Slot, 'token_hash' | 'user_id'>): { url: string; expires_at: string } {
  const { db, config } = context, token = crypto.randomBytes(24).toString('base64url'), ends = new Date(Date.now() + LASTS).toISOString();
  db.prepare('DELETE FROM file_slots WHERE expires_at < ?').run(new Date(Date.now() - 86_400_000).toISOString()); // a day after their end nobody asks for them any more
  db.prepare('INSERT INTO file_slots (token_hash, key_id, user_id, way, project, field, job_id, name, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)').run(hash(token), who.keyId, who.user.id, slot.way, slot.project, slot.field, slot.job_id, slot.name, nowIso(), ends);
  return { url: `http://127.0.0.1:${config.port}${AT}${token}`, expires_at: ends };
}

/** an address for one file, for one field of the form of an app */
export function fileSlot(context: AppContext, who: Caller, args: Record<string, unknown>) {
  const at = appFor(context, who, args.app), live = getLive(at.db, at.project.workflowDir).version, field = (live ? getVersion(at.project.workflowDir, live).form?.fields ?? [] : []).find((f) => f.id === args.field), name = String(args.name ?? '').trim().slice(0, 200);
  if (at.trial) throw new McpRefusal('bad_input', 'A test session keeps no files. Your AI gives the name, kind, size and sha256 of the file instead.', 'A test session keeps no file. Give its name, kind, bytes and sha256 as this input of job_start, as apps_list describes it.');
  if (field?.kind !== 'file') throw new McpRefusal('bad_input', 'The form has no input for this file.', 'That field of the form takes no file. Look at the inputs in apps_list.');
  if (!name) throw new McpRefusal('bad_input', 'The file has no name yet.', 'Give the name of the file, with its ending.');
  const { url, expires_at } = open(context, who, { way: 'in', project: at.project.id, field: field.id, job_id: null, name });
  return { url, expires_at, how: `curl -sS -T "<path of the file>" "${url}"`, then: 'The answer holds file_id. Put it in inputs for this field when you call job_start. The address works once; ask for a new one if it fails.' };
}
/** an address for each file of a job somebody has said yes to */
export function jobFiles(context: AppContext, who: Caller, args: Record<string, unknown>) {
  const { at: _at, job, files, ...kept } = filesOf(context, who, args);
  return { job: job.id, ...(job.mark ? { mark: job.mark } : {}), ...kept, files: files.map((f) => ({ name: f.name, bytes: f.bytes, sha256: f.sha256, ...open(context, who, { way: 'out', project: job.project, field: null, job_id: job.id, name: f.name }) })), how: 'curl -sS -o "<name>" "<url>"  (each address works once)' };
}

/** the address itself: PUT brings a file in, GET fetches one. Taken before anything is read, so two at once cannot both have it. It answers the result, or has written the file into res */
export async function useSlot(context: AppContext, url: URL, req: http.IncomingMessage, res: http.ServerResponse, headers: Record<string, string>): Promise<object | null> {
  const { db } = context, token = hash(decoded(url.pathname.slice(AT.length))), way = req.method === 'PUT' ? 'in' : 'out', at = nowIso();
  const { changes } = db.prepare(`UPDATE file_slots SET used_at = ? WHERE token_hash = ? AND way = ? AND used_at IS NULL AND expires_at > ?
    AND EXISTS (SELECT 1 FROM mcp_keys JOIN users ON users.id = mcp_keys.user_id WHERE mcp_keys.id = file_slots.key_id AND revoked_at IS NULL AND mcp_keys.expires_at > ? AND users.active = 1)`).run(at, token, way, at, at);
  if (Number(changes) !== 1) throw new Refusal('This address does not work: it was used, has run out, or never was. Ask for a new one.', 404);
  const slot = db.prepare('SELECT * FROM file_slots WHERE token_hash = ?').get(token) as Slot;
  const user = db.prepare('SELECT id, username, display_name AS displayName, role, company_id AS companyId FROM users WHERE id = ?').get(slot.user_id) as User, mine = companyContext(context, user);
  if (rests(db, user.companyId)) throw new Refusal(RESTS, 409);
  return inCompany(user.companyId as string, async () => {
    if (slot.way === 'in') {
      const to = new URL('http://127.0.0.1/api/uploads'); to.searchParams.set('project', slot.project); to.searchParams.set('field', slot.field as string); to.searchParams.set('name', slot.name);
      const { id, name, kind, bytes } = await takeUpload(mine, user, to, req) as { id: string; name: string; kind: string; bytes: number };
      return { file_id: id, name, kind, bytes };
    }
    sendJobFile(mine, user, new URL(`http://127.0.0.1/api/job-files/${slot.job_id}/${encodeURIComponent(slot.name)}?save=1`), req, res, headers);
    return null;
  });
}
