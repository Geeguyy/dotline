// What must not be in this repo: keys, sessions, databases, logs, what the app made, private words, paths of somebody's computer. Every file, and every version of it in the history of git.
//   node scripts/audit.ts [--words <file.json>]     --words: a list kept outside the repo, ["regular expression", …], of names that belong to somebody
// It says the rule, the file and the line, never what stands there. It ends with 1 when it finds something.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..'), git = (...a: string[]): Buffer => execFileSync('git', a, { cwd: ROOT, maxBuffer: 1024 * 1024 * 1024 });
const at = process.argv.indexOf('--words'), words = at < 0 ? [] : (JSON.parse(fs.readFileSync(process.argv[at + 1], 'utf8')) as string[]);
const RULES: [string, RegExp][] = [
  ['key of a provider', /sk-(?:ant-|proj-)?[A-Za-z0-9_-]{24,}|gh[pousr]_[A-Za-z0-9]{30,}|github_pat_\w{30,}|AKIA[0-9A-Z]{16}|AIza[\w-]{35}|xox[abprs]-[\w-]{10,}/],
  ['private key', /-----BEGIN [A-Z ]*PRIVATE KEY-----\s*[A-Za-z0-9+/]{20,}/],
  ['token of a session', /\beyJ[\w-]{15,}\.[\w-]{15,}\.[\w-]{10,}|(?:access|refresh|id)_token["']?\s*[:=]\s*["'][\w.-]{20,}["']/i],
  ['password in an address', /\b[a-z][a-z0-9+.-]*:\/\/[^\s/:@'"`${}]+:[^\s/@'"`${}]{4,}@/i],
  ['path of a computer', /\/Users\/(?!somebody|someone|me\b|name\b)[A-Za-z0-9._-]+|\/home\/(?!a\b|somebody|user\b)[a-z][a-z0-9_-]+\/|[A-Z]:\\Users\\[A-Za-z]/],
  ['temporary folder of a computer', /\/private\/tmp\/[\w-]+\/|\/var\/folders\/\w\w\/\w/],
  ['e-mail of a person', /\b[\w.+-]+@(?:gmail|hotmail|outlook|yahoo|icloud|me|proton(?:mail)?)\.(?:com|me)\b/i],
  ['private word', words.length ? new RegExp(words.join('|'), 'i') : /(?!)/],
];
// data on purpose: small databases of made-up companies, which the newest code must open (tests/opensOld.test.ts). They are read like every other file
const DATA = /(?:^|\/)(?:auth\.json|setup-secret\.txt|\.env)$|\.(?:db|db-wal|db-shm|sqlite3?|log|jsonl|bak|pem|key)$/, FIXTURE = /^tests\/fixtures\/m\d\/data\/touchstone\.db$/;

const found = new Map<string, Set<string>>(), say = (rule: string, where: string): void => { if (!found.has(rule)) found.set(rule, new Set()); found.get(rule)!.add(where); };
function look(file: string, raw: Buffer): void {
  if (DATA.test(file) && !FIXTURE.test(file)) say('a file the app or a sign-in made', file);
  if (/\/\.claude\/|\/node_modules\//.test(`/${file}`)) say('a folder of this computer', file);
  const text = raw.toString(raw.includes(0) ? 'latin1' : 'utf8');
  for (const [rule, shape] of RULES) for (const m of text.matchAll(new RegExp(shape.source, `${shape.flags}g`))) say(rule, `${file}:${text.slice(0, m.index).split('\n').length}`);
}
const now = git('ls-files', '-z').toString().split('\0').filter(Boolean); for (const f of now) look(f, fs.readFileSync(path.join(ROOT, f)));
const commits = git('rev-list', '--all').toString().split('\n').filter(Boolean), seen = new Set<string>();
for (const c of commits) {
  look(`commit ${c.slice(0, 7)} (its words)`, git('log', '-1', '--format=%B', c));
  for (const r of git('ls-tree', '-r', '-z', c).toString().split('\0').filter(Boolean)) { const [meta, f] = r.split('\t'), sha = meta.split(' ')[2], id = `${sha} ${f}`; if (seen.has(id)) continue; seen.add(id); }
}
// all versions in one call of git: a call for each would take minutes
const ids = [...seen], out = execFileSync('git', ['cat-file', '--batch'], { cwd: ROOT, input: ids.map((x) => x.slice(0, x.indexOf(' '))).join('\n'), maxBuffer: 1024 * 1024 * 1024 }); let p = 0;
for (const x of ids) { const end = out.indexOf(10, p), size = Number(out.subarray(p, end).toString().split(' ')[2]); look(x.slice(x.indexOf(' ') + 1), out.subarray(end + 1, end + 1 + size)); p = end + 2 + size; }
console.log(`${now.length} files, ${commits.length} commits, ${ids.length} versions of files read${words.length ? `, ${words.length} private words` : ''}.`);
for (const [rule, where] of found) { console.log(`\n${rule}: ${where.size}`); for (const w of [...where].slice(0, 40)) console.log(`  ${w}`); }
console.log(found.size ? '\nNot clean.' : 'Nothing found.');
process.exitCode = found.size ? 1 : 0;
