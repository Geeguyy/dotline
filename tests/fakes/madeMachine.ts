// The programs of this machine for the tests of made tools: a Python that has its own folder (not the stub of macOS), ffmpeg and ffprobe. Found, never written into a test.
// DOTLINE_TEST_PYTHON may name one. None found: the tests that need them say so and are skipped, which a report must name.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

function pythons(): string[] {
  const out: string[] = [];
  if (process.env.DOTLINE_TEST_PYTHON) out.push(process.env.DOTLINE_TEST_PYTHON);
  const uv = path.join(os.homedir(), '.local/share/uv/python');
  for (const d of fs.existsSync(uv) ? fs.readdirSync(uv).sort().reverse() : []) out.push(path.join(uv, d, 'bin/python3'));
  for (const d of ['/opt/homebrew/bin', '/usr/local/bin']) for (const n of fs.existsSync(d) ? fs.readdirSync(d).filter((n) => /^python3\.\d+$/.test(n)).sort().reverse() : []) out.push(path.join(d, n));
  return out.filter((p) => fs.statSync(p, { throwIfNoEntry: false })?.isFile());
}
const program = (name: string): string | null => ['/opt/homebrew/bin', '/usr/local/bin'].map((d) => path.join(d, name)).find((p) => fs.existsSync(p)) ?? null;
const ask = (file: string, args: string[], re: RegExp): string => { try { return re.exec(execFileSync(file, args, { encoding: 'utf8', env: {}, stdio: ['ignore', 'pipe', 'ignore'] }))?.[1] ?? ''; } catch { return ''; } };

export const PYTHON = pythons()[0] ?? null;
export const FFMPEG = program('ffmpeg'), FFPROBE = program('ffprobe');
export const RUNTIME = PYTHON ? ask(PYTHON, ['-I', '-S', '-c', 'import sys; print(sys.version.split()[0])'], /(\S+)/) : '';
export const FFMPEG_VERSION = FFMPEG ? ask(FFMPEG, ['-hide_banner', '-version'], /version (\S+)/) : '';
export const CAN = process.platform === 'darwin' && fs.existsSync('/usr/bin/sandbox-exec') && Boolean(PYTHON && RUNTIME);
export const CAN_MEDIA = CAN && Boolean(FFMPEG && FFPROBE && FFMPEG_VERSION);
export const madeTools = (on = true) => ({ on, python: PYTHON, programs: { ...(FFMPEG ? { ffmpeg: FFMPEG } : {}), ...(FFPROBE ? { ffprobe: FFPROBE } : {}) } });
