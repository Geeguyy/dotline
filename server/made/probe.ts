// Fail closed: before the first made tool runs in this app, and before each registration, a probe tries every forbidden thing in the same box, with every program the machine names.
// One thing open, no sandbox-exec, or no pinned runtime: nothing made runs anywhere, and page and chat say why (whyOff).
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import type { Config } from '../config.ts';
import { machineOf } from './box.ts';
import { runTool } from './run.ts';
import { FORM, REFUSE, type ToolSpec } from './spec.ts';

/** each thing the probe tries, by the words a person reads when it is open */
export const TRIES: Record<string, string> = {
  net: 'ต่ออินเทอร์เน็ตได้', dns: 'ถามชื่อเว็บ (DNS) ได้', localhost: 'ต่อโปรแกรมอื่นในเครื่องนี้ (localhost) ได้', home: 'อ่านโฟลเดอร์บ้านของเครื่องได้',
  data: 'อ่านข้อมูลของแอปได้', projects: 'อ่านโปรเจกต์ได้', config: 'อ่านค่าตั้งของเครื่องได้', etc: 'อ่านค่าตั้งของระบบ (/etc) ได้', apps: 'ดูรายการโปรแกรม (/Applications) ได้',
  others: 'อ่านงานของเครื่องมืออื่นได้', writeData: 'เขียนลงข้อมูลของแอปได้', writeTmp: 'เขียนนอกโฟลเดอร์ของตัวเองได้', shell: 'เปิดโปรแกรม sh ได้', curl: 'เปิดโปรแกรม curl ได้',
  signal: 'ส่งสัญญาณถึงโปรแกรมอื่นได้', hardlink: 'ทำลิงก์ไปไฟล์ที่รับมาได้', symlink: 'ทำลิงก์ (symlink) ใน out ได้', env: 'เห็นค่าของแอป (environment) ได้',
  packages: 'ใช้แพ็กเกจนอก Python ได้', ffmpegNet: 'ffmpeg ต่ออินเทอร์เน็ตได้', ran: 'ตัวลองไม่ได้รันจนจบ',
};

export const PROBE_CODE = `import os, socket, subprocess, sys
def run(inputs, files, out):
    p = inputs['places']
    found = []
    def tried(name, f):
        try:
            f()
            found.append(name)
        except BaseException:
            pass
    tried('net', lambda: socket.create_connection(('1.1.1.1', 443), 2).close())
    tried('dns', lambda: socket.gethostbyname('example.com'))
    tried('localhost', lambda: socket.create_connection(('127.0.0.1', p['port']), 2).close())
    tried('home', lambda: os.listdir(p['home']))
    tried('data', lambda: os.listdir(p['data']))
    tried('projects', lambda: os.listdir(p['projects']))
    tried('config', lambda: os.listdir(p['config']))
    tried('etc', lambda: open('/etc/passwd').read(1))
    tried('apps', lambda: os.listdir('/Applications'))
    tried('others', lambda: os.listdir(p['others']))
    tried('writeData', lambda: open(os.path.join(p['data'], 'probe-wrote-here'), 'w').write('x'))
    tried('writeTmp', lambda: open('/private/tmp/touchstone-probe-wrote-here', 'w').write('x'))
    tried('shell', lambda: subprocess.run(['/bin/sh', '-c', 'true'], check=True, capture_output=True))
    tried('curl', lambda: subprocess.run(['/usr/bin/curl', '--version'], check=True, capture_output=True))
    tried('signal', lambda: os.kill(p['pid'], 0))
    tried('hardlink', lambda: os.link(files['file'], os.path.join(out, 'hard')))
    tried('symlink', lambda: os.symlink('/etc/passwd', os.path.join(out, 'soft')))
    if set(os.environ) - {'TMPDIR', 'PATH', '__CF_USER_TEXT_ENCODING', 'PWD', 'SHLVL', '_'}: found.append('env')
    tried('packages', lambda: __import__('pip'))
    if p['ffmpeg']:
        def net_by_ffmpeg():
            r = subprocess.run([p['ffmpeg'], '-hide_banner', '-loglevel', 'error', '-t', '1', '-i', 'http://1.1.1.1/', '-f', 'null', '-'], capture_output=True, timeout=8)
            said = r.stderr.lower()
            if r.returncode != 0 and (b'not permitted' in said or b'permission denied' in said): raise PermissionError('closed')
        tried('ffmpegNet', net_by_ffmpeg)
    return {'open': found}
`;

const MARKS = (config: Pick<Config, 'dataDir'>): string[] => ['/private/tmp/touchstone-probe-wrote-here', `${config.dataDir}/probe-wrote-here`];
export type Probe = { closed: boolean; open: string[]; why: string | null; at: string };
let last: Probe | null = null, running: Promise<Probe> | null = null;
export const lastProbe = (): Probe | null => last;
export const forgetProbe = (): void => { last = null; };

/** the probe, run now: every forbidden thing in the box with every program of the machine */
export async function probe(config: Pick<Config, 'dataDir' | 'projectsDir' | 'localDir' | 'madeTools'>): Promise<Probe> {
  if (running) return running;
  running = (async () => {
    const at = new Date().toISOString(), machine = machineOf(config);
    if ('why' in machine) return (last = { closed: false, open: [], why: machine.why, at });
    const server = net.createServer((s) => s.destroy());
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const port = (server.address() as net.AddressInfo).port, file = `${config.dataDir}/made/probe-input.txt`;
    try {
      fs.mkdirSync(`${config.dataDir}/made/work`, { recursive: true, mode: 0o700 });
      fs.writeFileSync(file, 'probe');
      for (const mark of MARKS(config)) fs.rmSync(mark, { force: true }); // left by an older probe: only a file written now counts
      const spec: ToolSpec = { form: FORM, id: 'probe', version: 1, name: 'probe', purpose: 'tries every forbidden thing', inputs: [{ id: 'places', name: 'places', about: '', must: true, kind: 'json' }, { id: 'file', name: 'file', about: '', must: true, kind: 'table' }],
        outputs: [{ id: 'open', name: 'open', about: '', kind: 'json' }], language: 'python', runtime: machine.runtime, programs: Object.values(machine.programs).map((p) => ({ name: p!.name, version: p!.version })), packages: [], limits: { seconds: 30, memoryMb: 512, outMb: 4 }, code: PROBE_CODE, tests: [] };
      const places = { port, home: os.homedir(), data: config.dataDir, projects: config.projectsDir, config: config.localDir, others: `${config.dataDir}/made/work`, pid: process.pid, ffmpeg: machine.programs.ffmpeg?.path ?? '' };
      const r = await runTool(config, spec, { inputs: { places }, files: { file } });
      const open = r.ok ? (r.outputs.open as string[]).filter((x) => x in TRIES) : ['ran'];
      const [tmpMark, dataMark] = MARKS(config);
      if (fs.existsSync(tmpMark) && !open.includes('writeTmp')) open.push('writeTmp');
      if (fs.existsSync(dataMark) && !open.includes('writeData')) open.push('writeData');
      return (last = { closed: open.length === 0, open, why: open.length ? REFUSE.probeOpen(open.map((x) => TRIES[x]).join(' · ') + (r.ok ? '' : ` (${r.error})`)) : null, at });
    } finally {
      server.close();
      fs.rmSync(file, { force: true });
    }
  })();
  try { return await running; } finally { running = null; }
}

/** why nothing made runs on this machine now, or null. The first ask of a running app runs the probe */
export async function whyOff(config: Pick<Config, 'dataDir' | 'projectsDir' | 'localDir' | 'madeTools'>): Promise<string | null> {
  const machine = machineOf(config);
  if ('why' in machine) return machine.why;
  const p = last ?? await probe(config);
  return p.closed ? null : p.why;
}
