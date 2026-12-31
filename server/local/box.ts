// The box a script runs in: /usr/bin/sandbox-exec of macOS. No network · writes only into the folder of its own part (and a tmp and a home of its own) · cannot read the data of the app, the settings of
// the machine, other projects, sign-ins and keys · cannot reach other programs. What it does NOT do: the rest of the disk can still be read, so only an allowed script runs (allow.ts), and nothing it read can leave.
// Without sandbox-exec nothing runs: there is no way around the box, also not to reach the graphics card.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { Config } from '../config.ts';
import { ROOT } from '../config.ts';
import { forScript } from '../env.ts';
import { RUNNERS, type Entry, type Runner } from './allow.ts';

const SANDBOX = '/usr/bin/sandbox-exec', NICE = '/usr/bin/nice';
export const hasBox = (): boolean => process.platform === 'darwin' && fs.existsSync(SANDBOX);
/** why no script runs on this machine at all, or null */
export const whyOff = (config: Pick<Config, 'localScripts'>): string | null => (!config.localScripts ? 'เครื่องนี้ยังไม่เปิดให้รันสคริปต์' : !hasBox() ? 'เครื่องนี้ไม่มีกล่องกันสคริปต์ (sandbox-exec) จึงไม่รันสคริปต์ใด' : null);

/** a place by its real path: the box knows no other. One that is not there yet is made of its nearest folder that is */
function real(at: string): string {
  try { return fs.realpathSync(at); } catch { const up = path.dirname(at); return up === at ? at : path.join(real(up), path.basename(at)); }
}
const quoted = (at: string): string => { if (/["\\\n\r\0]/.test(at)) throw new Error('a path with a quote cannot go into the box'); return `"${at}"`; };
const all = (kind: string, places: string[]): string => places.map((p) => `(${kind} ${quoted(p)})`).join(' ');

type Places = { root: string; out: string; tmp: string; home: string };
type Machine = Pick<Config, 'dataDir' | 'localDir' | 'projectsDir' | 'privateProjectsDir' | 'claudeTokenFile' | 'codexHome' | 'neverRead'> & { aiDir?: string | null };
export function closedPlaces(config: Machine): string[] {
  const me = os.userInfo().homedir, own = ['.ssh', '.claude', '.claude.json', '.codex', '.aws', '.gnupg', '.netrc', '.npmrc', '.config', '.docker', '.kube', 'dotline', 'Touchstone', 'Library/Keychains', 'Library/Cookies', 'Library/Mail', 'Library/Messages', 'Library/Safari', 'Library/Application Support/Claude', 'Library/Application Support/Google', 'Library/Application Support/Firefox', 'Library/Application Support/Touchstone'];
  return [...new Set([config.dataDir, config.localDir, config.projectsDir, config.privateProjectsDir, config.claudeTokenFile, config.codexHome, config.aiDir, ...config.neverRead, ...['local', 'data', 'data-latest', 'projects', '.git'].map((d) => path.join(ROOT, d)), ...own.map((d) => path.join(me, d))].filter((p): p is string => Boolean(p)).map(real))];
}
/** the last rule that fits counts: first everything is as for any program, then the closed places, then the folder of this job */
export function profile(config: Machine, places: Places): string {
  const at = { root: real(places.root), out: real(places.out), tmp: real(places.tmp), home: real(places.home) };
  const above: string[] = [];
  for (let up = path.dirname(at.root); up !== path.dirname(up); up = path.dirname(up)) above.push(up);
  return `(version 1)
(allow default)
(deny network*)
(deny file-write*)
(allow file-write* ${all('subpath', [at.out, at.tmp, at.home])})
(allow file-write-data ${all('literal', ['/dev/null', '/dev/zero', '/dev/tty', '/dev/dtracehelper'])})
(deny file-read* ${all('subpath', closedPlaces(config))})
(allow file-read-metadata ${all('literal', above)})
(allow file-read* ${all('subpath', [at.root])})
(deny file-link)
(deny appleevent-send)
(deny lsopen)
(deny job-creation)
(deny signal)
(allow signal (target same-sandbox))
(deny mach-lookup ${all('global-name', ['com.apple.SecurityServer', 'com.apple.securityd.xpc', 'com.apple.pasteboard.1', 'com.apple.tccd', 'com.apple.coreservices.launchservicesd'])})
`;
}

/** how each program is given its script. blender: without the settings of the person, and a script that breaks ends it with an error */
const BEFORE: Record<Runner, (script: string) => string[]> = {
  python3: (s) => ['-B', '-s', s], node: (s) => [s], sh: (s) => [s],
  blender: (s) => ['--background', '--factory-startup', '--disable-autoexec', '--python-exit-code', '1', '--python', s, '--'],
  ffmpeg: () => ['-hide_banner', '-nostdin'], ffprobe: () => ['-hide_banner'], say: () => [],
};
export function command(profileFile: string, runner: string, entry: Entry, localCopy: string, args: string[]): { file: string; args: string[] } {
  return { file: NICE, args: ['-n', '10', SANDBOX, '-f', profileFile, runner, ...BEFORE[entry.runner](entry.file ? path.join(localCopy, entry.file) : ''), ...args] };
}
/** the same command to be read: the program, its script and what it is given, with {…} where a job puts its own. The box and nice around it are the app's */
export const commandWords = (entry: Entry): string[] => [entry.runner, ...BEFORE[entry.runner](entry.file ? `local/${entry.file}` : ''), ...entry.args];
/** nothing of the environment of the app goes in; a script finds the programs of the machine by DOTLINE_FFMPEG and the like */
export function environment(config: Pick<Config, 'runners'>, places: Places): Record<string, string> {
  return { PATH: '/usr/bin:/bin:/usr/sbin:/sbin', HOME: places.home, TMPDIR: `${places.tmp}/`, LANG: 'en_US.UTF-8', PYTHONUNBUFFERED: '1', PYTHONDONTWRITEBYTECODE: '1', BLENDER_USER_RESOURCES: places.home,
    ...Object.fromEntries(RUNNERS.flatMap((r) => (config.runners[r] ? Object.entries(forScript(r.toUpperCase(), config.runners[r]!)) : []))) };
}
