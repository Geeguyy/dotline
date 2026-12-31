// Import from an Agent Lab (docs/lab-link/CONTRACT.md 4, 5, 8): download, hash, the checks of the one reader (inbox.ts), the shelf. Nothing comes into use here: a team is laid into the draft of the set as one,
// and the owner's press "ใช้ทั้งแอป" (manage.ts) is what puts it to work. What is kept of each: the hash of the bytes, the Lab and version it came from, when, and who took it.
import fs from 'node:fs';
import path from 'node:path';
import { shareOf } from '../../ai/realCalls.ts';
import type { User } from '../../auth.ts';
import type { AppContext } from '../../context.ts';
import { inTransaction, type Db } from '../../db.ts';
import { nowIso, Refusal } from '../../util.ts';
import { holderOf, identityOf, isRole } from '../door.ts';
import { inboxDir, packs, receiveFile, takePack } from '../inbox.ts';
import { mapPage, putDraft } from '../manage.ts';
import { draftOf, setSeen, type AgentSet } from '../sets.ts';
import { aboutOf, agentsHere, MAP, printOf, roleVersions, versionsOf, withCode, type LinkFrom } from '../shelf.ts';
import { SLOTS } from '../slots.ts';
import { subVersions, whyNotSlot } from '../subs.ts';
import { event } from './events.ts';
import { harnessHere } from './harness.ts';
import { isTestApp, withdrawnInLab } from './marks.ts';
import { artifactOf, atNow, linkView, MOVED, notThatLab, otherPackage, stillAt, type At } from './sync.ts';
import { jsonOf, type Limits } from './client.ts';

const HEX = /^[0-9a-f]{64}$/;
type Listed = { kind: 'agent' | 'team'; id: string; version: number; role: string | null; status: string; package_sha256: string | null };
const listedOf = (db: Db, kind: string, id: string, version: number): Listed | null => (db.prepare('SELECT * FROM lab_link_versions WHERE kind = ? AND id = ? AND version = ?').get(kind, id, version) as Listed | undefined) ?? null;
/** a refusal that names the bytes it is about, for the one place that writes it down (importFromLab) */
type About = { kind: 'agent' | 'team'; id: string; version: number; sha?: string | null };
class Refused extends Refusal { of: About; kept: boolean; constructor(why: string, of: About, status = 409, kept = false) { super(why, status); this.of = of; this.kept = kept; } }
const refused = (why: string, of: About): never => { throw new Refused(why, of); };
type Came = { bytes: Buffer; sha256: string; link: LinkFrom };
/** one version may come only while Lab lists it as approved at the last sync, and never bytes that a Lab took back */
function mayCome(db: Db, kind: 'agent' | 'team', id: string, version: number): Listed {
  const listed = listedOf(db, kind, id, version), of = { kind, id, version, sha: listed?.package_sha256 };
  if (!listed) throw new Refused(`Lab ไม่ได้บอกว่ามี ${id} รุ่น ${version} ซิงก์ใหม่ก่อน`, of, 404);
  if (listed.status === 'withdrawn' || withdrawnInLab(db, listed.package_sha256)) throw new Refused(`Lab ถอน ${id} รุ่น ${version} แล้ว`, of, 410);
  if (listed.status !== 'approved') throw new Refused(`${id} รุ่น ${version} ยังไม่ได้รับอนุมัติใน Lab`, of);
  return listed;
}
/** the bytes of one version with where they came from, as the connection stood when the import began */
async function fetched(context: AppContext, at: At, kind: 'agent' | 'team', id: string, version: number, limits: Limits, team?: { id: string; version: number; sha: string | null }): Promise<Came> {
  const got = await artifactOf(context, kind, id, version, limits, at), of = { kind, id, version };
  if ('refused' in got) throw new Refused(got.refused, { ...of, sha: got.sha }, 409, Boolean(got.sha));
  if (team?.sha && got.sha256 !== team.sha) refused(`${id} รุ่น ${version} ที่ได้มาไม่ตรงกับที่ทีม ${team.id} รุ่น ${team.version} บอกไว้ จึงไม่รับ`, { ...of, sha: got.sha256 });
  if (withdrawnInLab(context.db, got.sha256)) refused(`Lab ถอน ${id} รุ่น ${version} แล้ว`, { ...of, sha: got.sha256 });
  const h = jsonOf(got.bytes)?.harness, harness = h && typeof h === 'object' ? { commit: String(h.commit ?? '').slice(0, 40), digest: String(h.digest ?? '').slice(0, 64) } : null;
  return { bytes: got.bytes, sha256: got.sha256, link: { base: at.base, lab: at.lab ? { name: at.lab.name, instance: at.lab.instance } : null, kind, id, version, approval: got.approval, harness, ...(team ? { team: { id: team.id, version: team.version } } : {}) } };
}
type Laid = { agent: string; version: number; role: string | null; folder: string; already: boolean; print: string; sha: string };
/** one agent package through the one reader, laid beside the shelf and checked, not yet on it */
function laidOut(context: AppContext, came: Came): Laid {
  const { id, version } = came.link, of: About = { kind: 'agent', id, version, sha: came.sha256 }; let folder: string;
  try { folder = receiveFile(context, { text: came.bytes.toString('utf8') }, came.link).folder; } catch (e) { return refused(`import ${id} รุ่น ${version} ไม่ได้: ${(e as Error).message}`, of); }
  const p = packs(context).find((x) => x.folder === folder);
  if (!p) return refused(`import ${id} รุ่น ${version} ไม่ได้: ที่พักไฟล์ของแอปเต็ม`, of);
  if (!p.taken && !p.whole) refused(`import ${id} รุ่น ${version} ไม่ได้: ${p.wrong.join(' · ')}`, of);
  return { agent: p.agent!, version: p.version!, role: p.role, folder, already: p.taken, print: p.print, sha: came.sha256 };
}

/** import from Lab: an agent onto the shelf; a team onto the shelf and, as one change, into the draft of the set. All of it is fetched and checked before any of it is kept: a refusal leaves nothing but its own line */
export async function importFromLab(context: AppContext, user: User, body: { kind?: unknown; id?: unknown; version?: unknown; package_sha256?: unknown }, limits: Limits = {}) {
  const kind = body.kind === 'team' ? 'team' : 'agent', id = String(body.id ?? ''), version = Number(body.version), { db } = context, what = kind === 'team' ? 'team' as const : 'import' as const, lab: { base?: string; lab?: string | null } = {};
  if (!/^[a-z0-9][a-z0-9.-]{0,60}$/.test(id) || !Number.isInteger(version) || version < 1) throw new Refusal('บอกรหัสและรุ่นจาก Lab ให้ครบ');
  const folders = (): string[] => { const at = inboxDir(context); return fs.existsSync(at) ? fs.readdirSync(at) : []; }; let had: Set<string> | null = null;
  try {
    const at = atNow(context); if (!at) throw new Refused('ยังไม่ได้เชื่อมต่อกับ Lab', { kind, id, version });
    lab.base = at.base; lab.lab = at.lab?.name ?? null;
    const told = mayCome(db, kind, id, version); if (body.package_sha256 && told.package_sha256 !== body.package_sha256) refused(otherPackage(id, version), { kind, id, version, sha: told.package_sha256 });
    if (kind === 'agent' && told.role && !isRole(told.role)) refused(`แอปนี้ไม่มีบทบาท "${told.role.slice(0, 40)}" จึงไม่รับ ${id} รุ่น ${version}`, { kind, id, version, sha: told.package_sha256 });
    const other = await notThatLab(context, at, limits); if (other) throw new Refused(other, { kind, id, version });
    const first = await fetched(context, at, kind, id, version, limits), of: About = { kind, id, version, sha: first.sha256 };
    const t = kind === 'team' ? teamOf(db, first, of) : null, came = t ? [] as Came[] : [first];
    for (const s of t?.lab ?? []) came.push(await fetched(context, at, 'agent', String(s.agent), Number(s.version), limits, { id, version, sha: s.package_sha256 }));
    // nothing waits from here on: the connection and the approval are asked once more, and then all of it is kept or none
    if (!stillAt(db, at)) refused(MOVED, of);
    mayCome(db, kind, id, version); had = new Set(folders());
    const laid = came.map((c) => laidOut(context, c)); if (!t && told.role && laid[0].role !== told.role) refused(`ไฟล์ของ ${id} รุ่น ${version} ทำบทบาท "${laid[0].role}" แต่ Lab บอกว่าเป็น "${told.role.slice(0, 40)}" จึงไม่รับ`, of);
    const fresh = laid.filter((l) => !l.already);
    inTransaction(db, () => {
      for (const l of fresh) takePack(context, user, l.folder, { seen: l.print });
      if (t) {
        const next = seated(db, t.seats, of);
        if (!t.had) db.prepare('INSERT INTO app_agent_teams (team, version, name, changed, seats, harness, evidence, package_sha256, link, taken_by, taken_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)').run(id, version, String(t.file.name ?? '').slice(0, 120), String(t.file.changed ?? '').slice(0, 600), JSON.stringify(t.seats), JSON.stringify(t.file.harness ?? null), JSON.stringify(t.file.evidence ?? null), first.sha256, JSON.stringify(first.link), user.id, nowIso());
        putDraft(db, user, next); event(db, user, 'team', true, { ...of, ...lab });
      }
      for (const l of fresh) event(db, user, 'import', true, { ...lab, kind: 'agent', id: l.agent, version: l.version, sha: l.sha, why: t ? `มากับทีม ${id} รุ่น ${version}` : '' });
    });
    if (!t) { const { print: _p, sha: _s, ...one } = laid[0]; return { kind, ...one, words: one.already ? `${id} รุ่น ${version} อยู่บนชั้นแล้ว` : `import ${id} รุ่น ${version} แล้ว ยังไม่มีใครใช้` }; }
    return { kind, team: id, version, seats: laid.map((l, n) => ({ role: t.lab[n].role as string, agent: l.agent, version: l.version, already: l.already })), warn: t.warn, words: draftOf(db) ? `ใส่ทีม ${id} รุ่น ${version} ในร่างแล้ว ยังไม่มีใครใช้จนกว่าจะกดใช้ทั้งแอป` : `ทีม ${id} รุ่น ${version} เหมือนชุดที่ใช้อยู่ทุกตำแหน่ง ไม่มีอะไรต้องเปลี่ยน`, map: mapPage(context) };
  } catch (e) {
    if (had) for (const f of folders()) if (!had.has(f)) fs.rmSync(path.join(inboxDir(context), f), { recursive: true, force: true }); // only what this very import laid down
    if (e instanceof Refusal) {
      const of = e instanceof Refused ? e.of : { kind, id, version };
      if (!(e instanceof Refused && e.kept)) db.prepare('INSERT INTO lab_link_refusals (at, kind, agent, version, why, sha256) VALUES (?, ?, ?, ?, ?, ?)').run(nowIso(), of.kind, of.id, of.version, e.message, of.sha ?? null);
      event(db, user, what, false, { ...lab, ...of, why: e.message });
    }
    throw e;
  }
}
/** a team's own bytes: the seats it names, each of a role this app has, with what is said of them and not refused */
function teamOf(db: Db, first: Came, of: About): { file: any; seats: any[]; lab: any[]; warn: string[]; had: boolean } {
  const { id, version } = of, t = jsonOf(first.bytes);
  if (t?.format !== 'touchstone.team/1') return refused(`${id} รุ่น ${version} ไม่ใช่ทีมที่แอปนี้อ่านได้`, of);
  if (t.team !== id || t.version !== version) return refused(`ไฟล์บอกว่าเป็น ${String(t.team).slice(0, 40)} รุ่น ${t.version} ไม่ใช่ ${id} รุ่น ${version}`, of);
  const had = db.prepare('SELECT package_sha256 FROM app_agent_teams WHERE team = ? AND version = ?').get(id, version) as { package_sha256: string } | undefined;
  if (had && had.package_sha256 !== first.sha256) return refused(`มีทีม ${id} รุ่น ${version} อยู่แล้ว แต่เนื้อไม่ตรงกัน รุ่นที่มีแล้วแก้ทับไม่ได้`, of);
  const seats: any[] = Array.isArray(t.seats) ? t.seats : [], warn: string[] = [];
  if (!seats.length || new Set(seats.map((s) => s.role)).size !== seats.length) return refused('ทีมต้องบอกที่นั่ง และแต่ละบทบาทได้ที่เดียว', of);
  for (const s of seats) {
    if (typeof s.role !== 'string' || !isRole(s.role)) return refused(`ทีมมีบทบาท "${String(s.role).slice(0, 40)}" ที่แอปนี้ไม่มี`, of);
    if (s.empty !== true && s.source !== 'lab' && s.source !== 'code') return refused(`ที่นั่ง ${s.role} ไม่บอกว่ามาจากไหน`, of);
    if (s.source === 'lab' && !HEX.test(String(s.package_sha256 ?? ''))) return refused(`ที่นั่ง ${s.role} ไม่บอกลายนิ้วมือของไฟล์`, of);
    if (s.source === 'code') { if (s.version !== 1 || s.role.startsWith('slot:')) return refused(`ที่นั่ง ${s.role} บอกว่ามากับแอป แต่ไม่ใช่รุ่น 1 ของบทบาทนี้`, of); const here = printOf(withCode(s.role)); if (s.print !== here) warn.push(`ทีมวัดกับ ${aboutOf(s.role)?.name ?? s.role} รุ่น 1 ลายนิ้วมือ ${String(s.print).slice(0, 6)} แต่แอปนี้มี ${here}`); }
  }
  if (t.harness?.digest !== harnessHere()) warn.push('ทีมนี้วัดกับโค้ดของ dotline อีกชุด ผลจริงที่นี่อาจต่างจากที่วัด');
  return { file: t, seats, lab: seats.filter((x) => x.source === 'lab'), warn, had: Boolean(had) };
}
/** the draft with every seat of the team in it, as one change; a slot's seat must fit its slot as any other */
function seated(db: Db, seats: any[], of: About): AgentSet {
  const base = setSeen(db), next: AgentSet = { ...base, agents: { ...base.agents }, slots: { ...(base.slots ?? {}) } };
  for (const s of seats) {
    if (s.role.startsWith('slot:')) {
      const slot = s.role.slice(5); if (s.empty === true) { delete next.slots![slot]; continue; }
      const sub = subVersions(db, String(s.agent)).find((x) => x.version === Number(s.version)), why = sub ? whyNotSlot(sub, slot) : `ไม่มี ${s.agent} รุ่น ${s.version}`;
      if (why) return refused(`ทีม ${of.id} รุ่น ${of.version}: ${why}`, of);
      next.slots![slot] = { agent: sub!.id, version: sub!.version };
    } else if (s.empty !== true) next.agents[s.role] = String(s.agent ?? s.role) === s.role ? { version: Number(s.version) } : { agent: String(s.agent), version: Number(s.version) };
  }
  return next;
}

/** which of the three groups a role belongs to, from the rows of the map (agents/map.json): the team that builds a workflow, the agents every feature shares, and the one that builds tools. Every slot is a position of
 *  the build team, wherever the map draws it */
export type Group = 'build' | 'shared' | 'beta';
const GROUP: Record<string, Group> = Object.fromEntries(MAP.flatMap((r) => r.spots.map((x): [string, Group] => [x.slot ? `slot:${x.slot}` : x.agent ?? '', x.slot || r.id === 'build' ? 'build' : r.id === 'tools' ? 'beta' : 'shared'])));
export const groupOf = (role: string): Group => (role.startsWith('slot:') ? 'build' : GROUP[role] ?? 'shared');

/** for each role: who works now, what is on the shelf for it, and what Lab has, each with its proof and whether it fits */
/** ai: who answers an engineer. The Architect asks the account whenever the app was started with a number of calls for it (ai/realCalls.ts); config.llmMode alone always says "recorded" here (loadLatestConfig) */
export function rolesPage(context: AppContext) {
  const { db } = context, link = linkView(context), test = isTestApp();
  const labOf = (role: string) => link.catalog.versions.filter((v) => v.role === role && v.kind === 'agent').map((v) => ({ ...v, here: shelfHas(db, v.id, v.version, v.package_sha256) }));
  // Lab's summary says passed and of; a package says them per held-apart and training cases (docs/AGENT-PACKAGE.md): held apart first, as everywhere
  const proofOf = (e: any) => (e ? { real: e.real === true, passed: e.passed ?? e.held?.passed ?? e.dev?.passed ?? null, of: e.of ?? e.held?.done ?? e.dev?.of ?? null, model: e.model ?? null } : null);
  const row = (role: string, name: string, installed: { agent: string; version: number; from: string; packageSha: string | null; link: LinkFrom | null; evidence: any }[]) => {
    const now = identityOf(db, role), held = holderOf(db, role);
    return { role, name, group: groupOf(role), now: now ? { agent: now.agent, version: now.version, print: now.print, contract: now.contract, harness: now.harness_digest, packageSha: now.package_sha256, model: now.model } : null, empty: !held,
      installed: installed.map((v) => ({ ...v, withdrawn: withdrawnInLab(db, v.packageSha), testOnly: v.link?.approval?.scope === 'test', sameHarness: v.link?.harness?.digest ? v.link.harness.digest === harnessHere() : null, proof: proofOf(v.evidence), inUse: held?.agent === v.agent && held.version === v.version })),
      lab: labOf(role).map((v) => ({ id: v.id, version: v.version, status: v.status, here: v.here, proof: proofOf(v.evidence), approval: v.approval, packageSha: v.package_sha256 })) };
  };
  const agents = agentsHere().map((a) => row(a.id, a.name, roleVersions(db, a.id).map((v) => ({ agent: v.id, version: v.version, from: v.from, packageSha: v.packageSha ?? null, link: v.link ?? null, evidence: v.evidence }))));
  const slots = SLOTS.filter((s) => !s.closed).map((s) => row(`slot:${s.id}`, s.name, (db.prepare('SELECT agent, version, made, package_sha256, link, evidence, slots FROM app_subagents ORDER BY taken_at').all() as { agent: string; version: number; made: string; package_sha256: string | null; link: string | null; evidence: string; slots: string }[]).filter((r) => s.id in JSON.parse(r.slots)).map((r) => ({ agent: r.agent, version: r.version, from: r.made, packageSha: r.package_sha256, link: r.link ? JSON.parse(r.link) : null, evidence: JSON.parse(r.evidence) }))));
  const teams = link.catalog.versions.filter((v) => v.kind === 'team').map((v) => ({ id: v.id, name: v.name, version: v.version, status: v.status, proof: proofOf(v.evidence), approval: v.approval, here: Boolean(db.prepare('SELECT 1 FROM app_agent_teams WHERE team = ? AND version = ?').get(v.id, v.version)) }));
  const unknown = link.catalog.versions.filter((v) => v.kind === 'agent' && !v.roleHere).map((v) => ({ id: v.id, version: v.version, role: v.role }));
  return { link, test, pretend: context.config.pretendAi, ai: shareOf(context.config, 'claude') !== null && context.config.claudeTokenFile ? 'claude-local' : context.config.llmMode, harness: harnessHere(), roles: [...agents, ...slots], teams, unknown };
}
/** same: these very bytes. other: this number is taken by other bytes, or the Lab does not say which bytes it means. app: it is taken by the version that came with the app, which has no package to compare. In neither case may it come in */
const shelfHas = (db: Db, agent: string, version: number, packageSha: string | null): 'same' | 'other' | 'app' | null => {
  const row = db.prepare('SELECT package_sha256 FROM app_agent_versions WHERE agent = ? AND version = ? UNION ALL SELECT package_sha256 FROM app_subagents WHERE agent = ? AND version = ?').get(agent, version, agent, version) as { package_sha256: string | null } | undefined;
  return !row ? (aboutOf(agent) && versionsOf(db, agent).some((v) => v.version === version) ? 'app' : null) : packageSha && row.package_sha256 === packageSha ? 'same' : 'other';
};
