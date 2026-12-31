// The connection to an Agent Lab, and its catalog (docs/lab-link/CONTRACT.md 6–8). Syncing reads; it never installs and never activates. A failed sync changes what is said of the connection and nothing
// else: the catalog of the last success stays, marked with its time, and is never shown as current. A connect asks the Lab first and keeps address, key and list together only when all of it held, so a wrong
// key or a closed Lab leaves the link that worked. Every answer is written only while the connection it was asked under still stands (lab_link.conn).
import crypto from 'node:crypto';
import type { User } from '../../auth.ts';
import type { AppContext } from '../../context.ts';
import { inTransaction, type Db } from '../../db.ts';
import { hasSecret, keepSecret, secretOf } from '../../secrets.ts';
import { nowIso, Refusal } from '../../util.ts';
import { isRole } from '../door.ts';
import { event, eventsOf } from './events.ts';
import { rememberWithdrawn } from './marks.ts';
import { aboutOf } from '../shelf.ts';
import { slotOf } from '../slots.ts';
import { harnessHere } from './harness.ts';
import { baseOf, CONTRACT, getLink, jsonOf, type Failure, type Got, type Limits, type LinkState } from './client.ts';

/** the name of the token in secrets.json */
export const TOKEN = 'agent-lab-link';
const HEX = /^[0-9a-f]{64}$/, STATUS = ['draft', 'tested', 'approved', 'withdrawn'], ID = /^[a-z0-9][a-z0-9.-]{0,60}$/;
type Ctx = Pick<AppContext, 'db' | 'config'>;
type Row = { base: string; state: LinkState; reason: string; tried_at: string | null; ok_at: string | null; lab: string | null; scopes: string; revision: string | null; etag: string | null; conn: number };
export type Listed = { kind: 'agent' | 'team'; id: string; version: number; role: string | null; roleHere: boolean; name: string; does: string; status: string; changed: string; package_sha256: string | null; approval: unknown; evidence: unknown; at: string | null; listed: boolean };

const rowOf = (db: Db): Row | null => (db.prepare('SELECT * FROM lab_link WHERE id = 1').get() as Row | undefined) ?? null;
const sha = (b: Buffer): string => crypto.createHash('sha256').update(b).digest('hex');
function said(db: Db, state: LinkState, reason: string, ok?: { lab: unknown; scopes: unknown; revision: unknown; etag: string | null }): void {
  const now = nowIso();
  if (ok) db.prepare('UPDATE lab_link SET state = ?, reason = ?, tried_at = ?, ok_at = ?, lab = ?, scopes = ?, revision = ?, etag = ? WHERE id = 1').run(state, reason, now, now, JSON.stringify(ok.lab ?? null), JSON.stringify(Array.isArray(ok.scopes) ? ok.scopes.map(String).slice(0, 20) : []), ok.revision === undefined || ok.revision === null ? null : String(ok.revision).slice(0, 80), ok.etag);
  else db.prepare('UPDATE lab_link SET state = ?, reason = ?, tried_at = ? WHERE id = 1').run(state, reason, now);
}
const refuse = (db: Db, why: string, of: { kind?: string; id?: string; version?: number; sha?: string | null } = {}): void => { db.prepare('INSERT INTO lab_link_refusals (at, kind, agent, version, why, sha256) VALUES (?, ?, ?, ?, ?, ?)').run(nowIso(), of.kind ?? null, of.id ?? null, of.version ?? null, why, of.sha ?? null); };

/** the connection as it stands when something begins to wait: what comes back is used only while it still stands */
export type At = { base: string; token: string; conn: number; instance: string | null; lab: { name?: string; instance?: string } | null };
const labIn = (row: Row | null): At['lab'] => JSON.parse(row?.lab ?? 'null');
export function atNow(context: Ctx): At | null {
  const row = rowOf(context.db), token = hasSecret(context.config, TOKEN) ? secretOf(context.config, TOKEN) : null;
  return row && token ? { base: row.base, token, conn: row.conn, instance: labIn(row)?.instance || null, lab: labIn(row) } : null;
}
export const stillAt = (db: Db, at: At): boolean => rowOf(db)?.conn === at.conn;
export const MOVED = 'การเชื่อมต่อกับ Lab เปลี่ยนไประหว่างรอ จึงไม่ใช้คำตอบนี้ ลองใหม่';
const OTHER_LAB = 'ที่อยู่นี้เป็น Lab อื่น ไม่ใช่ตัวที่เชื่อมต่อไว้ ถ้าตั้งใจเปลี่ยน ให้กดเชื่อมต่ออีกครั้ง';

/** what was wrong with a catalog, in words; null: it may be read */
function wrongCatalog(c: any): string | null {
  if (!c || typeof c !== 'object' || !Array.isArray(c.items)) return 'รายการของ Lab ไม่อยู่ในรูปที่ตกลงกันไว้';
  if (c.contract !== undefined && c.contract !== CONTRACT) return `รายการของ Lab ใช้ข้อตกลง ${String(c.contract).slice(0, 40)}`;
  for (const i of c.items) {
    if (!i || !['agent', 'team'].includes(i.kind) || !ID.test(String(i.id ?? '')) || !Array.isArray(i.versions)) return 'มีรายการหนึ่งที่ไม่บอกชนิด ชื่อ หรือรุ่น';
    for (const v of i.versions) if (!v || !Number.isInteger(v.version) || v.version < 1 || !STATUS.includes(v.status) || (v.package_sha256 !== null && v.package_sha256 !== undefined && !HEX.test(String(v.package_sha256)))) return `${i.id} มีรุ่นที่บอกไม่ครบหรือไม่ถูกรูปแบบ`;
  }
  return null;
}

type Health = { lab: { name: string; commit: string; instance: string } | null; scopes: string[] };
type Heard = { failed: Failure; bytes?: string } | (Health & { catalog: any; etag: string | null }) | (Health & { same: true });
const wrong = (reason: string, bytes?: string): { failed: Failure; bytes?: string } => ({ failed: { state: 'bad_data', reason }, ...(bytes ? { bytes } : {}) });
const notBody = (g: Got): { failed: Failure } => (g.kind === 'failed' ? { failed: g.failure } : g.kind === 'said' ? wrong(`Lab ตอบว่า ${g.code || g.status}: ${g.message}`.slice(0, 200)) : wrong('Lab ตอบว่าไม่มีอะไรเปลี่ยน ซึ่งไม่ควรเกิด'));
/** is it a Lab, and does it speak this contract */
async function health(base: string, token: string, limits: Limits): Promise<{ failed: Failure } | Health> {
  const h = await getLink(base, token, '/health', limits); if (h.kind !== 'body') return notBody(h);
  const said = jsonOf(h.bytes); if (!said || typeof said !== 'object') return wrong('Lab ตอบ health ที่อ่านไม่ออก');
  if (said.contract !== CONTRACT) return { failed: { state: 'contract_mismatch', reason: `Lab ใช้ข้อตกลง ${String(said.contract ?? '(ไม่ได้บอก)').slice(0, 40)} แอปนี้อ่านได้แค่ ${CONTRACT}` } };
  return { lab: said.lab ? { name: String(said.lab.name ?? '').slice(0, 80), commit: String(said.lab.commit ?? '').slice(0, 40), instance: String(said.lab.instance ?? '').slice(0, 80) } : null, scopes: Array.isArray(said.scopes) ? said.scopes.map((x: unknown) => String(x).slice(0, 40)).slice(0, 20) : [] };
}
/** health, then the catalog. It asks and writes nothing */
async function hear(base: string, token: string, limits: Limits, etag: string | null = null): Promise<Heard> {
  const h = await health(base, token, limits); if ('failed' in h) return h;
  const c = await getLink(base, token, '/catalog', { ...limits, etag });
  if (c.kind === 'same' && etag) return { ...h, same: true };
  if (c.kind !== 'body') return notBody(c);
  const catalog = jsonOf(c.bytes), no = wrongCatalog(catalog);
  return no ? wrong(no, sha(c.bytes)) : { ...h, catalog, etag: c.etag };
}
/** a version is never other bytes: one that comes back with another hash than this Lab gave before is refused, and the whole list with it */
function otherBytes(db: Db, catalog: any): { reason: string; of: { kind: string; id: string; version: number; sha: string } } | null {
  const known = db.prepare('SELECT package_sha256 FROM lab_link_versions WHERE kind = ? AND id = ? AND version = ?');
  for (const i of catalog.items) for (const v of i.versions) {
    const was = (known.get(i.kind, i.id, v.version) as { package_sha256: string | null } | undefined)?.package_sha256;
    if (was && v.package_sha256 && was !== v.package_sha256) return { reason: `Lab บอกว่า ${i.id} รุ่น ${v.version} มีเนื้อหาอื่นจากที่เคยเห็น รุ่นเดิมต้องไม่เปลี่ยน จึงไม่รับรายการนี้ ให้ Lab ออกเป็นรุ่นใหม่`, of: { kind: i.kind, id: i.id, version: v.version, sha: v.package_sha256 } };
  }
  return null;
}
/** the list as this answer gives it, inside the transaction of whoever calls. What Lab took back is remembered by its bytes */
function keepList(db: Db, catalog: any, lab: string | null): void {
  const now = nowIso(); db.prepare('UPDATE lab_link_versions SET listed = 0').run();
  const put = db.prepare(`INSERT INTO lab_link_versions (kind, id, version, role, name, does, status, changed, package_sha256, approval, evidence, at, listed, seen_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)
    ON CONFLICT (kind, id, version) DO UPDATE SET role = excluded.role, name = excluded.name, does = excluded.does, status = excluded.status, changed = excluded.changed, package_sha256 = COALESCE(lab_link_versions.package_sha256, excluded.package_sha256), approval = excluded.approval, evidence = excluded.evidence, at = excluded.at, listed = 1, seen_at = excluded.seen_at`);
  for (const i of catalog.items) for (const v of i.versions) {
    put.run(i.kind, i.id, v.version, i.role ? String(i.role).slice(0, 60) : null, String(i.name ?? '').slice(0, 120), String(i.does ?? '').slice(0, 300), v.status, String(v.changed ?? '').slice(0, 300), v.package_sha256 ?? null, JSON.stringify(v.approval ?? null), JSON.stringify(v.evidence ?? null), v.at ? String(v.at).slice(0, 40) : null, now);
    if (v.status === 'withdrawn') rememberWithdrawn(db, { kind: i.kind, id: i.id, version: v.version, sha: (db.prepare('SELECT package_sha256 AS sha FROM lab_link_versions WHERE kind = ? AND id = ? AND version = ?').get(i.kind, i.id, v.version) as { sha: string | null }).sha ?? (HEX.test(String(v.approval?.package_sha256)) ? v.approval.package_sha256 : null), lab });
  }
}

/** the address and key a press names. No key typed: the kept one, and only for the address it was kept for */
function named(context: Ctx, body: { base?: unknown; token?: unknown }): { base: string; token: string } {
  const at = atNow(context), typed = String(body.token ?? '').trim(), base = body.base === undefined && at ? at.base : baseOf(body.base);
  if (!base) throw new Refusal('ที่อยู่ของ Lab ต้องเป็นเครื่องนี้ เช่น http://127.0.0.1:9026');
  if (!typed && at && at.base === base) return { base, token: at.token };
  if (!typed) throw new Refusal('ใส่รหัสเชื่อมต่อของ Lab นี้ก่อน รหัสที่เก็บไว้เป็นของที่อยู่อื่น แอปไม่ส่งไปให้');
  if (!/^[A-Za-z0-9_-]{20,200}$/.test(typed)) throw new Refusal('รหัสเชื่อมต่อไม่ถูกรูปแบบ คัดลอกจาก Lab ทั้งหมดอีกครั้ง');
  return { base, token: typed };
}
/** the same Lab as the one connected: the name it gives itself (instance) when both are known, else the address */
const sameLab = (row: Row | null, base: string, lab: Health['lab']): boolean => { const had = labIn(row)?.instance; return Boolean(row) && (had && lab?.instance ? had === lab.instance : row!.base === base); };
export type Tried = { state: LinkState; reason: string; base: string };

/** ask the Lab, and only when health, contract, key and list all hold keep the address, the key and the list together. Anything else leaves what there was, and says what was wrong. The key is in secrets.json; the page learns only that there is one */
export async function connectLab(context: Ctx, user: Pick<User, 'id'>, body: { base?: unknown; token?: unknown }, limits: Limits = {}): Promise<Tried> {
  const { db } = context, { base, token } = named(context, body), before = rowOf(db), conn = before?.conn ?? 0, h = await hear(base, token, limits), row = rowOf(db);
  const failed = (f: Failure, lab: string | null = null, of: Parameters<typeof refuse>[2] = {}): Tried => { event(db, user, 'connect', false, { base, lab, why: f.reason, ...of }); return { state: f.state, reason: f.reason, base }; };
  if ('failed' in h) return failed(h.failed);
  if ((row?.conn ?? 0) !== conn) throw new Refusal('การเชื่อมต่อเพิ่งเปลี่ยนจากอีกหน้าหนึ่ง เปิดดูใหม่ก่อน', 409);
  if ('same' in h) return failed({ state: 'bad_data', reason: 'Lab ตอบว่าไม่มีอะไรเปลี่ยน ซึ่งไม่ควรเกิด' });
  const same = sameLab(row, base, h.lab), changed = same ? otherBytes(db, h.catalog) : null, name = h.lab?.name ?? null;
  if (changed) return failed({ state: 'bad_data', reason: changed.reason }, name, changed.of);
  const had = hasSecret(context.config, TOKEN) ? secretOf(context.config, TOKEN) : null, what = !row || !had ? 'connect' : same ? 'replace' : 'switch';
  try {
    inTransaction(db, () => {
      // another Lab: what the last one listed is not this one's, so it is not kept as if it were (what is on the shelf keeps its own record of where it came from)
      if (!same) db.prepare('DELETE FROM lab_link_versions').run();
      db.prepare("INSERT INTO lab_link (id, base, state, conn) VALUES (1, ?, 'not_connected', 1) ON CONFLICT (id) DO UPDATE SET base = excluded.base, conn = lab_link.conn + 1").run(base);
      keepList(db, h.catalog, name); said(db, 'connected', '', { lab: h.lab, scopes: h.scopes, revision: h.catalog.revision, etag: h.etag });
      event(db, user, what, true); keepSecret(context.config, TOKEN, token);
    });
  } catch (e) { if (had !== token) keepSecret(context.config, TOKEN, had); throw e; } // the rows went back, so the key does too
  return { state: 'connected', reason: '', base };
}
/** the token goes; what the catalog said stays, as it was then */
export function forgetLab(context: Ctx, user: Pick<User, 'id'>): void {
  const { db } = context; if (!rowOf(db)) return;
  keepSecret(context.config, TOKEN, null); db.prepare("UPDATE lab_link SET state = 'not_connected', reason = 'เลิกเชื่อมต่อแล้ว', etag = NULL, conn = conn + 1 WHERE id = 1").run(); event(db, user, 'forget', true);
}
export const SCOPES = ['catalog:read', 'evidence:read', 'artifact:read'];
/** ask a Lab who it is and what this key may read. Nothing is written, whatever it answers */
export async function testLab(context: Ctx, body: { base?: unknown; token?: unknown }, limits: Limits = {}) {
  const { base, token } = named(context, body), h = await hear(base, token, limits);
  if ('failed' in h || 'same' in h) return { ok: false, base, ...('failed' in h ? { state: h.failed.state, reason: h.failed.reason } : { state: 'bad_data' as const, reason: '' }) };
  const row = rowOf(context.db);
  return { ok: true, base, state: 'connected' as const, reason: '', lab: h.lab, contract: CONTRACT, scopes: h.scopes, missing: SCOPES.filter((s) => !h.scopes.includes(s)), versions: h.catalog.items.reduce((n: number, i: any) => n + i.versions.length, 0) as number, sameLab: row ? sameLab(row, base, h.lab) : null };
}

export type Synced = { state: LinkState; reason: string };
const running = new WeakMap<Db, { conn: number; done: Promise<Synced> }>();
/** one sync at a time: a second press while one waits is answered with the same one. limits: for tests, shorter than the 10 seconds and 1 MB of the contract */
export async function syncLab(context: Ctx, user: Pick<User, 'id'>, limits: Limits = {}): Promise<Synced> {
  const { db } = context, now = running.get(db), conn = rowOf(db)?.conn ?? 0;
  if (now && now.conn === conn) return now.done;
  const done = oneSync(context, user, limits); running.set(db, { conn, done });
  try { return await done; } finally { if (running.get(db)?.done === done) running.delete(db); }
}
async function oneSync(context: Ctx, user: Pick<User, 'id'>, limits: Limits): Promise<Synced> {
  const { db } = context, row = rowOf(db), at = atNow(context);
  if (!row) return { state: 'not_connected', reason: 'ยังไม่ได้เชื่อมต่อกับ Lab' };
  if (!at) { said(db, 'not_connected', 'ยังไม่มีรหัสเชื่อมต่อ'); return { state: 'not_connected', reason: 'ยังไม่มีรหัสเชื่อมต่อ' }; }
  const h = await hear(at.base, at.token, limits, row.etag);
  if (!stillAt(db, at)) { const is = rowOf(db)!; return { state: is.state, reason: is.reason }; } // another connection stands now: this answer is of the last one
  const failed = (f: Failure, of?: Parameters<typeof refuse>[2]): Synced => { if (of) refuse(db, f.reason, of); said(db, f.state, f.reason); event(db, user, 'sync', false, { why: f.reason, ...of }); return { state: f.state, reason: f.reason }; };
  if ('failed' in h) return failed(h.failed, h.failed.state === 'bad_data' ? { sha: h.bytes ?? null } : undefined);
  if (at.instance && at.instance !== h.lab?.instance) return failed({ state: 'bad_data', reason: OTHER_LAB }, {});
  if ('same' in h) { said(db, 'connected', '', { lab: h.lab, scopes: h.scopes, revision: row.revision, etag: row.etag }); return { state: 'connected', reason: '' }; }
  const changed = otherBytes(db, h.catalog); if (changed) return failed({ state: 'bad_data', reason: changed.reason }, changed.of);
  inTransaction(db, () => { keepList(db, h.catalog, h.lab?.name ?? null); said(db, 'connected', '', { lab: h.lab, scopes: h.scopes, revision: h.catalog.revision, etag: h.etag }); });
  return { state: 'connected', reason: '' };
}
/** before an import: is the Lab at that address still the one that was connected? null: it is */
export async function notThatLab(context: Ctx, at: At, limits: Limits = {}): Promise<string | null> {
  const h = await health(at.base, at.token, limits), f: Failure | null = 'failed' in h ? h.failed : at.instance && at.instance !== h.lab?.instance ? { state: 'bad_data', reason: OTHER_LAB } : null;
  if (f && stillAt(context.db, at)) said(context.db, f.state, f.reason);
  return f?.reason ?? null;
}

type Approval = { scope: 'test' | 'release'; by: string; at: string; why: string };
/** the bytes of one approved version, checked before anything reads them: the hash of what came, the manifest, the header, the approval and what the catalog said must be one. Nothing is kept of it here: import does that (Gate B) */
export async function artifactOf(context: Ctx, kind: 'agent' | 'team', id: string, version: number, limits: Limits = {}, at: At | null = atNow(context)): Promise<{ bytes: Buffer; sha256: string; approval: Approval } | { refused: string; state: LinkState; sha?: string }> {
  const { db } = context;
  if (!at) return { refused: 'ยังไม่ได้เชื่อมต่อกับ Lab', state: 'not_connected' };
  const where = `/${kind}s/${encodeURIComponent(id)}/versions/${version}`, stateNow = (): LinkState => rowOf(db)?.state ?? 'not_connected', say = (state: LinkState, reason: string): void => { if (stillAt(db, at)) said(db, state, reason); };
  const listed = (db.prepare('SELECT package_sha256 FROM lab_link_versions WHERE kind = ? AND id = ? AND version = ?').get(kind, id, version) as { package_sha256: string | null } | undefined)?.package_sha256 ?? null;
  const no = (g: Got, words: string): { refused: string; state: LinkState } => {
    if (g.kind === 'failed') { if (!g.failure.scope) say(g.failure.state, g.failure.reason); return { refused: g.failure.reason, state: g.failure.scope ? stateNow() : g.failure.state }; } // a key that may not read this one address still holds for the rest
    if (g.kind !== 'said') return { refused: words, state: stateNow() };
    if (g.status === 410) { if (stillAt(db, at)) { db.prepare("UPDATE lab_link_versions SET status = 'withdrawn' WHERE kind = ? AND id = ? AND version = ?").run(kind, id, version); rememberWithdrawn(db, { kind, id, version, sha: listed, lab: at.lab?.name ?? null }); } return { refused: `Lab ถอน ${id} รุ่น ${version} แล้ว`, state: stateNow() }; }
    return { refused: g.status === 409 ? `${id} รุ่น ${version} ยังไม่ได้รับอนุมัติใน Lab` : g.status === 404 ? `Lab ไม่มี ${id} รุ่น ${version}` : words, state: stateNow() };
  };
  const m = await getLink(at.base, at.token, where, limits);
  if (m.kind !== 'body') return no(m, 'Lab ไม่ส่งรายละเอียดของรุ่นนี้');
  const manifest = jsonOf(m.bytes), a = await getLink(at.base, at.token, `${where}/artifact`, limits);
  if (a.kind !== 'body') return no(a, 'Lab ไม่ส่งไฟล์ของรุ่นนี้');
  const got = sha(a.bytes), claims = [manifest?.package?.sha256, manifest?.approval?.package_sha256, a.header('x-content-sha256'), listed], bad = (reason: string) => { refuse(db, reason, { kind, id, version, sha: got }); say('bad_data', reason); return { refused: reason, state: 'bad_data' as const, sha: got }; };
  if (claims.some((x) => x !== got && x !== null && x !== undefined) || !HEX.test(String(manifest?.package?.sha256 ?? ''))) return bad(`ไฟล์ของ ${id} รุ่น ${version} ที่ได้มาไม่ตรงกับที่ Lab บอกไว้ จึงไม่รับ`);
  if ((manifest.contract !== undefined && manifest.contract !== CONTRACT) || manifest.kind !== kind || manifest.id !== id || manifest.version !== version) return bad(`รายละเอียดที่ Lab ส่งมาไม่ใช่ของ ${id} รุ่น ${version} จึงไม่รับ`);
  // an approval is a press tied to these bytes; without one that says so, nothing is taken as released
  const ok = manifest.approval; if (!ok || !['test', 'release'].includes(ok.scope) || ok.package_sha256 !== got) return bad(`Lab ไม่ได้บอกว่าใครอนุมัติ ${id} รุ่น ${version} ชุดนี้ จึงไม่รับ`);
  return { bytes: a.bytes, sha256: got, approval: { scope: ok.scope, by: String(ok.by ?? '').slice(0, 120), at: String(ok.at ?? '').slice(0, 40), why: String(ok.why ?? '').slice(0, 200) } };
}

const text = (x: unknown, most: number): string => String(x ?? '').slice(0, most), plain = (x: unknown): x is Record<string, any> => Boolean(x) && typeof x === 'object' && !Array.isArray(x), num = (x: unknown): number | null => (typeof x === 'number' && Number.isFinite(x) ? x : null);
/** the number is the same and the bytes are not: another Lab was connected, or the page is older than the list */
export const otherPackage = (id: string, version: number): string => `${id} รุ่น ${version} ใน Lab ตอนนี้เป็นอีกชุดหนึ่ง ไม่ใช่ชุดที่เลือกไว้`;
/** one version as the Lab tells it now, for a person who reads before import: the fields named here and no others, cut short; the runs with their cases, never a trace. Nothing is written but a connection that no longer holds */
export async function readVersion(context: Ctx, kindAsked: unknown, id: string, versionAsked: unknown, limits: Limits = {}, packageAsked: string | null = null) {
  const { db } = context, kind = kindAsked === 'team' ? 'team' : 'agent', version = Number(versionAsked), at = atNow(context);
  if (!ID.test(id) || !Number.isInteger(version) || version < 1) throw new Refusal('บอกรหัสและรุ่นจาก Lab ให้ครบ');
  if (!at) throw new Refusal('ยังไม่ได้เชื่อมต่อกับ Lab', 409);
  const where = `/${kind}s/${encodeURIComponent(id)}/versions/${version}`, [m, e] = await Promise.all([getLink(at.base, at.token, where, limits), getLink(at.base, at.token, `${where}/evidence`, limits)]);
  if (m.kind !== 'body') { if (m.kind === 'failed') { if (!m.failure.scope && stillAt(db, at)) said(db, m.failure.state, m.failure.reason); throw new Refusal(m.failure.reason, 409); } throw new Refusal(m.kind === 'said' && m.status === 404 ? `Lab ไม่มี ${id} รุ่น ${version}` : 'Lab ไม่ส่งรายละเอียดของรุ่นนี้', 404); }
  const x = jsonOf(m.bytes); if (!plain(x) || x.id !== id || x.version !== version) throw new Refusal(`รายละเอียดที่ Lab ส่งมาไม่ใช่ของ ${id} รุ่น ${version} จึงไม่รับ`, 409);
  if (packageAsked && HEX.test(String(x.package?.sha256)) && x.package.sha256 !== packageAsked) throw new Refusal(otherPackage(id, version), 409);
  const role = typeof x.role === 'string' ? x.role.slice(0, 60) : null, runs = e.kind === 'body' ? jsonOf(e.bytes)?.runs : null, contract = num(x.role_contract), perm = plain(x.permissions) ? x.permissions : null, list = (l: unknown): string[] => (Array.isArray(l) ? l.slice(0, 20).map((t) => text(plain(t) ? t.name : t, 60)) : []);
  const wants = role?.startsWith('slot:') ? slotOf(role.slice(5))?.contract ?? null : role ? aboutOf(role)?.contract ?? null : null, older = role && !role.startsWith('slot:') ? aboutOf(role)?.older ?? [] : [];
  return {
    kind, id, version, role, status: text(x.status, 20), changed: text(x.changed, 600), at: x.at ? text(x.at, 40) : null, packageSha: HEX.test(String(x.package?.sha256)) ? x.package.sha256 as string : null, format: x.package ? text(x.package.format, 40) : null,
    roleContract: contract, contractHere: wants, contractFits: contract === null || wants === null ? null : contract === wants || older.includes(contract), contractOlder: contract !== null && older.includes(contract),
    model: x.model ? text(x.model, 80) : null, effort: x.effort ? text(x.effort, 20) : null, seconds: num(x.limits?.seconds), tools: list(x.tools), permissions: perm ? { network: perm.network === true, files: text(perm.files ?? 'none', 20), tools: list(perm.tools), delegates: list(perm.delegates_to) } : null,
    harness: plain(x.harness) ? { commit: text(x.harness.commit, 40), digest: text(x.harness.digest, 64) } : null, sameHarness: x.harness?.digest ? x.harness.digest === harnessHere() : null,
    base: plain(x.base) ? { version: num(x.base.version), print: text(x.base.print, 16) } : null,
    seats: Array.isArray(x.seats) ? x.seats.slice(0, 40).map((s: any) => ({ role: text(s?.role, 60), agent: s?.agent ? text(s.agent, 60) : null, version: num(s?.version), source: s?.empty === true ? 'empty' : text(s?.source, 10), packageSha: HEX.test(String(s?.package_sha256)) ? s.package_sha256 as string : null, roleHere: isRole(String(s?.role ?? '')) })) : null,
    approval: plain(x.approval) ? { scope: text(x.approval.scope, 20), by: text(x.approval.by, 120), at: text(x.approval.at, 40), why: text(x.approval.why, 300) } : null,
    runs: Array.isArray(runs) ? runs.slice(0, 20).map((r: any) => ({ id: text(r?.id, 80), suite: text(r?.suite, 80), real: r?.real === true, model: r?.model ? text(r.model, 80) : null, effort: r?.effort ? text(r.effort, 20) : null, harness: text(r?.harness_digest, 64), passed: num(r?.passed), of: num(r?.of), calls: num(r?.calls), tokensIn: num(r?.tokens_in), tokensOut: num(r?.tokens_out), ms: num(r?.ms), by: text(r?.by, 120), at: text(r?.at, 40), cases: (Array.isArray(r?.cases) ? r.cases.slice(0, 100) : []).map((c: any) => ({ id: text(c?.id, 80), passed: c?.passed === true, why: text(c?.why, 300) })) })) : null,
    runsWhy: Array.isArray(runs) ? '' : e.kind === 'failed' ? e.failure.reason : 'Lab ไม่ส่งผลสอบของรุ่นนี้',
  };
}

/** what a page may know: the state in words, when it was tried and when it last worked, and the catalog of that time, marked old when the last try failed. Never the token */
export function linkView(context: Ctx) {
  const { db } = context, row = rowOf(db), hasToken = hasSecret(context.config, TOKEN);
  const versions = (db.prepare('SELECT * FROM lab_link_versions ORDER BY kind, id, version').all() as (Omit<Listed, 'approval' | 'evidence' | 'listed' | 'roleHere'> & { approval: string; evidence: string; listed: number })[]).map((v): Listed => ({ ...v, approval: JSON.parse(v.approval ?? 'null'), evidence: JSON.parse(v.evidence ?? 'null'), listed: v.listed === 1, roleHere: v.role !== null && (v.kind === 'team' || isRole(v.role)) }));
  const refusals = db.prepare('SELECT at, kind, agent, version, why FROM lab_link_refusals ORDER BY id DESC LIMIT 10').all();
  if (!row) return { state: 'not_connected' as LinkState, reason: 'ยังไม่ได้เชื่อมต่อกับ Lab', base: null, hasToken, events: eventsOf(db), triedAt: null, okAt: null, lab: null, scopes: [], catalog: { current: false, asOf: null, versions }, refusals };
  return { state: row.state, reason: row.reason, base: row.base, hasToken, events: eventsOf(db), triedAt: row.tried_at, okAt: row.ok_at, lab: JSON.parse(row.lab ?? 'null'), scopes: JSON.parse(row.scopes), catalog: { current: row.state === 'connected' && row.ok_at === row.tried_at, asOf: row.ok_at, versions: versions.filter((v) => v.listed || row.state !== 'connected') }, refusals };
}
