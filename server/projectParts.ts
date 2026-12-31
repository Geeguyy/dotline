// What people write in a project, as files of its folder: which files there are, and reading them (writing is projectStore.ts). The folder may be changed by hand at any
// moment, so nothing here trusts what it finds: a file that is wrong is left out and named with a reason, and the rest of the project works.
// Nothing of a folder is ever run or sent as a page: only JSON that was read, the text of notes, and (projectFiles.ts) pictures.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { isJson, isLink, isNewer, NEWER, type Project } from './project.ts';

/** the kinds of thing a project may hold: the app's own helpers are none of them */
export const KINDS = ['agent', 'team', 'flow', 'skill', 'tool', 'connector', 'harness', 'source', 'app', 'package', 'release', 'env', 'suite'];
export const MOST_BYTES = 256 * 1024;
const ID = '[a-z0-9][a-z0-9-]{0,79}';

// how a file may be written: again and again, once, or never by the app (it came with a sample)
type Area = { of: RegExp; writes: 'again' | 'once' | 'never'; note?: true };
const AREAS: Area[] = [
  { of: /^project\.json$/, writes: 'again' },
  { of: /^brain\/[^/\\\p{Cc}]+\.md$/u, writes: 'again', note: true },
  { of: /^draft\/[a-z][a-z-]{0,39}\.json$/, writes: 'again' },
  { of: new RegExp(`^things/(?:${KINDS.join('|')})/${ID}/v[1-9][0-9]{0,3}\\.json$`), writes: 'once' },
  { of: new RegExp(`^requests/${ID}\\.json$`), writes: 'once' },
  { of: /^demo\/[a-z0-9][a-z0-9-]{0,39}\.json$/, writes: 'never' },
];
export const areaOf = (file: string): Area | undefined => AREAS.find((a) => a.of.test(file));
// read elsewhere (workflow, tests, map, pictures, the pages of a video project), or for a person who opens the folder
const ELSEWHERE = ['map.json', 'workflows', 'evals', 'recorded', 'media', 'video.json', 'map-links.json', 'agent-demo.json', 'skill-history.json', 'AGENTS.md', 'deleted.json', 'local', 'case-files', 'tables', 'inbox'];
const DEEP: Record<string, number> = { brain: 1, draft: 1, requests: 1, demo: 1, things: 3 };

export type Found = { files: string[]; links: string[]; unknown: string[] };
/** every file of the areas above, by its path inside the project (NFC, "/"), never through a link */
export function walk(project: Project, areas = Object.keys(DEEP)): Found {
  const out: Found = { files: [], links: [], unknown: [] };
  const look = (at: string, deep: number) => {
    let inside: fs.Dirent[];
    try { inside = fs.readdirSync(path.join(project.dir, at), { withFileTypes: true }); } catch { return; } // not there, or taken away just now
    for (const e of inside.sort((a, b) => (a.name < b.name ? -1 : 1))) {
      const name = (at ? `${at}/${e.name}` : e.name).normalize('NFC');
      if (e.name.startsWith('.') || /\.tmp-\d+-\w+$/.test(e.name)) continue; // of the Mac, or half a write
      if (!at && project.home && e.isSymbolicLink()) { out.links.push(name); continue; } // project.ts leaves it out, whatever part it is
      if (!at && (ELSEWHERE.includes(e.name) || (Object.hasOwn(DEEP, e.name) && !areas.includes(e.name)))) continue;
      if (e.isSymbolicLink()) out.links.push(name);
      else if (e.isDirectory() && (at ? deep > 1 : Object.hasOwn(DEEP, e.name))) look(name, at ? deep - 1 : DEEP[e.name]);
      else if (e.isFile() && areaOf(name)) out.files.push(name);
      else out.unknown.push(e.isDirectory() ? `${name}/` : name);
    }
  };
  look('', 0);
  return out;
}

const plain = (x: unknown): x is Record<string, unknown> => Boolean(x) && typeof x === 'object' && !Array.isArray(x);
const poisoned = (x: unknown): boolean => (Array.isArray(x) ? x.some(poisoned) : plain(x) ? Object.keys(x).some((k) => ['__proto__', 'constructor', 'prototype'].includes(k) || poisoned(x[k])) : false);
const words = (x: unknown): boolean => x === undefined || (Array.isArray(x) && x.every((y) => typeof y === 'string'));

/** what is wrong with the content of a file, in words for the page, or null. The same for a file that is read and for one about to be written */
export function wrongWith(file: string, value: unknown): string | null {
  if (areaOf(file)?.note) return typeof value === 'string' && !value.includes('\0') ? null : 'โน้ตต้องเป็นข้อความ';
  if (!plain(value)) return 'ในไฟล์ต้องเป็นข้อมูลหนึ่งก้อน ( { … } )';
  if (poisoned(value)) return 'มีชื่อช่องที่แอปไม่รับ (__proto__, constructor หรือ prototype)';
  if (isNewer(value)) return NEWER;
  const [area, kind, id, version] = file.split('/');
  if (area === 'things') {
    if (value.kind !== kind || value.id !== id || `v${value.version}.json` !== version) return `ชนิด รหัส หรือเลขรุ่นในไฟล์ไม่ตรงกับที่อยู่ของไฟล์ (${kind} ${id} ${version.slice(0, -5)})`;
    if (typeof value.name !== 'string' || !value.name.trim()) return 'ยังไม่มีชื่อ (ช่อง name)';
    if (![value.needs, value.touches, value.notes].every(words)) return 'ช่อง needs, touches และ notes ต้องเป็นรายการคำ';
    if (value.spec !== undefined && !plain(value.spec)) return 'ช่อง spec ต้องเป็นข้อมูลหนึ่งก้อน';
  }
  if (area === 'requests' && `${value.id}.json` !== kind) return 'รหัสในไฟล์ไม่ตรงกับชื่อไฟล์';
  return null;
}

/** the state of a file: the first 16 letters of the SHA-256 of what is on the disk. Changed in Finder or by a second person: another one */
export const revOf = (bytes: Buffer): string => crypto.createHash('sha256').update(bytes).digest('hex').slice(0, 16);

export type Read = { rev: string; value: unknown; reason: string | null };
/** one file as it is now; null when it is not there. reason: why it can not be used, and then value is null */
export function readFile(project: Project, file: string): Read | null {
  const full = path.join(project.dir, file), stat = fs.lstatSync(full, { throwIfNoEntry: false });
  if (!stat?.isFile()) return null;
  const bytes = fs.readFileSync(full), rev = revOf(bytes);
  const no = (reason: string): Read => ({ rev, value: null, reason });
  if (bytes.length > MOST_BYTES) return no(`ไฟล์ใหญ่เกิน ${MOST_BYTES / 1024} KB`);
  const text = bytes.toString('utf8').replace(/^\uFEFF/, '');
  let value: unknown = text;
  if (!areaOf(file)?.note) {
    try { value = JSON.parse(text); } catch (error) {
      const line = /line (\d+)/.exec(String(error))?.[1];
      return no(`อ่านไม่ออก น่าจะมีเครื่องหมายเกินหรือขาด${line ? ` ใกล้บรรทัดที่ ${line}` : ''}`);
    }
  }
  const why = wrongWith(file, value);
  // of project.json only what is not of the database: who owns it and who is in it are there (access.ts)
  if (file === 'project.json' && plain(value)) value = Object.fromEntries(['formatVersion', 'name', 'about', 'goal', 'kind', 'workflow', 'sample'].flatMap((k) => (value as Record<string, unknown>)[k] === undefined ? [] : [[k, (value as Record<string, unknown>)[k]]]));
  return why ? no(why) : { rev, value, reason: null };
}

/** which parts a project has, read off its files: the menu's lines ask nothing else of it. release: its pieces were put together at least once · draft: its workflow is being drawn */
export function hasOf(project: Project) {
  const good = (f: string) => readFile(project, f)?.reason === null;
  const some = (area: string) => walk(project, [area]).files.some((f) => f.startsWith(`${area}/`) && good(f)), things = walk(project, ['things']).files.filter((f) => f.startsWith('things/'));
  return {
    workflow: project.hasWorkflow, made: project.made, map: project.hasMap, brain: some('brain'), things: things.some(good), release: things.some((f) => f.startsWith('things/release/') && good(f)), draft: good('draft/flow.json'), video: isJson(path.join(project.dir, 'video.json')) && !(project.home && isLink(path.join(project.dir, 'video.json'))), demo: some('demo'),
    media: fs.existsSync(project.mediaDir) && fs.readdirSync(project.mediaDir).some((f) => !f.startsWith('.')),
  };
}

const KIND_WORDS: Record<string, string> = { agent: 'agent', team: 'ทีม agent', flow: 'workflow', skill: 'skill', tool: 'tool', connector: 'ตัวต่อ', harness: 'harness', source: 'ที่มาของความรู้', app: 'แอป', package: 'ชุดที่รับเข้ามา', release: 'รุ่นที่ส่งมอบ', env: 'กล่องที่ใช้รัน', suite: 'ชุดเคส' };
const DRAFT_WORDS: Record<string, string> = { brief: 'โจทย์', flow: 'ร่าง workflow', form: 'ร่างฟอร์ม', cases: 'ร่างเคสทดสอบ', build: 'ร่างที่ทำกับ Architect', edit: 'ร่างที่กำลังแก้', agents: 'รุ่นของ agent ของแอปในร่าง' };
/** what a file is called on a page and in the log: never its path */
export function wordsOf(file: string, value: unknown): string {
  const [area, second, id, version] = file.split('/'), name = plain(value) && typeof value.name === 'string' ? value.name : id;
  if (area === 'brain') return `โน้ต "${second.slice(0, -3)}"`;
  if (area === 'things') return `${KIND_WORDS[second]} "${name}" รุ่น ${version.slice(1, -5)}`;
  if (area === 'draft') return DRAFT_WORDS[second.slice(0, -5)] ?? `ร่าง ${second.slice(0, -5)}`;
  return area === 'requests' ? 'คำขอ' : 'ชื่อและคำอธิบายของโปรเจกต์';
}
