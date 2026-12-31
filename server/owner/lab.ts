// บริษัททดลอง: a company of the owner of the app, made of the samples, in which they try every function in every role. companies.lab marks it: it is in no count, graph, queue or list of the real companies.
// Its projects are folders of the data folder (<data>/lab/Projects), never of the Projects folder, where the real ones are. It is made by a press, and put back to its start by another:
// its rows and files go, and a fresh one is made. What the log says of the one before stays as it was written, under the number that one had.
import fs from 'node:fs';
import path from 'node:path';
import { readCompany, type CompanyFile } from '../companies.ts';
import { ROOT, type Config } from '../config.ts';
import type { AppContext } from '../context.ts';
import { type Db } from '../db.ts';
import type { Role } from '../permissions.ts';
import { keepSecret, secretNames } from '../secrets.ts';

const FILE = path.join(ROOT, 'samples', '_lab', 'lab.json');
type Plan = { name: string; like: string; accounts: { username: string; name: string; person?: string; role: Role; as: string; does: string }[]; projects: { from: string; owner: string; members: Record<string, string> }[] };
const plan = (): Plan => JSON.parse(fs.readFileSync(FILE, 'utf8')) as Plan;

export type Lab = { id: string; name: string; madeAt: string };
/** the one there is now, or null. The ones before it are closed */
export const labNow = (db: Db): Lab | null => (db.prepare("SELECT id, name, created_at AS madeAt FROM companies WHERE lab = 1 AND status = 'active'").get() as Lab | undefined) ?? null;
/** a project of the room is called after the sample it comes from */
const idOf = (sample: string): string => `lab-${sample}`;
/** every id of a sample in a file of the room is the id it has there */
const renamed = (text: string, ids: string[]): string => ids.reduce((all, id) => all.replaceAll(`"${id}"`, `"${idOf(id)}"`), text);

/** the room as a company with a file, as the pages of a company read it (companies.ts): the departments and made-up people of the sample company it is like, with its own five people in it */
export function labFile(id: string): CompanyFile {
  const { like, accounts, projects } = plan(), ids = projects.map((p) => p.from), model = JSON.parse(renamed(fs.readFileSync(path.join(ROOT, 'samples', '_company', `${like}.json`), 'utf8'), ids)) as Record<string, any>;
  const people = (model.people as { id: string; name: string }[]).map((p) => ({ ...p, name: accounts.find((a) => a.person === p.id)?.name ?? p.name }));
  const { tour: _, ...rest } = model, { name, about } = JSON.parse(fs.readFileSync(FILE, 'utf8')) as { name: string; about: string };
  return { ...readCompany({ ...rest, id, name, about, people, accounts, order: 98 }, id, false), lab: true };
}
/** for the start of the app: the room that is there already is known again */
export function knowLab(context: Pick<AppContext, 'db' | 'companies'>): void { const lab = labNow(context.db); if (lab && !context.companies.some((c) => c.id === lab.id)) context.companies.push(labFile(lab.id)); }

// ---------- back to its start ----------
const MINE = 'SELECT id FROM projects WHERE company_id = :c', PEOPLE = 'SELECT id FROM users WHERE company_id = :c', JOBS = `SELECT id FROM jobs WHERE project IN (${MINE})`, BATCHES = `SELECT id FROM batches WHERE project IN (${MINE})`;
const byProject = `project IN (${MINE})`, byCompany = 'company_id = :c', byJob = `job_id IN (${JOBS})`, byPerson = `user_id IN (${PEOPLE})`;
/** every table there is, and which of its rows are a company's. null: none is, or they stay. A table that is not named here fails tests/labRoom.test.ts */
export const ROWS_OF: Record<string, string | null> = {
  steps: `run_id IN (SELECT id FROM runs WHERE ${byJob})`, approvals: byJob, job_questions: byJob, job_tasks: byJob, job_events: byJob, file_slots: byPerson, batch_rows: `batch_id IN (${BATCHES})`, batch_events: `batch_id IN (${BATCHES})`,
  connector_calls: `connector_id IN (SELECT id FROM connectors WHERE ${byCompany})`, compare_cells: `run_id IN (SELECT id FROM compare_runs WHERE ${byProject})`, runs: byJob, holdout_cases: byProject, schedule_starts: byProject, uploads: byProject, batches: byProject,
  studio_test_steps: `run IN (SELECT id FROM studio_tests WHERE ${byProject})`, studio_test_cases: `run IN (SELECT id FROM studio_tests WHERE ${byProject})`, studio_tests: byProject, studio_versions: byProject, studio_requests: byProject, studio_sessions: byProject,
  mcp_calls: byPerson, jobs: byProject, mcp_keys: byPerson, connectors: byCompany, compare_runs: byProject, schedules: byProject, tool_tries: byProject, studio_asks: byProject, studio_edits: byProject, studio_talks: byProject, studio_words: byProject, studio_choices: byProject, note_proposals: byProject, reason_groups: byProject, important_marks: byProject, local_approvals: byProject,
  version_reviews: byProject, wishes: byProject, live_versions: byProject, plan_switches: byProject, eval_runs: `(${byProject} OR run_by IN (${PEOPLE}))`, other_ai_calls: byPerson, brain_questions: byPerson, app_grants: byCompany, project_members: `project_id IN (${MINE})`,
  requests: byCompany, notices: `(${byCompany} OR ${byProject})`, quotas: byCompany, allowed_hosts: byCompany, company_settings: byCompany, api_money: byCompany, app_failures: byCompany, matters: `(${byCompany} AND kind = 'report')`, projects: byCompany,
  company_agents: byCompany, app_agent_calls: byCompany, agent_run_steps: `run_id IN (SELECT id FROM agent_runs WHERE ${byCompany})`, agent_runs: byCompany, company_reads_notes: byCompany, made_tools: byCompany, made_versions: byCompany, made_approvals: byCompany, made_results: byCompany, made_runs: byCompany, // the app's own agents, as this company switched and used them
  sessions: byPerson, // of somebody who came in with a password. The owner's own session goes on, and nobody's shoes are on any more
  users: null, companies: null, audit_log: null, // clearLab says what becomes of them
  app_agent_versions: null, app_agent_sets: null, app_agent_set_uses: null, app_agent_set_draft: null, app_agent_stops: null, app_agent_measures: null, app_agent_measure_cells: null, app_agent_tries: null, app_agent_try_turns: null, app_agent_cases: null, app_subagents: null, // one set for the whole app, tried and measured by its owner
  ai_connections: null, ai_events: null, ai_operator_codes: null, ai_operators: null, operators: null, // the owner's sign-ins, and who is joined to them (ai/)
  lab_link: null, lab_link_versions: null, lab_link_refusals: null, lab_link_withdrawn: null, lab_link_events: null, app_agent_teams: null, // the link of the app's owner to an Agent Lab (appAgents/link/): no company's
  lab_marks: null, app_starts: null, trouble_marks: null, backups: null, app_ai: null, settings: null, schema_version: null, // the owner's and the app's own
};

/** the files that carry the id of a job, a file that was given, a try or a project of a company; its project folders are for who asks (the room: clearLab, a company that is deleted: companyDelete.ts) */
export type Ids = { jobs: string[]; uploads: string[]; tries: string[]; projects: string[]; systems: string[] };
export function idsOf(db: Db, company: string): Ids {
  const list = (sql: string) => (db.prepare(sql).all({ c: company }) as { id: string | number }[]).map((r) => String(r.id));
  return { jobs: list(JOBS), uploads: list(`SELECT id FROM uploads WHERE ${byProject}`), tries: list(`SELECT id FROM tool_tries WHERE ${byProject}`), projects: list(MINE), systems: list('SELECT id FROM connectors WHERE company_id = :c') };
}
export function dropFiles(config: Config, ids: Ids, company: string): void {
  const rm = (...at: string[]) => fs.rmSync(path.join(config.dataDir, ...at), { recursive: true, force: true }), plain = (list: string[]) => list.filter((x) => /^[\w-]+$/.test(x));
  for (const j of plain(ids.jobs)) { rm('outputs', j); rm('work', j); }
  for (const u of plain(ids.uploads)) rm('uploads', u);
  for (const t of plain(ids.tries)) rm('tries', t);
  for (const dir of ['compare', 'allowed']) if (fs.existsSync(path.join(config.dataDir, dir))) for (const f of fs.readdirSync(path.join(config.dataDir, dir))) if (ids.projects.some((p) => (f.startsWith(`${p}-v`) && /^-v\w+-v\w+\.json$/.test(f.slice(p.length))) || f.startsWith(`${p}.`))) rm(dir, f);
  for (const name of secretNames(config)) if (name.includes(`:${company}:`) || ids.systems.includes(name.replace('connector:', ''))) keepSecret(config, name, null);
}
