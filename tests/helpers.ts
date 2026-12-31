// Starts a real app on a free port with its own temporary database and a copy of the project files,
// so tests never touch the real data or the files in the repo.
import { createJob } from '../server/jobs.ts';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { startApp } from '../server/app.ts';
import { ROOT, type Config } from '../server/config.ts';
import type { AskRequest, AskResult, Llm } from '../server/llm.ts';
import type { User } from '../server/auth.ts';
import { inCompany } from '../server/companyScope.ts';
import type { AppContext } from '../server/context.ts';
import { withinLimits } from '../server/quota.ts';
import { counted } from '../server/usage.ts';
import type { Db } from '../server/db.ts';
import type { Project } from '../server/project.ts';
import { listSamples } from '../server/samples.ts';
import { newId } from '../server/util.ts';
import { writeLive } from '../server/versions.ts';

/** overrides: any setting, e.g. pretend AI programs (codexBin, claudeBin) or a pretend API server (claudeApiBase) */
export async function startTestApp(overrides: Partial<Config> = {}, { withFourth = false } = {}) {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'touchstone-test-'));
  const projectsDir = path.join(temp, 'projects');
  // the made-up people (_company) and the banner, which the app on 8982 never had, are for the latest app
  for (const s of listSamples()) if (overrides.latest || !['product-banner', 'vase-clip', 'lesson-cut', 'picture-set', 'card-maker', 'banner-maker', 'clip-maker'].includes(s.id)) fs.cpSync(s.dir, path.join(projectsDir, s.id), { recursive: true });
  // the reply sample has a fourth version, with English orders (englishOrders.test.ts). The tests from before are about the three they name, and 'the newest' among them
  if (!overrides.projectsDir && !withFourth) fs.rmSync(path.join(projectsDir, 'customer-reply', 'workflows', 'draft', 'v4.json'));
  const recordingsDir = path.join(temp, 'recorded'); // the app's own recorded Brain answers (system, across projects)
  fs.cpSync(path.join(ROOT, 'recorded'), recordingsDir, { recursive: true });
  if (overrides.latest) asSamples(overrides.projectsDir ?? projectsDir);
  const app = await startApp({ port: 0, dataDir: path.join(temp, 'data'), localDir: path.join(temp, 'local'), projectsDir, privateProjectsDir: null, recordingsDir, llmMode: 'recorded', recordAnswers: false, trialLogin: false, ...overrides });
  const passwords = readPasswords(path.join(temp, 'local', 'accounts.txt'));
  return {
    ...app,
    temp,
    passwords,
    login: (username: 'staff' | 'marketing' | 'builder' | 'builder2' | 'admin' | 'clinic-admin' | 'clinic-builder' | 'clinic-staff' | 'repair-admin' | 'repair-builder' | 'repair-staff' | 'warehouse' | 'clinic-appoint' | 'repair-tech' | 'owner') => client(app.url, username, passwords[username]),
    anonymous: () => new Client(app.url),
    async stop() {
      await app.context.queue.idle();
      await new Promise((resolve) => app.server.close(resolve));
      app.context.db.close();
    },
  };
}

/** what samples.ts writes down when it copies them: without it the latest app takes these folders for ones copied in by hand, which wait for the admin */
export function asSamples(projectsDir: string): void {
  const ids = fs.readdirSync(projectsDir).filter((id) => fs.existsSync(path.join(projectsDir, id, 'project.json')));
  fs.writeFileSync(path.join(projectsDir, '.samples.json'), JSON.stringify(Object.fromEntries(ids.map((id) => [id, { version: 1, at: '2026-12-27T00:00:00Z' }]))));
}

function readPasswords(file: string): Record<string, string> {
  const out: Record<string, string> = {};
  if (!fs.existsSync(file)) return out; // an app started on data that is there already makes no accounts
  for (const match of fs.readFileSync(file, 'utf8').matchAll(/ชื่อ: (\S+)\s+รหัส: (\S+)/g)) out[match[1]] = match[2];
  return out;
}

export class Client {
  url: string;
  cookie = '';
  project = ''; // sent as x-touchstone-project, like the page does
  constructor(url: string) {
    this.url = url;
  }
  async call(method: string, pathname: string, body?: unknown, headers: Record<string, string> = {}) {
    const response = await fetch(this.url + pathname, {
      method,
      headers: { ...(body !== undefined ? { 'content-type': 'application/json' } : {}), ...(this.cookie ? { cookie: this.cookie } : {}), ...(this.project ? { 'x-touchstone-project': this.project } : {}), ...headers },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const setCookie = response.headers.get('set-cookie');
    if (setCookie) this.cookie = setCookie.split(';')[0];
    const data = await response.json() as any;
    // a write names its project. Who chose none here means the first one of that person, and says so
    if (data?.code === 'project_wanted' && !this.project && !('x-touchstone-project' in headers)) { const first = (await this.call('GET', '/api/me')).data.projects?.[0]?.id; if (first) return this.call(method, pathname, body, { ...headers, 'x-touchstone-project': first }); }
    return { status: response.status, data };
  }
  get(pathname: string) { return this.call('GET', pathname); }
  post(pathname: string, body: unknown = {}) { return this.call('POST', pathname, body); }
  put(pathname: string, body: unknown = {}) { return this.call('PUT', pathname, body); }
  /** the same login, asking about another project */
  in(project: string): Client {
    const other = new Client(this.url);
    other.cookie = this.cookie;
    other.project = project;
    return other;
  }
}

async function client(url: string, username: string, password: string): Promise<Client> {
  const c = new Client(url);
  const r = await c.post('/api/login', { username, password });
  if (r.status !== 200) throw new Error(`login ${username} failed`);
  return c;
}

/** waits until the queue has finished every job */
export const settle = (app: { context: { queue: { idle: () => Promise<void> } } }) => app.context.queue.idle();

/** a refusal a person can read: Thai words, not a code */
export const isThaiSentence = (text: unknown): boolean => typeof text === 'string' && /[\u0E00-\u0E7F]{3,}/.test(text);

/** an AI that answers what the test says, and remembers what it was sent; restore() puts the real one back */
export function fakeAi(app: { context: { llm: Llm } }, answer: (request: AskRequest) => Record<string, unknown>) {
  const sent: AskRequest[] = [];
  const real = app.context.llm;
  app.context.llm = {
    ...real,
    mode: 'claude-local',
    ask: async (request) => {
      sent.push(request);
      const result: AskResult = { answer: answer(request), tokensIn: 100, tokensOut: 20, ms: 5, mode: 'claude-local', brand: 'claude', effort: request.effort, model: request.model, note: 'ทดสอบ', command: 'claude -p (ทดสอบ)', sent: { system: request.system, prompt: request.prompt } };
      return result;
    },
  };
  return { sent, restore: () => { app.context.llm = real; } };
}

/** what an AI outside asked for by MCP, newest first, as it is written down */
export const mcpCalls = (app: { context: { db: Db } }): { ok: boolean; reason: string | null; client: string; person: string; arguments: any }[] => app.context.db.prepare('SELECT mcp_calls.*, users.display_name AS person FROM mcp_calls JOIN users ON users.id = mcp_calls.user_id ORDER BY mcp_calls.id DESC').all()
  .map((r: any) => ({ ...r, ok: r.ok === 1, arguments: JSON.parse(r.arguments) }));

/** one question to an AI of the company as the app's own work asks it: under the limits, counted, by the way that was chosen. A refusal comes back as its status and words */
export async function askAi(app: { context: AppContext }, route: { brand: 'claude' | 'codex'; way: 'account' | 'api' }, model: string, effort: string, username = 'admin'): Promise<{ status: number; data: any }> {
  const { context } = app, user = context.db.prepare('SELECT id, username, display_name AS displayName, role, company_id AS companyId FROM users WHERE username = ?').get(username) as User;
  try {
    return { status: 200, data: await inCompany(String(user.companyId), () => withinLimits(context, user, { project: null, need: { calls: 1, api: route.way === 'api' } }, () => counted(context, user.id, null, 'brain')
      .ask({ purpose: 'brain-ask', system: 's', prompt: 'ของแตกต้องทำยังไง', schema: { type: 'object' }, model, effort, route, recordKey: 'x' } as AskRequest))) };
  } catch (error) { return { status: (error as { status?: number }).status ?? 500, data: { error: (error as Error).message } }; }
}

/** the admin lets one person use an app: on its page, or in their own AI too */
export async function letIn(app: { context: { db: Db } }, admin: Client, username: string, project: string, doors: 'web' | 'both' = 'web'): Promise<void> {
  const { id } = app.context.db.prepare('SELECT id FROM users WHERE username = ?').get(username) as { id: number }, r = await admin.post(`/api/admin/access/${project}`, { userId: id, doors });
  if (r.status !== 200) throw new Error(JSON.stringify(r.data));
}

/** one trial job of a version, as an AI outside sends it: not real work, but its AI calls count. A refusal comes back as its status and words */
export function sendTry(app: { context: AppContext }, username: string, project: string, version: string, message: string): { status: number; data: any } {
  const { context } = app, user = context.db.prepare('SELECT id, username, display_name AS displayName, role, company_id AS companyId FROM users WHERE username = ?').get(username) as User;
  try { return { status: 200, data: inCompany(String(user.companyId), () => createJob({ ...context, project: context.projects().find((p) => p.id === project)!, trial: true }, { ...user, role: 'user' }, { message }, version)) }; }
  catch (error) { return { status: (error as { status?: number }).status ?? 500, data: { error: (error as Error).message } }; }
}

/** makes a version the one real jobs use, in the test's own copy of the project (tests of how an older version behaves) */
export function useLive(app: { context: { db: Db; projects: () => { id: string; workflowDir: string }[] } }, version: string, project = 'customer-reply') {
  const dir = app.context.projects().find((p) => p.id === project)?.workflowDir;
  if (!dir) throw new Error(`no project ${project}`);
  writeLive(app.context.db, dir, { version, setBy: 'เทส', setAt: new Date().toISOString(), previous: null });
}

/** the way a version becomes the one in use on 8982: a builder sends it, an admin accepts it. In the latest app the admin approves and the owner turns it on. Returns the first answer that refused, or the last */
export async function sendAndSetLive(builder: Client, admin: Client, version: string) {
  const sent = await builder.post('/api/reviews', { version, note: 'พร้อมใช้แล้ว' });
  if (sent.status !== 200) return sent;
  const request = (await admin.get('/api/admin/reviews')).data.waiting.find((r: any) => r.id === sent.data.id);
  if (!(await admin.get('/api/me')).data.latest) return admin.post(`/api/admin/reviews/${request.id}/live`, { against: request.live });
  const yes = await admin.post(`/api/admin/reviews/${request.id}/approve`, { against: request.live, off: (request.off ?? []).map((t: any) => t.key) });
  return yes.status === 200 ? builder.post('/api/versions/live', { version, reason: 'อนุมัติแล้ว', against: request.live }) : yes;
}

/** one project of the test's own copy, by its id: the app has no project of its own outside a request */
export function projectOf(app: { context: { projects: () => Project[] } }, id = 'customer-reply'): Project {
  const found = app.context.projects().find((p) => p.id === id);
  if (!found) throw new Error(`no project ${id}`);
  return found;
}


/** writes files of a project as its pages do, one after another */
export async function layFiles(who: Client, project: string, files: Record<string, unknown>): Promise<void> {
  for (const [file, value] of Object.entries(files)) {
    const now = (await who.in(project).get(`/api/project-files/${project}`)).data.files[file];
    const r = await who.in(project).put(`/api/project-files/${project}`, { path: file, value, base: now?.rev ?? null });
    if (r.status !== 200) throw new Error(`${file}: ${r.status} ${r.data.error}`);
  }
}
/** the HR app of story H4: answers from two notes, checks that the note is real, a person reads it */
export const LEAVE = {
  'brain/ลาพักร้อน.md': '---\nที่มา: ระเบียบบริษัท\n---\n\n- ปีละ 10 วันทำการ เมื่อทำงานครบ 1 ปี\n- ขอล่วงหน้าอย่างน้อย 7 วัน\n',
  'brain/ลาป่วย.md': '- ปีละไม่เกิน 30 วันทำการ\n- ลาติดกันเกิน 2 วัน ต้องมีใบรับรองแพทย์\n',
  'draft/flow.json': { steps: [
    { id: 's1', name: 'ตอบจากโน้ต', who: 'ai', does: 'ตอบคำถามพนักงานเรื่องวันลาสั้น ๆ', agent: null, skills: [], tools: [], notes: ['*'], onFail: { do: 'answer', text: 'ไม่รู้ ถามฝ่ายบุคคล' } },
    { id: 's2', name: 'บอกที่มา', who: 'code', does: '', agent: null, skills: [], tools: [], notes: [], check: [{ rule: 'names-a-note' }] },
    { id: 's3', name: 'คนถามอ่าน', who: 'person', does: '', agent: null, skills: [], tools: [], notes: [], to: { who: 'sender' } }] },
  'draft/form.json': { fields: [{ id: 'question', name: 'คำถาม', kind: 'long', must: true, max: 500 }] },
  'draft/cases.json': { cases: [{ id: 'C-1', name: 'ลาพักร้อน', given: 'ลาพักร้อนได้กี่วัน', expect: '10 วัน', off: null }, { id: 'C-2', name: 'ลาป่วย', given: 'ลาป่วยติดกันต้องมีใบรับรองแพทย์ไหม', expect: 'ใบรับรองแพทย์', off: null }, { id: 'C-3', name: 'ไม่มีในโน้ต', given: 'เบิกค่าน้ำมันรถได้เท่าไร', expect: 'ไม่รู้ ถามฝ่ายบุคคล', off: null }] },
};

/** a key for somebody as an admin made them before M3 (no scopes: it reads Brain and nothing else). In the latest app people make their own (POST /api/my/mcp-keys); the ones from before go on until their day */
export function oldKey(app: { context: { db: Db } }, userId: number, label = 'ทดสอบ', days = 30): { id: string; key: string } {
  const key = `wsb_${crypto.randomBytes(24).toString('base64url')}`, id = newId('K'), now = new Date();
  app.context.db.prepare('INSERT INTO mcp_keys (id, user_id, label, key_hash, hint, created_by, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)').run(id, userId, label, crypto.createHash('sha256').update(key).digest('hex'), `${key.slice(0, 8)}…`, userId, now.toISOString(), new Date(now.getTime() + days * 86_400_000).toISOString());
  return { id, key };
}
