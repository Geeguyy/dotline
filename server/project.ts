// A project is a folder of files people write and approve: its map, workflow versions, Brain notes and test cases.
import fs from 'node:fs';
import path from 'node:path';
import { COMPANY_DIR, FIRST_COMPANY } from './companies.ts';
import { readMadeCases } from './publish.ts';
import { Refusal } from './util.ts';

// mapStep: the optional step of the map this belongs to; it runs only in a version that turns that step on (versions.ts stepOn)
export type FlowStep = {
  id: string; name: string;
  kind: string;           // one of KINDS in steps/kinds.ts
  onlyWhen?: string;      // something the version turns on, or a mark a step before it sets
  mapStep?: string;
  strictMapStep?: string; // a drafting step: the map's strict way, used for a risky message when the version turns it on
};

/** the workflow of a project that is made on the pages */
export const MADE_WORKFLOW = 'main';

export type Project = {
  id: string;
  name: string;
  about: string;
  goal: string; // what it is for in the maker's own words, whole; about is its one line
  kind: 'workflow' | 'app'; // what is being built, chosen when the project is made; a project from before the choice is a workflow
  dir: string;
  order: number;
  owner: string;                        // username, used to seed the projects table
  company: string;                      // the company it belongs to (project.json "company"; none = the first company)
  members: Record<string, 'builder' | 'user'>; // username → role, used to seed project_members
  hasWorkflow: boolean;                 // a project may have only a Brain so far
  made: boolean;                        // its workflow is drawn on the pages: every version carries its own steps, form and notes (publish.ts)
  hasMap: boolean;                      // a map.json: the engineer's map can be shown (even with no workflow to run here)
  workflowId: string;
  workflowDir: string;
  brainDir: string;
  casesFile: string;
  recordedDir: string;
  mediaDir: string;
  home: boolean;                        // a folder of the Projects folder: the app writes and moves there. The second place, and the app on 8982: false
};

const readJson = <T>(file: string): T => JSON.parse(fs.readFileSync(file, 'utf8')) as T;

// a file somebody edits by hand may be broken at any moment. The list of projects is read on every request, so what was found is kept until the file changes
const looked = new Map<string, { stamp: string; ok: boolean }>();
/** is there a JSON object in this file? */
export function isJson(file: string): boolean {
  const stat = fs.statSync(file, { throwIfNoEntry: false });
  if (!stat?.isFile()) return false;
  const stamp = `${stat.ino} ${stat.mtimeMs} ${stat.size}`, known = looked.get(file);
  if (known?.stamp === stamp) return known.ok;
  let ok = false;
  try { const value = readJson<unknown>(file); ok = Boolean(value) && typeof value === 'object'; } catch { /* broken: not one */ }
  looked.set(file, { stamp, ok });
  return ok;
}

/** the format of a project folder this app reads and writes. A folder or a file that says a higher one was made by a newer Touchstone: it is named, not opened */
export const FORMAT = 1;
export const NEWER = 'ทำจาก dotline รุ่นใหม่กว่า อัปเดตแอปก่อนจึงจะเปิดได้';
export const isNewer = (value: { formatVersion?: unknown }): boolean => value.formatVersion !== undefined && !(Number(value.formatVersion) <= FORMAT);
export const PROJECT_ID = /^[a-z0-9][a-z0-9-]{1,39}$/;

/** strict: a folder of the Projects folder, which anybody may copy in by hand. A link in it to another place is then no part of the project */
export function loadProject(projectsDir: string, id: string, strict = false): Project {
  // the id comes from a URL: only plain names, never "../"
  if (!/^[a-z0-9-]+$/.test(id)) throw new Refusal('ไม่พบโปรเจกต์นี้', 404);
  const dir = path.join(projectsDir, id);
  if (!fs.existsSync(path.join(dir, 'project.json'))) throw new Refusal('ไม่พบโปรเจกต์นี้', 404);
  const info = readJson<{ name: string; about: string; kind?: string; goal?: string; workflow?: string; order?: number; owner?: string; company?: string; members?: Record<string, 'builder' | 'user'> }>(path.join(dir, 'project.json'));
  const part = (name: string) => path.join(dir, strict && isLink(path.join(dir, name)) ? '.left-out' : name);
  const workflow = typeof info.workflow === 'string' && /^[\w-]+$/.test(info.workflow) ? info.workflow : '';
  const workflowDir = path.join(part('workflows'), workflow);
  return {
    id,
    name: info.name,
    about: String(info.about ?? ''),
    goal: String(info.goal ?? ''),
    kind: info.kind === 'app' ? 'app' : 'workflow',
    dir,
    order: Number.isFinite(info.order) ? Number(info.order) : 99,
    owner: String(info.owner ?? ''),
    company: String(info.company ?? FIRST_COMPANY),
    members: info.members ?? {},
    hasWorkflow: Boolean(workflow) && isJson(path.join(workflowDir, 'flow.json')),
    made: workflow === MADE_WORKFLOW && isJson(path.join(workflowDir, 'flow.json')),
    hasMap: isJson(part('map.json')),
    workflowId: workflow,
    workflowDir,
    brainDir: part('brain'),
    casesFile: workflow === MADE_WORKFLOW ? path.join(part('draft'), 'cases.json') : path.join(part('evals'), workflow, 'cases.json'),
    recordedDir: part('recorded'),
    mediaDir: part('media'),
    home: strict,
  };
}
export const isLink = (file: string): boolean => fs.lstatSync(file, { throwIfNoEntry: false })?.isSymbolicLink() ?? false;

/** a folder that is not opened as a project, and why, for the admin of its company (what no file says is of the first company) */
export type LeftOut = { name: string; reason: string; company: string };

/** why this folder is no project, or null */
function whyNotProject(dir: string, name: string, strict: boolean): { reason: string; company: string } | null {
  const folder = path.join(dir, name), file = path.join(folder, 'project.json');
  let info: Record<string, unknown> | null = null;
  try { info = readJson(file); } catch { /* said below */ }
  const company = typeof info?.company === 'string' ? info.company : FIRST_COMPANY;
  const no = (reason: string) => ({ reason, company });
  if (strict && (isLink(folder) || isLink(file))) return no('เป็นลิงก์ไปที่อื่น แอปเปิดเฉพาะโฟลเดอร์จริง คัดลอกโฟลเดอร์มาวางแทน');
  if (strict ? !PROJECT_ID.test(name) : !/^[a-z0-9-]+$/.test(name)) return no('ชื่อโฟลเดอร์ใช้ไม่ได้ เปลี่ยนชื่อโฟลเดอร์เป็น a-z 0-9 และ - ยาว 2–40 ตัว');
  if (!fs.existsSync(file)) return no('ไม่มีไฟล์ project.json ในโฟลเดอร์นี้');
  if (!info || typeof info !== 'object' || Array.isArray(info)) return no('อ่าน project.json ไม่ออก น่าจะมีเครื่องหมายเกินหรือขาด');
  if (isNewer(info)) return no(NEWER);
  if (typeof info.name !== 'string' || !info.name.trim()) return no('project.json ไม่มีชื่อโปรเจกต์ (ช่อง name)');
  if (info.members !== undefined && (!info.members || typeof info.members !== 'object')) return no('ช่อง members ใน project.json เขียนไม่ถูก');
  return null;
}

/** every project folder of every place given, in the order project.json gives (an id already taken is skipped), and the folders that are none. home: the Projects folder of the latest app */
export function scanProjects(projectsDirs: string[], home: string | string[] | null = null): { projects: Project[]; leftOut: LeftOut[] } {
  const projects: Project[] = [], leftOut: LeftOut[] = [], homes = [home].flat();
  for (const dir of projectsDirs) {
    if (!fs.existsSync(dir)) continue;
    for (const name of fs.readdirSync(dir).sort()) {
      // hidden ones and plain files are nobody's project
      if (name.startsWith('.') || (name === COMPANY_DIR && !homes.includes(dir)) || !(fs.statSync(path.join(dir, name), { throwIfNoEntry: false })?.isDirectory() || isLink(path.join(dir, name)))) continue;
      const strict = homes.includes(dir), why = whyNotProject(dir, name, strict);
      if (why) leftOut.push({ name, ...why });
      else if (!projects.some((p) => p.id === name)) projects.push(loadProject(dir, name, strict));
    }
  }
  return { projects: projects.sort((a, b) => a.order - b.order || a.id.localeCompare(b.id)), leftOut };
}
export const listProjects = (projectsDirs: string[]): Project[] => scanProjects(projectsDirs).projects;

/** pages that need a workflow say so plainly on a project that has only a Brain */
export function requireWorkflow(project: Project): void {
  if (!project.hasWorkflow) throw new Refusal('โปรเจกต์นี้ยังไม่มี workflow มีแค่ Brain', 404);
}

/** the workflow's steps come from its flow.json, so the runner holds no project name */
/** the mark of a job: with {by} in it, it names whoever said the last yes. unheard: a sound or clip that was not played to its end on the page before that yes, and the mark says so instead */
export const markOf = (flow: Pick<Flow, 'mark'>, by: string | null = null, unheard: 'ฟัง' | 'ดู' | null = null): string | null => (!flow.mark ? null : !flow.mark.includes('{by}') ? flow.mark : !by ? 'ร่าง ยังไม่มีคนผ่าน' : unheard ? `ยังไม่ได้${unheard}ครบ ผ่านโดย ${by}` : flow.mark.replace('{by}', by));
export type Flow = { name: string; about: string; steps: FlowStep[]; mark?: string /* words that stand wherever a file of its jobs is shown (local/); {by}: whoever passed the job (markOf) */ };
export function readFlow(project: Project): Flow {
  return readJson(path.join(project.workflowDir, 'flow.json'));
}

/** the steps as this version has them: a version made on the pages carries its own, so a past one opens as it was; the ones from before that share the file of the workflow */
export const flowOf = (project: Project, version: { flow?: Flow }): Flow => version.flow ?? readFlow(project);

/** null: a project may have a workflow and no map yet (one just made) */
export function readMap(project: Project): unknown {
  if (!project.hasMap) return null;
  return readJson(path.join(project.dir, 'map.json'));
}

// a case checks the AI check on a reply a person already judged (no step), or one step that decides by itself:
//   step 'info'  expect 'complete' | 'ask'       step 'risk'  expect 'normal' | 'high'
// a version that does not run that step skips the case (it is left out of the result, not counted as right)
export type TestCase = { id: string; name: string; message: string; reply?: string; step?: 'info' | 'risk'; expect: 'pass' | 'reject' | 'complete' | 'ask' | 'normal' | 'high';
  // of a project made on the pages (publish.ts): the whole workflow runs on what was filled in, and code looks for these words in the answer; with a reply, only its checks look at that reply
  input?: Record<string, string>; must?: string[]; not?: string[]; mark?: string;
  important?: boolean }; // what the version in use does right here, the next one must too (important.ts)

/** ready-made customer messages for the admin's Playground; case: the test case of the same kind, whose right answer the guess is held against. None is fine */
export type Story = { id: string; name: string; message: string; case: string };
export function readStories(project: Project): Story[] {
  const file = path.join(path.dirname(project.casesFile), 'stories.json');
  return isJson(file) ? readJson(file) : [];
}

export function readCases(project: Project): TestCase[] {
  if (project.made || !project.hasWorkflow) return readMadeCases(project);
  // edited by hand and broken: the pages of tests say it, and the others go on
  if (!isJson(project.casesFile)) throw new Refusal(`อ่านเคสทดสอบของ "${project.name}" ไม่ออก ไฟล์เคสหายหรือเขียนผิด แก้ไฟล์แล้วเปิดหน้านี้อีกครั้ง`, 409);
  return readJson(project.casesFile);
}
