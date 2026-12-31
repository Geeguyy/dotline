// Where the projects of the latest app are: a folder of the person outside the code, made on the first start, with the samples once.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { startApp } from '../server/app.ts';
import { loadLatestConfig, ROOT, seedLatest, type Config } from '../server/config.ts';
import { listSamples } from '../server/samples.ts';
import { Client } from './helpers.ts';

for (const name of ['DATA_DIR', 'PROJECTS_DIR', 'SAMPLES', 'PRIVATE_PROJECTS_DIR']) for (const app of ['DOTLINE', 'TOUCHSTONE']) delete process.env[`${app}_${name}`];
const REALS = ['dotline', 'Touchstone'].map((n) => path.join(os.userInfo().homedir, n)); // the folder of today, and the one from before the app was called dotline
const fresh = () => fs.mkdtempSync(path.join(os.tmpdir(), 'touchstone-home-'));
const config = (temp: string, more: Partial<Config> = {}) => loadLatestConfig({ port: 0, dataDir: path.join(temp, 'data'), projectsDir: path.join(temp, 'Projects'), privateProjectsDir: null, samples: true, claudeBin: '/usr/bin/false', codexBin: '/usr/bin/false', ...more });
const folders = (temp: string) => fs.readdirSync(path.join(temp, 'Projects')).filter((n) => !n.startsWith('.')).sort();
const noted = (temp: string) => JSON.parse(fs.readFileSync(path.join(temp, 'Projects', '.samples.json'), 'utf8'));
const SAMPLES = listSamples().map((s) => s.id).sort();

async function running(c: Config, run: (as: (username: string) => Promise<Client>) => Promise<void>) {
  const app = await startApp(c);
  try { await run(async (username) => { const x = new Client(app.url); assert.equal((await x.post('/api/login/trial', { username })).status, 200, username); return x; }); } finally { await new Promise((done) => app.server.close(done)); app.context.db.close(); }
}

test('a test can not reach the real home: not by saying nothing, not by naming it, whatever HOME is', () => {
  const was = REALS.map((r) => fs.existsSync(r));
  assert.throws(() => loadLatestConfig(), /a test must (say where its projects are|not use the real projects folder)/);
  const home = process.env.HOME;
  try { process.env.HOME = fresh(); assert.throws(() => loadLatestConfig(), /a test must say/); } finally { process.env.HOME = home; }
  for (const real of REALS) for (const dir of [real, path.join(real, 'Projects'), path.join(real.toUpperCase(), 'x'), path.join(real, 'a', '..', 'Projects')]) assert.throws(() => loadLatestConfig({ projectsDir: dir }), /must not use the real projects folder/, dir);
  for (const name of ['DOTLINE_PROJECTS_DIR', 'TOUCHSTONE_PROJECTS_DIR']) { process.env[name] = path.join(REALS[0], 'Projects'); try { assert.throws(() => loadLatestConfig(), /must not use the real/); } finally { delete process.env[name]; } }
  assert.deepEqual(REALS.map((r) => fs.existsSync(r)), was);
});

// asked of another process that is no test, whose home is a throwaway folder; it only reads the settings and makes nothing
const ask = (home: string, env: Record<string, string> = {}, code = ROOT) => { const c = JSON.parse(execFileSync(process.execPath, ['--input-type=module', '-e', `const { loadLatestConfig } = await import(${JSON.stringify(path.join(code, 'server', 'config.ts'))}); const { dataDir, projectsDir, port } = loadLatestConfig(); console.log(JSON.stringify({ dataDir, projectsDir, port }))`], { env: { PATH: process.env.PATH, HOME: home, ...env }, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })); return [c.dataDir, c.projectsDir, c.port]; };
const lay = (...file: string[]) => { fs.mkdirSync(path.dirname(path.join(...file)), { recursive: true }); fs.writeFileSync(path.join(...file), ''); };

test('outside a test: ~/dotline when nobody says another place; a copy with a data folder of its own keeps its projects there', () => {
  const home = fresh(), d = path.join(home, 'd');
  assert.deepEqual(ask(home), [path.join(home, 'dotline', 'Data'), path.join(home, 'dotline', 'Projects'), 8983]);
  assert.deepEqual(ask(home, { DOTLINE_DATA_DIR: d, DOTLINE_PORT: '9000' }), [d, path.join(d, 'projects'), 9000]);
  assert.deepEqual(ask(home, { DOTLINE_DATA_DIR: d, DOTLINE_PROJECTS_DIR: path.join(home, 'p') }), [d, path.join(home, 'p'), 8983]);
  assert.deepEqual(fs.readdirSync(home), []);
});

test('who began under the older name goes on there: ~/Touchstone and the TOUCHSTONE_ settings, and nothing is made or moved', () => {
  for (const file of [['Data', 'touchstone.db'], ['Data', 'local', 'config.json'], ['Projects', 'mine', 'project.json']]) {
    const home = fresh(), old = path.join(home, 'Touchstone'); lay(old, ...file); const was = fs.readdirSync(home, { recursive: true });
    assert.deepEqual(ask(home), [path.join(old, 'Data'), path.join(old, 'Projects'), 8983], file.join('/')); assert.deepEqual(fs.readdirSync(home, { recursive: true }), was);
  }
  const home = fresh(), d = path.join(home, 'd'), e = path.join(home, 'e');
  assert.deepEqual(ask(home, { TOUCHSTONE_DATA_DIR: d, TOUCHSTONE_PORT: '9001' }), [d, path.join(d, 'projects'), 9001]);
  assert.deepEqual(ask(home, { TOUCHSTONE_DATA_DIR: d, DOTLINE_DATA_DIR: e, TOUCHSTONE_PORT: '9001' }), [e, path.join(e, 'projects'), 9001], 'the new name goes before the older one');
  lay(home, 'Touchstone', 'Data', 'touchstone.db'); lay(home, 'dotline', 'Data', 'dotline.db');
  assert.deepEqual(ask(home).slice(0, 2), [path.join(home, 'dotline', 'Data'), path.join(home, 'dotline', 'Projects')], 'one that has begun under the new name stays there');
});

test('code that lies in ~/dotline itself is told so before anything is made: the data would go away with it', () => {
  const home = fs.realpathSync(fresh()), code = path.join(home, 'dotline'); fs.mkdirSync(code); for (const d of ['server', 'samples']) fs.symlinkSync(path.join(ROOT, d), path.join(code, d)); fs.rmSync(path.join(code, 'server')); fs.cpSync(path.join(ROOT, 'server'), path.join(code, 'server'), { recursive: true }); const was = fs.readdirSync(code);
  assert.throws(() => ask(home, {}, code), /DOTLINE_DATA_DIR/); assert.deepEqual(fs.readdirSync(code), was);
  assert.equal(ask(home, { DOTLINE_DATA_DIR: path.join(home, 'd') }, code)[0], path.join(home, 'd'));
});

test('first start makes the folder and copies the samples, and writes down which', () => {
  const temp = fresh(), c = config(temp);
  seedLatest(c);
  assert.deepEqual(folders(temp), SAMPLES);
  assert.deepEqual(Object.keys(noted(temp)).sort(), SAMPLES);
  assert.deepEqual(fs.readFileSync(path.join(temp, 'Projects', 'customer-reply', 'map.json')), fs.readFileSync(path.join(ROOT, 'samples', 'customer-reply', 'map.json')));
});

test('a removed sample is not copied again, nor when nobody can read what was written down', () => {
  const temp = fresh(), c = config(temp);
  seedLatest(c);
  fs.renameSync(path.join(temp, 'Projects', 'staff-leave'), path.join(temp, 'gone'));
  seedLatest(c);
  assert.ok(!folders(temp).includes('staff-leave'));
  fs.writeFileSync(path.join(temp, 'Projects', '.samples.json'), '{ "customer-reply": ');
  const said = console.error; console.error = () => {};
  try { seedLatest(c); } finally { console.error = said; }
  assert.ok(!folders(temp).includes('staff-leave'));
});

test('a changed sample file is the same after a restart and after a newer sample; a sample the app brings later comes by itself', () => {
  const temp = fresh(), c = config(temp), file = path.join(temp, 'Projects', 'customer-reply', 'brain', 'คืนเงิน.md'), list = path.join(temp, 'Projects', '.samples.json');
  seedLatest(c);
  fs.writeFileSync(file, 'แก้เอง');
  seedLatest(c);
  assert.equal(fs.readFileSync(file, 'utf8'), 'แก้เอง');
  // as if version 0 was copied, so the one of the app is newer; and as if one sample was not known then
  const { 'staff-leave': _, ...rest } = noted(temp);
  fs.writeFileSync(list, JSON.stringify({ ...rest, 'customer-reply': { version: 0, at: 'x' } }));
  fs.renameSync(path.join(temp, 'Projects', 'staff-leave'), path.join(temp, 'gone'));
  seedLatest(c);
  assert.equal(fs.readFileSync(file, 'utf8'), 'แก้เอง');
  assert.equal(noted(temp)['customer-reply'].version, 0);
  assert.ok(folders(temp).includes('staff-leave'));
});

test('a folder of one\'s own with the name of a later sample stays as it is and is not taken for the sample', () => {
  const temp = fresh(), c = config(temp), own = path.join(temp, 'Projects', 'staff-leave');
  fs.mkdirSync(own, { recursive: true });
  fs.writeFileSync(path.join(temp, 'Projects', '.samples.json'), '{}');
  fs.writeFileSync(path.join(own, 'mine.txt'), 'ของฉัน');
  seedLatest(c);
  assert.deepEqual(fs.readdirSync(own), ['mine.txt']);
  assert.ok(!('staff-leave' in noted(temp)));
});

test('what was made before there was a Projects folder comes along: a copy, with what the sample has beside it, and the old folder stays', () => {
  const temp = fresh(), c = config(temp), old = path.join(temp, 'data', 'projects');
  fs.cpSync(path.join(ROOT, 'samples', 'customer-reply'), path.join(old, 'customer-reply'), { recursive: true });
  fs.renameSync(path.join(old, 'customer-reply', 'map.json'), path.join(temp, 'map-away.json'));
  fs.writeFileSync(path.join(old, 'customer-reply', 'workflows', 'draft', 'v4.json'), '{"mine":true}');
  fs.cpSync(path.join(ROOT, 'samples', 'staff-leave'), path.join(old, 'my-own'), { recursive: true });
  seedLatest(c);
  assert.deepEqual(folders(temp), [...SAMPLES, 'my-own'].sort());
  assert.equal(fs.readFileSync(path.join(temp, 'Projects', 'customer-reply', 'workflows', 'draft', 'v4.json'), 'utf8'), '{"mine":true}');
  assert.ok(fs.existsSync(path.join(temp, 'Projects', 'customer-reply', 'map.json')), 'a file the older sample did not have');
  assert.ok(fs.existsSync(path.join(old, 'my-own')) && !fs.existsSync(path.join(old, 'customer-reply', 'map.json')), 'the old one is not touched');
});

test('samples off: every role\'s first page opens with no project, and the admin can still make one', async () => {
  const temp = fresh(), c = config(temp, { samples: false });
  seedLatest(c);
  assert.deepEqual(folders(temp), []);
  await running(c, async (as) => {
    for (const username of ['staff', 'builder', 'admin']) {
      const me = await as(username), said = (await me.get('/api/me')).data;
      assert.deepEqual(said.projects, [], username);
      for (const page of ['/api/projects']) assert.equal((await me.get(page)).status, 200, `${username} ${page}`);
    }
    const admin = await as('admin');
    for (const page of ['/api/admin/projects', '/api/admin/people', '/api/admin/usage', '/api/admin/log', '/api/admin/reviews', '/api/release-policy']) assert.equal((await admin.get(page)).status, 200, page);
    assert.equal((await admin.get('/api/admin/projects')).data.create.ok, true);
    assert.equal((await as('owner')).cookie.length > 0, true);
  });
});
