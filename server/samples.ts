// The sample projects: plain folders that come with the app. The latest app copies each to the Projects folder once and writes that down in
// Projects/.samples.json. One written down is never copied again, not after a person removed it and not when the app brings a newer one, so what a
// person changed or put away stays as they left it. A fresh one is made under a new id (projectAdmin.ts, "from").
import fs from 'node:fs';
import path from 'node:path';
import { FIRST_COMPANY } from './companies.ts';
import { ROOT, type Config } from './config.ts';

// The app on 8982 shows what is in projects/ of its own copy of the repo; there is no such folder here any more, and it shows none.
const place = () => path.join(ROOT, 'samples'); // asked, not kept: config.ts and this file read each other
const NOTED = '.samples.json';

export type Sample = { id: string; dir: string; version: number; name: string; about: string; company: string };

export function listSamples(): Sample[] {
  if (!fs.existsSync(place())) return [];
  return fs.readdirSync(place()).filter((id) => fs.existsSync(path.join(place(), id, 'project.json'))).map((id) => {
    const info = JSON.parse(fs.readFileSync(path.join(place(), id, 'project.json'), 'utf8')) as { name: string; about: string; company?: string; sample?: { version?: number } };
    return { id, dir: path.join(place(), id), version: info.sample?.version ?? 1, name: info.name, about: info.about, company: info.company ?? FIRST_COMPANY };
  });
}

type Noted = Record<string, { version: number; at: string }>;
/** which samples were copied to this Projects folder; null: nobody wrote anything down yet. Unreadable is not "none": then every one of them would come back */
function noted(projectsDir: string): Noted | null {
  const file = path.join(projectsDir, NOTED);
  if (!fs.existsSync(file)) return null;
  const all = JSON.parse(fs.readFileSync(file, 'utf8')) as Noted;
  if (!all || typeof all !== 'object' || Array.isArray(all)) throw new Error('not a list of samples');
  return all;
}
/** did the app itself put this folder here? Then it opens without waiting for the admin (access.ts meet) */
export function isSample(projectsDir: string, id: string): boolean {
  try { return Object.hasOwn(noted(projectsDir) ?? {}, id); } catch { return false; }
}

/**
 * What a newer copy of a sample shows (demo/) and an older one in the Projects folder does not have: read from the app's own copy, so a data folder from before shows it too. Nothing is
 * written there: the folder is the person's. A file that is there stays as it is, and a copy of the newest version gets nothing from here.
 */
export function shownSince(projectsDir: string, id: string, has: (file: string) => boolean): { file: string; bytes: Buffer }[] {
  let was: Noted | null;
  try { was = noted(projectsDir); } catch { return []; }
  const sample = Object.hasOwn(was ?? {}, id) ? listSamples().find((s) => s.id === id) : null, from = sample && path.join(sample.dir, 'demo');
  if (!sample || !from || sample.version <= was![id].version || !fs.existsSync(from)) return [];
  return fs.readdirSync(from).filter((name) => name.endsWith('.json') && !has(`demo/${name}`)).map((name) => ({ file: `demo/${name}`, bytes: fs.readFileSync(path.join(from, name)) }));
}

/** the whole folder or none of it: a start that is cut off leaves nothing that looks finished */
export function copyWhole(from: string, to: string): void {
  const half = path.join(path.dirname(to), `.half-${path.basename(to)}-${process.pid}`);
  fs.rmSync(half, { recursive: true, force: true }); // only ever what a copy of this name left behind
  fs.cpSync(from, half, { recursive: true, preserveTimestamps: true });
  fs.renameSync(half, to);
}

/** makes the Projects folder when it is not there, with what was made in the app before it had one (a copy: the old folder stays), and brings the samples */
export function firstStart(config: Config): void {
  const home = config.projectsDir, before = path.join(config.dataDir, 'projects');
  if (!fs.existsSync(home)) {
    fs.mkdirSync(path.dirname(home), { recursive: true });
    if (path.resolve(before) !== path.resolve(home) && fs.existsSync(before)) copyWhole(before, home);
    else fs.mkdirSync(home);
  }
  if (!config.samples) return;
  let was: Noted | null;
  try { was = noted(home); } catch (error) {
    console.error(`อ่าน ${path.join(home, NOTED)} ไม่ออก จึงไม่เอาโปรเจกต์ตัวอย่างมาเพิ่ม:`, error);
    return;
  }
  const now: Noted = { ...was };
  for (const { id, dir, version } of listSamples()) {
    if (Object.hasOwn(now, id)) continue;
    const to = path.join(home, id);
    if (!fs.existsSync(to)) copyWhole(dir, to);
    // a folder from before anything was written down is the sample as an older app copied it: only files it does not have are added
    else if (!was) fs.cpSync(dir, to, { recursive: true, force: false });
    else continue; // somebody's own folder of that name
    now[id] = { version, at: new Date().toISOString() };
  }
  if (Object.keys(now).length === Object.keys(was ?? {}).length) return;
  const file = path.join(home, NOTED), half = `${file}.tmp-${process.pid}`;
  fs.writeFileSync(half, JSON.stringify(now, null, 2) + '\n');
  fs.renameSync(half, file);
}
