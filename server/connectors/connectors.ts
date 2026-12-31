// Systems of a company that a workflow may read: a table of the project (file-table) and an address that is only read (http-get). The admin makes them, tries them and gives the key;
// a step names one by its code. Every call leaves a row: which system, how long, how it ended. Never what was asked, what was answered or the key.
import fs from 'node:fs';
import path from 'node:path';
import { record } from '../audit.ts';
import type { User } from '../auth.ts';
import { currentCompany } from '../companyScope.ts';
import type { AppContext } from '../context.ts';
import { twiceIn } from '../steps/builtIn.ts';
import { readTable, writeCsv } from '../csv.ts';
import { inTransaction } from '../db.ts';
import type { Project } from '../project.ts';
import { decide } from '../requests.ts';
import { hasSecret, keepSecret, secretOf, without } from '../secrets.ts';
import { nowIso, Refusal } from '../util.ts';
import { getLive, getVersion } from '../versions.ts';
import { CallFailed, getText, type Code } from './http.ts';

export const KIND_NAMES = { 'file-table': 'ตารางในโปรเจกต์ (CSV)', 'http-get': 'ระบบที่อ่านผ่าน API (อ่านอย่างเดียว)' } as const;
type Kind = keyof typeof KIND_NAMES;
type TableSpec = { file: string; key: string };
type HttpSpec = { origin: string; path: string; header: string; take: [string, string][] };
type Row = { id: number; company_id: string; code: string; name: string; about: string; kind: Kind; project: string | null; spec: string; state: 'on' | 'off'; key_since: string | null; made_at: string; updated_at: string };
export type Line = [string, string];
const SLOT = /\{([a-z][a-z0-9_]{0,29})\}/g, MOST_LINES = 40, MOST_VALUE = 300;
const secretName = (r: Pick<Row, 'id'>): string => `connector:${r.id}`;
const line = (x: unknown, most: number): string => (typeof x === 'string' ? x.replace(/\s+/g, ' ').trim().slice(0, most) : '');
const rowOf = ({ db }: Pick<AppContext, 'db'>, company: string, code: string): Row | undefined => { const r = db.prepare('SELECT * FROM connectors WHERE company_id = ? AND code = ?').get(company, code) as Row | undefined; return r && { ...r }; };
/** what a step must be told to ask it: the slots of the address, or the value looked for in the table */
export const takesOf = (kind: Kind, spec: TableSpec | HttpSpec): { id: string; name: string }[] => (kind === 'file-table' ? [{ id: 'value', name: (spec as TableSpec).key }] : [...new Set([...(spec as HttpSpec).path.matchAll(SLOT)].map((m) => m[1]))].map((id) => ({ id, name: id })));
const hostOf = (r: Pick<Row, 'kind' | 'spec'>): string => (r.kind === 'http-get' ? new URL((JSON.parse(r.spec) as HttpSpec).origin).host : 'ในโปรเจกต์');
const isAllowed = ({ db }: Pick<AppContext, 'db'>, company: string, host: string): boolean => db.prepare('SELECT 1 FROM allowed_hosts WHERE company_id = ? AND host = ? AND ended_at IS NULL').get(company, host) !== undefined;

// ---------- asking one ----------

/** a JSON answer as lines a person can read: "stock.qty: 4". take: only these, under these names */
export function linesOf(value: unknown, take: [string, string][] = []): Line[] {
  const out: Line[] = [];
  const walk = (x: unknown, at: string) => {
    if (out.length >= 400) return;
    if (Array.isArray(x)) x.slice(0, 20).forEach((y, i) => walk(y, `${at ? `${at}.` : ''}${i + 1}`));
    else if (x && typeof x === 'object') Object.entries(x).forEach(([k, y]) => walk(y, at ? `${at}.${k}` : k));
    else if (x !== null && x !== undefined) out.push([at || 'คำตอบ', String(x).replace(/\s+/g, ' ').slice(0, MOST_VALUE)]);
  };
  walk(value, '');
  return (take.length ? take.flatMap(([from, name]): Line[] => { const f = out.find(([k]) => k === from); return f ? [[name || from, f[1]]] : []; }) : out).slice(0, MOST_LINES);
}
export const tableFile = (project: Pick<Project, 'dir'>, code: string): string => path.join(project.dir, 'tables', `${code}.csv`);
function lookUp(project: Pick<Project, 'dir'>, r: Row, asked: string): Line[] {
  const { key } = JSON.parse(r.spec) as TableSpec, file = tableFile(project, r.code);
  if (!fs.lstatSync(file, { throwIfNoEntry: false })?.isFile()) throw new CallFailed('unreachable', 'ไม่พบไฟล์ตารางในโปรเจกต์');
  const [heads = [], ...rows] = readTable(fs.readFileSync(file, 'utf8')), at = heads.indexOf(key), plain = (x: string) => x.replace(/\s+/g, '').toLowerCase();
  if (at < 0) throw new CallFailed('unreadable', `ตารางไม่มีคอลัมน์ "${key}" แล้ว`);
  const found = rows.find((c) => plain(c[at] ?? '') === plain(asked));
  if (!found) throw new CallFailed('not-found', `ไม่มี "${asked.slice(0, 60)}" ในตาราง`);
  return heads.map((h, i): Line => [h, (found[i] ?? '').slice(0, MOST_VALUE)]).filter(([h, v]) => h && v).slice(0, MOST_LINES);
}
async function readHttp(context: AppContext, r: Row, given: Record<string, string>): Promise<Line[]> {
  const spec = JSON.parse(r.spec) as HttpSpec, secret = secretOf(context.config, secretName(r));
  const at = spec.path.replace(SLOT, (_, id: string) => { const v = (given[id] ?? '').trim(); if (!v) throw new CallFailed('unreadable', `ยังไม่มีค่าของ ${id}`); if (v.length > 200 || /[\p{Cc}]/u.test(v) || /^\.{1,2}$/.test(v)) throw new CallFailed('unreadable', `ค่าของ ${id} ใช้กับระบบนี้ไม่ได้`); return encodeURIComponent(v); });
  const url = new URL(spec.origin + at);
  if (url.origin !== spec.origin) throw new CallFailed('unreadable', 'ที่อยู่ของระบบเขียนไม่ถูก');
  const text = without(await getText({ url, allowed: isAllowed(context, r.company_id, url.host), headers: { accept: 'application/json, text/plain;q=0.8', 'user-agent': 'dotline', ...(secret ? { [spec.header]: spec.header.toLowerCase() === 'authorization' ? `Bearer ${secret}` : secret } : {}) } }), secret);
  let value: unknown = text; try { value = JSON.parse(text); } catch { /* words, as they are */ }
  if (typeof value === 'string' && /^\s*</.test(value)) throw new CallFailed('unreadable', 'ระบบตอบกลับมาเป็นหน้าเว็บ ไม่ใช่ข้อมูล');
  const lines = linesOf(value, spec.take);
  if (!lines.length) throw new CallFailed(spec.take.length ? 'unreadable' : 'not-found', spec.take.length ? 'คำตอบของระบบไม่มีช่องที่เลือกไว้' : 'ระบบตอบว่าไม่มีข้อมูล');
  return lines;
}
export type Asked = { ok: true; lines: Line[]; ms: number } | { ok: false; code: Code; words: string; ms: number };
/** who: the job, the try or the test it is for. The row is written whatever happens */
async function call(context: AppContext, r: Row, project: Project | null, given: Record<string, string>, who: { sort: 'job' | 'try' | 'test'; job?: string | null; user?: number | null }): Promise<Asked> {
  const began = Date.now(); let result: Asked;
  try { result = { ok: true, lines: r.kind === 'file-table' ? lookUp(project as Project, r, given.value ?? '') : await readHttp(context, r, given), ms: 0 }; }
  catch (error) { if (!(error instanceof CallFailed)) { if (!(error instanceof Refusal)) console.error('ตัวต่อเสีย', r.id); result = { ok: false, code: 'unreadable', words: error instanceof Refusal ? error.message : 'อ่านระบบนี้ไม่ได้', ms: 0 }; } else result = { ok: false, code: error.code, words: error.message, ms: 0 }; }
  result.ms = Date.now() - began;
  context.db.prepare('INSERT INTO connector_calls (connector_id, project, job_id, user_id, sort, host, ms, result, at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)').run(r.id, project?.id ?? null, who.job ?? null, who.user ?? null, who.sort, hostOf(r), result.ms, result.ok ? 'ok' : result.code, nowIso());
  return result;
}
/** for a step: the system by its code, if this project may use it now */
export function usable(context: Pick<AppContext, 'db'>, project: Pick<Project, 'id' | 'company'>, code: string): Row | { why: string } {
  const r = rowOf(context, project.company, code);
  if (!r || (r.project !== null && r.project !== project.id)) return { why: 'ไม่พบระบบนี้ในบริษัท หรือยังไม่เปิดให้โปรเจกต์นี้' };
  return r.state === 'off' ? { why: `ผู้ดูแลปิดระบบ "${r.name}" ไว้` } : r;
}
export async function askSystem(context: AppContext, project: Project, code: string, given: Record<string, string>, who: { sort: 'job' | 'try'; job?: string | null; user?: number | null }): Promise<Asked & { name: string }> {
  const r = usable(context, project, code);
  if ('why' in r) return { ok: false, code: 'unreachable', words: r.why, ms: 0, name: code };
  return { ...await call(context, r, project, given, who), name: r.name };
}

// ---------- what the admin sees and does ----------

const FAILED = "('ok', 'not-found')"; // of these the system answered
function view(context: AppContext, r: Row) {
  const { db, config } = context, spec = JSON.parse(r.spec) as TableSpec & HttpSpec, host = hostOf(r), last = db.prepare("SELECT at, result, ms FROM connector_calls WHERE connector_id = ? AND sort = 'test' ORDER BY id DESC LIMIT 1").get(r.id) as { at: string; result: string; ms: number } | undefined;
  const calls = (db.prepare('SELECT at, result, ms, sort FROM connector_calls WHERE connector_id = ? ORDER BY id DESC LIMIT 40').all(r.id) as { at: string; result: string; ms: number; sort: string }[]).reverse().map((c) => ({ ...c }));
  const { n, bad } = db.prepare(`SELECT COUNT(*) AS n, COUNT(CASE WHEN result NOT IN ${FAILED} THEN 1 END) AS bad FROM connector_calls WHERE connector_id = ?`).get(r.id) as { n: number; bad: number };
  const project = r.project ? context.projects().find((p) => p.id === r.project) : null; let rows: number | null = null;
  let twice: string[] = [];
  if (r.kind === 'file-table' && project) try { const [heads, ...all] = readTable(fs.readFileSync(tableFile(project, r.code), 'utf8')); rows = all.length; twice = twiceIn(all, Math.max(0, heads.indexOf(spec.key))); } catch { rows = null; }
  return { id: r.id, code: r.code, name: r.name, about: r.about, kind: r.kind, kindName: KIND_NAMES[r.kind], state: r.state, project: r.project, projectName: project?.name ?? null, spec: r.kind === 'file-table' ? { key: spec.key, rows } : { origin: spec.origin, path: spec.path, header: spec.header, take: spec.take }, takes: takesOf(r.kind, spec),
    secret: r.kind === 'http-get' && hasSecret(config, secretName(r)) ? { since: r.key_since } : null, host, insideOk: r.kind === 'http-get' ? isAllowed(context, r.company_id, host) : null, lastTest: last ? { ...last } : null, stale: Boolean(last && last.at < r.updated_at), twice: twice.slice(0, 20), calls, total: n, failed: bad, usedIn: usedIn(context, r) };
}
/** the projects whose version in use has a step that reads it */
function usedIn(context: AppContext, r: Row): { project: string; name: string; version: string }[] {
  return context.projects().filter((p) => p.made && (r.project === null || r.project === p.id)).flatMap((p) => {
    try { const live = getLive(context.db, p.workflowDir).version; return live && getVersion(p.workflowDir, live).flow?.steps.some((s) => (s as { tool?: string }).tool === `system:${r.code}`) ? [{ project: p.id, name: p.name, version: live }] : []; } catch { return []; }
  });
}
export const systemsPage = (context: AppContext) => ({ kinds: KIND_NAMES, projects: context.projects().map((p) => ({ id: p.id, name: p.name })), systems: (context.db.prepare('SELECT * FROM connectors WHERE company_id = ? ORDER BY name').all(currentCompany()) as Row[]).map((r) => view(context, { ...r })) });
/** for whoever builds a workflow: what a step may ask, without the address or whether there is a key */
export const systemsFor = (context: Pick<AppContext, 'db'>, project: Pick<Project, 'id' | 'company'>) => (context.db.prepare("SELECT * FROM connectors WHERE company_id = ? AND (project IS NULL OR project = ?) ORDER BY name").all(project.company, project.id) as Row[]).map((r) => ({ code: r.code, name: r.name, about: r.about, kind: r.kind, kindName: KIND_NAMES[r.kind], state: r.state, takes: takesOf(r.kind, JSON.parse(r.spec) as TableSpec & HttpSpec) }));

function specFrom(context: AppContext, kind: Kind, body: Record<string, unknown>, code: string, project: Project | null, was: Row | null): { spec: string; table: string | null } {
  if (kind === 'file-table') {
    if (!project) throw new Refusal('เลือกโปรเจกต์ที่จะเก็บตารางนี้ก่อน');
    const text = typeof body.table === 'string' && body.table.trim() ? body.table : null, old = was ? tableFile(project, code) : null;
    if (!text && !(old && fs.existsSync(old))) throw new Refusal('เลือกไฟล์ CSV ของตารางก่อน');
    const [heads = [], ...rows] = readTable(text ?? fs.readFileSync(old as string, 'utf8')), key = line(body.key, 100) || (was ? (JSON.parse(was.spec) as TableSpec).key : '') || heads[0];
    if (!rows.length) throw new Refusal('ตารางมีแต่หัวคอลัมน์ ยังไม่มีแถวข้อมูล');
    if (!heads.includes(key)) throw new Refusal(`ตารางไม่มีคอลัมน์ "${key}" มี: ${heads.join(', ')}`);
    return { spec: JSON.stringify({ file: `tables/${code}.csv`, key } satisfies TableSpec), table: text ? writeCsv([heads, ...rows]) : null };
  }
  let url: URL; try { url = new URL(line(body.origin, 200)); } catch { throw new Refusal('ที่อยู่ของระบบต้องขึ้นต้นด้วย https:// เช่น https://api.example.com'); }
  if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password) throw new Refusal('ที่อยู่ของระบบต้องขึ้นต้นด้วย https:// และไม่มีรหัสอยู่ในที่อยู่');
  if (url.protocol === 'http:' && !isAllowed(context, currentCompany(), url.host) && !/^(localhost|[\d.]+|\[.*\])$/.test(url.hostname)) throw new Refusal('ใช้ https:// เพื่อไม่ให้รหัสถูกอ่านระหว่างทาง http:// ใช้ได้เฉพาะเครื่องในเครือข่ายที่เจ้าของแอปอนุญาต');
  const at = line(body.path, 300) || '/', header = line(body.header, 60) || 'Authorization', take = (Array.isArray(body.take) ? body.take : []).slice(0, 20).flatMap((t): [string, string][] => (Array.isArray(t) && line(t[0], 100) ? [[line(t[0], 100), line(t[1], 60)]] : []));
  if (!at.startsWith('/') || at.startsWith('//') || /[\\\s#]/.test(at) || /[{}]/.test(at.replace(SLOT, ''))) throw new Refusal('เส้นทางต้องขึ้นต้นด้วย / และช่องที่จะเติมเขียนเป็น {ชื่อภาษาอังกฤษ} เช่น /stock/{sku}');
  if (!/^[A-Za-z][A-Za-z0-9-]*$/.test(header) || ['host', 'cookie', 'content-length', 'connection', 'transfer-encoding'].includes(header.toLowerCase())) throw new Refusal('ชื่อช่องที่ใส่รหัสใช้ไม่ได้ ปกติคือ Authorization หรือ X-Api-Key');
  return { spec: JSON.stringify({ origin: url.origin, path: at, header, take } satisfies HttpSpec), table: null };
}
/** made, or changed (code of one that is there). request: the request it answers, which is said yes to in the same press */
export function saveSystem(context: AppContext, admin: User, body: Record<string, unknown>) {
  const { db, config } = context, code = typeof body.code === 'string' ? body.code : '', was = code ? rowOf(context, currentCompany(), code) ?? null : null;
  if (code && !was) throw new Refusal('ไม่พบระบบนี้', 404);
  const name = line(body.name, 60), about = line(body.about, 200), kind = (was?.kind ?? body.kind) as Kind;
  if (!Object.hasOwn(KIND_NAMES, String(kind))) throw new Refusal('เลือกชนิดของระบบก่อน');
  if (!name) throw new Refusal('ตั้งชื่อระบบก่อน เช่น สต็อกสินค้า');
  const project = body.project ? context.projects().find((p) => p.id === body.project) ?? null : null;
  if (body.project && !project) throw new Refusal('ไม่พบโปรเจกต์นี้ในบริษัทของคุณ', 404);
  if (was?.kind === 'file-table' && was.project !== project?.id) throw new Refusal('ตารางอยู่ในโฟลเดอร์ของโปรเจกต์เดิม ย้ายไม่ได้ ทำระบบใหม่แทน', 409);
  const id = was?.code ?? freeCode(context), { spec, table } = specFrom(context, kind, body, id, project, was), secret = typeof body.secret === 'string' ? body.secret.trim() : '', at = nowIso();
  if (secret && (secret.length < 4 || secret.length > 4000 || /[^\x21-\x7e]/.test(secret))) throw new Refusal('รหัสต้องเป็นตัวอักษรภาษาอังกฤษ ตัวเลข หรือเครื่องหมาย ไม่มีเว้นวรรค');
  // another machine must not be sent the key of the one before
  const moved = was && kind === 'http-get' && (JSON.parse(was.spec) as HttpSpec).origin !== (JSON.parse(spec) as HttpSpec).origin && !secret;
  if (table) { const file = tableFile(project as Project, id); fs.mkdirSync(path.dirname(file), { recursive: true }); if (fs.existsSync(file)) fs.renameSync(file, path.join(path.dirname(file), `${id}.before.csv`)); fs.writeFileSync(file, table, { mode: 0o600 }); }
  inTransaction(db, () => {
    if (was) db.prepare('UPDATE connectors SET name = ?, about = ?, project = ?, spec = ?, state = ?, updated_at = ? WHERE id = ?').run(name, about, project?.id ?? null, spec, body.state === 'off' ? 'off' : 'on', at, was.id);
    else db.prepare('INSERT INTO connectors (company_id, code, name, about, kind, project, spec, made_by, made_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)').run(currentCompany(), id, name, about, kind, project?.id ?? null, spec, admin.id, at, at);
    const row = rowOf(context, currentCompany(), id) as Row;
    if (kind === 'http-get' && (secret || moved || body.noSecret === true)) { keepSecret(config, secretName(row), secret || null); db.prepare('UPDATE connectors SET key_since = ? WHERE id = ?').run(secret ? at : null, row.id); }
    record(db, admin, was ? 'system.change' : 'system.add', id, { name, kind: KIND_NAMES[kind], host: hostOf(row), project: project?.name ?? null, secret: secret ? 'ตั้งใหม่' : moved ? 'เอาออก เพราะเปลี่ยนที่อยู่' : 'เหมือนเดิม' });
  });
  if (!was && body.request) { try { decide(context, admin, body.request, { answer: 'yes', why: `ต่อแล้ว ชื่อ "${name}" เลือกใช้ได้ในขั้นของ workflow` }); } catch (error) { if (!(error instanceof Refusal)) throw error; } } // answered meanwhile: the system is there all the same
  return { code: id, ...systemsPage(context) };
}
const freeCode = ({ db }: AppContext): string => { for (let n = 1; ; n++) { const code = `system-${n}`; if (!db.prepare('SELECT 1 FROM connectors WHERE company_id = ? AND code = ?').get(currentCompany(), code)) return code; } };
export async function testSystem(context: AppContext, admin: User, code: string, body: { given?: unknown }) {
  const r = rowOf(context, currentCompany(), code);
  if (!r) throw new Refusal('ไม่พบระบบนี้', 404);
  const project = r.project ? context.projects().find((p) => p.id === r.project) ?? null : null;
  if (r.kind === 'file-table' && !project) throw new Refusal('ไม่พบโปรเจกต์ที่เก็บตารางนี้', 409);
  const given = Object.fromEntries(Object.entries((body.given && typeof body.given === 'object' ? body.given : {}) as object).map(([k, v]) => [k, String(v)])), result = await call(context, r, project, given, { sort: 'test', user: admin.id });
  return { result, system: view(context, r) };
}

// ---------- the owner of the app: which machines inside the network may be reached ----------

/** counts and hosts, and whose company: not what the system is called or used for */
export function hostsPage(context: AppContext) {
  const { db } = context, rows = db.prepare("SELECT connectors.company_id AS company, companies.name AS companyName, connectors.kind, connectors.spec, (SELECT result FROM connector_calls WHERE connector_id = connectors.id ORDER BY id DESC LIMIT 1) AS last FROM connectors JOIN companies ON companies.id = connectors.company_id WHERE connectors.kind = 'http-get' AND connectors.state = 'on'").all() as { company: string; companyName: string; kind: Kind; spec: string; last: string | null }[];
  const allowed = db.prepare('SELECT allowed_hosts.company_id AS company, companies.name AS companyName, host, at FROM allowed_hosts JOIN companies ON companies.id = allowed_hosts.company_id WHERE ended_at IS NULL ORDER BY at').all() as { company: string; companyName: string; host: string; at: string }[];
  const waits = rows.map((r) => ({ company: r.company, companyName: r.companyName, host: hostOf(r), last: r.last })).filter((r, i, all) => r.last === 'private' && !isAllowed(context, r.company, r.host) && all.findIndex((x) => x.company === r.company && x.host === r.host) === i);
  return { waits, allowed: allowed.map((a) => ({ ...a })) };
}
export function allowHost(context: AppContext, owner: User, body: { company?: unknown; host?: unknown; allow?: unknown }) {
  const { db } = context, company = String(body.company ?? ''), host = String(body.host ?? '');
  const known = (db.prepare("SELECT kind, spec FROM connectors WHERE company_id = ? AND kind = 'http-get'").all(company) as Pick<Row, 'kind' | 'spec'>[]).some((r) => hostOf(r) === host);
  if (!known) throw new Refusal('ไม่มีบริษัทไหนขอต่อเครื่องนี้', 404);
  if (body.allow === false) db.prepare('UPDATE allowed_hosts SET ended_at = ? WHERE company_id = ? AND host = ? AND ended_at IS NULL').run(nowIso(), company, host);
  else db.prepare('INSERT INTO allowed_hosts (company_id, host, allowed_by, at) VALUES (?, ?, ?, ?) ON CONFLICT(company_id, host) DO UPDATE SET allowed_by = excluded.allowed_by, at = excluded.at, ended_at = NULL').run(company, host, owner.id, nowIso());
  record(db, { id: null, companyId: company }, body.allow === false ? 'system.hostEnd' : 'system.hostAllow', host, {});
  return hostsPage(context);
}

// ---------- what is watched ----------
