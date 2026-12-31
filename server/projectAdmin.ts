// The company's projects, for its admin: make one, change its owner, pause it and open it again, and in the latest app take it out and bring it back.
// A new project is a folder made from templates/empty, always outside the app's own code: in the Projects folder of the latest app, or in the private
// place of the app on 8982 (local/config.json privateProjectsDir). A machine without that place says so.
// It starts with a first draft version and none in use, so nothing of it is on the front page until a version is set live (by the admin; in the latest app by its workflow owner).
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { companyOf, insertProject, ownerIdOf } from './access.ts';
import { emergenciesOf, record } from './audit.ts';
import type { User } from './auth.ts';
import { listNotes } from './brain.ts';
import { currentCompany } from './companyScope.ts';
import { ROOT } from './config.ts';
import type { AppContext } from './context.ts';
import { inTransaction } from './db.ts';
import { away, bringProject, putAway } from './deleted.ts';
import { reach } from './deliver.ts';
import { whyNotOpen } from './front.ts';
import { personOf } from './people.ts';
import { FORMAT, loadProject, PROJECT_ID, type Project } from './project.ts';
import { sameLive, sentence } from './reviews.ts';
import { listSamples } from './samples.ts';
import { nowIso, Refusal } from './util.ts';
import { hasOf } from './projectParts.ts';
import { getLive, writeOnce, type Version } from './versions.ts';

const TEMPLATE = path.join(ROOT, 'templates', 'empty');

/** by where the folder really is: links followed, and capital letters read alike, as the Mac's disk does */
function insideApp(dir: string): boolean {
  const real = (p: string) => (fs.existsSync(p) ? fs.realpathSync.native(p) : path.resolve(p)).normalize('NFC').toLowerCase();
  return `${real(dir)}${path.sep}`.startsWith(`${real(ROOT)}${path.sep}`);
}

/** the place new projects go, or why there is none on this machine. The latest app has one of its own (config.ts projectsHome), the app on 8982 only where somebody chose it */
function privatePlace(context: AppContext): { dir: string } | { reason: string } {
  const { latest, projectsDir, privateProjectsDir } = context.config, dir = latest ? projectsDir : privateProjectsDir;
  if (!dir) return { reason: 'เครื่องนี้ยังไม่ได้ตั้งที่เก็บโปรเจกต์ส่วนตัว จึงสร้างโปรเจกต์ใหม่ไม่ได้ ผู้ดูแลเครื่องตั้งได้ที่ช่อง privateProjectsDir ใน local/config.json แล้วเปิดแอปใหม่' };
  if (insideApp(dir)) return { reason: 'ที่เก็บโปรเจกต์ส่วนตัวที่ตั้งไว้อยู่ในโฟลเดอร์ของแอป งานของบริษัทจะปนกับโค้ด จึงไม่สร้างให้ ตั้งที่เก็บนอกโฟลเดอร์แอปก่อน' };
  if (!fs.existsSync(dir)) return { reason: 'ไม่พบโฟลเดอร์ที่เก็บโปรเจกต์ส่วนตัวที่ตั้งไว้ในเครื่องนี้ (อาจย้ายที่ หรือยังไม่ได้ต่อดิสก์) จึงสร้างโปรเจกต์ใหม่ไม่ได้' };
  return { dir };
}

// words the app itself uses where a project's id also goes: the scopes and layers of Brain, parts of addresses and folders, and
// short words an AI writes in an answer, where an id is swapped for the project's name (brainScope.ts)
const RESERVED = ['all', 'system', 'shop', 'project', 'projects', 'workflow', 'workflows', 'brain', 'recorded', 'evals', 'template', 'templates', 'empty',
  'admin', 'owner', 'user', 'users', 'builder', 'company', 'new', 'ai', 'api', 'mcp', 'app', 'claude', 'codex', 'token', 'null', 'undefined', 'true', 'false'];

/** a name for the folder is taken when the app uses it, or any company has it or is called so (recorded/<company>): the answer never says which */
const taken = (context: AppContext, id: string): boolean => RESERVED.includes(id) || companyOf(context.db, id) !== null
  || context.db.prepare('SELECT 1 FROM companies WHERE id = ?').get(id) !== undefined
  || [context.config.projectsDir, context.config.privateProjectsDir].some((d) => d && (fs.existsSync(path.join(d, id)) || fs.existsSync(path.join(d, `.gone-${id}`))));
/** an id nobody chose. Not a number that goes up: that would tell one company how many projects the others have made */
export function freeId(context: AppContext): string {
  for (;;) {
    const id = `project-${randomPart()}`;
    if (!taken(context, id)) return id;
  }
}
/** five letters and digits without look-alikes */
const randomPart = (): string => [...crypto.randomBytes(5)].map((b) => 'abcdefghjkmnpqrstuvwxyz23456789'[b % 31]).join('');
/** the samples a new project may start from, in the latest app: those of this company */
const startsFrom = (context: AppContext) => (context.config.latest ? listSamples().filter((s) => s.company === currentCompany()) : []);

/** later: a project that is only being drawn may say afterwards what it is for */
export function nameAndAbout(body: { name?: unknown; about?: unknown }, later = false): { name: string; about: string } {
  const [name, about] = [body.name, body.about].map((x) => String(x ?? '').replace(/\s+/g, ' ').trim());
  if (!name || [...name].length > 60) throw new Refusal('ใส่ชื่อโปรเจกต์ ยาวไม่เกิน 60 ตัวอักษร');
  if ((!about && !later) || [...about].length > 160) throw new Refusal('บอกหนึ่งประโยคว่าโปรเจกต์นี้ช่วยอะไร ยาวไม่เกิน 160 ตัวอักษร');
  return { name, about };
}

export function adminProjects(context: AppContext) {
  const { db } = context;
  const place = privatePlace(context);
  return {
    create: 'reason' in place ? { ok: false, ...place } : { ok: true, suggestedId: freeId(context), ...(context.config.latest ? { samples: startsFrom(context).map(({ id, name, about }) => ({ id, name, about })) } : {}) },
    builders: db.prepare("SELECT id, display_name AS name FROM users WHERE company_id = ? AND role = 'builder' AND active = 1 ORDER BY display_name").all(currentCompany()),
    ...(context.config.latest ? { folders: context.leftOut().map(({ name, reason }) => ({ name, reason })) } : {}), // found beside the projects and not opened
    projects: context.projects().map((p) => {
      const row = db.prepare(`SELECT projects.status, users.id AS ownerId, users.display_name AS owner,
        (SELECT COUNT(*) FROM project_members JOIN users AS u ON u.id = user_id WHERE project_id = projects.id AND u.active = 1) AS people
        FROM projects JOIN users ON users.id = projects.owner_id WHERE projects.id = ?`).get(p.id) as { status: string; ownerId: number; owner: string; people: number };
      return { id: p.id, name: p.name, about: p.about, hasMap: p.hasMap, hasWorkflow: p.hasWorkflow, ...row, ...(context.config.latest ? { ...forEmergency(context, p, row.status), making: !p.hasWorkflow && hasOf(p).draft } : {}), live: p.hasWorkflow ? getLive(db, p.workflowDir).version || null : null, ...(context.config.latest && p.hasWorkflow && getLive(db, p.workflowDir).trial ? { trial: true } : {}), notOnFront: whyNotOpen(db, p) };
    }),
  };
}

/** the latest app: what an admin reads before pausing or going back, and why the project rests now */
function forEmergency(context: AppContext, project: Project, status: string) {
  const last = status === 'archived' ? emergenciesOf(context, project.id, 1)[0] : undefined;
  return { previous: project.hasWorkflow ? getLive(context.db, project.workflowDir).previous : null, touches: reach({ ...context, project }), paused: last?.pause ? { by: last.by, at: last.at, why: last.why } : null };
}

const ours = (context: AppContext, id: unknown): Project => {
  const project = context.projects().find((p) => p.id === id);
  if (!project) throw new Refusal('ไม่พบโปรเจกต์นี้ในบริษัทของคุณ', 404);
  return project;
};

/** who may own a project: a builder of this company whose account is open */
function builderOf(context: AppContext, id: unknown) {
  const person = personOf(context.db, id);
  if (person.role !== 'builder' || !person.active) throw new Refusal('เจ้าของโปรเจกต์ต้องเป็นผู้สร้าง workflow ที่ยังใช้งานอยู่ของบริษัทนี้', 409);
  return person;
}

type NewProject = { id?: unknown; name?: unknown; about?: unknown; ownerId?: unknown; from?: unknown; kind?: unknown; goal?: unknown };

/** a workflow owner makes a project of their own, in the latest app: the same as the admin's, and it is theirs. The id may be left out: people pick a name, not a folder's */
export const createOwn = (context: AppContext, builder: User, body: NewProject) => createProject(context, builder, { ...body, id: body.id ?? freeId(context), ownerId: builder.id });

/** from: 'empty' (a first version that runs), 'draft' (nothing but its name: the workflow is drawn on the pages, as files of draft/), or the id of a sample, which is copied as it came with the app (both in the latest app) */
export function createProject(context: AppContext, by: User, body: NewProject) {
  const place = privatePlace(context);
  if ('reason' in place) throw new Refusal(place.reason, 409);
  const id = String(body.id ?? '').trim();
  // the id becomes a folder's name and part of an address: plain words only, never a path
  if (!PROJECT_ID.test(id)) throw new Refusal('รหัสโปรเจกต์ใช้ได้เฉพาะ a-z 0-9 และ - ยาว 2–40 ตัว');
  if (body.kind !== undefined && body.kind !== 'workflow' && body.kind !== 'app') throw new Refusal('A project is a workflow or an app.');
  if (body.goal !== undefined && (typeof body.goal !== 'string' || body.goal.length > 20_000)) throw new Refusal('The goal is text of at most 20,000 characters.');
  const goal = String(body.goal ?? '').trim();
  const draft = context.config.latest && body.from === 'draft', { name, about } = nameAndAbout(body, draft), empty = body.from === undefined || body.from === null || body.from === 'empty';
  const sample = empty || draft ? undefined : startsFrom(context).find((s) => s.id === body.from);
  if (!empty && !draft && !sample) throw new Refusal('ไม่พบโปรเจกต์ตัวอย่างนี้', 404);
  const owner = builderOf(context, body.ownerId);
  if (taken(context, id)) throw new Refusal('รหัสนี้ใช้ไม่ได้แล้ว เลือกรหัสอื่น', 409);
  const dir = path.join(place.dir, id);
  try {
    fs.mkdirSync(dir); // fails when the folder is there: nothing already made is ever written over
  } catch (error) {
    console.error('สร้างโฟลเดอร์โปรเจกต์ไม่ได้:', error);
    throw new Refusal('สร้างโฟลเดอร์ในที่เก็บโปรเจกต์ส่วนตัวไม่ได้ (อาจไม่มีสิทธิ์เขียน หรือดิสก์เต็ม) ยังไม่มีอะไรถูกสร้าง แจ้งผู้ดูแลเครื่องแล้วลองใหม่', 409);
  }
  try {
    const first = { formatVersion: FORMAT, name, about, order: 50, company: currentCompany(), owner: owner.username, members: { [owner.username]: 'builder' }, ...(body.kind === 'app' ? { kind: 'app' } : {}), ...(goal ? { goal } : {}) };
    if (sample) {
      const came = JSON.parse(fs.readFileSync(path.join(sample.dir, 'project.json'), 'utf8')) as { workflow?: string };
      fs.cpSync(sample.dir, dir, { recursive: true, filter: (from) => from !== path.join(sample.dir, 'project.json') });
      writeOnce(path.join(dir, 'project.json'), { ...first, ...(came.workflow ? { workflow: came.workflow } : {}), sample: { id: sample.id, version: sample.version } });
    } else if (draft) {
      writeOnce(path.join(dir, 'project.json'), first);
      fs.mkdirSync(path.join(dir, 'draft'));
      writeOnce(path.join(dir, 'draft', 'flow.json'), { formatVersion: FORMAT, steps: [] });
    } else {
      fs.cpSync(TEMPLATE, dir, { recursive: true });
      writeOnce(path.join(dir, 'project.json'), { ...first, workflow: 'draft' });
      // the first draft carries the notes it was made with, like every version
      const draft = path.join(dir, 'workflows', 'draft', 'v1.json');
      const version = JSON.parse(fs.readFileSync(draft, 'utf8')) as Version;
      const notes = Object.fromEntries(listNotes(path.join(dir, 'brain')).map((n) => [n.name, { hash: n.hash, text: n.body }]));
      fs.writeFileSync(draft, JSON.stringify({ ...version, createdAt: nowIso(), createdBy: by.displayName, notes }, null, 2) + '\n');
    }
    inTransaction(context.db, () => {
      insertProject(context.db, loadProject(place.dir, id), owner.id);
      record(context.db, by, 'project.add', id, { name, owner: owner.username, ...(sample ? { from: sample.id } : {}) });
    });
  } catch (error) {
    fs.rmSync(dir, { recursive: true, force: true }); // the folder made a moment ago, and only that
    console.error('สร้างโปรเจกต์ไม่สำเร็จ:', error);
    throw new Refusal('สร้างโปรเจกต์ไม่สำเร็จ ยังไม่มีอะไรถูกสร้าง ลองใหม่อีกครั้ง ถ้ายังไม่ได้ให้แจ้งผู้ดูแลเครื่อง', 409);
  }
  return { id, name };
}

/**
 * The latest app: out of the app, never erased. The folder is moved to Deleted; the row stays, paused, so the id stays taken and its jobs and log stay.
 * Bringing it back is one press, and it comes back paused.
 */
export function removeProject(context: AppContext, admin: User, projectId: unknown, body: { reason?: unknown }) {
  const project = ours(context, projectId), why = sentence(body.reason, 'เขียนเหตุผลก่อน เจ้าของ workflow จะเห็นข้อความนี้');
  if (!project.home) throw new Refusal('โปรเจกต์นี้อยู่นอกโฟลเดอร์โปรเจกต์ของแอป แอปจึงไม่ย้ายให้ พักโปรเจกต์แทนได้', 409);
  if (context.db.prepare("SELECT 1 FROM jobs WHERE project = ? AND state = 'running' AND NOT EXISTS (SELECT 1 FROM runs WHERE runs.job_id = jobs.id AND runs.state = 'running' AND runs.wait = 'client')").get(project.id)) throw new Refusal('มีงานกำลังทำอยู่ในโปรเจกต์นี้ รอให้เสร็จก่อน แล้วลองอีกครั้ง', 409);
  const entry = putAway(context.config, project, null, admin.username, project.company);
  inTransaction(context.db, () => {
    context.db.prepare("UPDATE projects SET status = 'archived' WHERE id = ?").run(project.id);
    record(context.db, admin, 'project.remove', project.id, { name: project.name, why, entry });
  });
  return { ok: true, entry };
}

/** a workflow owner takes a project of their own out that nobody ever used: no version of it was in use and no job was sent to it. Anything else is the admin's */
export function removeOwn(context: AppContext, user: User, projectId: unknown) {
  const project = ours(context, projectId);
  if (ownerIdOf(context.db, project.id) !== user.id) throw new Refusal('ไม่พบโปรเจกต์นี้', 404);
  if (!project.home) throw new Refusal('โปรเจกต์นี้อยู่นอกโฟลเดอร์โปรเจกต์ของแอป แอปจึงไม่ย้ายให้', 409);
  if (project.hasWorkflow || context.db.prepare('SELECT 1 FROM jobs WHERE project = ?').get(project.id)) throw new Refusal('โปรเจกต์นี้มีรุ่นที่รันได้หรือมีงานแล้ว ขอให้ผู้ดูแลเอาออกให้', 409);
  const entry = putAway(context.config, project, null, user.username, project.company);
  inTransaction(context.db, () => {
    context.db.prepare("UPDATE projects SET status = 'archived' WHERE id = ?").run(project.id);
    record(context.db, user, 'project.remove', project.id, { name: project.name, why: 'เจ้าของเอาออกเอง', entry });
  });
  return { ok: true, entry };
}
/** what they took out themselves they bring back themselves, and it is open again as it was */
export const removedOwn = (context: AppContext, user: User) => removedProjects(context).filter((a) => a.by === user.username && ownerIdOf(context.db, a.project) === user.id);
export function bringBackOwn(context: AppContext, user: User, entry: unknown) {
  const one = removedOwn(context, user).find((a) => a.entry === entry);
  if (!one) return null;
  bringProject(context.config, one);
  inTransaction(context.db, () => {
    context.db.prepare("UPDATE projects SET status = 'active' WHERE id = ?").run(one.project);
    record(context.db, user, 'project.restore', one.project, { name: one.name });
  });
  return { ok: true, project: one.project };
}

/** the projects of this company that lie in Deleted; whose they are says the database, not the note in the folder */
export const removedProjects = (context: AppContext) => away(context.config).filter((a) => a.file === null && companyOf(context.db, a.project) === currentCompany())
  .map((a) => ({ ...a, name: (context.db.prepare('SELECT name FROM projects WHERE id = ?').get(a.project) as { name: string }).name }));

export function bringBackProject(context: AppContext, admin: User, entry: unknown) {
  const one = removedProjects(context).find((a) => a.entry === entry);
  if (!one) throw new Refusal('ไม่พบโปรเจกต์ที่เอาออกไว้นี้', 404);
  bringProject(context.config, one);
  inTransaction(context.db, () => {
    context.db.prepare("UPDATE projects SET status = 'archived' WHERE id = ?").run(one.project);
    record(context.db, admin, 'project.restore', one.project, { name: one.name });
  });
  return { ok: true, project: one.project };
}

/** the owner before stays in the project as a builder; taking them out is on their own page (builders.ts) */
export function changeOwner(context: AppContext, admin: User, projectId: unknown, body: { userId?: unknown }) {
  const project = ours(context, projectId);
  const next = builderOf(context, body.userId);
  const before = context.db.prepare('SELECT users.id, users.username FROM projects JOIN users ON users.id = projects.owner_id WHERE projects.id = ?').get(project.id) as { id: number; username: string };
  if (before.id === next.id) throw new Refusal(`${next.display_name} เป็นเจ้าของโปรเจกต์นี้อยู่แล้ว`, 409);
  inTransaction(context.db, () => {
    context.db.prepare(`INSERT INTO project_members (project_id, user_id, role) VALUES (?, ?, 'builder') ON CONFLICT(project_id, user_id) DO UPDATE SET role = 'builder'`).run(project.id, next.id);
    context.db.prepare('UPDATE projects SET owner_id = ? WHERE id = ?').run(next.id, project.id);
    record(context.db, admin, 'project.owner', project.id, { from: before.username, to: next.username });
  });
  return { ok: true };
}

/**
 * put away: off the front page, and closed to its users and builders, who can still read their own jobs (access.ts pausedProjects).
 * Its jobs stay in line and do not run (queue.ts); nothing is deleted, and opening it again brings all back and goes on with the line.
 * In the latest app a pause is an emergency of the admin's: it always takes a reason and the version they saw (against). Opening again asks for neither.
 */
export function setStatus(context: AppContext, admin: User, projectId: unknown, body: { status?: unknown; reason?: unknown; against?: unknown }) {
  const project = ours(context, projectId);
  if (body.status !== 'active' && body.status !== 'archived') throw new Refusal('เลือก พัก หรือเปิดอีกครั้ง');
  const pausing = context.config.latest && body.status === 'archived';
  const why = pausing ? sentence(body.reason, 'เขียนเหตุผลก่อน เจ้าของ workflow จะเห็นข้อความนี้') : null;
  if (pausing && project.hasWorkflow) sameLive({ ...context, project }, body.against);
  // the mark of a person's own archive (studio/archive.ts) goes with either press: stopped by the admin, the project is opened by the admin
  const changed = context.db.prepare('UPDATE projects SET status = ?, archived_by = NULL, archived_at = NULL WHERE id = ? AND (status <> ? OR archived_by IS NOT NULL)').run(body.status, project.id, body.status).changes;
  const detail = pausing ? { emergency: true, why, live: project.hasWorkflow ? getLive(context.db, project.workflowDir).version || null : null } : {};
  if (changed) record(context.db, admin, body.status === 'active' ? 'project.open' : 'project.pause', project.id, detail);
  if (body.status === 'active') context.queue.kick();
  return { ok: true };
}
