// Running an AI's command-line program: a clean environment (nothing from the shell that started the app,
// so no keys or settings of this Mac leak in), the text on stdin, and a time limit.
import { spawn, type ChildProcess } from 'node:child_process';

export type CliResult = { code: number | null; out: string; err: string; ms: number; timedOut: boolean };

/** the programs that are answering now. Each has a group of its own, so the end of the app would leave them running, and spending */
const answering = new Set<ChildProcess>();
/** the group we made; if gone, the child alone */
const end = (child: ChildProcess): void => { try { if (child.pid) process.kill(-child.pid, 'SIGKILL'); } catch { child.kill('SIGKILL'); } };
process.on('exit', () => { for (const child of answering) end(child); });

/** only what a CLI needs to start, plus what the caller adds (its home, its config folder, its token) */
export function cleanEnv(more: Record<string, string>): Record<string, string> {
  const keep = ['PATH', 'LANG', 'TMPDIR', 'USER', 'LOGNAME', 'SHELL', 'TERM'];
  const env = Object.fromEntries(keep.filter((k) => process.env[k]).map((k) => [k, process.env[k] as string]));
  return { ...env, NO_COLOR: '1', ...more };
}

export function runCli(bin: string, args: string[], options: { env: Record<string, string>; cwd?: string; input?: string; timeoutMs: number }): Promise<CliResult> {
  const started = Date.now();
  return new Promise((resolve) => {
    // its own process group (detached), so a time-out can stop it and every program it started, and nothing else
    const child = spawn(bin, args, { env: options.env, cwd: options.cwd, detached: true }), gone = () => { clearTimeout(timer); answering.delete(child); };
    answering.add(child);
    let out = '';
    let err = '';
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      end(child);
    }, options.timeoutMs);
    child.stdout.on('data', (d) => { out += d; });
    child.stderr.on('data', (d) => { err += d; });
    child.on('error', (e) => { gone(); resolve({ code: -1, out, err: `${err}${e.message}`, ms: Date.now() - started, timedOut }); });
    child.on('close', (code) => { gone(); resolve({ code, out, err, ms: Date.now() - started, timedOut }); });
    child.stdin.on('error', () => {});
    child.stdin.end(options.input ?? '');
  });
}

/** a command as people can read it: long texts and secrets replaced by a short name */
export function showCommand(bin: string, args: string[], hide: Record<string, string>): string {
  const shown = args.map((a) => hide[a] ?? (a === '' ? "''" : /[\s"{]/.test(a) ? `'${a.length > 80 ? `${a.slice(0, 77)}…` : a}'` : a));
  return [bin.split('/').pop(), ...shown].join(' ');
}
