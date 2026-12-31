// A small project whose workflow runs scripts on this machine, and an app that may run them. For the tests of server/local/.
import fs from 'node:fs';
import path from 'node:path';
import { approve } from '../../server/local/approve.ts';
import { hasBox } from '../../server/local/box.ts';
import { ROOT, type Config } from '../../server/config.ts';
import { newId, nowIso } from '../../server/util.ts';
import { startTestApp, useLive } from '../helpers.ts';

/** false on a machine without the box: such a test is skipped, and says why */
export const NO_BOX: string | false = hasBox() ? false : 'no sandbox-exec on this machine: no script runs, so there is nothing to test';
export const PROJECT = 'vase-test';
export const PARTS = [{ id: 'one', name: 'ช็อต 1', units: 4 }, { id: 'two', name: 'ช็อต 2', units: 4 }, { id: 'three', name: 'ช็อต 3', units: 4 }];
export const frames = (more: object = {}, args: string[] = []) => ({ id: 'frames', name: 'ทำภาพ', about: 'ทำภาพทีละเฟรม', file: 'render.mjs', runner: 'node', args: ['--out', '{out}', '--part', '{part}', '--from', '{from}', '--to', '{to}', '--file', '{part}.txt', ...args], out: { file: '{part}.txt', unit: '{unit}.txt', kind: 'file' }, parts: PARTS, units: 'เฟรม', timeoutMin: 1, resumable: true, ...more });
export const join = (more: object = {}) => ({ id: 'join', name: 'ต่อเป็นคลิป', about: 'ต่อทุกช็อต', file: 'join.sh', runner: 'sh', args: ['{work}', '{out}'], out: { file: 'clip.txt', kind: 'file' }, ...more });
export const JOIN_SH = 'cat "$1"/frames/one/one.txt "$1"/frames/two/two.txt "$1"/frames/three/three.txt > "$2"/clip.txt\n';
export type StepIn = { id: string; name: string; kind: string; script?: string };
export const STEPS: StepIn[] = [{ id: 'frames', name: 'ทำภาพ', kind: 'local-script', script: 'frames' }, { id: 'look', name: 'ดูทีละช็อต', kind: 'gate' }, { id: 'join', name: 'ต่อเป็นคลิป', kind: 'local-script', script: 'join' }, { id: 'approve', name: 'ดูทั้งคลิป', kind: 'gate' }];

export function writeLocal(projects: string, scripts: object[], more: Record<string, string> = {}): void {
  const dir = path.join(projects, PROJECT, 'local');
  fs.mkdirSync(dir, { recursive: true });
  fs.copyFileSync(path.join(ROOT, 'tests', 'fakes', 'render.mjs'), path.join(dir, 'render.mjs'));
  fs.writeFileSync(path.join(dir, 'join.sh'), JOIN_SH);
  for (const [name, text] of Object.entries(more)) fs.writeFileSync(path.join(dir, name), text);
  fs.writeFileSync(path.join(dir, 'steps.json'), JSON.stringify({ steps: scripts }));
}
export function writeProject(projects: string, steps: StepIn[], scripts: object[]): void {
  const dir = path.join(projects, PROJECT), flow = path.join(dir, 'workflows', 'main');
  fs.mkdirSync(flow, { recursive: true });
  fs.mkdirSync(path.join(dir, 'evals', 'main'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'project.json'), JSON.stringify({ formatVersion: 1, name: 'คลิปแจกัน', about: 'ทำคลิปในเครื่อง', workflow: 'main', owner: 'builder', members: { builder: 'builder', staff: 'user' } }));
  fs.writeFileSync(path.join(dir, 'evals', 'main', 'cases.json'), '[]');
  const all = { name: 'คลิปแจกัน', about: '', steps };
  fs.writeFileSync(path.join(flow, 'flow.json'), JSON.stringify(all));
  fs.writeFileSync(path.join(flow, 'v1.json'), JSON.stringify({ id: 'v1', createdAt: '2026-12-28T00:00:00Z', createdBy: 'เทส', basedOn: null, why: 'รุ่นแรก', formatVersion: 2, config: { prompt: 'x', banned: [], maxLength: 2000, aiCheck: false, aiRule: '', model: 'none', effort: 'low' }, notes: {}, flow: all }));
  writeLocal(projects, scripts);
}

export async function localApp({ steps = STEPS, scripts = [frames(), join()], config = {}, allow = true }: { steps?: StepIn[]; scripts?: object[]; config?: Partial<Config>; allow?: boolean } = {}) {
  const at = config.projectsDir ?? fs.mkdtempSync(path.join(fs.realpathSync(process.env.TMPDIR ?? '/tmp'), 'touchstone-local-'));
  if (!config.projectsDir) writeProject(at, steps, scripts);
  const app = await startTestApp({ latest: true, projectsDir: at, localScripts: true, runners: { node: process.execPath, sh: '/bin/sh', python3: '/usr/bin/python3' }, leastFree: 0, ...config });
  const { db, queue, lane } = app.context, project = () => app.context.projects().find((p) => p.id === PROJECT)!;
  useLive(app, 'v1', PROJECT);
  const owner = (db.prepare("SELECT id FROM users WHERE role = 'owner'").get() as { id: number }).id;
  const allowAll = async () => { for (const { id } of JSON.parse(fs.readFileSync(path.join(at, PROJECT, 'local', 'steps.json'), 'utf8')).steps) await approve(app.context, { id: owner }, PROJECT, id); };
  if (allow) await allowAll();
  const settle = async () => { for (let quiet = 0, n = 0; quiet < 3 && n < 500; n++) { await new Promise((r) => setTimeout(r, 1)); await queue.idle(); await lane.idle(); quiet = (db.prepare("SELECT COUNT(*) AS n FROM jobs WHERE state = 'queued'").get() as { n: number }).n ? 0 : quiet + 1; } };
  return {
    app, at, db, lane, queue, settle, allowAll, project,
    state: (job: string) => ({ ...(db.prepare('SELECT state, error, told FROM jobs WHERE id = ?').get(job) as { state: string; error: string | null; told: string | null }) }),
    tasks: (job: string) => (db.prepare('SELECT * FROM job_tasks WHERE job_id = ? ORDER BY id').all(job) as any[]).map((r) => ({ ...r })),
    events: (job: string) => (db.prepare('SELECT * FROM job_events WHERE job_id = ? ORDER BY id').all(job) as any[]).map((r) => ({ ...r, more: r.more && JSON.parse(r.more) })),
    /** a job that is in line although its scripts may not run: the state the lane has to stand, now that the door says no beforehand */
    put: (message = 'ขอคลิปแจกัน') => { const id = newId('J'), at = nowIso(); db.prepare("INSERT INTO jobs (id, project, message, state, created_by, created_at, updated_at, queued_at) SELECT ?, ?, ?, 'queued', id, ?, ?, ? FROM users WHERE username = 'staff'").run(id, PROJECT, message, at, at, at); queue.kick(); return id; },
    send: async (message = 'ขอคลิปแจกัน') => (await (await app.login('staff')).in(PROJECT).post('/api/jobs', { message })).data.id as string,
    until: async (what: () => boolean, ms = 15_000) => { const end = Date.now() + ms; while (!what()) { if (Date.now() > end) throw new Error('it did not happen in time'); await new Promise((r) => setTimeout(r, 20)); } },
    /** in use at once, without the second person a real delivery may need */
    live: (version: string) => useLive(app, version, PROJECT),
    async stop() { await settle(); await new Promise((r) => app.server.close(r)); db.close(); },
  };
}
