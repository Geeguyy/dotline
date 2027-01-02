// The app as a program of its own: closing it stops the AI it had asked, a taken port is said in plain words, and its two counts of AI calls are one.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { useOf } from '../server/studio/spent.ts';

const ROOT = path.join(import.meta.dirname, '..'), wait = (ms: number) => new Promise((r) => { setTimeout(r, ms); }), folder = () => fs.mkdtempSync(path.join(os.tmpdir(), 'dotline-start-'));
const there = (pid: number) => { try { process.kill(pid, 0); return true; } catch { return false; } };
const until = async (is: () => boolean, what: string) => { for (let i = 0; i < 200; i += 1) { if (is()) return; await wait(50); } assert.fail(what); };

for (const how of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const) test(`closed by ${how}, the app takes the AI it had asked with it, and what that AI had started`, async () => {
  const dir = folder(), pids = path.join(dir, 'pids'), bin = path.join(dir, 'ai.sh'), app = path.join(dir, 'app.mjs');
  fs.writeFileSync(bin, `#!/bin/sh\nsleep 300 &\necho "$$ $!" > "${pids}"\nwait\n`, { mode: 0o755 });
  fs.writeFileSync(app, `import { runCli } from ${JSON.stringify(path.join(ROOT, 'server/ai/cli.ts'))};\nprocess.once('${how}', () => process.exit(0));\nvoid runCli(${JSON.stringify(bin)}, [], { env: { PATH: process.env.PATH }, timeoutMs: 300000 });\n`);
  const child = spawn(process.execPath, [app], { stdio: 'ignore' }); await until(() => fs.existsSync(pids) && fs.readFileSync(pids, 'utf8').trim() !== '', 'the AI was never started');
  const asked = fs.readFileSync(pids, 'utf8').trim().split(' ').map(Number); assert.ok(asked.every(there)); child.kill(how);
  try { await until(() => !asked.some(there), 'the AI goes on without the app'); } finally { for (const pid of asked) if (there(pid)) process.kill(pid, 'SIGKILL'); }
});
test('a port that is taken is said in plain words, with what to do, and nothing of the program around it', async () => {
  const other = net.createServer(); await new Promise<void>((r) => { other.listen(0, '127.0.0.1', r); }); const { port } = other.address() as net.AddressInfo, dir = folder();
  try {
    const child = spawn(process.execPath, ['server/latest.ts'], { cwd: ROOT, env: { PATH: process.env.PATH, HOME: dir, DOTLINE_PORT: String(port), DOTLINE_DATA_DIR: path.join(dir, 'data'), DOTLINE_LOCAL_DIR: path.join(dir, 'local') } }); let said = ''; for (const s of [child.stdout, child.stderr]) s.on('data', (x) => { said += x; });
    const code = await new Promise((r) => { child.on('close', r); }); assert.equal(code, 1, said); assert.match(said, new RegExp(`Port ${port} is already in use`)); assert.match(said, new RegExp(`http://127\\.0\\.0\\.1:${port}`)); assert.match(said, /DOTLINE_PORT=/); assert.doesNotMatch(said, /EADDRINUSE|    at |node:/);
  } finally { other.close(); }
});
test('Overview counts the calls as Runs does: each one that was made, none twice, and a pretend one apart', () => {
  const s = (calls: number, reported = calls, i = 10, o = 5) => ({ calls, reported, in: reported ? i : null, out: reported ? o : null, runs: 1 }), all = (total: object, simulated: object) => ({ total, simulated }) as any;
  assert.deepEqual(useOf(all(s(3), s(1, 1, 2, 2))), { real: { calls: 3, tokens: 15 }, simulated: { calls: 1, tokens: 4 } });
  assert.deepEqual(useOf(all(s(2, 0), s(0, 0))), { real: { calls: 2, tokens: null }, simulated: { calls: 0, tokens: 0 } });
});
