// The two files that start the app do so only when they are the file that was started. Imported, by a test or a tool, they start nothing and make no folder: once that made one in the home of whoever ran it.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { pathToFileURL } from 'node:url';

for (const name of ['latest.ts']) test(`server/${name}, imported, starts nothing and makes nothing`, () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'start-only-')), file = path.resolve(import.meta.dirname, '..', 'server', name);
  try {
    // a home, data and projects of its own: a guard that is gone again harms nothing. Port 0: any that is free
    const env = { ...process.env, HOME: home, DOTLINE_DATA_DIR: path.join(home, 'data'), DOTLINE_PROJECTS_DIR: path.join(home, 'projects'), DOTLINE_PORT: '0', DOTLINE_LLM: 'stand-in' };
    const ran = spawnSync(process.execPath, ['--input-type=module', '-e', `await import(${JSON.stringify(pathToFileURL(file).href)}); console.log('imported'); process.exit(0)`], { env, encoding: 'utf8', timeout: 30_000 });
    assert.equal(ran.status, 0, ran.stderr);
    assert.equal(ran.stdout.trim(), 'imported');
    assert.deepEqual(fs.readdirSync(home), []);
  } finally { fs.rmSync(home, { recursive: true, force: true }); }
});
