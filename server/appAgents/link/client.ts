// One GET to an Agent Lab (docs/lab-link/CONTRACT.md 6 and 7): only to this machine, no redirect followed, 10 seconds, 1 MB. Whatever goes wrong comes back as a state and a reason in words, never as a throw,
// so that a failed try can change nothing but what is said of the connection. The token goes in the header and nowhere else: no reason, log or page carries it.
export const CONTRACT = 'agentlab.link/1', ROOT = '/api/link/v1';
export const LIMITS = { ms: 10_000, bytes: 1024 * 1024 };
export type LinkState = 'not_connected' | 'connected' | 'unauthorized' | 'unreachable' | 'contract_mismatch' | 'bad_data';
export type Failure = { state: Exclude<LinkState, 'connected' | 'not_connected'>; reason: string; scope?: true };
/** scope: the key holds, but may not read this address · body: an answer to read · same: nothing changed since that ETag · said: Lab answered with one of its errors that is no failure of the connection (not_found, not_approved, withdrawn) · failed: the connection did not hold */
export type Got = { kind: 'body'; bytes: Buffer; etag: string | null; header: (name: string) => string | null } | { kind: 'same' } | { kind: 'said'; status: number; code: string; message: string } | { kind: 'failed'; failure: Failure };
export type Limits = Partial<typeof LIMITS>;

/** where a Lab may be: http://127.0.0.1:<port> or http://localhost:<port>, nothing more. null: not such a place */
export function baseOf(text: unknown): string | null {
  let u: URL; try { u = new URL(String(text ?? '').trim()); } catch { return null; }
  if (u.protocol !== 'http:' || !['127.0.0.1', 'localhost'].includes(u.hostname) || !u.port || u.username || u.password || u.search || u.hash || !['', '/'].includes(u.pathname)) return null;
  return `http://${u.hostname}:${u.port}`;
}
const fail = (state: Failure['state'], reason: string): Got => ({ kind: 'failed', failure: { state, reason } });
async function errorOf(bytes: Buffer): Promise<{ code: string; message: string }> { try { const e = JSON.parse(bytes.toString('utf8'))?.error; return { code: String(e?.code ?? ''), message: String(e?.message ?? '').slice(0, 200) }; } catch { return { code: '', message: '' }; } }

/** the body, read until the limit: past it, the reading stops */
async function bodyOf(r: Response, most: number): Promise<Buffer | null> {
  if (Number(r.headers.get('content-length') ?? 0) > most) { await r.body?.cancel(); return null; }
  const parts: Buffer[] = []; let size = 0;
  for await (const chunk of r.body ?? []) { size += chunk.byteLength; if (size > most) { await r.body?.cancel().catch(() => {}); return null; } parts.push(Buffer.from(chunk)); }
  return Buffer.concat(parts);
}

export async function getLink(base: string, token: string, at: string, { etag, ...limits }: Limits & { etag?: string | null } = {}): Promise<Got> {
  const ms = limits.ms ?? LIMITS.ms, most = limits.bytes ?? LIMITS.bytes, seconds = Math.round(ms / 1000);
  if (baseOf(base) !== base) return fail('unreachable', 'ที่อยู่ของ Lab ต้องเป็นเครื่องนี้เท่านั้น (http://127.0.0.1:พอร์ต)');
  let r: Response;
  const signal = AbortSignal.timeout(ms);
  try { r = await fetch(`${base}${ROOT}${at}`, { redirect: 'manual', signal, headers: { Authorization: `Bearer ${token}`, Accept: 'application/json', 'X-Link-Contract': CONTRACT, ...(etag ? { 'If-None-Match': etag } : {}) } }); }
  catch (e) { return signal.aborted ? fail('unreachable', `Lab ไม่ตอบภายใน ${seconds} วินาที`) : fail('unreachable', `ติดต่อ Lab ที่ ${base} ไม่ได้ Lab อาจปิดอยู่${(e as { cause?: { code?: string } }).cause?.code ? ` (${(e as { cause: { code: string } }).cause.code})` : ''}`); }
  if (r.status >= 300 && r.status < 400 && r.status !== 304) { await r.body?.cancel(); return fail('bad_data', 'Lab ส่งให้ไปที่อื่น แอปไม่ตามไป'); }
  if (r.status === 304) return { kind: 'same' };
  let bytes: Buffer | null;
  try { bytes = await bodyOf(r, most); } catch { return signal.aborted ? fail('unreachable', `Lab ส่งไม่จบภายใน ${seconds} วินาที`) : fail('unreachable', 'Lab ส่งข้อมูลมาไม่จบ'); }
  if (!bytes) return fail('bad_data', `Lab ส่งข้อมูลมาเกิน ${Math.round(most / 1024)} KB แอปไม่รับ`);
  if (r.status === 200) return { kind: 'body', bytes, etag: r.headers.get('etag'), header: (name) => r.headers.get(name) };
  const e = await errorOf(bytes);
  if (r.status === 401) return fail('unauthorized', 'Lab ไม่รับรหัสเชื่อมต่อนี้ รหัสอาจถูกยกเลิก ขอรหัสใหม่จาก Lab');
  if (r.status === 403) return { kind: 'failed', failure: { state: 'unauthorized', reason: 'รหัสเชื่อมต่อนี้ไม่มีสิทธิ์อ่านส่วนนี้ ขอรหัสที่มีสิทธิ์จาก Lab', scope: true } };
  if (r.status === 406) return fail('contract_mismatch', `Lab ใช้ข้อตกลงอื่น${r.headers.get('x-link-contract') ? ` (${r.headers.get('x-link-contract')!.slice(0, 40)})` : ''} แอปนี้อ่านได้แค่ ${CONTRACT}`);
  if (r.status === 429) return fail('unreachable', 'Lab ไม่ว่างตอนนี้ ลองใหม่อีกสักครู่');
  if ([404, 409, 410].includes(r.status)) return { kind: 'said', status: r.status, code: e.code, message: e.message };
  return fail('unreachable', `Lab ตอบว่าผิดพลาดภายใน (${r.status})`);
}
/** JSON of an answer, or null when it is none */
export const jsonOf = (bytes: Buffer): any => { try { return JSON.parse(bytes.toString('utf8')); } catch { return null; } };
