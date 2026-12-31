// Workflow versions are files that are written once and never changed.
// A version carries a copy of the Brain notes it was made with, so an old version always behaves the same.
import fs from 'node:fs';
import path from 'node:path';
import { listNotes } from './brain.ts';
import { Refusal, nowIso, sha16 } from './util.ts';
import { flowOf, isJson, MADE_WORKFLOW, readCases, type Flow, type Project, type TestCase } from './project.ts';
import type { Route } from './ai/types.ts';
import type { Db } from './db.ts';

export type WorkflowConfig = {
  prompt: string;
  banned: string[];
  maxLength: number;
  aiCheck: boolean;
  aiRule: string;
  model: string;
  effort: 'low' | 'medium' | 'high';
  // the AI chosen for each AI step on the map; left out = the machine's default way with model and effort above
  ai?: Partial<Record<AiStep, StepAi>>;
  // ----- from v3 on; a version without them runs as it always did -----
  steps?: Record<string, boolean>;   // which optional steps of the map this version runs: 'S2', 'S3', 'S4/strict'
  infoRules?: InfoRule[];            // S2: what a message about a topic must have, and the question when it does not
  riskWords?: string[];              // S3: words that send a message the strict way, decided by code with no AI
  calmWords?: string[];              // S3: words of a plain question, decided by code; anything else the AI decides
  strictPrompt?: string;             // S4 strict way: added to the drafting orders
  strictRule?: string;               // S4 strict way: added to the AI check's rule
  cite?: boolean;                    // the draft says which policy each sentence came from, and code checks it is real
  maxRounds?: number;                // how many drafts a job may have before only "approve" or "edit it yourself" stay; read it with maxRoundsOf
  agents?: Record<string, number>;   // which version of the app's own agents its steps ask (appAgents/door.ts pinOf): judge, risk. One that is not named is version 1
};

/** when the message talks about one of `when` and nothing in it matches `has`, ask the customer `ask` */
export type InfoRule = { when: string[]; has: string; ask: string };

export type AiStep = 'draft' | 'judge';
export type StepAi = { brand: Route['brand']; way: Route['way']; model: string; effort: string };

export type FormField = { id: string; name: string; kind: 'text' | 'long' | 'number' | 'choice' | 'file'; accept?: 'image' | 'video' | 'sound' | 'table'; must?: boolean; help?: string; max?: number; min?: number; options?: [string, string][]; default?: string; drawn?: true /* a picture or clip the page draws by itself (steps/drawn.ts): nobody chooses a file */ };
export type Form = { schema: number; fields: FormField[] };

export type Version = {
  id: string;
  createdAt: string;
  createdBy: string;
  basedOn: string | null;
  why: string;
  config: WorkflowConfig;
  notes: Record<string, { hash: string; text: string }>;
  // ----- in one made on the pages (publish.ts), and in one of before that was made again with its own steps -----
  formatVersion?: 2;
  schemaVersion?: number; // one more when somebody who has only the old form can no longer be served
  flow?: Flow;            // its own steps; left out: the flow.json of its workflow
  form?: Form;            // what an employee fills in; left out: one message
  print?: string;         // of what it was made from: the same draft is not kept twice
};

/** version '' = none yet: a project just made has a first draft, and no version real jobs may use until an admin sets one */
export type Live = { version: string; setBy: string; setAt: string; previous: string | null; trial?: boolean }; // trial: in use though no real AI has answered its tests

const versionNumber = (id: string): number => Number(id.slice(1));

const versionFiles = (workflowDir: string): string[] => fs.readdirSync(workflowDir).filter((f) => /^v\d+\.json$/.test(f));

export function listVersions(workflowDir: string): Version[] {
  return versionFiles(workflowDir)
    .filter((f) => isJson(path.join(workflowDir, f))) // one broken by hand is left out; the others work on
    .map((f) => JSON.parse(fs.readFileSync(path.join(workflowDir, f), 'utf8')) as Version)
    .filter((v) => v.config && typeof v.config === 'object' && v.notes)
    .sort((a, b) => versionNumber(a.id) - versionNumber(b.id));
}

/** the copy of a draft that a test session runs (studio/sessions.ts): beside the workflows of its project and in no list, for it is no release */
export const SESSION = /^S-[A-Z0-9]+$/, trialFile = (workflowDir: string, id: string): string => path.join(path.dirname(workflowDir), 'trials', `${id}.json`);
/** the project as a job of a session sees it: with one workflow, also when nothing of it was ever released. Any other version: the project as it is */
export const forTrial = <T extends Project>(project: T, version: string | null | undefined): T => (version && SESSION.test(version) ? { ...project, hasWorkflow: true, made: true, workflowId: MADE_WORKFLOW, workflowDir: path.join(project.dir, 'workflows', MADE_WORKFLOW) } : project);
export function getVersion(workflowDir: string, id: string): Version {
  if (SESSION.test(id) && isJson(trialFile(workflowDir, id))) return JSON.parse(fs.readFileSync(trialFile(workflowDir, id), 'utf8')) as Version;
  const version = listVersions(workflowDir).find((v) => v.id === id);
  if (!version) throw new Refusal(`ไม่พบรุ่น ${id}`, 404);
  return version;
}

/** which project and workflow a workflow folder is (projects/<project>/workflows/<workflow>) */
const liveKey = (workflowDir: string) => ({ project: path.basename(path.dirname(path.dirname(workflowDir))), workflow: path.basename(workflowDir) });

/**
 * The version real jobs use, kept in SQL (live_versions): only an admin, or in the latest app the owner of the project, changes it, in the app, and each change is logged.
 * live.json is read once, the first time, as the starting value; editing that file afterwards changes nothing.
 */
export function getLive(db: Db, workflowDir: string): Live {
  const { project, workflow } = liveKey(workflowDir);
  const read = () => { const row = db.prepare('SELECT version, set_by AS setBy, set_at AS setAt, previous, trial FROM live_versions WHERE project = ? AND workflow = ?').get(project, workflow) as (Omit<Live, 'trial'> & { trial: 0 | 1 }) | undefined; if (!row) return undefined; const { trial, ...live } = row; return { ...live, ...(trial ? { trial: true } : {}) }; };
  const found = read();
  if (found) return found;
  const start = isJson(path.join(workflowDir, 'live.json')) ? JSON.parse(fs.readFileSync(path.join(workflowDir, 'live.json'), 'utf8')) as Live : null;
  if (typeof start?.version !== 'string') return { version: '', setBy: '', setAt: '', previous: null };
  db.prepare('INSERT OR IGNORE INTO live_versions (project, workflow, version, set_by, set_at, previous) VALUES (?, ?, ?, ?, ?, ?)')
    .run(project, workflow, start.version, String(start.setBy ?? ''), String(start.setAt ?? ''), start.previous ?? null);
  return { ...(read() as Live) };
}

/**
 * SQL, for a query on jobs: the version a job is tied to, NULL while its first round has not finished (it then takes the one in use).
 * A trial job has the one it was sent with; a real job the one of its latest finished round, or of the round running now,
 * so another version set live, a restart or a roll back never changes a job half way. The rounds say it themselves: nothing extra is kept.
 */
export const VERSION_OF_JOB = `COALESCE(jobs.pinned_version, (SELECT runs.version FROM runs WHERE runs.job_id = jobs.id AND runs.state IN ('done', 'running') ORDER BY runs.round DESC LIMIT 1))`;

/** the version to show and to build on when nobody named one: the one in use, or the newest draft before the first is set live */
export const workingVersion = (db: Db, workflowDir: string): string => getLive(db, workflowDir).version || (listVersions(workflowDir).at(-1)?.id ?? '');

const EDITABLE: (keyof WorkflowConfig)[] = ['prompt', 'banned', 'maxLength', 'aiCheck', 'aiRule', 'model', 'effort', 'ai',
  'steps', 'infoRules', 'riskWords', 'calmWords', 'strictPrompt', 'strictRule', 'cite', 'maxRounds', 'agents'];

/** drafts per job for every version whose file does not say (v1, v2, a project just made) */
export const DEFAULT_MAX_ROUNDS = 3;
export const maxRoundsOf = (config: WorkflowConfig): number => config.maxRounds ?? DEFAULT_MAX_ROUNDS;

/** an optional step of the map runs only in a version that turns it on */
export const stepOn = (config: WorkflowConfig, target: string): boolean => config.steps?.[target] === true;

/**
 * Which AI one step asks: the one chosen for it on the map, or (versions made before that choice existed)
 * the version's model and effort on the machine's default way. The AI check always ran at effort low.
 */
export function aiFor(config: WorkflowConfig, step: AiStep): { model: string; effort: string; route?: Route } {
  const chosen = config.ai?.[step];
  if (chosen) return { model: chosen.model, effort: chosen.effort, route: { brand: chosen.brand, way: chosen.way } };
  return { model: config.model, effort: step === 'judge' ? 'low' : config.effort };
}

/** a new version = an old one + the changes + the Brain notes as they are now */
export function createVersion(
  workflowDir: string,
  brainDir: string,
  input: { basedOn: string; changes: Partial<WorkflowConfig>; why: string; by: string },
): Version {
  const base = getVersion(workflowDir, input.basedOn);
  if (!input.why.trim()) throw new Refusal('บอกเหตุผลของรุ่นใหม่ก่อน');
  const config = { ...base.config };
  for (const key of EDITABLE) {
    if (input.changes[key] !== undefined) (config as Record<string, unknown>)[key] = input.changes[key];
  }
  validateConfig(config);
  const current = listNotes(brainDir);
  const notes: Version['notes'] = {};
  for (const name of Object.keys(base.notes)) {
    const note = current.find((n) => n.name === name);
    if (!note) throw new Refusal(`โน้ต ${name} หายจาก Brain`);
    notes[name] = { hash: note.hash, text: note.body };
  }
  const next = Math.max(...versionFiles(workflowDir).map((f) => versionNumber(f.slice(0, -5)))) + 1;
  const version: Version = { id: `v${next}`, createdAt: nowIso(), createdBy: input.by, basedOn: base.id, why: input.why.trim(), ...(base.flow ? { formatVersion: base.formatVersion, flow: base.flow } : {}), config, notes };
  writeOnce(path.join(workflowDir, `${version.id}.json`), version);
  return version;
}

function validateConfig(config: WorkflowConfig): void {
  if (!config.prompt.trim()) throw new Refusal('คำสั่งร่างว่างไม่ได้');
  if (!Number.isInteger(config.maxLength) || config.maxLength < 50 || config.maxLength > 2000) throw new Refusal('ความยาวต้องอยู่ระหว่าง 50 ถึง 2000 ตัวอักษร');
  if (!Array.isArray(config.banned) || config.banned.some((w) => typeof w !== 'string')) throw new Refusal('คำต้องห้ามต้องเป็นรายการคำ');
  if (!['low', 'medium', 'high'].includes(config.effort)) throw new Refusal('effort ต้องเป็น low, medium หรือ high');
  for (const [step, ai] of Object.entries(config.ai ?? {})) {
    const ok = ['draft', 'judge'].includes(step) && ai && ['claude', 'codex'].includes(ai.brand) && ['account', 'api', 'recorded'].includes(ai.way)
      && typeof ai.model === 'string' && typeof ai.effort === 'string';
    if (!ok) throw new Refusal('ค่า AI ของขั้นไม่ครบ ต้องมี ยี่ห้อ ทาง model และ effort');
  }
  for (const rule of config.infoRules ?? []) {
    if (!Array.isArray(rule.when) || typeof rule.ask !== 'string' || !rule.ask.trim()) throw new Refusal('กฎข้อมูลครบไหมต้องมีคำที่ดู และคำถามกลับ');
    try { new RegExp(rule.has); } catch { throw new Refusal(`รูปแบบ "${rule.has}" ในกฎข้อมูลครบไหมอ่านไม่ออก`); }
  }
  if (Object.values(config.agents ?? {}).some((v) => !Number.isInteger(v) || v < 1)) throw new Refusal('รุ่นของ agent ของแอปต้องเป็นเลข');
  if (config.maxRounds !== undefined && (!Number.isInteger(config.maxRounds) || config.maxRounds < 1 || config.maxRounds > 10)) throw new Refusal('จำนวนรอบต้องอยู่ระหว่าง 1 ถึง 10');
}

/** "wx" makes the write fail if the file is already there: a version can never be overwritten */
export function writeOnce(file: string, data: unknown): void {
  try {
    fs.writeFileSync(file, JSON.stringify(data, null, 2) + '\n', { flag: 'wx' });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'EEXIST') throw new Refusal(`มี ${path.basename(file)} อยู่แล้ว รุ่นแก้ทับไม่ได้`, 409);
    throw error;
  }
}

// the code that decides a test case: the checks and every step (asking back, sorting risk, drafting, citing)
const STEPS_DIR = new URL('./steps/', import.meta.url);
const codeOf = (files: string[]) => [fs.readFileSync(new URL('./checks.ts', import.meta.url), 'utf8'), ...files.map((f) => fs.readFileSync(new URL(f, STEPS_DIR), 'utf8'))];
// a version from before it carried its own steps is decided by these four alone, so a test of it still holds when a kind of step is added
const DECIDING_CODE = asBefore(codeOf(['cite.ts', 'draft.ts', 'info.ts', 'risk.ts'])), ALL_CODE = codeOf(fs.readdirSync(STEPS_DIR).sort());

/**
 * The orders of the app's own agents left these files for agents/ (appAgents/shelf.ts) and nothing of what they decide changed: every question is the same, letter by letter (tests/appAgents.test.ts).
 * So a test that was passed before still holds: decidedBefore.json has the words the files had, and the print of the files that stand for them. Any other change in them, and what they say now counts again.
 */
function asBefore(now: string[]): string[] { const { standsFor, code } = JSON.parse(fs.readFileSync(new URL('./decidedBefore.json', import.meta.url), 'utf8')) as { standsFor: string; code: string[] }; return sha16(now) === standsFor ? code : now; }

/**
 * What a test result is about. If the version, its notes, the cases, the flow (which steps, in what order)
 * or the code that decides change, the fingerprint changes and an old pass no longer counts.
 */
export function fingerprint(version: Version, all: TestCase[], flow: unknown): string {
  const cases = all.map(({ important: _, ...c }) => c); // the mark of a case changes who may be let down, not what it asks
  return version.flow ? sha16(version.config, version.notes, cases, flow, version.form?.fields, ALL_CODE) : sha16(version.config, version.notes, cases, flow, DECIDING_CODE);
}

/** the same for a version of a project as its files are now */
export const printNow = (project: Project, version: Version): string => fingerprint(version, readCases(project), flowOf(project, version));

/** reviewId: the builder's request it came from; none for a roll back, or when the owner of the project set it live themselves */
export function writeLive(db: Db, workflowDir: string, live: Live, reviewId: number | null = null): void {
  const { project, workflow } = liveKey(workflowDir);
  db.prepare(`INSERT INTO live_versions (project, workflow, version, set_by, set_at, previous, review_id, trial) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(project, workflow) DO UPDATE SET version = excluded.version, set_by = excluded.set_by, set_at = excluded.set_at, previous = excluded.previous, review_id = excluded.review_id, trial = excluded.trial`)
    .run(project, workflow, live.version, live.setBy, live.setAt, live.previous ?? null, reviewId, live.trial ? 1 : 0);
}
