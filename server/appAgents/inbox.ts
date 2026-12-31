// รุ่นใหม่จาก Agent Lab: a folder that the owner of the app puts into agents-inbox/, beside the database of the app and never in a project: <name>/package.json and the files it lists (docs/AGENT-PACKAGE.md).
// Code looks at whether it is whole, whether its contract and its parts fit this app, and what its own evidence leaves open. Taking it in puts the version on the shelf: it is in use nowhere.
// What is written in a package is data. It is shown as text, never run, and no AI is given it before the owner measures or opens it.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { User } from '../auth.ts';
import { claudeCatalog } from '../ai/catalog.ts';
import type { AppContext } from '../context.ts';
import { inTransaction } from '../db.ts';
import { isLink } from '../project.ts';
import { nowIso, Refusal } from '../util.ts';
import { versionFor } from './door.ts';
import { slotOf } from './slots.ts';
import { anyVersions, SUB_ID, subVersions, type Card } from './subs.ts';
import { draftOf, FIRST, seatOf, setInUse, type AgentSet } from './sets.ts';
import { holdersOf, type Holder } from './holders.ts';
import { aboutOf, agentsHere, isExample, partsOf, printOf, versionsOf, withCode, type About, type Evidence, type LinkFrom, type Marks } from './shelf.ts';
import { harnessHere } from './link/harness.ts';

export const FORM = 'touchstone.agent/1';
const FOLDER = /^[a-z0-9][a-z0-9-]{0,60}$/, MOST = 64 * 1024, ORDERS = 'orders.md', CAME = '.came.json'; // CAME: written by the app beside a package it laid out itself
type Pack = { folder: string; agent: string | null; name: string; version: number | null; changed: string; model: string | null; effort: string; limits: { seconds?: number }; whole: boolean; wrong: string[]; warn: string[]; evidence: string[]; missing: string[]; raw: Evidence | null; orders: string; print: string; taken: boolean; example: boolean; kind: 'agent' | 'subagent'; card: Card | null; slots: Record<string, number>;
  /** what the file says beside what the app reads: the number of its contract and the one this app holds, the tools it names */
  contract: number | null; wants: number | null; tools: string[];
  /** role: the role it fills (CONTRACT.md 3) · packageSha: sha256 of the bytes it came in, when it came as one file · link: how it came from a Lab (link/import.ts), null for a file chosen by hand */
  role: string | null; packageSha: string | null; link: LinkFrom | null };
const plain = (x: unknown): x is Record<string, any> => Boolean(x) && typeof x === 'object' && !Array.isArray(x), count = (x: unknown): number | null => (Number.isInteger(x) && (x as number) >= 0 ? x as number : null), sha = (b: Buffer): string => crypto.createHash('sha256').update(b).digest('hex');
export const inboxDir = (context: Pick<AppContext, 'config'>): string => path.join(context.config.dataDir, 'agents-inbox');

type Seen = { evidence: string[]; missing: string[] };
type Asked = { kind: 'building' | 'job'; model: string | null; effort: string };
const share = (m: Marks | undefined | null, k: 'dev' | 'held'): { passed: number; done: number; of: number } | null => { const x = plain(m) ? m[k] : null, of = plain(x) ? count(x.of) : null, passed = plain(x) ? count(x.passed) : null; return of && passed !== null ? { passed, done: k === 'dev' ? of : count((x as { done?: unknown }).done) ?? 0, of } : null; };
const name = (id: string): string => claudeCatalog().models.find((m) => m.id === id)?.name ?? id.slice(0, 60);
/** new beside old on the same cases: held apart first, because those the makers never trained on say more */
function besideOld(e: Evidence): { words: string } | { why: string } {
  const old = plain(e.against) ? e.against : null, version = count(old?.version), at = (['held', 'dev'] as const).find((k) => share(e, k)?.done && share(old, k)?.done);
  if (!old || !version || !at) return { why: 'ไม่มีผลของรุ่นเดิมบนข้อสอบชุดเดียวกัน จึงบอกไม่ได้ว่าดีขึ้นไหม' };
  const a = share(old, at)!, b = share(e, at)!, which = at === 'held' ? 'ข้อที่กันไว้' : 'ข้อที่ใช้ตอนฝึก';
  if (a.of !== b.of || a.done !== b.done) return { why: `${which}ของรุ่นเดิมกับรุ่นใหม่สอบไม่เท่ากัน (${a.done} กับ ${b.done} ข้อ) จึงบอกไม่ได้ว่าดีขึ้นไหม` };
  return { words: `${which}เทียบกับรุ่น ${version}: เดิมผ่าน ${a.passed} ใหม่ผ่าน ${b.passed} จาก ${b.done} ${b.passed > a.passed ? 'ดีกว่าเดิม' : b.passed < a.passed ? 'แย่กว่าเดิม' : 'เท่าเดิม'}` };
}
/** what its makers measured, in words, and what they left open: the second is never dropped from sight. held: the models that released workflows ask this agent on, each with how many workflows */
export function evidenceWords(e: Evidence | null, asked: Asked, held: Map<string, number> = new Map()): Seen {
  const evidence: string[] = [], missing: string[] = [], dev = share(e, 'dev'), kept = share(e, 'held'), models = plain(e?.byModel) ? e.byModel : {}, on = typeof e?.model === 'string' && e.model ? e.model : null, examined = new Set([...(on ? [on] : []), ...Object.keys(models).filter((m) => share(models[m], 'dev') || share(models[m], 'held')?.done)]);
  const marks = (m: Marks | null, before = ''): string[] => { const d = share(m, 'dev'), h = share(m, 'held'); return [d ? `${before}ข้อที่ใช้ตอนฝึก ผ่าน ${d.passed} จาก ${d.of}` : '', h ? `${before}ข้อที่กันไว้ สอบแล้ว ${h.done} จาก ${h.of} ผ่าน ${h.passed}` : ''].filter(Boolean); };
  evidence.push(...marks(e));
  if (!dev) missing.push('ไม่มีผลของข้อที่ใช้ตอนฝึก');
  if (!kept) missing.push('ไม่มีผลของข้อที่กันไว้ จึงยังไม่รู้ว่าดีกับข้อที่ไม่เคยเห็นไหม'); else if (kept.done < kept.of) missing.push(`ข้อที่กันไว้ยังไม่ได้สอบ ${kept.of - kept.done} จาก ${kept.of}`);
  if (dev || kept) { const beside = besideOld(e!); if ('words' in beside) evidence.push(beside.words); else missing.push(beside.why); }
  if (on) evidence.push(`สอบกับ ${name(on)}${typeof e?.effort === 'string' && e.effort ? ` effort ${e.effort.slice(0, 20)}` : ''}`); else missing.push('ไม่ได้บอกว่าสอบกับโมเดลไหน');
  for (const [m, x] of Object.entries(models).slice(0, 8)) if (m !== on) evidence.push(...marks(x, `${name(m)}: `));
  if (on && asked.kind === 'building' && asked.model && !examined.has(asked.model)) missing.push(`สอบกับ ${name(on)} แต่จะทำงานกับ ${name(asked.model)} ซึ่งยังไม่ได้สอบ`);
  if (on && typeof e?.effort === 'string' && e.effort && e.effort !== asked.effort) missing.push(`สอบที่ effort ${e.effort.slice(0, 20)} แต่จะทำงานที่ effort ${asked.effort}`);
  if (asked.kind === 'job') for (const [m, n] of held) if (!examined.has(m)) missing.push(`มี ${n} workflow ที่ใช้งานอยู่กับ ${name(m)} ซึ่งรุ่นนี้ยังไม่ได้สอบ`);
  if (e?.real !== true) missing.push('ไม่ได้สอบกับ AI จริง');
  if (typeof e?.cases === 'string' && /^[0-9a-f]{64}$/i.test(e.cases)) evidence.push(`ข้อสอบชุด ${e.cases.slice(0, 6).toLowerCase()}`); else if (dev || kept) missing.push('ไม่ได้บอกว่าใช้ข้อสอบชุดไหน จึงเทียบกับผลครั้งอื่นไม่ได้');
  return { evidence, missing };
}
/** the models that released workflows ask an agent in jobs on, and how many workflows each: numbers only, no company and no project */
export function modelsHeld(holders: Holder[], agent: string): Map<string, number> { const out = new Map<string, number>(); for (const h of holders) if (h.agent === agent && h.live) for (const m of h.models) out.set(m, (out.get(m) ?? 0) + 1); return out; }
/** made from another version than the one in use: what that one mended may be gone again. Said, never a refusal */
function baseWords(context: Pick<AppContext, 'db'>, id: string, base: unknown): string[] {
  const from = plain(base) ? count(base.version) : null, now = versionFor(context.db, id), mine = from ? versionsOf(context.db, id).find((a) => a.version === from) : null;
  if (!from) return ['ไม่ได้บอกว่าเริ่มแก้จากรุ่นไหน'];
  if (!mine) return [`เริ่มแก้จากรุ่น ${from} ซึ่งแอปนี้ไม่มี`];
  return [plain(base) && base.print !== printOf(mine) ? `บอกว่าเริ่มแก้จากรุ่น ${from} แต่คำสั่งตั้งต้นไม่ตรงกับรุ่น ${from} ของแอปนี้` : '', from !== now ? `เริ่มแก้จากรุ่น ${from} แต่ตอนนี้ใช้รุ่น ${now} สิ่งที่รุ่น ${now} แก้ไว้อาจไม่อยู่ในรุ่นนี้` : ''].filter(Boolean);
}

/** what is wrong with the orders of a version of this agent, whoever wrote them: the parts the code asks for, and in each the holes the code fills */
export function wrongOrders(about: { id: string; parts: string[] }, parts: Record<string, string>): string[] {
  const base = aboutOf(about.id) ? withCode(about.id).parts : { system: '' } as Record<string, string>, wrong: string[] = [];
  for (const p of about.parts) if (!parts[p]?.trim()) wrong.push(`คำสั่งขาดส่วน "${p}"`); else { if (Buffer.byteLength(parts[p]) > MOST) wrong.push(`ส่วน "${p}" ยาวเกิน ${MOST / 1024} KB`); if (/^## part: /m.test(parts[p])) wrong.push(`ในส่วน "${p}" มีบรรทัดที่ขึ้นต้นด้วย ## part:`); for (const [hole] of base[p].matchAll(/\{[a-z]+\}/g)) if (!parts[p].includes(hole)) wrong.push(`ส่วน "${p}" ต้องมี ${hole} ให้โค้ดเติม`); }
  for (const p of Object.keys(parts)) if (!about.parts.includes(p)) wrong.push(`คำสั่งมีส่วน "${p}" ที่แอปนี้ไม่ใช้`);
  return wrong;
}
/** the model, the effort and the time: what the app can ask. An agent in jobs is asked on the model its workflow chose */
export function wrongSettings(about: { kind: About['kind'] | 'sub' }, model: string | null, effort: string, seconds: number | null): string[] {
  const all = claudeCatalog().models, one = all.find((m) => m.id === model), wrong: string[] = [];
  if (about.kind === 'job' && model !== null) wrong.push('agent ที่ทำงานในขั้นใช้โมเดลที่ workflow เลือก ช่อง model ต้องเป็น null');
  if (about.kind !== 'job' && !one) wrong.push(`แอปนี้ไม่มีโมเดล ${model || '(ไม่ได้บอก)'}`);
  if (one ? !one.efforts.includes(effort) : !all.some((m) => m.efforts.includes(effort))) wrong.push(`ไม่มี effort "${effort}"${one ? ` ในโมเดล ${one.name}` : ''}`);
  if (seconds !== null && !(Number.isInteger(seconds) && seconds >= 10 && seconds <= 600)) wrong.push('เพดานเวลาต้องเป็นเลข 10 ถึง 600 วินาที');
  return wrong;
}

/** a helper that nobody knows yet, as far as the checks of a package go */
const asHelper = (id: string): { id: string; name: string; kind: 'sub'; contract: number; parts: string[] } | null => (SUB_ID.test(id) && !aboutOf(id) ? { id, name: id, kind: 'sub', contract: 1, parts: ['system'] } : null);
function readPack(context: Pick<AppContext, 'config' | 'db'>, folder: string, holders: Holder[] = []): Pack {
  const dir = path.join(inboxDir(context), folder), wrong: string[] = [];
  const out: Pack = { folder, agent: null, name: folder, version: null, changed: '', model: null, effort: '', limits: {}, whole: false, wrong, warn: [], evidence: [], missing: [], raw: null, orders: '', print: '', taken: false, example: isExample(folder), kind: 'agent', card: null, slots: {}, contract: null, wants: null, tools: [], role: null, packageSha: null, link: null };
  // beside the package, what the app itself wrote when it laid the folder: never part of the package, never read from a file that was given
  const kept = (() => { try { const x = JSON.parse(fs.readFileSync(path.join(dir, CAME), 'utf8')); return plain(x) ? x : null; } catch { return null; } })();
  if (kept) { out.packageSha = typeof kept.package_sha256 === 'string' ? kept.package_sha256 : null; out.link = plain(kept.link) ? kept.link as LinkFrom : null; }
  const read = (file: string): Buffer | null => { const full = path.join(dir, file), s = fs.lstatSync(full, { throwIfNoEntry: false }); if (!s) return null; if (!s.isFile()) { wrong.push(`${file} ไม่ใช่ไฟล์จริง แอปไม่อ่านผ่านลิงก์`); return null; } if (s.size > MOST) { wrong.push(`${file} ใหญ่เกิน ${MOST / 1024} KB`); return null; } return fs.readFileSync(full); };
  const bytes = read('package.json');
  if (!bytes) { if (!wrong.length) wrong.push('ไม่มีรายละเอียดของ agent (package.json)'); return out; }
  let info: Record<string, any>;
  try { info = JSON.parse(bytes.toString('utf8')); if (!plain(info)) throw new Error('no object'); } catch { wrong.push('อ่าน package.json ไม่ออก น่าจะมีเครื่องหมายเกินหรือขาด'); return out; }
  if (info.format !== FORM) { wrong.push(`ไม่ใช่ agent ที่แอปนี้อ่านได้ (ช่อง format ต้องเป็น ${FORM})`); return out; }
  if (info.kind === 'step') { out.name = String(info.name ?? folder).slice(0, 60); wrong.push('ตัวนี้ทำงานในขั้นของ workflow ยัง import ไม่ได้ในรุ่นนี้'); return out; }
  if (info.kind !== undefined && info.kind !== 'subagent') { wrong.push(`แอปนี้ไม่รู้จัก agent ชนิด "${String(info.kind).slice(0, 40)}"`); return out; }
  const helper = info.kind === 'subagent', id = String(info.agent ?? ''), role = typeof info.role === 'string' && info.role ? info.role.slice(0, 60) : helper ? `slot:${Object.keys(plain(info.slots) ? info.slots : {})[0] ?? ''}` : id;
  // an agent of the app may come under an id of its own for the role it names; it is checked as that role in everything
  const other = !helper && role !== id, about = helper ? asHelper(id) : other ? (SUB_ID.test(id) && !aboutOf(id) ? aboutOf(role) : null) : aboutOf(id), number = count(info.version), e = plain(info.evidence) ? info.evidence as Evidence : null;
  out.role = role;
  Object.assign(out, { kind: helper ? 'subagent' : 'agent', agent: about?.id ?? null, name: (helper ? String(info.name ?? '').trim().slice(0, 60) : about?.name) || String(info.agent ?? folder).slice(0, 60), version: number, changed: String(info.changed ?? '').trim().slice(0, 600), model: typeof info.model === 'string' ? info.model.slice(0, 80) : null, effort: String(info.effort ?? '').slice(0, 20), raw: e });
  out.contract = count(info.contract); out.tools = Array.isArray(info.tools) ? info.tools.slice(0, 20).map((t: unknown) => String(typeof t === 'string' ? t : (t as { name?: unknown })?.name ?? '').slice(0, 60)).filter(Boolean) : [];
  if (!about) { wrong.push(helper ? `รหัส "${id.slice(0, 40)}" ใช้ไม่ได้ ต้องเป็น a-z 0-9 และ - และไม่ซ้ำกับ agent ของแอป` : other && aboutOf(role) ? `รหัส "${id.slice(0, 40)}" ใช้ไม่ได้ ต้องเป็น a-z 0-9 และ - และไม่ซ้ำกับ agent ของแอป` : other ? `แอปนี้ไม่มีบทบาท "${role}"` : `แอปนี้ไม่มี agent ชื่อ "${out.name}"`); return out; }
  if (other) { out.agent = id; out.name = `${about.name} (${id})`; }
  if (helper && typeof info.role === 'string' && !(info.role.startsWith('slot:') && plain(info.slots) && info.role.slice(5) in info.slots)) wrong.push(`บอกว่าทำบทบาท "${info.role.slice(0, 40)}" แต่ช่องที่บอกไว้ไม่มีบทบาทนี้`);
  // what it may call and touch: a role grants none of it today (agents/<id>/about.json grants), so anything asked for is refused, never given quietly
  const granted = (helper ? null : (about as About).grants) ?? { tools: [] as string[] }, perm = plain(info.permissions) ? info.permissions : {};
  for (const t of out.tools) if (!granted.tools.includes(t)) wrong.push(`ขอใช้เครื่องมือ "${t}" ซึ่งบทบาทนี้ไม่ได้ให้`);
  if (perm.network === true) wrong.push('ขอใช้อินเทอร์เน็ต ซึ่งบทบาทนี้ไม่ได้ให้');
  if (perm.files !== undefined && perm.files !== 'none') wrong.push(`ขออ่านหรือเขียนไฟล์ (${String(perm.files).slice(0, 20)}) ซึ่งบทบาทนี้ไม่ได้ให้`);
  for (const t of Array.isArray(perm.tools) ? perm.tools.slice(0, 20) : []) if (!granted.tools.includes(String(t))) wrong.push(`ขอสิทธิ์เครื่องมือ "${String(t).slice(0, 40)}" ซึ่งบทบาทนี้ไม่ได้ให้`);
  if (Array.isArray(perm.delegates_to) && perm.delegates_to.length) wrong.push('ขอส่งงานต่อให้ agent อื่น ซึ่งบทบาทนี้ไม่ได้ให้');
  // what it was measured with: said, never a refusal (CONTRACT.md 8)
  const harness = plain(info.harness) ? info.harness : null, shaped = ['role', 'harness', 'io', 'permissions', 'tools'].some((k) => k in info); // a file of before names none of these, and is read as before
  if (!harness?.digest) { if (shaped) out.warn.push('ไม่ได้บอกว่าวัดผลกับโค้ดของ dotline ชุดไหน'); } else if (harness.digest !== harnessHere()) out.warn.push(`วัดผลกับโค้ดของ dotline อีกชุด (${String(harness.commit ?? '').slice(0, 7) || String(harness.digest).slice(0, 7)}) ไม่ใช่ชุดของแอปนี้ ผลจริงที่นี่อาจต่างจากที่วัด`);
  if (shaped && !plain(info.io)) out.warn.push('ไม่ได้บอกรูปแบบสิ่งที่รับเข้าและให้ออก');
  out.wants = helper ? null : about.contract;
  Object.assign(out, evidenceWords(e, { kind: about.kind === 'job' ? 'job' : 'building', model: out.model, effort: out.effort }, modelsHeld(holders, about.id)));
  if (helper) {
    // what it is comes with it: a name, what it does, and the slots it fits, each with the number of the contract its orders were written for
    out.card = { name: out.name, does: String(info.what ?? '').trim().slice(0, 200), reads: String(info.reads ?? '').trim().slice(0, 300) }; out.slots = plain(info.slots) ? Object.fromEntries(Object.entries(info.slots).filter(([, n]) => Number.isInteger(n))) as Record<string, number> : {};
    if (!String(info.name ?? '').trim()) wrong.push('ไม่ได้บอกชื่อ (ช่อง name)'); if (!out.card.does) wrong.push('ไม่ได้บอกว่าทำอะไร (ช่อง what)');
    const fits = Object.entries(out.slots).map(([slot, n]) => { const s = slotOf(slot); return !s ? `แอปนี้ไม่มีช่อง "${slot.slice(0, 30)}"` : s.closed ? `ช่อง "${s.name}" ยังใส่ไม่ได้ ${s.closed}` : s.contract !== n ? `ทำมาสำหรับข้อตกลงรุ่น ${n} ของช่อง "${s.name}" แต่แอปนี้ใช้รุ่น ${s.contract}` : null; });
    if (!fits.length) wrong.push('ไม่ได้บอกว่าทำช่องไหนได้ (ช่อง slots)'); wrong.push(...fits.filter((w) => w !== null));
    if (!out.card.reads) out.card.reads = `อ่าน${Object.keys(out.slots).map((x) => slotOf(x)?.given ?? '').filter(Boolean).join(' ')}`;
  } else out.warn.push(...baseWords(context, about.id, info.base));
  if (!helper && info.contract !== about.contract && (about as About).older?.includes(info.contract)) out.warn.push(`ทำมาสำหรับข้อตกลงรุ่น ${info.contract} โค้ดยังอ่านคำตอบแบบนั้นได้ แต่คำสั่งนี้ไม่รู้จักสิ่งที่ข้อตกลงรุ่น ${about.contract} เพิ่มเข้ามา จึงร่างได้แคบกว่ารุ่นที่มากับแอป`);
  else if (!helper && info.contract !== about.contract) wrong.push(`ทำมาสำหรับข้อตกลงรุ่น ${count(info.contract) ?? 'ที่ไม่ได้บอก'} แต่แอปนี้ใช้รุ่น ${about.contract} คำตอบจะไม่ตรงกับที่โค้ดรออ่าน รูปคำตอบใหม่ต้องมากับแอปรุ่นใหม่ ไม่ใช่ทางนี้`);
  if (!number || (!helper && !other && number < 2)) wrong.push(helper || other ? 'เลขรุ่นต้องเป็น 1 ขึ้นไป' : 'เลขรุ่นต้องเป็น 2 ขึ้นไป รุ่น 1 มากับแอป');
  if (!out.changed) wrong.push('ไม่ได้บอกว่าเปลี่ยนอะไร (ช่อง changed)');
  const seconds = info.limits === undefined ? null : plain(info.limits) ? info.limits.seconds ?? null : NaN;
  wrong.push(...wrongSettings(about as { kind: About['kind'] | 'sub' }, info.model === null ? null : out.model ?? '', out.effort, seconds as number | null));
  if (Number.isInteger(seconds)) out.limits = { seconds: seconds as number };
  // a limit nobody holds is not shown as one
  const idle = plain(info.limits) ? Object.keys(info.limits).filter((k) => k !== 'seconds').map((k) => k.slice(0, 40)) : [];
  if (idle.length) out.warn.push(`แอปไม่มีเพดาน ${idle.join(', ')} จึงไม่ใช้และไม่เก็บไว้ มีแค่เวลาต่อครั้ง`);
  // the files: every one that is listed, with the bytes the list says, and nothing beside them
  const files = (Array.isArray(info.files) ? info.files : []).filter(plain);
  for (const f of files) if (f.path !== ORDERS) wrong.push(`"${String(f.path).slice(0, 60)}" ไม่ใช่ไฟล์ที่แอปรับ agent ของแอปมีแค่ ${ORDERS}`);
  const orders = read(ORDERS), listed = files.find((f) => f.path === ORDERS);
  if (!orders) { if (!wrong.some((w) => w.startsWith(ORDERS))) wrong.push(`ขาดไฟล์ ${ORDERS}`); } else if (!listed) wrong.push(`package.json ไม่ได้บอกว่ามี ${ORDERS} (ช่อง files)`); else if (sha(orders) !== String(listed.sha256).toLowerCase()) wrong.push(`${ORDERS} ไม่ตรงกับที่ไฟล์บอกไว้ อาจถูกแก้หรือคัดลอกไม่ครบ`);
  for (const extra of fs.readdirSync(dir).filter((f) => !f.startsWith('.') && f !== 'package.json' && !files.some((x) => x.path === f))) wrong.push(`มี ${extra} ที่ไฟล์ไม่ได้บอกไว้`);
  // a test approval may come in, and is said; it is put in use only where the app was started as a test (manage.ts)
  if (out.link?.approval?.scope === 'test') out.warn.push(`ได้รับอนุมัติเพื่อทดสอบเท่านั้น (${String(out.link.approval.by).slice(0, 80)}) ใช้ทั้งแอปได้เฉพาะแอปที่เปิดเป็นแอปทดสอบ`);
  if (orders) {
    out.orders = orders.toString('utf8');
    wrong.push(...wrongOrders(about, partsOf(out.orders)));
  }
  out.print = sha(Buffer.concat([bytes, orders ?? Buffer.alloc(0)])).slice(0, 16);
  const stored = other ? id : about.id, same = number ? (other ? versionsOf(context.db, id) : anyVersions(context.db, about.id)).find((a) => a.version === number) : undefined;
  if (same) { const had = context.db.prepare(`SELECT source, package_sha256 FROM ${helper ? 'app_subagents' : 'app_agent_versions'} WHERE agent = ? AND version = ?`).get(stored, number!) as { source: string; package_sha256: string | null } | undefined; out.taken = had?.source === `${folder} ${out.print}` || Boolean(out.packageSha && had?.package_sha256 === out.packageSha); if (!out.taken) wrong.push(`มี "${out.name}" รุ่น ${number} อยู่แล้ว แต่เนื้อไม่ตรงกัน รุ่นที่มีแล้วแก้ทับไม่ได้ ใช้เลขถัดไป`); }
  out.whole = !wrong.length;
  return out;
}
const foldersOf = (context: Pick<AppContext, 'config'>): string[] => { const at = inboxDir(context); return fs.existsSync(at) && !isLink(at) && fs.statSync(at).isDirectory() ? fs.readdirSync(at, { withFileTypes: true }).filter((e) => e.isDirectory() && FOLDER.test(e.name)).map((e) => e.name).sort().slice(0, 40) : []; };
export const packs = (context: Pick<AppContext, 'config' | 'db'>): Pack[] => foldersOf(context).map((f) => readPack(context, f));

/** what lies there, each beside the version that the app has now, so that whoever takes it reads what changes */
export function inboxPage(context: AppContext) {
  const holders = holdersOf(context), all = foldersOf(context).map((f) => readPack(context, f, holders)), view = ({ raw: _, orders, ...p }: Pack) => { const used = p.agent && p.kind === 'subagent' ? Object.entries(setInUse(context.db).set.slots ?? {}).find(([, x]) => x.agent === p.agent)?.[1].version ?? null : p.agent ? versionFor(context.db, p.agent) : null, now = p.agent ? anyVersions(context.db, p.agent).find((a) => a.version === used) ?? null : null; return { ...p, slotNames: Object.keys(p.slots).map((x) => ({ id: x, name: slotOf(x)?.name ?? x })), parts: orders ? partsOf(orders) : {}, against: now && { version: now.version, model: now.model, effort: now.effort, limits: now.limits, parts: now.parts } }; };
  return { place: 'agents-inbox', example: aboutOf(EXAMPLE) ? aboutOf(EXAMPLE)!.name : null, packs: all.map(view), agents: agentsHere().map((a) => ({ id: a.id, name: a.name })) };
}
const EXAMPLE = 'architect', EXAMPLE_FROM = path.resolve(import.meta.dirname, '..', '..', 'docs', 'agent-package', 'architect-2');
/** a made-up package in the inbox, so that the whole way can be walked before the first real one comes: the next free number, made from the version in use. It is taken away again with dropExample */
export function layExample(context: AppContext) {
  const { db } = context, at = inboxDir(context), there = foldersOf(context).find(isExample), version = versionsOf(db, EXAMPLE).at(-1)!.version + 1, now = versionsOf(db, EXAMPLE).find((a) => a.version === versionFor(db, EXAMPLE))!, folder = `example-${EXAMPLE}-${version}`;
  if (there) throw new Refusal('มีตัวอย่างอยู่แล้ว', 409);
  if (isLink(at)) throw new Refusal('ที่เก็บไฟล์ของแอปเป็นลิงก์ แอปไม่เขียนผ่านลิงก์', 409);
  const info = JSON.parse(fs.readFileSync(path.join(EXAMPLE_FROM, 'package.json'), 'utf8')) as Record<string, any>;
  fs.mkdirSync(path.join(at, folder), { recursive: true });
  fs.copyFileSync(path.join(EXAMPLE_FROM, ORDERS), path.join(at, folder, ORDERS));
  fs.writeFileSync(path.join(at, folder, 'package.json'), `${JSON.stringify({ ...info, version, base: { version: now.version, print: printOf(now) }, changed: `(ตัวอย่าง) ${info.changed}`, evidence: { ...info.evidence, against: { ...info.evidence.against, version: now.version } } }, null, 2)}\n`);
  return { folder };
}
/** the example goes: its folder, and the version when it was taken in, with the earlier sets that had it. Not while the app uses it. Nothing real is ever taken off this way */
export function dropExample(context: AppContext) {
  const { db } = context, mine = agentsHere().flatMap((a) => versionsOf(db, a.id).filter((v) => v.example)), has = (set: AgentSet) => mine.some((v) => seatOf(set, v.id).version === v.version);
  if (has(setInUse(db).set)) throw new Refusal('แอปใช้ตัวอย่างอยู่ เลือกรุ่นอื่นก่อน', 409);
  // the number is free again for a real version, so nothing that was measured or tried of the example may stand under it. Its calls stay counted for the agent, under no version (0)
  inTransaction(db, () => {
    for (const v of mine) {
      for (const m of (db.prepare('SELECT id, setup FROM app_agent_measures WHERE agent = ?').all(v.id) as { id: string; setup: string }[]).filter((x) => (JSON.parse(x.setup) as { versions: number[] }).versions.includes(v.version))) { db.prepare('DELETE FROM app_agent_measure_cells WHERE measure_id = ?').run(m.id); db.prepare('DELETE FROM app_agent_measures WHERE id = ?').run(m.id); }
      for (const t of (db.prepare('SELECT id, versions FROM app_agent_tries WHERE agent = ?').all(v.id) as { id: string; versions: string }[]).filter((x) => (JSON.parse(x.versions) as number[]).includes(v.version))) db.prepare('DELETE FROM app_agent_tries WHERE id = ?').run(t.id);
      db.prepare('UPDATE app_agent_calls SET version = 0 WHERE agent = ? AND version = ?').run(v.id, v.version);
      db.prepare('DELETE FROM app_agent_stops WHERE agent = ? AND version = ?').run(v.id, v.version);
      db.prepare('DELETE FROM app_agent_versions WHERE agent = ? AND version = ?').run(v.id, v.version);
    }
    if (has(draftOf(db)?.set ?? FIRST)) db.prepare('DELETE FROM app_agent_set_draft').run();
    for (const x of (db.prepare('SELECT version, what FROM app_agent_sets').all() as { version: number; what: string }[]).filter((y) => has(JSON.parse(y.what) as AgentSet))) { db.prepare('DELETE FROM app_agent_set_uses WHERE version = ?').run(x.version); db.prepare('DELETE FROM app_agent_sets WHERE version = ?').run(x.version); }
  });
  for (const f of foldersOf(context).filter(isExample)) fs.rmSync(path.join(inboxDir(context), f), { recursive: true });
  return { gone: mine.length };
}
/** seen: the print of the package on the page; another one by now was not read by whoever presses */
export function takePack(context: AppContext, user: User, folder: unknown, body: { seen?: unknown }) {
  const name = String(folder ?? '');
  if (!FOLDER.test(name) || !foldersOf(context).includes(name)) throw new Refusal('ไม่พบไฟล์นี้', 404);
  const p = readPack(context, name);
  if (p.taken) throw new Refusal('import ตัวนี้แล้ว', 409);
  if (!p.whole) throw new Refusal(`import ไม่ได้: ${p.wrong.join(' · ')}`, 409);
  if (p.print !== body.seen) throw new Refusal('ไฟล์เปลี่ยนไปหลังจากที่เปิดหน้านี้ อ่านใหม่ก่อน import', 409);
  if (p.kind === 'subagent') {
    context.db.prepare("INSERT INTO app_subagents (agent, version, card, slots, model, effort, limits, orders, changed, evidence, made, source, taken_by, taken_at, package_sha256, link) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'lab', ?, ?, ?, ?, ?)").run(p.agent, p.version, JSON.stringify(p.card), JSON.stringify(p.slots), p.model, p.effort, JSON.stringify(p.limits), p.orders, p.changed, JSON.stringify(p.raw), `${name} ${p.print}`, user.id, nowIso(), p.packageSha, p.link ? JSON.stringify(p.link) : null);
    subVersions(context.db, p.agent!); return { agent: p.agent, version: p.version };
  }
  const role = p.role && p.role !== p.agent ? p.role : null;
  context.db.prepare("INSERT INTO app_agent_versions (agent, version, contract, model, effort, limits, orders, changed, evidence, made, source, taken_by, taken_at, role, package_sha256, link) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'lab', ?, ?, ?, ?, ?, ?)")
    .run(p.agent, p.version, p.contract ?? aboutOf(role ?? p.agent!)!.contract, p.model, p.effort, JSON.stringify(p.limits), p.orders, p.changed, JSON.stringify(p.raw), `${name} ${p.print}`, user.id, nowIso(), role, p.packageSha, p.link ? JSON.stringify(p.link) : null);
  versionsOf(context.db, p.agent!); // from now on its words are known, and no page of a company quotes them (shelf.ts hideOrders)
  return { agent: p.agent, version: p.version };
}

/** one file from the lab, <id>-v<n>.agent.json: the package as it is, with the text of each file in it. It is laid out as the folder that readPack reads, so there is one reader and one set of checks. A path is
 *  never taken from it: only the plain names the app knows are written, and nothing in it is run */
export function receiveFile(context: Pick<AppContext, 'config'>, body: { text?: unknown }, link: LinkFrom | null = null) {
  const raw = typeof body.text === 'string' ? body.text.replace(/^\uFEFF/, '') : '';
  let info: Record<string, any>;
  try { info = JSON.parse(raw); if (!plain(info)) throw new Error('no object'); } catch { throw new Refusal('อ่านไฟล์นี้ไม่ออก เลือกไฟล์ .agent.json ที่ได้จาก Agent Lab'); }
  if (info.format !== FORM) throw new Refusal(`ไฟล์นี้ไม่ใช่ agent จาก Agent Lab ที่แอปนี้อ่านได้${typeof info.format === 'string' ? ` (รูปแบบ ${info.format.slice(0, 40)})` : ''}`);
  if (info.kind === 'step') throw new Refusal('ตัวนี้ทำงานในขั้นของ workflow ยัง import ไม่ได้ในรุ่นนี้');
  const files = (Array.isArray(info.files) ? info.files : []).filter(plain), other = files.find((f) => f.path !== ORDERS), orders = files.find((f) => f.path === ORDERS), id = String(info.agent ?? ''), version = count(info.version);
  if (other) throw new Refusal(`ในไฟล์มี "${String(other.path).slice(0, 60)}" agent ของแอปมีแค่ ${ORDERS}`);
  if (!orders || typeof orders.text !== 'string') throw new Refusal(`ในไฟล์ไม่มีเนื้อของ ${ORDERS}`);
  if (sha(Buffer.from(orders.text, 'utf8')) !== String(orders.sha256).toLowerCase()) throw new Refusal('เนื้อในไฟล์ไม่ตรงกับที่ Agent Lab บอกไว้ อาจถูกแก้หรือมาไม่ครบ ขอไฟล์ใหม่');
  if (!SUB_ID.test(id) || !version) throw new Refusal('ไฟล์ไม่ได้บอกรหัสหรือเลขรุ่นของ agent');
  const at = inboxDir(context), pack = `${JSON.stringify({ ...info, files: [{ path: ORDERS, sha256: orders.sha256 }] }, null, 2)}\n`, same = (f: string) => [['package.json', pack], [ORDERS, orders.text as string]].every(([name, text]) => { const full = path.join(at, f, name); return fs.lstatSync(full, { throwIfNoEntry: false })?.isFile() === true && fs.readFileSync(full, 'utf8') === text; });
  if (isLink(at)) throw new Refusal('ที่เก็บไฟล์ของแอปเป็นลิงก์ แอปไม่เขียนผ่านลิงก์', 409);
  if (Buffer.byteLength(pack) > MOST || Buffer.byteLength(orders.text) > MOST) throw new Refusal(`คำสั่งหรือรายละเอียดยาวเกิน ${MOST / 1024} KB`, 413);
  const base = `${id}-v${version}`.slice(0, 50); let folder = base;
  for (let n = 2; fs.existsSync(path.join(at, folder)); n++) { if (same(folder)) { if (link) fs.writeFileSync(path.join(at, folder, CAME), `${JSON.stringify({ package_sha256: sha(Buffer.from(raw, 'utf8')), link })}\n`); return { folder }; } folder = `${base}-${n}`; } // the same file again is the same package
  fs.mkdirSync(path.join(at, folder), { recursive: true }); fs.writeFileSync(path.join(at, folder, ORDERS), orders.text); fs.writeFileSync(path.join(at, folder, 'package.json'), pack);
  fs.writeFileSync(path.join(at, folder, CAME), `${JSON.stringify({ package_sha256: sha(Buffer.from(raw, 'utf8')), link })}\n`);
  return { folder };
}
