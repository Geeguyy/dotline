// The first start of a fresh install, as npm start makes it (server/latest.ts): an empty data folder leads to setup with nobody and nothing made up in it, and stays so after every later start.
// A data folder that was there already, and a start that asks for the samples, go as before.
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { startApp } from '../server/app.ts';
import { loadLatestConfig, seedLatest } from '../server/config.ts';
import { secretFile, showCommand } from '../server/setup.ts';
import { Client } from './helpers.ts';

for (const name of ['DOTLINE_DATA_DIR', 'DOTLINE_PROJECTS_DIR', 'DOTLINE_SAMPLES', 'DOTLINE_SETUP', 'DOTLINE_TRIAL_LOGIN', 'DOTLINE_PRIVATE_PROJECTS_DIR']) delete process.env[name];
process.env.DOTLINE_LOCAL_DIR = path.join(os.tmpdir(), 'touchstone-no-config-here'); // what the config of this machine says is not asked
const fresh = () => path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'touchstone-first-')), 'data');
type App = Awaited<ReturnType<typeof startApp>>;
async function run(dataDir: string, look: (app: App, me: Client) => Promise<void>) {
  const config = loadLatestConfig({ port: 0, dataDir, privateProjectsDir: null, claudeBin: '/usr/bin/false', codexBin: '/usr/bin/false' }); seedLatest(config); const app = await startApp(config);
  try { await look(app, new Client(app.url)); } finally { await app.context.queue.idle(); await new Promise((r) => { app.server.close(r); app.server.closeAllConnections(); }); app.context.db.close(); }
}
const count = (app: App, t: string) => (app.context.db.prepare(`SELECT COUNT(*) AS n FROM ${t}`).get() as { n: number }).n, all = (app: App) => ['companies', 'users'].map((t) => count(app, t));
const leads = async (app: App) => { const r = await fetch(`${app.url}/`, { redirect: 'manual' }); await r.text(); return r.headers.get('location'); };

test('an empty data folder leads to setup, also when it is closed before setup was done; after it, the next start brings nothing made up', async () => {
  const dir = fresh(), password = crypto.randomBytes(9).toString('hex');
  for (const _ of [1, 2]) await run(dir, async (app) => { assert.deepEqual([all(app), await leads(app), app.context.projects().length], [[0, 0], '/setup', 0]); });
  await run(dir, async (app, me) => { const r = await me.post('/api/setup', { secret: fs.readFileSync(secretFile(app.context.config), 'utf8').trim(), name: 'First Person', username: 'first.person', password, company: 'Small Workshop' }); assert.equal(r.status, 200, JSON.stringify(r.data)); });
  assert.deepEqual([loadLatestConfig({ dataDir: dir }).setup, loadLatestConfig({ dataDir: dir, samples: true }).setup], [true, false], 'a test that names what it wants gets it, whatever was started in this folder');
  process.env.DOTLINE_SAMPLES = '1'; // not even when the samples are asked for: they are for a folder of their own
  try {
    for (const _ of [1, 2]) {
      await run(dir, async (app, me) => { assert.deepEqual([all(app), await leads(app), app.context.projects().length], [[1, 2], '/login', 0]); assert.notEqual((await me.post('/api/login/trial', { username: 'builder' })).status, 200); assert.equal((await me.post('/api/login', { username: 'first.person', password })).status, 200); });
      delete process.env.DOTLINE_SAMPLES;
    }
  } finally { delete process.env.DOTLINE_SAMPLES; }
});
test('the samples come when they are asked for, and a data folder that has them starts as before', async () => {
  const dir = fresh(); process.env.DOTLINE_SAMPLES = '1';
  let was: number[] = []; try { await run(dir, async (app, me) => { was = all(app); assert.ok(was[0] >= 3 && was[1] > 3 && app.context.projects().length > 3); assert.equal((await me.post('/api/login/trial', { username: 'builder' })).status, 200); }); } finally { delete process.env.DOTLINE_SAMPLES; }
  await run(dir, async (app, me) => { assert.deepEqual(all(app), was); assert.ok(app.context.projects().length > 3); assert.equal((await me.post('/api/login/trial', { username: 'builder' })).status, 200); });
});
test('the terminal says the address, the file of the secret and a command that prints it, and never the secret; once there is an owner it says only where the app is', async () => {
  const dir = path.join(path.dirname(fresh()), 'my data'), start = async (last: RegExp, look: (said: string) => Promise<void>) => { // a folder with a space, as "AI Studio" has
    const child = spawn(process.execPath, [path.join(import.meta.dirname, '..', 'server', 'latest.ts')], { env: { ...process.env, DOTLINE_DATA_DIR: dir, DOTLINE_PORT: '0' }, stdio: ['ignore', 'pipe', 'pipe'] }), over = new Promise((r) => { child.once('exit', r); }); let said = '', bad = ''; child.stderr.on('data', (x) => { bad += x; });
    try { await new Promise<void>((yes, no) => { child.stdout.on('data', (x) => { said += x; if (last.test(said)) yes(); }); child.once('exit', () => no(new Error(bad))); setTimeout(() => no(new Error(`it said only: ${said}${bad}`)), 20_000).unref(); }); await look(said); } finally { child.kill('SIGTERM'); await over; }
  };
  await start(/until setup is done\./, async (said) => {
    const file = path.join(dir, 'local', 'setup-secret.txt'), secret = fs.readFileSync(file, 'utf8').trim(), url = /http:\/\/127\.0\.0\.1:\d+/.exec(said)![0], command = said.split('\n').find((x) => x.trim().startsWith('cat '))!.trim();
    assert.equal(command, `cat "${file}"`); assert.equal(execFileSync('/bin/sh', ['-c', command], { encoding: 'utf8' }).trim(), secret); assert.ok(!said.includes(secret)); assert.doesNotMatch(said, /[\u0e00-\u0e7f]/);
    assert.equal((await new Client(url).post('/api/setup', { secret, name: 'First Person', username: 'first.person', password: crypto.randomBytes(9).toString('hex'), company: 'Small Workshop' })).status, 200);
  });
  await start(/Your data is in .*\n/, async (said) => { assert.match(said, /dotline is open at http/); assert.doesNotMatch(said, /secret|set ?up/i); });
});
test('the command is right for any folder name', () => {
  for (const name of ['plain', 'two words', 'a"b', "it's", '$HOME `x` \\ !1']) { const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'touchstone-cat-')), name); fs.writeFileSync(file, name); assert.equal(execFileSync('/bin/sh', ['-c', showCommand(file)], { encoding: 'utf8' }), name); }
});
