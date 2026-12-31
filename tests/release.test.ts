// The tree as it is handed over: the files of a folder without git are the ones git keeps, the manifest sees a changed file, and .env.example names every setting a person may need.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { ROOT } from '../server/config.ts';
import { filesInFolder, hasGit, keptFiles, stateOf } from '../scripts/release.ts';

test('without git the folder itself gives the same files, and not what the app writes', { skip: hasGit() ? false : 'not a checkout of git: there is nothing to compare with' }, () => {
  assert.deepEqual(filesInFolder().sort(), keptFiles().sort());
});
test('a copy without git has the same sha256; what the app writes does not change it, a changed or a new file does', () => {
  const to = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'touchstone-release-')), 'copy'); for (const f of keptFiles()) { fs.mkdirSync(path.dirname(path.join(to, f)), { recursive: true }); fs.copyFileSync(path.join(ROOT, f), path.join(to, f)); }
  const was = stateOf(); assert.deepEqual(stateOf(to), was); assert.ok(was.files > 1000);
  fs.mkdirSync(path.join(to, 'data-latest', 'local'), { recursive: true }); fs.writeFileSync(path.join(to, 'data-latest', 'local', 'x.txt'), 'x'); fs.writeFileSync(path.join(to, '.env'), 'x'); assert.equal(stateOf(to).sha256, was.sha256);
  fs.appendFileSync(path.join(to, 'server', 'util.ts'), ' '); assert.notEqual(stateOf(to).sha256, was.sha256);
  fs.copyFileSync(path.join(ROOT, 'server', 'util.ts'), path.join(to, 'server', 'util.ts')); fs.writeFileSync(path.join(to, 'server', 'more.ts'), ''); assert.equal(stateOf(to).files, was.files + 1);
  fs.rmSync(path.dirname(to), { recursive: true });
});
test('.env.example names every setting the app reads, each once, and gives none of them', () => {
  // only for those who work on the app itself: recording answers, and the folder they lie in
  const OWN = ['DOTLINE_RECORD', 'DOTLINE_RECORDINGS_DIR'], text = fs.readFileSync(path.join(ROOT, '.env.example'), 'utf8'), named = [...text.matchAll(/^#(DOTLINE_\w+)=/gm)].map((m) => m[1]).sort();
  const read = new Set(['DOTLINE_REAL_CALL_SHARE_CLAUDE', 'DOTLINE_REAL_CALL_SHARE_CODEX']); for (const f of [...filesInFolder().filter((x) => /^server\/.*\.ts$/.test(x)), 'mcp.ts']) for (const m of fs.readFileSync(path.join(ROOT, f), 'utf8').matchAll(/\bsetting\('([A-Z_]+)'\)/g)) read.add(`DOTLINE_${m[1]}`);
  assert.deepEqual(named, [...read].filter((x) => !OWN.includes(x)).sort()); assert.doesNotMatch(text, /^DOTLINE_/m);
  assert.equal(execFileSync(process.execPath, ['--env-file=.env.example', '-p', "Object.keys(process.env).filter((k) => k.startsWith('DOTLINE_')).length"], { cwd: ROOT, encoding: 'utf8', env: { PATH: process.env.PATH } }).trim(), '0');
});
