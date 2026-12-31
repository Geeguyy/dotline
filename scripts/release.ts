// RELEASE.json: what this copy of dotline is, and one sha256 over all its files, so that a copy can be told from a changed one.
//   node scripts/release.ts           makes it; commit it together with the files it describes
//   node scripts/release.ts --check   compares the files that are here with it, with or without git
import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { harnessDigestOf } from '../server/appAgents/link/harness.ts';

const ROOT = path.resolve(import.meta.dirname, '..'), FILE = 'RELEASE.json';
const git = (root: string, ...args: string[]): string => execFileSync('git', args, { cwd: root, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });
export const hasGit = (root = ROOT): boolean => fs.existsSync(path.join(root, '.git'));

/** the files of a folder without git, but for what .gitignore leaves out: what the app writes while it runs is not part of it */
export function filesInFolder(root = ROOT): string[] {
  const rules = fs.readFileSync(path.join(root, '.gitignore'), 'utf8').split('\n').map((l) => l.trim()).filter((l) => l && !l.startsWith('#')).map((l) => {
    const not = l.startsWith('!'), said = l.slice(not ? 1 : 0), dir = said.endsWith('/'), words = said.replace(/\/$/, '');
    return { not, dir, glob: words.includes('/') ? words.replace(/^\//, '') : `**/${words}` };
  });
  const left = (file: string, isDir: boolean): boolean => { const r = rules.findLast((x) => (!x.dir || isDir) && path.matchesGlob(file, x.glob)); return Boolean(r && !r.not); };
  const walk = (dir: string): string[] => fs.readdirSync(path.join(root, dir), { withFileTypes: true }).flatMap((e) => { const file = path.posix.join(dir, e.name); return e.name === '.git' || left(file, e.isDirectory()) ? [] : e.isDirectory() ? walk(file) : [file]; });
  return walk('');
}
/** every file git keeps or would keep; in an exported folder, every file of the folder */
export const keptFiles = (root = ROOT): string[] => (hasGit(root) ? git(root, 'ls-files', '--cached', '--others', '--exclude-standard', '-z').split('\0').filter((f) => f && fs.existsSync(path.join(root, f))) : filesInFolder(root));

const sha = (x: Buffer | string): string => crypto.createHash('sha256').update(x).digest('hex');
export function stateOf(root = ROOT) {
  const { name, version } = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')) as { name: string; version: string };
  const rows = keptFiles(root).filter((f) => f !== FILE).map((f) => `${f.normalize('NFC')}\0${sha(fs.readFileSync(path.join(root, f)))}\n`).sort();
  return { name, version, migration: fs.readdirSync(path.join(root, 'server', 'migrations')).filter((f) => f.endsWith('.sql')).sort().at(-1)!.replace(/\.sql$/, ''), harness: harnessDigestOf(root), files: rows.length, sha256: sha(rows.join('')) };
}

if (import.meta.main) {
  const file = path.join(ROOT, FILE), now = stateOf();
  if (process.argv.includes('--check')) {
    const kept = JSON.parse(fs.readFileSync(file, 'utf8')) as Record<string, unknown>, wrong = Object.entries(now).filter(([k, v]) => kept[k] !== v);
    for (const [k, v] of wrong) console.error(`${k}: ${FILE} says ${kept[k]}, here it is ${v}`);
    if (wrong.length) process.exitCode = 1; else console.log(`The same as ${FILE}: ${now.files} files.`);
  } else {
    const { name, version, ...rest } = now;
    fs.writeFileSync(file, `${JSON.stringify({ name, version, node: process.versions.node, ...rest }, null, 2)}\n`);
    console.log(`${FILE}: ${now.files} files, ${now.sha256}`);
  }
}
