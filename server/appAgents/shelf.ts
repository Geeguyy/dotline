// The app's own agents, those of Touchstone and not of a company: what each is, and every version of its orders. Version 1 comes with the code as a folder, agents/<id>/v1/ (agent.json, orders.md);
// later ones are taken in by the owner of the app and lie in the database (inbox.ts). No agent is named here: a ninth one is a folder, and whoever calls it.
// What an answer must look like, and what code does with it, stays in the code of the caller. contract, a number, ties the two: orders written for another contract are not taken.
import fs from 'node:fs';
import path from 'node:path';
import type { Db } from '../db.ts';
import { sha16 } from '../util.ts';

const DIR = path.resolve(import.meta.dirname, '..', '..', 'agents');
/** kind building: helps whoever builds, a new version works from the next press · job: works in jobs, a version of a workflow keeps the one it was approved with */
/** older: numbers of contracts before this one whose answers the code still reads, so that orders written for one are taken with a warning, not refused (docs/AGENT-PACKAGE.md) */
export type About = { id: string; name: string; kind: 'building' | 'job'; order: number; where: string; does: string; reads: string; contract: number; older?: number[]; parts: string[]; icon?: string;
  /** grants: the tools an agent in this role may call; none named, none given (a package that asks for more is refused, inbox.ts) */
  grants?: { tools: string[] } };
export type Marks = { dev?: { passed: number; of: number } | null; held?: { passed: number; done: number; of: number } | null };
/** what the makers of a version measured (docs/AGENT-PACKAGE.md). byModel: the same marks on other models · against: the version before on the same cases · cases: sha256 of those cases */
export type Evidence = Marks & { real?: boolean; by?: string; at?: string; model?: string; effort?: string; byModel?: Record<string, Marks>; against?: Marks & { version?: number }; cases?: string };
/** model null: the one the workflow, or the person, chose */
/** role: the role it was made for, when it is not the agent of the same id · packageSha: sha256 of the bytes it came in · link: how it came from a Lab (link/import.ts) */
export type Agent = { id: string; version: number; contract: number; model: string | null; effort: string; limits: { seconds?: number }; parts: Record<string, string>; changed: string; from: 'code' | 'lab' | 'hand'; example?: boolean; evidence: Evidence | null; takenAt: string | null; takenBy: string | null; role?: string; packageSha?: string | null; link?: LinkFrom | null };
/** what the app keeps of the way a version came from a Lab */
export type LinkFrom = { base: string; lab: { name?: string; instance?: string } | null; kind: 'agent' | 'team'; id: string; version: number; approval: { scope: 'test' | 'release'; by: string; at: string; why?: string } | null; harness: { commit?: string; digest?: string } | null; team?: { id: string; version: number } };

/** "## part: name" on a line of its own begins a part; the words of a part are what stands between, without the empty lines around them */
export function partsOf(orders: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const m of orders.replaceAll('\r\n', '\n').matchAll(/^## part: ([a-z][a-z-]*)\n([\s\S]*?)(?=^## part: |(?![\s\S]))/gm)) out[m[1]] = m[2].replace(/^\n+|\n+$/g, '');
  return out;
}
const json = (file: string): any => JSON.parse(fs.readFileSync(file, 'utf8'));

const ABOUT = new Map<string, About>(), WITH_CODE = new Map<string, Agent[]>();
for (const id of fs.readdirSync(DIR).filter((d) => /^[a-z][a-z-]*$/.test(d) && fs.existsSync(path.join(DIR, d, 'about.json')))) {
  ABOUT.set(id, { id, ...json(path.join(DIR, id, 'about.json')) });
  WITH_CODE.set(id, fs.readdirSync(path.join(DIR, id)).filter((v) => /^v[1-9]\d*$/.test(v)).map((v) => { const at = path.join(DIR, id, v), a = json(path.join(at, 'agent.json')); return { id, version: a.version, contract: a.contract, model: a.model, effort: a.effort, limits: a.limits ?? {}, parts: partsOf(fs.readFileSync(path.join(at, 'orders.md'), 'utf8')), changed: a.changed ?? '', from: 'code' as const, evidence: null, takenAt: null, takenBy: null }; }).sort((a, b) => a.version - b.version));
}
export const agentsHere = (): About[] => [...ABOUT.values()].sort((a, b) => a.order - b.order);
/** what the map of the owner shows, and where: rows from left to right (flow: one after the other, joined by a line; cols: how many of the six columns it takes, so that two short rows stand beside each other; from, to: what comes in and goes out; back: the way back from one column to another), each node an agent, a slot of the Architect, or the company's own AI between ours. A ninth agent that nobody put there stands at the end of its row (manage.ts) */
export type Spot = { agent?: string; slot?: string; company?: boolean; main?: boolean; name?: string; does: string };
export const MAP: { id: string; name: string; kind: 'building' | 'job'; flow: boolean; cols: number; from?: string; to?: string; back?: { from: number; to: number; words: string }; spots: Spot[] }[] = json(path.join(DIR, 'map.json'));
export const aboutOf = (id: string): About | null => ABOUT.get(id) ?? null;
/** a version that came with the code, for whoever has no company and no database in hand */
export const withCode = (id: string, version = 1): Agent => { const found = WITH_CODE.get(id)?.find((a) => a.version === version); if (!found) throw new Error(`no agent ${id} version ${version} in the code`); return found; };
/** which orders these are, in six letters: other words, other letters. How it is worked out stands in docs/AGENT-PACKAGE.md with an example, because whoever makes a package has to work it out too: change both or none */
export const printOf = (a: Agent): string => sha16(a.parts, a.model, a.effort, a.limits).slice(0, 6);

/** a made-up version the owner may walk the whole way with (inbox.ts): its folder says so */
export const isExample = (folder: string): boolean => folder.startsWith('example-');
type Row = { agent: string; version: number; contract: number; model: string | null; effort: string; limits: string; orders: string; changed: string; evidence: string; made: 'lab' | 'hand'; source: string; taken_at: string; taken_by: string; role: string | null; package_sha256: string | null; link: string | null };
const rowAgent = (r: Row): Agent => ({ id: r.agent, version: r.version, contract: r.contract, model: r.model, effort: r.effort, limits: JSON.parse(r.limits), parts: partsOf(r.orders), changed: r.changed, from: r.made, example: isExample(r.source), evidence: JSON.parse(r.evidence), takenAt: r.taken_at, takenBy: r.taken_by, ...(r.role ? { role: r.role } : {}), packageSha: r.package_sha256 ?? null, link: r.link ? JSON.parse(r.link) as LinkFrom : null });
/** every version on the shelf, oldest first. One that was taken in stays what it was, whatever comes with a later code: work was approved with it */
export function versionsOf(db: Db, id: string): Agent[] {
  const rows = (db.prepare('SELECT app_agent_versions.*, users.display_name AS taken_by FROM app_agent_versions JOIN users ON users.id = app_agent_versions.taken_by WHERE agent = ?').all(id) as Row[])
    .map(rowAgent);
  for (const r of rows) know(r);
  return [...(WITH_CODE.get(id) ?? []).filter((a) => !rows.some((r) => r.version === a.version)), ...rows].sort((a, b) => a.version - b.version);
}

/** every version that may fill a role: those of its own id, and those of other agents made for it (from a Lab under their own id), oldest first by when they came */
export function roleVersions(db: Db, role: string): Agent[] {
  const others = (db.prepare('SELECT app_agent_versions.*, users.display_name AS taken_by FROM app_agent_versions JOIN users ON users.id = app_agent_versions.taken_by WHERE app_agent_versions.role = ? AND agent <> app_agent_versions.role ORDER BY taken_at').all(role) as Row[]).map(rowAgent);
  for (const r of others) know(r, ABOUT.get(role)?.name ?? r.id);
  return [...versionsOf(db, role), ...others];
}

// ---------- the orders are the app's: no page and no address of a company shows them ----------

const KNOWN = new Map<string, string>(); // a piece of our orders → what stands in its place
/** the same for one that is not of the code (subs.ts) */
export const knowOrders = (name: string, a: Agent): void => know(a, name);
function know(a: Agent, name = ABOUT.get(a.id)?.name ?? a.id): void { for (const part of Object.values(a.parts)) for (const piece of part.split(/\{[a-z]+\}/)) if (piece.trim().length > 20) for (const form of [piece.trim(), JSON.stringify(piece.trim()).slice(1, -1)]) KNOWN.set(form, `[คำสั่งของ agent “${name}” รุ่น ${a.version} เป็นของแอป ไม่แสดง]`); } // as it is, and as it stands inside JSON
for (const all of WITH_CODE.values()) for (const a of all) know(a);
/** a text that is kept for people, or shown to them: our own orders in it are named, never quoted. What was kept before this is put right the same way when it is read */
export function hideOrders(text: string): string;
export function hideOrders(text: string | null): string | null;
export function hideOrders(text: string | null): string | null {
  if (!text) return text;
  let out = text;
  for (const [piece, said] of [...KNOWN].sort((a, b) => b[0].length - a[0].length)) if (out.includes(piece)) out = out.replaceAll(piece, said);
  return out;
}
