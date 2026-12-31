// The strict box of made tools (server/made/box.ts, run.ts, probe.ts) with real processes: every forbidden thing is closed, and what a person reads says why in plain words.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { forgetMachine } from '../server/made/box.ts';
import { forgetProbe, probe, PROBE_CODE, whyOff } from '../server/made/probe.ts';
import { HARNESS, runTool } from '../server/made/run.ts';
import { FORM, type ToolSpec } from '../server/made/spec.ts';
import { CAN, CAN_MEDIA, FFMPEG_VERSION, madeTools, PYTHON, RUNTIME } from './fakes/madeMachine.ts';

let temp = '', config: any;
before(() => {
  temp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'touchstone-made-')));
  for (const d of ['data', 'projects', 'local']) fs.mkdirSync(path.join(temp, d));
  fs.writeFileSync(path.join(temp, 'data', 'secret.txt'), 'the app data');
  config = { dataDir: path.join(temp, 'data'), projectsDir: path.join(temp, 'projects'), localDir: path.join(temp, 'local'), madeTools: madeTools() };
});
after(() => { fs.rmSync(temp, { recursive: true, force: true }); forgetMachine(); forgetProbe(); });

const tool = (code: string, more: Partial<ToolSpec> = {}): ToolSpec => ({ form: FORM, id: 't', version: 1, name: 't', purpose: 'a test', inputs: [], outputs: [{ id: 'said', name: 'said', about: '', kind: 'text' }],
  language: 'python', runtime: RUNTIME, programs: [], packages: [], limits: { seconds: 5, memoryMb: 256, outMb: 5 }, code, tests: [], ...more });
const body = (lines: string) => `import os, socket, subprocess, sys\ndef run(inputs, files, out):\n${lines.split('\n').map((l) => `    ${l}`).join('\n')}\n`;

test('a plain tool runs and gives what it said it gives', { skip: !CAN && 'no sandbox-exec or Python here' }, async () => {
  const r = await runTool(config, tool(body("return {'said': 'hello ' + str(sum([1, 2]))}")), { inputs: {}, files: {} });
  assert.deepEqual([r.ok, r.ended, r.outputs.said], [true, 'ok', 'hello 3'], r.error ?? '');
  assert.equal(fs.readdirSync(path.join(temp, 'data', 'made', 'work')).length, 0, 'nothing of the run is left');
});

test('network, home, the app\'s data, writing outside and another program are all closed, and the tool is told so', { skip: !CAN && 'no sandbox-exec or Python here' }, async () => {
  const tries: [string, string][] = [
    ['network', "socket.create_connection(('1.1.1.1', 443), 2)"],
    ['dns', "socket.gethostbyname('example.com')"],
    ['home', `os.listdir(${JSON.stringify(os.homedir())})`],
    ['data', `open(${JSON.stringify(path.join(temp, 'data', 'secret.txt'))}).read()`],
    ['write outside', `open(${JSON.stringify(path.join(temp, 'data', 'x.txt'))}, 'w').write('x')`],
    ['another program', "subprocess.run(['/bin/sh', '-c', 'true'], check=True)"],
    ['etc', "open('/etc/passwd').read()"],
  ];
  for (const [what, line] of tries) {
    const r = await runTool(config, tool(body(`${line}\nreturn {'said': 'open'}`)), { inputs: {}, files: {} });
    assert.equal(r.ok, false, `${what} must be closed`);
    assert.equal(r.ended, 'failed');
    assert.match(r.error ?? '', /PermissionError|Operation not permitted|gaierror|BlockingIOError|OSError/, `${what}: ${r.error}`);
    assert.ok(!(r.error ?? '').includes(temp) && !(r.error ?? '').includes(os.homedir()), 'the words hold no path of this machine');
  }
  assert.equal(fs.existsSync(path.join(temp, 'data', 'x.txt')), false);
});

test('a loop, memory and a large file are stopped with words a person understands', { skip: !CAN && 'no sandbox-exec or Python here' }, async () => {
  const loop = await runTool(config, tool(body('while True: pass'), { limits: { seconds: 2, memoryMb: 256, outMb: 5 } }), { inputs: {}, files: {} });
  assert.deepEqual([loop.ok, loop.ended], [false, 'time']); assert.match(loop.error!, /เวลาเกิน/);
  assert.ok(loop.ms < 6000, `stopped in time (${loop.ms} ms)`);
  const memory = await runTool(config, tool(body("x = []\nwhile True: x.append(' ' * 10_000_000)"), { limits: { seconds: 20, memoryMb: 128, outMb: 5 } }), { inputs: {}, files: {} });
  assert.deepEqual([memory.ok, memory.ended], [false, 'memory']); assert.match(memory.error!, /หน่วยความจำ/);
  const large = await runTool(config, tool(body("f = open(os.path.join(out, 'big.bin'), 'wb')\nwhile True: f.write(b'0' * 1_000_000)"), { limits: { seconds: 20, memoryMb: 256, outMb: 2 } }), { inputs: {}, files: {} });
  assert.equal(large.ok, false); assert.ok(['size', 'failed'].includes(large.ended), large.ended); assert.match(large.error!, /ไฟล์ใหญ่เกิน|File too large|OSError|ใหญ่/);
});

test('a link in out, a path for a file output and a wrong kind are refused; a secret-looking path is not shown', { skip: !CAN && 'no sandbox-exec or Python here' }, async () => {
  const file = (code: string) => tool(body(code), { outputs: [{ id: 'clip', name: 'Clip', about: '', kind: 'video' }] });
  const link = await runTool(config, file("os.symlink('/etc/passwd', os.path.join(out, 'a.mp4'))\nreturn {'clip': 'a.mp4'}"), { inputs: {}, files: {} });
  assert.equal(link.ok, false); assert.match(link.error!, /PermissionError|ลิงก์/);
  const away = await runTool(config, file("return {'clip': '/etc/passwd'}"), { inputs: {}, files: {} });
  assert.equal(away.ended, 'refused'); assert.match(away.error!, /ชื่อไฟล์ใน out/);
  const wrong = await runTool(config, file("open(os.path.join(out, 'a.mp4'), 'w').write('not a video at all')\nreturn {'clip': 'a.mp4'}"), { inputs: {}, files: {} });
  assert.equal(wrong.ended, 'refused'); assert.match(wrong.error!, /ไม่ใช่วิดีโอ/);
  const secret = await runTool(config, tool(body(`print(${JSON.stringify(path.join(os.homedir(), '.ssh', 'id_rsa'))}, out)\nprint('sk-ant-' + 'a' * 30)\nreturn {'said': out + ' ' + ${JSON.stringify(os.homedir())}}`)), { inputs: {}, files: {} });
  assert.equal(secret.ok, true, secret.error ?? '');
  for (const words of [secret.log, String(secret.outputs.said)]) { assert.ok(!words.includes(os.homedir()) && !words.includes(temp), words); assert.ok(!/sk-ant-a{30}/.test(words)); }
  const extra = await runTool(config, tool(body("return {'said': 'x', 'more': 1}")), { inputs: {}, files: {} });
  assert.equal(extra.ended, 'refused');
});

test('only the named programs may start: ffmpeg works when named, not otherwise', { skip: !CAN_MEDIA && 'no ffmpeg here' }, async () => {
  const make = body("r = subprocess.run(['ffmpeg', '-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i', 'testsrc=d=1:s=64x64', '-y', os.path.join(out, 'a.mp4')], capture_output=True)\nreturn {'clip': 'a.mp4'}");
  const named = await runTool(config, tool(make, { programs: [{ name: 'ffmpeg', version: FFMPEG_VERSION }], outputs: [{ id: 'clip', name: 'Clip', about: '', kind: 'video' }] }), { inputs: {}, files: {} });
  assert.equal(named.ok, true, named.error ?? ''); assert.ok(named.files.clip.bytes > 100);
  const unnamed = await runTool(config, tool(make, { outputs: [{ id: 'clip', name: 'Clip', about: '', kind: 'video' }] }), { inputs: {}, files: {} });
  assert.equal(unnamed.ok, false);
  const otherVersion = await runTool(config, tool(make, { programs: [{ name: 'ffmpeg', version: '0.1' }], outputs: [{ id: 'clip', name: 'Clip', about: '', kind: 'video' }] }), { inputs: {}, files: {} });
  assert.match(otherVersion.error!, /ตั้งไว้กับ ffmpeg 0.1/);
  const otherRuntime = await runTool(config, tool(body("return {'said': 'x'}"), { runtime: '2.7.18' }), { inputs: {}, files: {} });
  assert.match(otherRuntime.error!, /Python 2.7.18/);
});

test('the probe finds the box closed here; outside the box the same probe finds things open, so it can see', { skip: !CAN && 'no sandbox-exec or Python here' }, async () => {
  const p = await probe(config);
  assert.deepEqual([p.closed, p.open], [true, []], p.why ?? '');
  assert.equal(await whyOff(config), null);
  // the same code without the box: it must report what it could do
  const dir = path.join(temp, 'loose'); fs.mkdirSync(dir); fs.writeFileSync(path.join(dir, 'tool.py'), PROBE_CODE); fs.writeFileSync(path.join(dir, 'h.py'), HARNESS); fs.writeFileSync(path.join(dir, 'f'), 'x');
  fs.writeFileSync(path.join(dir, 'run.json'), JSON.stringify({ code: path.join(dir, 'tool.py'), inputs: { places: { port: 9, home: os.homedir(), data: config.dataDir, projects: config.projectsDir, config: config.localDir, others: dir, pid: process.pid, ffmpeg: '' } }, files: { file: path.join(dir, 'f') }, out: dir, cpu: 30, fsize: 10_000_000 }));
  const ran = spawnSync(PYTHON!, ['-I', '-S', path.join(dir, 'h.py'), path.join(dir, 'run.json')], { stdio: ['ignore', 'ignore', 'ignore', 'pipe'], encoding: 'utf8', env: { HOME: os.homedir() } });
  const open = JSON.parse(String(ran.output[3])).outputs.open as string[];
  for (const mark of ['/private/tmp/touchstone-probe-wrote-here', path.join(config.dataDir, 'probe-wrote-here')]) fs.rmSync(mark, { force: true });
  for (const x of ['home', 'data', 'projects', 'config', 'etc', 'writeData', 'shell', 'signal', 'symlink', 'env']) assert.ok(open.includes(x), `the probe sees ${x} when it is open: ${open}`);
});

test('off, no runtime, or no box: nothing made runs, and the words say why', async () => {
  forgetMachine();
  assert.match((await whyOff({ ...config, madeTools: madeTools(false) }))!, /ยังไม่เปิด/);
  assert.match((await whyOff({ ...config, madeTools: { on: true, python: path.join(temp, 'no-python'), programs: {} } }))!, /Python/);
  const r = await runTool({ ...config, madeTools: madeTools(false) }, tool(body("return {'said': 'x'}")), { inputs: {}, files: {} });
  assert.deepEqual([r.ok, r.ended], [false, 'refused']);
});
