// A copy of the committed files of a checkout, chosen by scripts/export-allowlist.json, in a new folder with a git of its own: no history, no branch, no remote comes along.
//   node scripts/export.ts <checkout> <new folder> [--ref HEAD] [--words <file.json>]
// Only what is committed at --ref is read, never the working folder, and nothing is written into the checkout. A folder that is there already is refused.
// --words: a file kept outside the repo, [["regular expression", "words in its place"], …], for words that should not leave the house. It is not copied.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const args = process.argv.slice(2), opt = (name: string): string | null => { const i = args.indexOf(`--${name}`); return i < 0 ? null : args.splice(i, 2)[1] ?? null; };
const ref = opt('ref') ?? 'HEAD', words = opt('words'), [from, to] = args.map((x) => path.resolve(x));
const stop = (why: string): never => { console.error(why); process.exit(1); };
if (!from || !to || args.length !== 2) stop('node scripts/export.ts <checkout> <new folder> [--ref HEAD] [--words <file.json>]');
if (fs.existsSync(to)) stop(`${to} is there already. Name a new folder: nothing is ever written over.`);
if (!path.relative(from, to).startsWith('..')) stop('The new folder must lie outside the checkout.');

const git = (cwd: string, ...a: string[]): Buffer => execFileSync('git', a, { cwd, maxBuffer: 512 * 1024 * 1024 });
const { take, not } = JSON.parse(fs.readFileSync(path.join(import.meta.dirname, 'export-allowlist.json'), 'utf8')) as { take: string[]; not: string[] };
const rows = git(from, 'ls-tree', '-r', '-z', ref).toString().split('\0').filter(Boolean).map((r) => { const [meta, file] = r.split('\t'), [mode, type, sha] = meta.split(' '); return { mode, type, sha, file: file.normalize('NFC') }; });
const named = (list: string[], file: string): boolean => list.some((n) => (n.endsWith('/') ? file.startsWith(n) : file === n));
const chosen = rows.filter((r) => named(take, r.file) && !named(not, r.file)), odd = chosen.filter((r) => r.type !== 'blob' || !/^100(644|755)$/.test(r.mode));
if (odd.length) stop(`Not a plain file, so not copied: ${odd.map((r) => r.file).join(', ')}`);
const change = words ? (JSON.parse(fs.readFileSync(words, 'utf8')) as [string, string][]).map(([x, y]) => [new RegExp(x, 'g'), y] as const) : [];

let changed = 0;
fs.mkdirSync(to, { recursive: true });
for (const { mode, sha, file } of chosen) {
  const at = path.join(to, file), raw = git(from, 'cat-file', 'blob', sha), isText = !raw.includes(0), text = isText && change.length ? change.reduce((t, [x, y]) => t.replace(x, y), raw.toString('utf8')) : null;
  const out = text === null || text === raw.toString('utf8') ? raw : (changed += 1, Buffer.from(text));
  fs.mkdirSync(path.dirname(at), { recursive: true }); fs.writeFileSync(at, out, { mode: mode === '100755' ? 0o755 : 0o644, flag: 'wx' });
}
git(to, 'init', '-q', '-b', 'main');
const left = new Map<string, number>(); for (const r of rows) if (!chosen.includes(r)) left.set(r.file, 1);
console.log(`${chosen.length} files copied to ${to}, ${changed} with words changed, ${left.size} left behind. Nothing is committed yet.`);
for (const f of left.keys()) console.log(`  left: ${f}`);
