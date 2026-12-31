// The app's own agents as a company meets them. The admin: which serve the company, each on or off and for whom, what it reads, how much it was used and when it last changed. Whoever builds: which version
// works for them, and why a button is not there. Neither reads the orders, the model or another company.
import { record } from '../audit.ts';
import type { User } from '../auth.ts';
import { currentCompany } from '../companyScope.ts';
import type { AppContext, Context } from '../context.ts';
import { draftOf, pinsOf } from '../publish.ts';
import { readFile } from '../projectParts.ts';
import { saveFile } from '../projectStore.ts';
import { agentsAsked } from '../flowDiff.ts';
import { flowOf } from '../project.ts';
import { getLive, getVersion } from '../versions.ts';
import { nowIso, Refusal } from '../util.ts';
import { pinOf, stopOf, switchOf, versionFor, whyNot, whyNotPin } from './door.ts';
import { holdersOf, type Holder } from './holders.ts';
import { daysAgo, sumsOf, teamSums } from './manage.ts';
import { countHelpers, readsNotes, wantsNotes } from './subs.ts';
import { seatOf, setInUse, usesOf } from './sets.ts';
import { aboutOf, agentsHere, versionsOf } from './shelf.ts';

const DAY = 86_400_000;
type Changed = { at: string; version: number; was: number; back: boolean; words: string };
/** the last time another version began, in the words its maker gave */
function changedOf({ db }: Pick<AppContext, 'db'>, id: string): Changed | null {
  for (const u of usesOf(db)) { const m = u.moved.find((x) => x.agent === id && x.now.version !== x.was.version); if (m) return { at: u.at, version: m.now.version, was: m.was.version, back: u.back === 1, words: m.now.version === 1 || u.back ? '' : versionsOf(db, id).find((v) => v.version === m.now.version)?.changed ?? '' }; }
  return null;
}
const mine = (context: AppContext): Holder[] => { const company = currentCompany(); return holdersOf(context, context.projects().filter((p) => p.company === company)); };

export function adminAgents(context: AppContext) {
  const { db } = context, company = currentCompany(), held = mine(context), makers = db.prepare("SELECT id, display_name AS name FROM users WHERE company_id = ? AND role = 'builder' AND active = 1 ORDER BY display_name").all(company) as { id: number; name: string }[];
  return { days: 30, makers, agents: agentsHere().map((a) => {
    const version = versionFor(db, a.id), stop = stopOf(db, a.id, version), row = db.prepare('SELECT users.display_name AS by, changed_at AS at FROM company_agents JOIN users ON users.id = changed_by WHERE company_agents.company_id = ? AND agent = ?').get(company, a.id) as { by: string; at: string } | undefined;
    return { id: a.id, name: a.name, kind: a.kind, where: a.where, does: a.does, reads: a.reads, version, ...switchOf(db, a.id, company), stopped: stop?.why ?? null, closed: seatOf(setInUse(db).set, a.id).gone ? 'เจ้าของแอปเอาออกแล้ว' : seatOf(setInUse(db).set, a.id).off ? 'เจ้าของแอปปิดไว้ชั่วคราว' : null, set: row ? { ...row } : null, changed: changedOf(context, a.id), sums: a.id === 'architect' ? teamSums(db, a.id, daysAgo(30), company) : sumsOf(db, a.id, daysAgo(30), 'company_id = ?', company), ...(a.id === 'architect' ? { helpers: countHelpers(db), notes: wantsNotes(db) ? readsNotes(db, company) : null } : {}),
      usedBy: [...new Map(held.filter((h) => h.agent === a.id && h.live).map((h) => [h.project, { project: h.project, name: h.name, version: h.version }])).values()] };
  }) };
}
/** on: false also takes it from drafts; not while a workflow in use asks it in its steps. people: ids of builders of the company, null = everybody who builds */
export function setAgent(context: AppContext, admin: User, id: unknown, body: { on?: unknown; people?: unknown; notes?: unknown }) {
  const { db } = context, company = currentCompany(), about = aboutOf(String(id));
  if (!about) throw new Refusal('ไม่พบ agent นี้', 404);
  if (typeof body.notes === 'boolean' && about.id === 'architect') { if (body.notes) db.prepare('INSERT OR IGNORE INTO company_reads_notes (company_id, by_user, at) VALUES (?, ?, ?)').run(company, admin.id, nowIso()); else db.prepare('DELETE FROM company_reads_notes WHERE company_id = ?').run(company); record(db, admin, 'app-agent.notes', about.id, { name: about.name, on: body.notes }); return adminAgents(context); }
  const was = switchOf(db, about.id, company), on = typeof body.on === 'boolean' ? body.on : was.on;
  let people = was.people;
  if (body.people !== undefined) {
    if (about.kind === 'job') throw new Refusal('agent นี้ทำงานในขั้นของงาน จึงไม่ได้เลือกเป็นรายคน');
    const all = (db.prepare("SELECT id FROM users WHERE company_id = ? AND role = 'builder' AND active = 1").all(company) as { id: number }[]).map((u) => u.id), asked = Array.isArray(body.people) ? [...new Set(body.people.map(Number))] : null;
    if (asked && (!asked.length || asked.some((p) => !all.includes(p)))) throw new Refusal('เลือกผู้สร้างอย่างน้อยหนึ่งคน หรือให้ทุกคนใช้');
    people = asked;
  }
  const uses = on ? [] : [...new Set(mine(context).filter((h) => h.agent === about.id && h.live).map((h) => h.name))];
  if (uses.length) throw new Refusal(`ปิดไม่ได้ ${uses.map((n) => `"${n}"`).join(', ')} ใช้อยู่ในรุ่นที่เปิดใช้ ให้เจ้าของ workflow เอาขั้นนี้ออกก่อน`, 409);
  db.prepare('INSERT INTO company_agents (company_id, agent, is_on, people, changed_by, changed_at) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT (company_id, agent) DO UPDATE SET is_on = excluded.is_on, people = excluded.people, changed_by = excluded.changed_by, changed_at = excluded.changed_at')
    .run(company, about.id, on ? 1 : 0, people ? JSON.stringify(people) : null, admin.id, nowIso());
  const names = people ? (db.prepare(`SELECT display_name AS name FROM users WHERE id IN (${people.map(() => '?').join(', ')})`).all(...people) as { name: string }[]).map((p) => p.name) : null;
  record(db, admin, 'app-agent.set', about.id, { name: about.name, on, ...(names ? { people: names } : {}) });
  return adminAgents(context);
}

/** for whoever builds: every agent by its id, whether they can use it, in which version, and since when it is another one */
export function myAgents(context: AppContext, user: User) {
  const { db } = context, company = currentCompany();
  return { agents: Object.fromEntries(agentsHere().map((a) => { const changed = changedOf(context, a.id); return [a.id, { name: a.name, does: a.does, reads: a.reads, ...(a.id === 'architect' ? { helpers: countHelpers(db) } : {}), version: versionFor(db, a.id), no: whyNot(db, a.id, user, company), changed: changed && Date.now() - Date.parse(changed.at) < 30 * DAY ? changed : null }]; })) };
}

// ---------- at a step that asks an agent in jobs ----------

/** the agents the steps of this project ask, each with the version its work holds and the one that is offered. draft: made on the pages, where a press puts another version into the draft */
export function stepAgents(context: Context) {
  const { db, project } = context, company = project.company, draft = project.made || !project.hasWorkflow;
  const version = draft ? draftOf(context).version : getVersion(project.workflowDir, getLive(db, project.workflowDir).version || 'v1'), live = project.hasWorkflow ? getLive(db, project.workflowDir).version : '', pins = draft ? pinsOf(context, version) : Object.fromEntries(agentsAsked(version, flowOf(project, version)).map((id) => [id, pinOf(version.config, id)]));
  return { draft, agents: Object.entries(pins).map(([id, now]) => {
    const offered = versionFor(db, id), inUse = live ? pinOf(getVersion(project.workflowDir, live).config, id) : null;
    return { id, name: aboutOf(id)!.name, version: now, inUse, offer: offered !== now && !whyNotPin(db, id, offered, company, false) ? { version: offered, changed: versionsOf(db, id).find((v) => v.version === offered)?.changed ?? '' } : null, no: whyNotPin(db, id, now, company, true) };
  }) };
}
/** ลองรุ่น N: into the draft and nowhere else. What is in use stays what it was until somebody approves a new version */
export function tryVersionOf(context: Context, user: User, id: unknown, body: { version?: unknown }) {
  const { project, db } = context, about = aboutOf(String(id)), version = Number(body.version);
  if (!about) throw new Refusal('ไม่พบ agent นี้', 404);
  if (project.hasWorkflow && !project.made) throw new Refusal('โปรเจกต์นี้ลองรุ่นอื่นได้ที่หน้า Playground', 409);
  const now = stepAgents(context).agents.find((a) => a.id === about?.id);
  if (!now) throw new Refusal('ร่างนี้ไม่มีขั้นที่ใช้ agent นี้', 404);
  const why = !versionsOf(db, about.id).some((v) => v.version === version) ? `ไม่มีรุ่น ${version}` : whyNotPin(db, about.id, version, project.company, now.inUse === version);
  if (why) throw new Refusal(why, 409);
  const file = readFile(project, 'draft/agents.json'), had = (file?.value as { agents?: object } | null)?.agents ?? {};
  saveFile(context, user, { path: 'draft/agents.json', value: { agents: { ...had, [about.id]: version } }, base: file?.rev ?? null });
  return stepAgents(context);
}

// ---------- news ----------
