// Keys for an AI outside the app (MCP). In the latest app each person makes their own, on ใช้ใน Claude หรือ Codex, and the admin only cancels; in the older one an admin makes one for a person.
// What a key opens stands in it (scopes): reading Brain, and the apps its person chose. It never opens more than that person may do at that moment.
// The key itself is shown once and never kept: only its SHA-256 hash is stored, like the session tokens.
import crypto from 'node:crypto';
import os from 'node:os';
import path from 'node:path';
import { ROOT } from './config.ts';
import { record } from './audit.ts';
import type { User } from './auth.ts';
import type { AppContext } from './context.ts';
import { can, type Role } from './permissions.ts';
import { visibleProjects } from './access.ts';
import { whyNotOpen } from './front.ts';
import { Refusal, newId, nowIso } from './util.ts';
import { currentCompany } from './companyScope.ts';
import { seenAs } from './clientName.ts';
import { BRAIN, capabilitiesFor, EVERY_APP, opens, scopeOf } from './capability/list.ts';
import { McpRefusal } from './capability/refuse.ts';
import { buildScope, EVERY_PROJECT, isEngineer } from './capability/engineer.ts';

const PREFIX = 'wsb_';
const MAX_LABEL = 60;
export const DEFAULT_DAYS = 30;
const MAX_DAYS = 365;
export const OWN_DAYS = 90;
const MOST_OWN = 10; // keys of one person that work at once

const hashKey = (key: string): string => crypto.createHash('sha256').update(key).digest('hex');

type KeyRow = { id: string; user_id: number; label: string; hint: string; created_at: string; expires_at: string | null; revoked_at: string | null; last_used_at: string | null; scopes: string | null };

/** a new key for one person; the answer is the only time the key is shown */
export function createKey(context: AppContext, admin: User, input: { userId?: unknown; label?: unknown; days?: unknown }) {
  const userId = Number(input.userId);
  const person = context.db.prepare('SELECT id, display_name FROM users WHERE id = ? AND active = 1 AND company_id = ?').get(userId, currentCompany()) as { id: number; display_name: string } | undefined;
  if (!person) throw new Refusal('ไม่พบคนนี้', 404);
  if (context.config.latest) throw new Refusal('แต่ละคนสร้างรหัสของตัวเองที่หน้า "ใช้ใน Claude หรือ Codex" ผู้ดูแลเห็นว่าใครมีรหัส และยกเลิกได้', 403);
  const label = typeof input.label === 'string' ? input.label.trim().slice(0, MAX_LABEL) : '';
  if (!label) throw new Refusal('ตั้งชื่อรหัสก่อน เช่น "Claude บนเครื่องผู้ดูแล"');
  const days = input.days === undefined || input.days === null || input.days === '' ? DEFAULT_DAYS : Number(input.days);
  if (!Number.isInteger(days) || days < 1 || days > MAX_DAYS) throw new Refusal(`อายุรหัสต้องเป็น 1–${MAX_DAYS} วัน`);
  const expiresAt = new Date(Date.now() + days * 86_400_000).toISOString();
  const key = PREFIX + crypto.randomBytes(24).toString('base64url');
  const id = newId('K');
  context.db.prepare('INSERT INTO mcp_keys (id, user_id, label, key_hash, hint, created_by, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
    .run(id, person.id, label, hashKey(key), `${key.slice(0, 8)}…`, admin.id, nowIso(), expiresAt);
  record(context.db, admin, 'mcp.make', label, { person: person.display_name, days });
  return { id, key, label, person: person.display_name, expiresAt, note: 'รหัสนี้แสดงครั้งเดียว คัดลอกไปใส่ในคำสั่งเชื่อมต่อตอนนี้ ปิดหน้านี้แล้วจะดูอีกไม่ได้' };
}

/** GET /api/my/mcp: what this person may use from their own AI, their keys, and how the last calls ended */
export function myMcp(context: AppContext, user: User) {
  const { db } = context;
  const keys = (db.prepare('SELECT * FROM mcp_keys WHERE user_id = ? ORDER BY created_at DESC LIMIT 20').all(user.id) as KeyRow[]).map((k) => ({
    id: k.id, label: k.label, hint: k.hint, createdAt: k.created_at, expiresAt: k.expires_at, revokedAt: k.revoked_at, lastUsedAt: k.last_used_at, state: k.revoked_at ? 'revoked' : !k.expires_at || k.expires_at <= nowIso() ? 'expired' : 'open',
    brain: scopesIn(k).includes(BRAIN), every: scopesIn(k).includes(EVERY_APP), apps: context.projects().filter((p) => scopesIn(k).includes(scopeOf(p.id))).map((p) => ({ id: p.id, name: p.name })),
    last: ((r) => r ? { ...r } : null)(db.prepare('SELECT client, client_version AS version, tool, result, reason, created_at AS at FROM mcp_calls WHERE key_id = ? ORDER BY id DESC LIMIT 1').get(k.id) as object | undefined) }));
  const may = new Map(capabilitiesFor(context, user).map((c) => [c.id, c]));
  const tried = (like: string): string | null => (db.prepare(`SELECT MIN(mcp_calls.created_at) AS at FROM mcp_calls JOIN users ON users.id = mcp_calls.user_id WHERE users.company_id = ? AND tool = 'step_submit' AND result = 'ok' AND client LIKE ?`).get(currentCompany(), like) as { at: string | null }).at;
  return { days: OWN_DAYS, tried: { claude: tried('claude%'), codex: tried('codex%') }, // the first step a program of that name has done for this company; null: never seen here
    brain: can(user.role, 'brain.read'), keys,
    // the apps they may open here; mcp: also from their own AI. One that is not open there can be asked for (requests.ts)
    apps: visibleProjects(db, user, context.projects()).filter((p) => p.hasWorkflow && (may.has(p.id) || whyNotOpen(db, p) === null)).map((p) => ({ id: p.id, name: p.name, about: p.about, mcp: may.has(p.id), keys: keys.filter((k) => k.state === 'open' && (k.every || k.apps.some((a) => a.id === p.id))).map((k) => k.label), ...((c) => (c ? { release: c.releaseId, schema: c.schemaVersion, inputs: c.inputs } : {}))(may.get(p.id)), asked: db.prepare("SELECT 1 FROM requests WHERE asked_by = ? AND kind = 'access' AND project = ? AND result IS NULL").get(user.id, p.id) !== undefined })) };
}
/** a key of one's own, for 90 days. It opens every app its person may use from their own AI, also one that is opened to them later. apps: only these, when they want it narrower */
export function createOwnKey(context: AppContext, user: User, input: { label?: unknown; apps?: unknown }) {
  const { db } = context, may = capabilitiesFor(context, user), brain = can(user.role, 'brain.read'), label = (typeof input.label === 'string' ? input.label.replace(/\s+/g, ' ').trim().slice(0, MAX_LABEL - 4) : '') || 'AI ของฉัน';
  const narrow = Array.isArray(input.apps), asked = narrow ? (input.apps as unknown[]).map(String) : may.map((c) => c.id), apps = may.filter((c) => asked.includes(c.id));
  if (asked.some((a) => !may.some((c) => c.id === a))) throw new Refusal('มีแอปที่คุณยังใช้ใน AI ของตัวเองไม่ได้ เลือกใหม่อีกครั้ง', 409);
  if (!apps.length && !brain) throw new Refusal('ผู้ดูแลยังไม่เปิดแอปไหนให้คุณใช้ใน AI ของตัวเอง', 409);
  if ((db.prepare('SELECT COUNT(*) AS n FROM mcp_keys WHERE user_id = ? AND revoked_at IS NULL AND expires_at > ?').get(user.id, nowIso()) as { n: number }).n >= MOST_OWN) throw new Refusal(`มีรหัสที่ใช้ได้อยู่ ${MOST_OWN} ตัวแล้ว ยกเลิกตัวที่ไม่ใช้ก่อน`, 409);
  // two keys that work at once are not called the same
  const taken = (db.prepare('SELECT label FROM mcp_keys WHERE user_id = ? AND revoked_at IS NULL AND expires_at > ?').all(user.id, nowIso()) as { label: string }[]).map((k) => k.label); let name = label; for (let n = 2; taken.includes(name); n++) name = `${label} ${n}`;
  const key = PREFIX + crypto.randomBytes(24).toString('base64url'), id = newId('K'), expiresAt = new Date(Date.now() + OWN_DAYS * 86_400_000).toISOString();
  db.prepare('INSERT INTO mcp_keys (id, user_id, label, key_hash, hint, created_by, created_at, expires_at, scopes) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
    .run(id, user.id, name, hashKey(key), `${key.slice(0, 8)}…`, user.id, nowIso(), expiresAt, JSON.stringify([...(brain ? [BRAIN] : []), ...(narrow ? apps.map((c) => c.scope) : [EVERY_APP])]));
  record(db, user, 'mcp.make', name, { person: user.displayName, days: OWN_DAYS, apps: narrow ? apps.map((c) => c.name) : ['ทุกแอปที่เปิดให้คนนี้ทางนี้'] });
  return { id, key, label: name, every: !narrow, expiresAt, apps: apps.map((c) => ({ id: c.id, name: c.name })) };
}
/** Connect AI (Workspace Settings): a key for Claude Code or Codex with the rights its person ticks. Engineering is a right of its own: no key that was made before has it, and none gets it later */
export function createConnection(context: AppContext, user: User, input: { client?: unknown; engineering?: unknown; execution?: unknown; brain?: unknown; projects?: unknown; days?: unknown }) {
  const { db } = context, client = input.client === 'codex' ? 'Codex' : input.client === 'claude' ? 'Claude Code' : null, days = input.days === undefined ? OWN_DAYS : Number(input.days), bad = (words: string) => new Refusal(words, 400, { code: 'connection_invalid' });
  if (!client) throw bad('Choose Claude Code or Codex.'); if (!Number.isInteger(days) || days < 1 || days > MAX_DAYS) throw bad(`A connection lasts 1 to ${MAX_DAYS} days.`);
  const mine = visibleProjects(db, user, context.projects()).filter((p) => p.role !== 'user').map((p) => p.id), every = input.projects === 'all', ids = every ? [] : [...new Set((Array.isArray(input.projects) ? input.projects : []).map(String))];
  if (ids.some((p) => !mine.includes(p))) throw bad('One of these projects is not yours any more. Choose again.'); if (!input.engineering && !input.execution && !input.brain) throw bad('Choose at least one thing this connection may do.'); if (input.brain && !can(user.role, 'brain.read')) throw bad('Your account may not read Brain.');
  if (!every && !ids.length && (input.engineering || input.execution)) throw bad('Choose at least one project, or all of them.');
  const open = db.prepare('SELECT label FROM mcp_keys WHERE user_id = ? AND revoked_at IS NULL AND expires_at > ?').all(user.id, nowIso()) as { label: string }[]; if (open.length >= MOST_OWN) throw new Refusal(`You have ${MOST_OWN} open connections. Revoke one you do not use first.`, 409, { code: 'connections_full' });
  const scopes = [...(input.engineering ? (every ? [EVERY_PROJECT] : ids.map(buildScope)) : []), ...(input.execution ? (every ? [EVERY_APP] : ids.map(scopeOf)) : []), ...(input.brain ? [BRAIN] : [])]; let label: string = client; for (let n = 2; open.some((k) => k.label === label); n++) label = `${client} ${n}`;
  const key = PREFIX + crypto.randomBytes(24).toString('base64url'), id = newId('K'), expiresAt = new Date(Date.now() + days * 86_400_000).toISOString();
  db.prepare('INSERT INTO mcp_keys (id, user_id, label, key_hash, hint, created_by, created_at, expires_at, scopes) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)').run(id, user.id, label, hashKey(key), `${key.slice(0, 8)}…`, user.id, nowIso(), expiresAt, JSON.stringify(scopes));
  record(db, user, 'mcp.make', label, { person: user.displayName, days, scopes }); return { id, key, label, expiresAt, connect: connectInfo(context) };
}
/** the open and past connections of a person. connected: a program shook hands and then read something it was allowed to, as the rows of its calls say; nothing else makes it so */
export function connections(context: AppContext, user: User) {
  // a job of theirs that an AI outside does right now: it runs, and its key was used in the last minutes. A job that was left lying is not running
  const running = new Map((context.db.prepare("SELECT jobs.key_id AS id, COUNT(*) AS n FROM jobs JOIN mcp_keys k ON k.id = jobs.key_id WHERE k.user_id = ? AND jobs.state IN ('queued', 'running') AND k.revoked_at IS NULL AND k.expires_at > ? AND k.last_used_at > ? GROUP BY jobs.key_id").all(user.id, nowIso(), new Date(Date.now() - 5 * 60_000).toISOString()) as { id: string; n: number }[]).map((r) => [r.id, r.n]));
  const names = new Map(context.projects().map((p) => [p.id, p.name]));
  const rows = (context.db.prepare('SELECT * FROM mcp_keys WHERE user_id = ? ORDER BY created_at DESC LIMIT 30').all(user.id) as KeyRow[]).filter((k) => !scopesIn(k).some((s) => s.startsWith('session:'))).map((k) => {
    const s = scopesIn(k), ok = context.db.prepare("SELECT client, client_version AS version, tool, created_at AS at FROM mcp_calls WHERE key_id = ? AND result = 'ok' AND client <> 'command line' ORDER BY id DESC LIMIT 1").get(k.id) as { client: string; version: string | null; tool: string; at: string } | undefined;
    const ids = [...new Set(s.flatMap((x) => /^(?:engineering|capability):([^:*]+)/.exec(x)?.[1] ?? []))];
    return { id: k.id, label: k.label, hint: k.hint, createdAt: k.created_at, expiresAt: k.expires_at, state: k.revoked_at ? 'revoked' : !k.expires_at || k.expires_at <= nowIso() ? 'expired' : ok ? 'connected' : 'waiting', last: ok ? { ...ok, client: seenAs(ok.client) } : null, active: k.last_used_at, running: running.get(k.id) ?? 0, engineering: isEngineer(s), execution: s.some((x) => x.startsWith('capability:')), brain: s.includes(BRAIN), every: s.includes(EVERY_PROJECT) || s.includes(EVERY_APP), projects: ids.map((id) => ({ id, name: names.get(id) ?? id })) };
  });
  return { connections: rows, running: [...running.values()].reduce((a, b) => a + b, 0), connect: connectInfo(context), days: OWN_DAYS, brain: can(user.role, 'brain.read'), projects: visibleProjects(context.db, user, context.projects()).filter((p) => p.role !== 'user').map((p) => ({ id: p.id, name: p.name })) };
}
/** the key of one test session (studio/sessions.ts): it opens that session and nothing else, not Brain either */
export function sessionKey(db: AppContext['db'], user: User, { name, session, until }: { name: string; session: string; until: string }): { id: string; key: string } {
  const key = PREFIX + crypto.randomBytes(24).toString('base64url'), id = newId('K'), label = name.slice(0, MAX_LABEL);
  db.prepare('INSERT INTO mcp_keys (id, user_id, label, key_hash, hint, created_by, created_at, expires_at, scopes) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)').run(id, user.id, label, hashKey(key), `${key.slice(0, 8)}…`, user.id, nowIso(), until, JSON.stringify([`session:${session}`]));
  record(db, user, 'mcp.make', label, { person: user.displayName, session });
  return { id, key };
}
export function revokeOwnKey(context: AppContext, user: User, id: string) {
  const row = context.db.prepare('SELECT label FROM mcp_keys WHERE id = ? AND user_id = ?').get(id, user.id) as { label: string } | undefined;
  if (!row || !Number(context.db.prepare('UPDATE mcp_keys SET revoked_at = ?, revoked_by = ? WHERE id = ? AND revoked_at IS NULL').run(nowIso(), user.id, id).changes)) throw new Refusal('ไม่พบรหัสนี้ หรือยกเลิกไปแล้ว', 404);
  record(context.db, user, 'mcp.cancel', row.label, { person: user.displayName });
  return { ok: true };
}
const scopesIn = (k: Pick<KeyRow, 'scopes'>): string[] => (k.scopes ? JSON.parse(k.scopes) as string[] : [BRAIN]);

export function revokeKey(context: AppContext, admin: User, id: string) {
  const result = context.db.prepare('UPDATE mcp_keys SET revoked_at = ?, revoked_by = ? WHERE id = ? AND revoked_at IS NULL AND user_id IN (SELECT id FROM users WHERE company_id = ?)').run(nowIso(), admin.id, id, currentCompany());
  if (!result.changes) throw new Refusal('ไม่พบรหัสนี้ หรือถูกยกเลิกไปแล้ว', 404);
  const key = context.db.prepare('SELECT label, users.display_name AS person FROM mcp_keys JOIN users ON users.id = mcp_keys.user_id WHERE mcp_keys.id = ?').get(id) as { label: string; person: string };
  record(context.db, admin, 'mcp.cancel', key.label, { person: key.person });
  return { ok: true };
}

/** every key (never the key itself), the people a key can be made for, and the last reads */
export function listKeys(context: AppContext) {
  const keys = (context.db.prepare(`SELECT mcp_keys.*, users.display_name AS person, users.role, users.active, users.must_change_password AS temporary FROM mcp_keys JOIN users ON users.id = mcp_keys.user_id WHERE users.company_id = ? ORDER BY created_at DESC`).all(currentCompany()) as (KeyRow & { person: string; role: Role; active: number; temporary: number })[])
    .map((k) => ({ id: k.id, label: k.label, hint: k.hint, person: k.person, createdAt: k.created_at, expiresAt: k.expires_at, revokedAt: k.revoked_at, lastUsedAt: k.last_used_at,
      // the latest app says when a key that is not cancelled still opens nothing: its person was closed, has a temporary password, or may not read Brain
      ...(context.config.latest ? { opens: k.active !== 1 ? 'closed' : k.temporary === 1 ? 'temporary' : scopesIn(k).some((s) => s !== BRAIN) ? 'apps' : can(k.role, 'brain.read') && scopesIn(k).includes(BRAIN) ? 'brain' : 'nothing', every: scopesIn(k).includes(EVERY_APP), apps: context.projects().filter((p) => scopesIn(k).includes(scopeOf(p.id))).map((p) => p.name) } : {}) }));
  const people = context.db.prepare('SELECT id, username, display_name AS displayName, role FROM users WHERE active = 1 AND company_id = ? ORDER BY id').all(currentCompany());
  return { keys, people };
}

type Found = { keyId: string; user: User; scopes: string[] };
type FoundRow = { key_id: string; id: number; username: string; display_name: string; role: Role; company_id: string | null; active: number; temporary: number; revoked_at: string | null; expires_at: string | null; scopes: string | null };
/** a key this app has made, whoever holds it; dead: why it opens nothing now (cancelled, past its date or without one, its person closed, or with a temporary password, as on the web), or null. A key nobody made: null */
export function whoseKey(context: AppContext, key: string | undefined): (Found & { dead: McpRefusal | null }) | null {
  if (!key || !key.startsWith(PREFIX)) return null;
  const row = context.db.prepare(`SELECT mcp_keys.id AS key_id, users.id, users.username, users.display_name, users.role, users.company_id, users.active, users.must_change_password AS temporary, revoked_at, expires_at, scopes FROM mcp_keys
      JOIN users ON users.id = mcp_keys.user_id WHERE key_hash = ?`).get(hashKey(key)) as FoundRow | undefined;
  if (!row) return null;
  const no = (rule: 'key_revoked' | 'key_expired' | 'account_closed', why: string) => new McpRefusal(rule, `This MCP key does not work: ${why}`, undefined, 401), again = context.config.latest ? 'Make a new one in dotline, Workspace Settings, MCP Connections.' : 'Ask the admin for a new one.';
  const dead = !row.active ? no('account_closed', 'the account is closed.') : row.revoked_at ? no('key_revoked', `it was revoked. ${again}`) : !row.expires_at || row.expires_at <= nowIso() ? no('key_expired', `it has run out. ${again}`) : row.temporary ? no('account_closed', 'set your own password in dotline first.') : null;
  if (!dead) context.db.prepare('UPDATE mcp_keys SET last_used_at = ? WHERE id = ?').run(nowIso(), row.key_id);
  return { keyId: row.key_id, user: { id: row.id, username: row.username, displayName: row.display_name, role: row.role, companyId: row.company_id }, scopes: scopesIn(row), dead };
}

/** what the page needs to write the connect commands; the home folder is written as $HOME, so no one's name shows */
export function connectInfo(context: AppContext) {
  const script = path.join(ROOT, 'mcp.ts');
  const home = os.homedir();
  return { url: `http://127.0.0.1:${context.config.port}`, script: script.startsWith(home) ? `$HOME${script.slice(home.length)}` : script };
}
