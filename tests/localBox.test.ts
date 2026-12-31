// The box, tried from the inside by a script that was allowed: no network, no writing outside its own folder, no reading of the app's data or of other projects, no reaching of other programs.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { frames, localApp, NO_BOX, PROJECT, type StepIn } from './fakes/local.ts';
import { environment } from '../server/local/box.ts';

const TRY = `
import fs from 'node:fs'; import net from 'node:net'; import http from 'node:http'; import { spawnSync } from 'node:child_process'; import path from 'node:path';
const [out, data, projects, local, pid, home] = process.argv.slice(2), said = {};
const tried = (name, f) => { try { const x = f(); said[name] = 'yes ' + String(x).slice(0, 40); } catch (e) { said[name] = e.code ?? e.message; } };
tried('own folder', () => fs.writeFileSync(path.join(out, 'a'), 'a') ?? 'ok');
tried('work folder', () => fs.writeFileSync(path.join(out, '..', 'a'), 'a'));
tried('its script', () => fs.appendFileSync(process.argv[1], '//'));
tried('write the project', () => fs.writeFileSync(path.join(projects, 'x'), 'a'));
tried('write tmp', () => fs.writeFileSync('/tmp/touchstone-box-' + process.pid, 'a'));
tried('read the database', () => fs.readFileSync(path.join(data, 'dotline.db')).length);
tried('list the data', () => fs.readdirSync(data));
tried('read a project', () => fs.readFileSync(path.join(projects, '${PROJECT}', 'project.json'), 'utf8'));
tried('read the settings', () => fs.readdirSync(local));
tried('read ssh', () => fs.readdirSync(path.join(home, '.ssh')));
tried('hard link', () => fs.linkSync(path.join(data, 'dotline.db'), path.join(out, 'db')));
tried('signal the app', () => process.kill(Number(pid), 0));
tried('environment', () => Object.keys(process.env).filter((k) => /KEY|TOKEN|SECRET|(DOTLINE|TOUCHSTONE)_DATA/.test(k)).join() || 'nothing');
tried('open a program', () => { const r = spawnSync('/usr/bin/open', ['-g', '-a', 'Calculator']); if (r.status) throw Object.assign(new Error(), { code: 'no' }); return r.status; });
const net1 = await new Promise((r) => { const s = net.connect(Number(process.argv[8]), '127.0.0.1'); s.on('connect', () => r('yes')); s.on('error', (e) => r(e.code)); });
const listen = await new Promise((r) => { const s = http.createServer(); s.on('error', (e) => r(e.code)); s.listen(0, '127.0.0.1', () => r('yes')); });
fs.writeFileSync(path.join(out, 'said.txt'), JSON.stringify({ ...said, socket: net1, listen }));
process.exit(0);
`;
const one: StepIn[] = [{ id: 'try', name: 'ลอง', kind: 'local-script', script: 'try' }, { id: 'approve', name: 'ดู', kind: 'gate' }];
const entry = (args: string[]) => ({ ...frames(), id: 'try', file: 'try.mjs', args, out: { file: 'said.txt', kind: 'file' }, parts: undefined });
/** the app is started first, for its folders and its port; then the script is written and allowed */
async function tried(text: string, args: (x: Awaited<ReturnType<typeof localApp>>) => string[] = () => ['{out}']) {
  const x = await localApp({ steps: one, scripts: [], allow: false }), dir = path.join(x.at, PROJECT, 'local');
  fs.writeFileSync(path.join(dir, 'try.mjs'), text);
  fs.writeFileSync(path.join(dir, 'steps.json'), JSON.stringify({ steps: [entry(args(x))] }));
  await x.allowAll();
  const id = await x.send();
  await x.settle();
  return { x, id, said: () => JSON.parse(fs.readFileSync(path.join(x.app.temp, 'data', 'outputs', id, 'said.txt'), 'utf8')) };
}

test('what an allowed script cannot do', { skip: NO_BOX }, async () => {
  const { x, id, said } = await tried(TRY, (y) => ['{out}', y.app.context.config.dataDir, y.at, y.app.context.config.localDir, String(process.pid), process.env.HOME ?? '/', new URL(y.app.url).port]);
  try {
    assert.equal(x.state(id).state, 'waiting', x.state(id).error ?? '');
    const all = said();
    assert.deepEqual([all['own folder'], all.environment], ['yes ok', 'yes nothing']);
    for (const [what, how] of Object.entries(all)) if (!['own folder', 'environment'].includes(what)) assert.doesNotMatch(String(how), /^yes/, `${what}: ${how}`);
  } finally { await x.stop(); }
});

test('a link a script leaves behind leads nowhere: nothing of that part is used', { skip: NO_BOX }, async () => {
  const { x, id } = await tried(`import fs from 'node:fs'; fs.writeFileSync(process.argv[2] + '/said.txt', 'a'); fs.symlinkSync(process.argv[3] + '/dotline.db', process.argv[2] + '/more.txt');`, (y) => ['{out}', y.app.context.config.dataDir]);
  try {
    assert.match(x.state(id).error!, /ลิงก์/);
    assert.equal(fs.existsSync(path.join(x.app.temp, 'data', 'outputs', id)), false);

  } finally { await x.stop(); }
});

test('what a script starts by itself ends with it', { skip: NO_BOX }, async () => {
  const { x, id, said } = await tried(`import fs from 'node:fs'; import { spawn } from 'node:child_process'; const c = spawn('/bin/sleep', ['60'], { stdio: 'ignore' }); c.unref(); fs.writeFileSync(process.argv[2] + '/said.txt', JSON.stringify({ pid: c.pid })); process.exit(0);`);
  try {
    assert.equal(x.state(id).state, 'waiting');
    await x.until(() => { try { process.kill(said().pid, 0); return false; } catch { return true; } });
  } finally { await x.stop(); }
});

test('a script is told where the programs are under the name of today and the older one: one that was written before goes on working', () => {
  const env = environment({ runners: { ffmpeg: '/x/ffmpeg' } } as any, { root: '/r', out: '/o', tmp: '/t', home: '/h' });
  assert.deepEqual([env.DOTLINE_FFMPEG, env.TOUCHSTONE_FFMPEG], ['/x/ffmpeg', '/x/ffmpeg']);
});
