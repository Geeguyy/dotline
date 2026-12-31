// Delete permanently: a project that its owner put away (studio/archive.ts) and now wants gone: its rows, its folder, its files, and its parts in Deleted. The one press of the app that nobody can take back, so:
//   - only what is written down here as the project's goes. ROWS_OF_PROJECT names every table of the app, or KEPT says why it stays; a test reads the real schema and fails for a table that is in neither.
//   - everything is looked at again at the press, by the server alone, and nothing waits between that look and the end: nobody else is answered in between.
//   - all of it or none: first a note of what goes (data/deleting-<id>.json), then the folder is moved aside beside where it was, then the rows go in one transaction, and only after that a file is erased. A stop in
//     between is finished or taken back at the next start (finishDeletes): the row of the project says which. Rows still there: the folder goes back. Rows gone: the rest is erased.
//   - no link is followed, and nothing is erased that does not lie in a folder of the app under the plain name it must have.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { archivedOf, companyOf, isPaused, ownerIdOf } from './access.ts';
import { record } from './audit.ts';
import type { User } from './auth.ts';
import { scopeOf } from './capability/list.ts';
import type { Config } from './config.ts';
import type { AppContext, Context } from './context.ts';
import { written } from './architect/studio.ts';
import { inTransaction, type Db } from './db.ts';
import { away, deletedDir } from './deleted.ts';
import { alone, isAlone } from './owner/backup.ts';
import { labProjects } from './owner/labAi.ts';
import { PROJECT_ID, type Project } from './project.ts';
import { walk } from './projectParts.ts';
import { keepSecret, secretNames } from './secrets.ts';
import { no, working } from './studio/archive.ts';
import { askedIn } from './studio/ask.ts';
import { awayOf } from './studio/talk.ts';
import { nowIso, Refusal } from './util.ts';
import { getLive } from './versions.ts';

// ---------- the rows ----------
const JOBS = 'SELECT id FROM jobs WHERE project = :p', RUNS = `SELECT id FROM runs WHERE job_id IN (${JOBS})`, BATCHES = 'SELECT id FROM batches WHERE project = :p', TOOLS = 'SELECT id FROM made_tools WHERE company_id = :c AND project_id = :p';
const mine = 'project = :p', byJob = `job_id IN (${JOBS})`, byTool = `company_id = :c AND tool IN (${TOOLS})`, ofTest = 'run IN (SELECT id FROM studio_tests WHERE project = :p)';
/** of every table that holds something of a project: which rows are this one's. :p its id, :c its company. In this order, the ones that are looked up through others first */
export const ROWS_OF_PROJECT: Record<string, string> = {
  steps: `run_id IN (${RUNS})`, approvals: byJob, job_questions: byJob, job_tasks: byJob, job_events: byJob, batch_rows: `batch_id IN (${BATCHES})`, batch_events: `batch_id IN (${BATCHES})`, file_slots: `(${mine} OR ${byJob})`,
  connector_calls: `(${mine} OR connector_id IN (SELECT id FROM connectors WHERE ${mine}))`, mcp_calls: `(app = :p OR ${byJob} OR CASE WHEN json_valid(arguments) THEN json_extract(arguments, '$.project') = :p OR (json_extract(arguments, '$.project') IS NOT NULL AND notes_out LIKE '["' || :p || '/%') ELSE 0 END)`,
  compare_cells: `run_id IN (SELECT id FROM compare_runs WHERE ${mine})`, agent_run_steps: 'run_id IN (SELECT id FROM agent_runs WHERE project_id = :p)', runs: byJob, holdout_cases: mine, schedule_starts: mine, uploads: mine, batches: mine,
  made_results: byTool, made_approvals: byTool, made_versions: byTool, made_runs: `(project_id = :p OR (${byTool}))`, made_tools: 'company_id = :c AND project_id = :p',
  jobs: mine, connectors: mine, compare_runs: mine, schedules: mine, tool_tries: mine, studio_asks: mine, studio_edits: mine, studio_talks: mine, studio_words: mine, studio_choices: mine, studio_test_steps: ofTest, studio_test_cases: ofTest, studio_tests: mine, studio_versions: mine, studio_requests: mine, studio_sessions: mine, note_proposals: mine, reason_groups: mine, important_marks: mine, local_approvals: mine, version_reviews: mine, wishes: mine,
  live_versions: mine, plan_switches: mine, eval_runs: mine, other_ai_calls: mine, agent_runs: 'project_id = :p', brain_questions: 'scope = :p', app_grants: mine, project_members: 'project_id = :p', requests: mine, notices: mine, matters: mine,
  quotas: "scope = 'project' AND scope_id = :p", projects: 'id = :p',
};
const OWNERS = 'of the owner of the app, or of the app itself', PEOPLE = 'of a person of the company, not of a project';
/** the tables that keep all they have, and why */
export const KEPT: Record<string, string> = {
  audit_log: 'the log is only ever added to; one line says that this project was deleted', company_settings: 'of the company; the list of projects in its rule for a second person loses this one (below)',
  mcp_keys: `${PEOPLE}: a key that is still open for this project stops the delete, and a closed one says only what it once opened`,
  users: PEOPLE, sessions: PEOPLE, companies: 'of the company', company_agents: 'of the company', company_reads_notes: 'of the company', allowed_hosts: 'of the company', api_money: 'money of the company; it names no project', app_failures: 'of the company; it names no project', app_agent_calls: 'the count of calls of the company; it names no project',
  app_agent_versions: OWNERS, app_agent_sets: OWNERS, app_agent_set_uses: OWNERS, app_agent_set_draft: OWNERS, app_agent_stops: OWNERS, app_agent_measures: OWNERS, app_agent_measure_cells: OWNERS, app_agent_tries: OWNERS, app_agent_try_turns: OWNERS, app_agent_cases: OWNERS, app_subagents: OWNERS, app_agent_teams: OWNERS,
  ai_connections: OWNERS, ai_events: OWNERS, ai_operator_codes: OWNERS, ai_operators: OWNERS, operators: OWNERS, lab_link: OWNERS, lab_link_versions: OWNERS, lab_link_refusals: OWNERS, lab_link_withdrawn: OWNERS, lab_link_events: OWNERS,
  lab_marks: OWNERS, app_starts: OWNERS, trouble_marks: OWNERS, backups: OWNERS, app_ai: OWNERS, settings: OWNERS, schema_version: OWNERS,
};
type Of = { p: string; c: string };
/** SQLite takes no name that a statement does not use */
const given = (where: string, of: Of): Record<string, string> => ({ ...(where.includes(':p') ? { p: of.p } : {}), ...(where.includes(':c') ? { c: of.c } : {}) });

// ---------- the files ----------
type Seen = { name: string; bytes: number; at: number };
/** what lies under a place, by name. A link is a thing of its own: it is counted, and what it points at is not looked at. The mark the Mac leaves in a folder it shows is no file of anybody */
function under(at: string, name: string): Seen[] {
  const s = fs.lstatSync(at, { throwIfNoEntry: false }); if (!s) return [];
  return s.isDirectory() ? fs.readdirSync(at).sort().flatMap((f) => (f === '.DS_Store' ? [] : under(path.join(at, f), `${name}/${f}`))) : [{ name, bytes: s.isFile() ? s.size : 0, at: s.mtimeMs }];
}
const isRealDir = (at: string): boolean => fs.lstatSync(at, { throwIfNoEntry: false })?.isDirectory() ?? false;
/** the folders of the data folder with something for each job, file or try, by its id. `of`: the table whose rows have that id */
const PLACES = [{ dir: 'outputs', of: 'jobs' }, { dir: 'work', of: 'jobs' }, { dir: 'uploads', of: 'uploads' }, { dir: 'tries', of: 'tool_tries' }] as const;
type Ids = Record<(typeof PLACES)[number]['of'], string[]>;
/** and those with files that begin with the id of the project */
const NAMED = [{ dir: 'compare', is: (f: string, p: string) => f.startsWith(`${p}-v`) && /^-v\w+-v\w+\.json$/.test(f.slice(p.length)) }, { dir: 'allowed', is: (f: string, p: string) => f.startsWith(`${p}.`) }, { dir: path.join('made', 'tries'), is: (f: string, p: string) => f.startsWith(`${p}~`) }];
const plainId = (id: string): boolean => /^[\w-]+$/.test(id), list = (dir: string): string[] => (isRealDir(dir) ? fs.readdirSync(dir).sort() : []);
const idsOf = (db: Db, of: Of): Ids => Object.fromEntries((['jobs', 'uploads', 'tool_tries'] as const).map((t) => [t, (db.prepare(`SELECT id FROM ${t} WHERE ${ROWS_OF_PROJECT[t]} ORDER BY id`).all(given(ROWS_OF_PROJECT[t], of)) as { id: string | number }[]).map((r) => String(r.id)).filter(plainId)])) as Ids;
function filesOf(config: Config, p: string, dir: string, ids: Ids): Seen[] {
  const { dataDir } = config;
  return [...under(dir, 'project'), ...away(config).filter((a) => a.project === p).flatMap((a) => under(a.dir, `deleted/${a.entry}`)),
    ...PLACES.flatMap((q) => ids[q.of].flatMap((id) => under(path.join(dataDir, q.dir, id), `${q.dir}/${id}`))), ...NAMED.flatMap((q) => list(path.join(dataDir, q.dir)).filter((f) => q.is(f, p)).flatMap((f) => under(path.join(dataDir, q.dir, f), `${q.dir}/${f}`)))];
}

// ---------- what stops it ----------
/** the projects that would lose something: they name a tool that was made here, or ran one, or used a system that is kept for this project alone. A file that cannot be read may name one, so it counts */
function usersOf({ db, config, projects }: AppContext, of: Of): string[] {
  const tools = (db.prepare(TOOLS).all(of as never) as { id: string }[]).map((t) => t.id), named = new Set<string>();
  const nameOf = (id: string) => (db.prepare('SELECT name FROM projects WHERE id = ?').get(id) as { name: string } | undefined)?.name ?? id;
  for (const r of db.prepare('SELECT DISTINCT project FROM connector_calls WHERE project <> :p AND connector_id IN (SELECT id FROM connectors WHERE project = :p)').all({ p: of.p }) as { project: string }[]) named.add(nameOf(r.project));
  if (!tools.length) return [...named];
  for (const r of db.prepare(`SELECT DISTINCT project_id AS project FROM made_runs WHERE ${byTool} AND project_id IS NOT NULL AND project_id <> :p`).all(of as never) as { project: string }[]) named.add(nameOf(r.project));
  const others = [...projects().filter((q) => q.id !== of.p && companyOf(db, q.id) === of.c).map((q) => ({ id: q.id, dir: q.dir })), ...away(config).filter((a) => a.project !== of.p && companyOf(db, a.project) === of.c).map((a) => ({ id: a.project, dir: a.dir }))];
  const says = (at: string): boolean => {
    const s = fs.lstatSync(at, { throwIfNoEntry: false }); if (!s || s.isSymbolicLink()) return false;
    if (s.isDirectory()) return fs.readdirSync(at).some((f) => says(path.join(at, f)));
    if (!at.endsWith('.json')) return false;
    try { const text = fs.readFileSync(at, 'utf8'); return tools.some((t) => text.includes(`made:${t}@`)); } catch { return true; }
  };
  for (const q of others) { let yes = true; try { yes = says(q.dir); } catch { /* it cannot be looked into: it may */ } if (yes) named.add(nameOf(q.id)); }
  return [...named];
}
/** the reason this project cannot be deleted now, or null. All that can refuse is here, and it is asked again at the press */
function whyNot(context: Context, of: Of, setup = false): Refusal | null {
  const { db, config, project } = context, home = path.join(config.projectsDir, project.id);
  if (!setup && !archivedOf(db, project.id)) return no('not_archived', isPaused(db, project.id) ? 'The administrator has stopped this project. Only a project that you archived yourself can be deleted.' : 'Archive this project first. Only an archived project can be deleted.');
  if (!PROJECT_ID.test(project.id) || !project.home || path.resolve(project.dir) !== path.resolve(home) || !isRealDir(home)) return no('elsewhere', 'The folder of this project does not lie in the project folder of the app, so the app does not delete it.');
  const linked = [...PLACES, ...NAMED].map((q) => path.join(config.dataDir, q.dir)).concat(deletedDir(config), path.join(config.dataDir, 'made')).some((d) => fs.lstatSync(d, { throwIfNoEntry: false })?.isSymbolicLink());
  if (linked) return no('elsewhere', 'A folder with files of this project is a link to another place, so the app does not delete it.');
  if (fs.lstatSync(asideOf(config.projectsDir, project.id), { throwIfNoEntry: false }) || fs.existsSync(noteOf(config, project.id))) return no('unfinished', 'An earlier delete of a project with this id was not finished. Start the app again first.');
  const works = working(context); if (works) return no('working', works);
  const live = project.hasWorkflow ? getLive(db, project.workflowDir).version : (db.prepare('SELECT version FROM live_versions WHERE project = ?').get(project.id) as { version: string } | undefined)?.version;
  if (live) return no('in_use', `Version ${live} of this project is in use, so the project cannot be deleted.`);
  const door = db.prepare('SELECT COUNT(*) AS n FROM app_grants WHERE project = ?').get(project.id) as { n: number };
  if (door.n) return no('granted', `${door.n === 1 ? 'One access to this project is' : `${door.n} accesses to this project are`} still open for people or departments. Restore the project, close that access, and archive it again.`);
  const keys = (db.prepare('SELECT id, label, scopes FROM mcp_keys WHERE revoked_at IS NULL AND (expires_at IS NULL OR expires_at > ?)').all(nowIso()) as { id: string; label: string; scopes: string | null }[]).filter((k) => String(k.scopes ?? '').includes(`"${scopeOf(project.id)}"`) || (db.prepare('SELECT key_id FROM studio_sessions WHERE project = ? AND ended_at IS NULL').all(project.id) as { key_id: string }[]).some((s) => s.key_id === k.id));
  if (keys.length) return no('key_open', `A key for somebody’s own AI is still open for this project (${keys.map((k) => `“${k.label}”`).join(', ')}). Close that key first.`);
  const users = usersOf(context, of);
  if (users.length) return no('used_elsewhere', `Another project uses a tool or a system that was made here: ${users.map((n) => `“${n}”`).join(', ')}. Deleting this project would break it.`, 409, { used: users });
  return isAlone() ? no('app_busy', 'The app is making a backup or deleting something else at this moment. Try again when that is done.') : null;
}

// ---------- the question before the press ----------
const ofProject = ({ db, project }: Context): Of => ({ p: project.id, c: String(companyOf(db, project.id)) });
function onlyOwner({ db, project }: Context, user: User): void { if (user.role !== 'builder' || ownerIdOf(db, project.id) !== user.id) throw no('not_yours', 'Only the owner of this project can delete it.', 403); }
export type Numbers = { steps: number; notes: number; skills: number; cases: number; conversations: number; messages: number; runs: number; files: number; bytes: number };
/** what goes, counted now, and the print of exactly that: one row or file more or less, or another content, is another print */
function look(context: Context, of: Of): { numbers: Numbers; print: string; ids: Ids } {
  const { db, config, project } = context, ids = idsOf(db, of), files = filesOf(config, project.id, project.dir, ids), hash = crypto.createHash('sha256'), rows: Record<string, number> = {};
  for (const [table, where] of Object.entries(ROWS_OF_PROJECT)) {
    rows[table] = 0; hash.update(`\n${table}\n`);
    for (const r of db.prepare(`SELECT * FROM ${table} WHERE ${where}`).iterate(given(where, of))) { rows[table] += 1; if (table !== 'notices') hash.update(JSON.stringify(r)); } // a notice comes and goes by itself
  }
  for (const f of files) hash.update(`\n${f.name} ${f.bytes} ${f.at}`);
  let draft = { steps: 0, cases: 0, said: 0 }; try { const w = written(context), thread = w.talk.thread; draft = { steps: w.draft.steps.length, cases: w.draft.cases.length, said: Array.isArray(thread) ? thread.length : 0 }; } catch { /* a draft that cannot be read is counted among the files */ }
  const parts = walk(project).files, away = awayOf(context, project.id), messages = draft.said + askedIn(context, project.id).length + away.reduce((n, a) => n + (Array.isArray(a.held.thread) ? a.held.thread.length : 0) + a.asks.length * 2, 0);
  return { ids, print: hash.digest('hex').slice(0, 32), numbers: { steps: draft.steps, notes: parts.filter((f) => f.startsWith('brain/')).length, skills: new Set(parts.filter((f) => f.startsWith('things/skill/')).map((f) => f.split('/')[2])).size, cases: draft.cases,
    conversations: away.length + (draft.said || askedIn(context, project.id).length ? 1 : 0), messages, runs: rows.runs + rows.eval_runs + rows.compare_runs + rows.agent_runs, files: files.length, bytes: files.reduce((n, f) => n + f.bytes, 0) } };
}
export function deleteLook(context: Context, user: User, setup = false) {
  onlyOwner(context, user);
  const of = ofProject(context), why = whyNot(context, of, setup), { numbers, print } = look(context, of);
  return { project: context.project.id, name: context.project.name, numbers, print, why: why?.message ?? null, code: (why?.more as { code?: string } | undefined)?.code ?? null };
}

// ---------- the press ----------
/** the note that outlives a stop: what goes, by names and ids alone. ino: the folder itself, so that another one laid in its place later is never taken for it */
type Note = { format: 1; project: string; company: string; createdAt: string; home: string; ino: number; ids: Ids; deleted: string[]; secrets: string[] };
const noteOf = (config: Pick<Config, 'dataDir'>, id: string): string => path.join(config.dataDir, `deleting-${id}.json`);
/** beside the project, on the same disk, under a name that is no project (project.ts scanProjects) */
export const asideOf = (projectsDir: string, id: string): string => path.join(projectsDir, `.gone-${id}`);
const settle = (dir: string): void => { const d = fs.openSync(dir, 'r'); try { fs.fsyncSync(d); } finally { fs.closeSync(d); } }; // a name that was changed is on the disk, not only on its way
function writeNote(config: Config, note: Note): void {
  const to = noteOf(config, note.project), half = `${to}.half`, file = fs.openSync(half, 'w', 0o600);
  try { fs.writeFileSync(file, JSON.stringify(note)); fs.fsyncSync(file); } finally { fs.closeSync(file); }
  fs.renameSync(half, to); settle(config.dataDir);
}

/** setup: a creation its owner left without saving (studio/setup.ts), which has no workflow yet and need not be archived first; everything else is looked at as ever. No request can say it */
export function deleteForever(context: Context, user: User, body: { name?: unknown; print?: unknown }, setup = false) {
  onlyOwner(context, user);
  const first = whyNot(context, ofProject(context), setup); if (first) throw first;
  return alone('delete', context.project.id, async () => goes(context, user, body));
}
/** from the first look to the end nothing waits here */
function goes(context: Context, user: User, body: { name?: unknown; print?: unknown }) {
  const { db, config, project } = context, of = ofProject(context), home = path.join(config.projectsDir, project.id), aside = asideOf(config.projectsDir, project.id);
  if (typeof body.name !== 'string' || body.name !== project.name) throw no('wrong_name', 'The name is not the same as the name of the project. Nothing was deleted.', 400);
  const { numbers, print, ids } = look(context, of);
  if (body.print !== print) throw no('changed', 'Something in this project changed since this was opened, so nothing was deleted. Look at the numbers again.', 409, { look: deleteNow(context, numbers, print) });
  const row = db.prepare('SELECT created_at AS at FROM projects WHERE id = ?').get(project.id) as { at: string }, systems = (db.prepare('SELECT id FROM connectors WHERE project = ?').all(project.id) as { id: number }[]).map((r) => `connector:${r.id}`);
  const note: Note = { format: 1, project: project.id, company: of.c, createdAt: row.at, home: config.projectsDir, ino: fs.lstatSync(home).ino, ids, deleted: away(config).filter((a) => a.project === project.id).map((a) => a.entry), secrets: secretNames(config).filter((n) => systems.includes(n)) };
  const failed = (error: unknown): never => { console.error('a project could not be deleted:', error); throw no('failed', 'The project could not be deleted. Nothing of it is gone.', 409); };
  try { writeNote(config, note); fs.renameSync(home, aside); } catch (error) { drop(noteOf(config, project.id)); return failed(error); }
  try {
    settle(config.projectsDir);
    db.exec('PRAGMA fullfsync = ON'); // the files go only after the disk itself has the rows gone
    inTransaction(db, () => {
      db.exec('PRAGMA defer_foreign_keys = ON'); // rows point at each other: what is left is looked at when all are gone
      for (const [table, where] of Object.entries(ROWS_OF_PROJECT)) db.prepare(`DELETE FROM ${table} WHERE ${where}`).run(given(where, of));
      unlist(db, of);
      record(db, user, 'project.delete', project.id, { name: project.name, numbers });
    });
  } catch (error) {
    if (companyOf(db, project.id) !== null) { // nothing went: the folder goes back to its place
      try { fs.renameSync(aside, home); settle(config.projectsDir); drop(noteOf(config, project.id)); } catch (back) { console.error('the folder of a project could not be put back:', back); throw no('failed_aside', 'The project could not be deleted, and its folder could not be put back in its place yet. Nothing of it is gone: start the app again and it is there.', 500); }
      return failed(error);
    }
    console.error(error); // the rows are gone all the same: it goes on to the end
  } finally { try { db.exec('PRAGMA fullfsync = OFF'); } catch { /* as it was is only slower */ } }
  const whole = finish(config, db, note);
  return { ok: true, name: project.name, numbers, left: !whole };
}
const deleteNow = (context: Context, numbers: Numbers, print: string) => ({ project: context.project.id, name: context.project.name, numbers, print, why: null, code: null });
/** the rule of a company for a second person may name projects: this one is not among them any more (releasePolicy.ts) */
function unlist(db: Db, of: Of): void {
  const row = db.prepare("SELECT value FROM company_settings WHERE company_id = ? AND key = 'releasePolicy'").get(of.c) as { value: string } | undefined; if (!row) return;
  let rule: { projects?: unknown }; try { rule = JSON.parse(row.value) as typeof rule; } catch { return; }
  if (Array.isArray(rule?.projects) && rule.projects.includes(of.p)) db.prepare("UPDATE company_settings SET value = ? WHERE company_id = ? AND key = 'releasePolicy'").run(JSON.stringify({ ...rule, projects: rule.projects.filter((x) => x !== of.p) }), of.c);
}
const drop = (file: string): void => { try { fs.rmSync(file, { force: true }); fs.rmSync(`${file}.half`, { force: true }); } catch { /* it is looked at again at the next start */ } };

/** the rows are gone: now the files. Each is erased by itself, so that one that cannot be is tried again at the next start and holds up no other. true: nothing is left */
function finish(config: Config, db: Db, note: Note): boolean {
  let whole = true;
  /** one thing of a real folder of the app, by a plain name. A link is taken away and what it points at is left alone */
  const erase = (dir: string, name: string): void => {
    if (!isRealDir(dir) || name !== path.basename(name) || name === '.' || name === '..') return;
    try { fs.rmSync(path.join(dir, name), { recursive: true, force: true }); } catch (error) { whole = false; console.error('a file of a deleted project is still there:', error); }
  };
  const taken = companyOf(db, note.project) !== null, has = (table: string, id: string) => db.prepare(`SELECT 1 FROM ${table} WHERE CAST(id AS TEXT) = ?`).get(id) !== undefined; // what a row names again belongs to that row
  erase(note.home, path.basename(asideOf(note.home, note.project)));
  for (const q of PLACES) for (const id of note.ids[q.of] ?? []) if (plainId(id) && !has(q.of, id)) erase(path.join(config.dataDir, q.dir), id);
  if (!taken) {
    for (const q of NAMED) for (const f of list(path.join(config.dataDir, q.dir))) if (q.is(f, note.project)) erase(path.join(config.dataDir, q.dir), f);
    const there = { ...config, projectsDir: note.home }; for (const a of away(there)) if (a.project === note.project && note.deleted.includes(a.entry)) erase(deletedDir(there), a.entry);
  }
  for (const name of note.secrets) if (/^connector:\d+$/.test(name) && !has('connectors', name.slice('connector:'.length))) try { keepSecret(config, name, null); } catch (error) { whole = false; console.error(error); }
  if (whole) drop(noteOf(config, note.project));
  return whole;
}

/** at the start of the app, before any project is looked for: a delete that a stop cut off is taken back whole, or finished */
export function finishDeletes(config: Config, db: Db): void {
  for (const file of list(config.dataDir).filter((f) => /^deleting-.*\.json$/.test(f))) try {
    const note = JSON.parse(fs.readFileSync(path.join(config.dataDir, file), 'utf8')) as Note, homes = [config.projectsDir, labProjects(config)].map((d) => path.resolve(d));
    if (note.format !== 1 || !PROJECT_ID.test(note.project) || file !== `deleting-${note.project}.json` || !homes.includes(path.resolve(note.home))) throw new Error('this note is not one of this app');
    const home = path.join(note.home, note.project), aside = asideOf(note.home, note.project), row = db.prepare('SELECT created_at AS at FROM projects WHERE id = ?').get(note.project) as { at: string } | undefined, isIts = (at: string) => fs.lstatSync(at, { throwIfNoEntry: false })?.ino === note.ino;
    if (row?.at === note.createdAt) { // the rows are there: nothing was deleted
      if (isRealDir(aside)) { if (fs.lstatSync(home, { throwIfNoEntry: false })) throw new Error(`${note.project} has a folder in its place and one that was moved aside`); fs.renameSync(aside, home); settle(note.home); }
      drop(noteOf(config, note.project)); continue;
    }
    if (isRealDir(home) && isIts(home) && !fs.existsSync(aside)) fs.renameSync(home, aside); // the disk had not kept the move yet
    finish(config, db, note);
  } catch (error) { console.error(`a delete that was cut off could not be looked at (${file}); nothing was touched:`, error); }
}
