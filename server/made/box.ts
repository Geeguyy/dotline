// The strict box of made tools: /usr/bin/sandbox-exec with (deny default), then only what the tool needs. It is not local/box.ts, which is for scripts the owner of the app read and allowed.
//   reading: the runtime, the system's libraries, the programs the tool names and their libraries, the tool's own folder and its own inputs
//   writing: its own out and tmp · running: the runtime, and the programs it names; nothing else, and no fork at all when it names none
//   no network, no other process, no settings of the machine, no home, no data of the app
// What the machine has is written in its own config ("madeTools": { "on": true, "python": "/…/python3.x", "programs": { "ffmpeg": "/…" } }), never taken from PATH or a project.
// Without sandbox-exec, without a runtime that answers, or with one forbidden thing open (probe.ts): nothing made runs anywhere.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import type { Config } from '../config.ts';
import { PROGRAMS, REFUSE, type ProgramName } from './spec.ts';

export const SANDBOX = '/usr/bin/sandbox-exec';
export const hasBox = (): boolean => process.platform === 'darwin' && fs.existsSync(SANDBOX);

export type MadeConfig = { on: boolean; python: string | null; programs: Partial<Record<ProgramName, string>> };
export type Program = { name: ProgramName; path: string; version: string; reads: string[] };
/** what this machine has for made tools, found once: real paths only, the box knows no links */
export type Machine = { python: string; pythonRoot: string; runtime: string; also: string[]; programs: Partial<Record<ProgramName, Program>>; reads: string[] };

const real = (at: string): string => fs.realpathSync(at);
const quoted = (at: string): string => { if (/["\\\n\r\0]/.test(at)) throw new Error('a path with a quote cannot go into the box'); return `"${at}"`; };
const all = (kind: string, places: string[]): string => [...new Set(places)].map((p) => `(${kind} ${quoted(p)})`).join(' ');

/** the libraries a program loads that are not the system's own, each by the path it names and its real path; the folders that hold them */
export function librariesOf(file: string): string[] {
  const seen = new Set<string>(), todo = [file], dirs = new Set<string>();
  while (todo.length) {
    const at = todo.pop() as string;
    let text = '';
    try { text = execFileSync('/usr/bin/otool', ['-L', at], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }); } catch { continue; }
    for (const line of text.split('\n').slice(1)) {
      const lib = line.trim().split(' (')[0];
      if (!lib || lib.startsWith('/usr/lib/') || lib.startsWith('/System/') || seen.has(lib)) continue;
      if (lib.startsWith('@')) { const near = path.join(path.dirname(at), '..', 'lib'); if (fs.existsSync(near)) dirs.add(real(near)); continue; }
      seen.add(lib);
      if (!fs.existsSync(lib)) continue;
      dirs.add(path.dirname(lib)); dirs.add(path.dirname(real(lib)));
      todo.push(real(lib));
    }
  }
  return [...dirs].sort();
}

const found = new Map<string, Machine | { why: string }>();
/** the machine for made tools, or why there is none. Asked again only when the config names other places */
export function machineOf(config: Pick<Config, 'madeTools'>): Machine | { why: string } {
  const made = config.madeTools;
  if (!made.on) return { why: REFUSE.off };
  if (!hasBox()) return { why: REFUSE.noBox };
  const key = JSON.stringify(made), was = found.get(key);
  if (was) return was;
  const one = discover(made);
  found.set(key, one);
  return one;
}
export const forgetMachine = (): void => found.clear();

function discover(made: MadeConfig): Machine | { why: string } {
  if (!made.python || !path.isAbsolute(made.python) || !fs.statSync(made.python, { throwIfNoEntry: false })?.isFile()) return { why: REFUSE.noRuntime };
  const python = real(made.python);
  let runtime = '', root = '';
  try {
    const said = JSON.parse(execFileSync(python, ['-I', '-B', '-S', '-c', 'import sys, json; print(json.dumps([sys.version.split()[0], sys.base_prefix]))'], { encoding: 'utf8', env: {}, timeout: 10_000, stdio: ['ignore', 'pipe', 'ignore'] }));
    [runtime, root] = [String(said[0]), real(String(said[1]))];
  } catch { return { why: REFUSE.noRuntime }; }
  if (!/^\d+\.\d+\.\d+/.test(runtime) || !python.startsWith(`${root}/`)) return { why: `${REFUSE.noRuntime} (Python ต้องอยู่ในโฟลเดอร์ของตัวเอง)` };
  const programs: Machine['programs'] = {};
  for (const name of PROGRAMS) {
    const at = made.programs[name];
    if (!at) continue;
    if (!path.isAbsolute(at) || !fs.statSync(at, { throwIfNoEntry: false })?.isFile()) return { why: `ไม่พบ ${name} ในที่ที่เครื่องนี้บอกไว้ (madeTools.programs)` };
    const file = real(at);
    let version = '';
    try { version = /version (\S+)/.exec(execFileSync(file, ['-hide_banner', '-version'], { encoding: 'utf8', env: {}, timeout: 10_000, stdio: ['ignore', 'pipe', 'ignore'] }))?.[1] ?? ''; } catch { /* below */ }
    if (!version) return { why: `${name} ของเครื่องนี้ไม่ตอบว่าเป็นรุ่นไหน` };
    programs[name] = { name, path: file, version, reads: [path.dirname(path.dirname(file)), ...librariesOf(file)] };
  }
  // a framework build of macOS starts its real interpreter from inside its own folder: that one may run too, nothing else of it
  const also = [path.join(root, 'Resources/Python.app/Contents/MacOS/Python')].filter((f) => fs.statSync(f, { throwIfNoEntry: false })?.isFile()).map(real);
  return { python, pythonRoot: root, runtime, also, programs, reads: [...librariesOf(python), ...also.flatMap(librariesOf)] };
}

/** the folders of one run, all real paths: read is read only; out and tmp are written */
export type Places = { read: string[]; out: string; tmp: string };
const SYSTEM = ['/usr/lib', '/usr/share/icu', '/System/Library', '/System/Volumes/Preboot/Cryptexes', '/private/var/db/dyld', '/private/var/db/timezone', '/usr/share/zoneinfo'];
const DEVICES = ['/dev/null', '/dev/zero', '/dev/urandom', '/dev/random'];

/** the folders above a place: only their names may be looked at (stat), so that a path can be followed down to what is allowed */
function above(places: string[]): string[] {
  const out = new Set<string>(['/']);
  for (const p of places) for (let up = path.dirname(p); up !== path.dirname(up); up = path.dirname(up)) out.add(up);
  return [...out];
}

/** the profile of one run. exec: the first program (the runtime or a named program); uses: the programs it may start */
export function profileOf(machine: Machine, exec: string, uses: ProgramName[], places: Places): string {
  const programs = uses.map((n) => machine.programs[n]).filter((p): p is Program => Boolean(p)), first = Object.values(machine.programs).find((p) => p?.path === exec);
  const runs = [exec, ...(exec === machine.python ? machine.also : []), ...programs.map((p) => p.path)];
  const reads = [...(first ? first.reads : [machine.pythonRoot, ...machine.reads]), ...programs.flatMap((p) => p.reads), ...places.read, places.out, places.tmp];
  const writes = [places.out, places.tmp];
  return `(version 1)
(deny default)
${programs.length ? '(allow process-fork)' : ''}
(allow process-exec ${all('literal', runs)})
(allow signal (target same-sandbox))
(allow sysctl-read)
(allow file-read-metadata ${all('literal', [...above([...reads, ...runs]), ...runs])})
(allow file-read* (literal "/") ${all('subpath', [...SYSTEM, ...reads])} ${all('literal', [...DEVICES, ...runs])})
(allow file-write* ${all('subpath', writes)})
(allow file-write-data ${all('literal', ['/dev/null'])})
(deny file-link)
(deny file-write-create (vnode-type SYMLINK))
(deny network*)
`;
}
