// Settings of this machine, read from local/config.json (git does not keep it).
// Nothing secret is in the repo: the Claude and Codex sign-ins are only paths to their files, API keys only env variables.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { firstStart } from './samples.ts';
import { setting } from './env.ts';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// the machine's default way to the AI; a person may choose another per question (server/llm.ts). 'api' is the old name of 'claude-api'
export type LlmMode = 'recorded' | 'stand-in' | 'claude-local' | 'codex-local' | 'api' | 'claude-api' | 'openai-api';

export type Config = {
  port: number;
  dataDir: string;          // SQL file lives here
  localDir: string;         // trial passwords, Claude's working folder
  projectsDir: string;
  privateProjectsDir: string | null; // projects kept outside the repo, on this machine only (local/config.json)
  llmMode: LlmMode;
  madeMode: LlmMode;        // the way a workflow made on the pages asks, until its company has a way of its own: the stand-in (ai/standIn.ts)
  claudeBin: string;
  claudeTokenFile: string | null; // a token made with "claude setup-token", kept outside the repo
  codexBin: string;
  codexHome: string | null;       // the Codex account folder (CODEX_HOME) from "codex login"; the app never opens its files
  claudeApiBase: string;          // tests point these two at a pretend server
  openaiApiBase: string;
  recordAnswers: boolean;   // save real AI answers so tests and strangers can replay them
  latest: boolean;          // this is the copy with the newest pages (node server/latest.ts); the web pages ask me.latest
  environment: 'preview' | 'production'; // what the app says it is. It is a preview and nothing sets it otherwise; tests do, to prove what production refuses (releasePolicy.ts)
  trialLogin: boolean;      // "เข้าดูเป็น ..." buttons with no password: only on this machine, only when local/config.json turns it on
  setup: boolean;           // an empty data folder, or DOTLINE_SETUP=on: a fresh install begins with nobody and nothing made up in it, and the first person makes their own account (setup.ts)
  aiTimeoutMs: number;      // one AI call in a job may take this long; then it counts as one failed try (server/queue.ts)
  samples: boolean;         // the latest app copies the sample projects to the Projects folder, each once; false: it starts with no project
  realCallShare: number | null; // how many calls each account of this machine may make in all, for this data folder (ai/realCalls.ts); null: none
  realCallShares: { claude?: number | null; codex?: number | null }; // the number of one provider, when it was given its own: it goes before realCallShare
  accountTrial: boolean;    // the one who opened the app lets the made-up people of a trial use the account of this machine (llm.ts); else nobody of a company ever does
  aiOperator: 'own' | 'test' | null; // the sign-ins of AI Connection may be used, and by one engineer joined to the owner (ai/connection.ts, ai/operator.ts). own: an install begun with setup, whose one person holds both roles; test: an app started for a test; null: closed, as in the samples
  // ----- M2: scripts of a project on this machine (local/) -----
  aiDir: string | null;     // the folder of the sign-ins of AI Connection, when it is that of another copy of this app on this machine (DOTLINE_AI_DIR): its kept sign-in is joined, and no sign-in is begun there. null: <localDir>/ai
  pretendAi: boolean; // the programs of the AI on this start are pretend ones, for a test: the pages say so
  localScripts: boolean;    // off unless local/config.json says "localScripts": true
  runners: Partial<Record<string, string>>; // where the programs are that may run one, "runners": { "ffmpeg": "/…" }: never taken from a project or from PATH
  neverRead: string[];      // places on this machine no script may read, beside those closed for every machine (local/box.ts)
  leastFree: number;        // bytes: with less room on the disk no job of the machine begins
  recordingsDir: string;    // recorded Brain answers that come with the app, and in one folder per company its own (brainStore.ts)
  // ----- made tools (made/): Python an agent wrote, in the strict box -----
  madeTools: { on: boolean; python: string | null; programs: Partial<Record<'ffmpeg' | 'ffprobe', string>> }; // off unless local/config.json says "madeTools": { "on": true, "python": "/…", "programs": { … } }
};

/** what the machine's own config says of made tools: anything but an absolute path is no path, and anything but true is off */
function madeOf(x: unknown): Config['madeTools'] {
  const m = x && typeof x === 'object' ? x as Record<string, unknown> : {}, abs = (v: unknown): v is string => typeof v === 'string' && path.isAbsolute(v);
  const programs = m.programs && typeof m.programs === 'object' ? m.programs as Record<string, unknown> : {};
  return { on: m.on === true, python: abs(m.python) ? m.python : null, programs: Object.fromEntries((['ffmpeg', 'ffprobe'] as const).flatMap((n) => (abs(programs[n]) ? [[n, programs[n]]] : []))) };
}

/** a setting that names no folder stops the start: going on would quietly use another sign-in than the one that was meant */
function aiDirOf(said: string | undefined): string | null {
  if (!said) return null;
  if (!path.isAbsolute(said) || !fs.existsSync(said)) throw new Error('DOTLINE_AI_DIR must be the whole path of a folder that is there.');
  return path.resolve(said);
}

const MODES: LlmMode[] = ['recorded', 'stand-in', 'claude-local', 'codex-local', 'api', 'claude-api', 'openai-api'];

/** a number of calls, or none: what cannot be read gives none */
const callsIn = (given: string | undefined): number | null => (/^\d+$/.test(given ?? '') ? Number(given) : null);

/** the names of the database, the newest first: a new data folder gets the first, one that has another keeps it */
export const DB_NAMES = ['dotline.db', 'touchstone.db', 'workshop.db'];
const HOME = 'dotline', OLDER_HOME = 'Touchstone';
const begun = (dataDir: string): boolean => DB_NAMES.some((f) => fs.existsSync(path.join(dataDir, f)));
/** the folder of the app in the person's home. Who has one from before the app was called dotline goes on there, and nothing of it is moved */
function homeFolder(): string {
  const now = path.join(os.homedir(), HOME), older = path.join(os.homedir(), OLDER_HOME);
  return !begun(path.join(now, 'Data')) && ['Data', 'Projects', 'Older'].some((d) => fs.existsSync(path.join(older, d))) ? older : now;
}
/** where config.json of this machine lies when nobody named a place: beside the data, never in the folder of the code. A test reads none of the person's own */
const settingsHome = (): string => (inTest() ? path.join(os.tmpdir(), 'dotline-no-settings') : path.join(setting('DATA_DIR') ?? path.join(homeFolder(), 'Data'), 'local'));
export function loadConfig(overrides: Partial<Config> = {}): Config {
  const localDir = overrides.localDir ?? setting('LOCAL_DIR') ?? settingsHome();
  let file: Record<string, unknown> = {};
  try {
    file = JSON.parse(fs.readFileSync(path.join(localDir, 'config.json'), 'utf8'));
  } catch {
    // no local config: everything stays on its safe default (recorded answers, no real AI)
  }
  const mode = String(setting('LLM') ?? file.llmMode ?? 'recorded') as LlmMode;
  return {
    port: Number(setting('PORT') ?? file.port ?? 8982),
    // a second copy of the app (a preview, a check) can keep its data and projects elsewhere
    dataDir: setting('DATA_DIR') ?? path.join(homeFolder(), 'Older', 'data'),
    localDir,
    projectsDir: setting('PROJECTS_DIR') ?? path.join(homeFolder(), 'Older', 'projects'),
    privateProjectsDir: setting('PRIVATE_PROJECTS_DIR') ?? (typeof file.privateProjectsDir === 'string' ? file.privateProjectsDir : null),
    llmMode: MODES.includes(mode) ? mode : 'recorded',
    madeMode: MODES.includes(setting('LLM') as LlmMode) ? setting('LLM') as LlmMode : 'stand-in',
    claudeBin: String(file.claudeBin ?? 'claude'),
    claudeTokenFile: typeof file.claudeTokenFile === 'string' ? file.claudeTokenFile : null,
    codexBin: String(file.codexBin ?? 'codex'),
    codexHome: typeof file.codexHome === 'string' ? file.codexHome : null,
    claudeApiBase: 'https://api.anthropic.com',
    openaiApiBase: 'https://api.openai.com',
    recordAnswers: setting('RECORD') === '1',
    latest: false,
    environment: 'preview',
    trialLogin: file.trialLogin === true,
    setup: false,
    aiTimeoutMs: Number(file.aiTimeoutMs ?? 120_000),
    samples: setting('SAMPLES') !== undefined ? setting('SAMPLES') !== '0' : file.samples !== false,
    realCallShare: callsIn(setting('REAL_CALL_SHARE')),
    realCallShares: Object.fromEntries((['claude', 'codex'] as const).flatMap((b) => { const own = setting(`REAL_CALL_SHARE_${b.toUpperCase()}`); return own === undefined ? [] : [[b, callsIn(own)]]; })),
    accountTrial: setting('REAL_CALL_TRIAL') === '1',
    aiOperator: setting('AI_OPERATOR') === 'test' ? 'test' : null,
    aiDir: aiDirOf(setting('AI_DIR')),
    pretendAi: file.pretendAi === true,
    localScripts: file.localScripts === true,
    runners: file.runners && typeof file.runners === 'object' ? Object.fromEntries(Object.entries(file.runners).filter(([, v]) => typeof v === 'string')) as Record<string, string> : {},
    neverRead: Array.isArray(file.neverRead) ? file.neverRead.filter((p): p is string => typeof p === 'string' && path.isAbsolute(p)) : [],
    leastFree: 5 * 1024 ** 3,
    recordingsDir: setting('RECORDINGS_DIR') ?? path.join(ROOT, 'recorded'),
    madeTools: madeOf(file.madeTools),
    ...overrides,
  };
}

export const LATEST_PORT = 8983;

// ---------- where the data and the projects of the latest app are ----------
/** is this a test? Asked before anything points at the person's own folder: node --test says it itself, a test file started alone by its name */
const inTest = (): boolean => Boolean(process.env.NODE_TEST_CONTEXT) || /\.test\.[cm]?[jt]s$/.test(process.argv[1] ?? '');
/** a test never reaches the folder with somebody's real projects, whatever HOME or a setting says */
function guarded(dir: string): string {
  const asked = path.resolve(dir), real = [HOME, OLDER_HOME].map((n) => path.join(os.userInfo().homedir, n));
  if (inTest() && real.some((r) => `${asked}${path.sep}`.toLowerCase().startsWith(`${r}${path.sep}`.toLowerCase()))) throw new Error(`a test must not use the real projects folder (${asked}): set DOTLINE_PROJECTS_DIR or dataDir`);
  return dir;
}
/** ~/dotline/Projects, or "projectsHome" of local/config.json: only when nobody named another place, and never in a test */
function projectsHome(file: Record<string, unknown>): string {
  if (inTest()) throw new Error('a test must say where its projects are: set DOTLINE_PROJECTS_DIR or dataDir');
  return typeof file.projectsHome === 'string' ? path.resolve(file.projectsHome.replace(/^~(?=\/|$)/, os.homedir())) : path.join(homeFolder(), 'Projects');
}

/** lies in the local/ of an install that began with setup: no later start brings the made-up companies and the sign-in without a password into it */
const OWN = 'own-install';

/**
 * The latest app (server/latest.ts): the same code and the same local/config.json, but nothing it writes is shared with the
 * app on 8982: its own database, passwords file and AI working folder. Its projects are files of the person, in a folder of their own outside
 * the code (~/dotline/Projects), and so is its data (~/dotline/Data). A copy that was given a data folder keeps them there, apart from the real ones.
 * It starts on recorded answers; the guards of the AI ways are the same.
 */
export function loadLatestConfig(overrides: Partial<Config> = {}): Config {
  const base = loadConfig();
  const apart = overrides.dataDir ?? setting('DATA_DIR');
  const dataDir = apart ?? guarded(path.join(homeFolder(), 'Data')); // outside the folder of the code: git never sees it, and a new copy of the code opens the same data
  if (!apart && `${path.resolve(dataDir)}${path.sep}`.toLowerCase().startsWith(`${ROOT}${path.sep}`.toLowerCase())) throw new Error(`The code of dotline lies in ${ROOT}, where your data would go: it would be lost with that folder. Rename or move the folder of the code, or set DOTLINE_DATA_DIR to a folder outside it.`);
  let file: Record<string, unknown> = {};
  try {
    file = JSON.parse(fs.readFileSync(path.join(base.localDir, 'config.json'), 'utf8'));
  } catch {
    // no local config: every place is its default
  }
  const samplesAsked = (setting('SAMPLES') ?? '0') !== '0' || file.samples === true;
  const setup = setting('SETUP') === 'on' || (overrides.samples === undefined && (begun(dataDir) ? fs.existsSync(path.join(dataDir, 'local', OWN)) : !samplesAsked)); // code that says itself whether it wants the samples (a test, a script) is not asked again
  const own = setting('PRIVATE_PROJECTS_DIR') ?? file.latestPrivateProjectsDir;
  return {
    ...base,
    port: Number(setting('PORT') ?? LATEST_PORT),
    dataDir,
    localDir: path.join(dataDir, 'local'),
    privateProjectsDir: typeof own === 'string' ? own : null,
    llmMode: 'recorded',
    recordAnswers: false,
    trialLogin: setting('TRIAL_LOGIN') !== 'off', // off: everybody signs in with a password
    latest: true,
    ...(setup ? { setup: true, trialLogin: false, samples: false } : {}),
    ...(setup && !setting('AI_OPERATOR') ? { aiOperator: 'own' as const } : {}), // the person's own computer, own program and own sign-in; "off" closes it
    ...overrides,
    projectsDir: guarded(overrides.projectsDir ?? (overrides.dataDir ? path.join(dataDir, 'projects') : setting('PROJECTS_DIR')) ?? (apart ? path.join(dataDir, 'projects') : projectsHome(file))),
  };
}

/** what comes with the app is copied once, projects (samples.ts) and recorded answers; what was made or changed here is never written over */
export function seedLatest(config: Config): void {
  if (config.setup && !begun(config.dataDir)) { fs.mkdirSync(config.localDir, { recursive: true, mode: 0o700 }); fs.writeFileSync(path.join(config.localDir, OWN), ''); }
  firstStart(config);
  fs.cpSync(config.recordingsDir, path.join(config.localDir, 'recorded'), { recursive: true, force: false }); // read there once private projects are set (brainStore.ts)
}
