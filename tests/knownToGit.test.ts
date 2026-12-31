// What runs here runs from a fresh checkout too: every file that the code imports, and every file beside it that git was told to leave out, is looked for. Once a whole folder of the server
// was left out by one line of .gitignore, and every test passed on the disk where it was written.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { ROOT } from '../server/config.ts';

const git = (...args: string[]): string[] => execFileSync('git', args, { cwd: ROOT, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }).split('\0').filter(Boolean).map((f) => f.normalize('NFC'));
const skip = fs.existsSync(path.join(ROOT, '.git')) ? false : 'not a checkout of git: there is nothing to compare with';
const CODE = ['server', 'web', 'scripts', 'tests', 'samples', 'config', 'recorded', 'docs'];

test('every file that a file of the app imports is known to git', { skip }, () => {
  const known = new Set(git('ls-files', '-z')), lost: string[] = []; let seen = 0;
  for (const dir of ['server', 'web', 'scripts', 'tests']) for (const name of fs.readdirSync(path.join(ROOT, dir), { recursive: true, encoding: 'utf8' })) {
    const file = path.join(dir, name);
    if (!/\.(ts|js|mjs)$/.test(file) || file.startsWith(path.join('tests', 'fixtures'))) continue;
    const text = fs.readFileSync(path.join(ROOT, file), 'utf8');
    // the four ways a file names another: import, import(), export from, and new URL beside itself
    for (const m of text.matchAll(/(?:^|[\s;}])(?:import|export)\b[^'"`;]*?\bfrom\s*'(\.{1,2}\/[^']+)'|\bimport\(\s*'(\.{1,2}\/[^']+)'\s*\)|(?:^|[\s;])import\s+'(\.{1,2}\/[^']+)'|new URL\(\s*'(\.{1,2}\/[^']+\.\w+)'\s*,\s*import\.meta\.url/gm)) {
      const to = path.join(path.dirname(file), (m[1] ?? m[2] ?? m[3] ?? m[4]).split('?')[0]); seen += 1;
      if (!known.has(to.normalize('NFC'))) lost.push(`${to}  ← ${file}`);
    }
  }
  assert.ok(seen > 800, `${seen} imports were read`);
  assert.deepEqual([...new Set(lost)], [], 'git add it, or it is only on this disk');
});

test('no file beside the code is one that git was told to leave out', { skip }, () => {
  const out = git('ls-files', '-z', '--others', '--ignored', '--exclude-standard', '--', ...CODE).filter((f) => !/(^|\/)(\.DS_Store|node_modules\/.*|__pycache__\/.*)$/.test(f));
  assert.deepEqual(out, [], 'a line of .gitignore takes it away: name the folder it means from the root');
});
