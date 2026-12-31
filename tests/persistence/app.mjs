// What the persistence test stands on: the real app of a clone as a child process, a person over HTTP, their AI over mcp.ts, and a look at the data while the app is stopped.
// Nothing here imports code of the app, and nothing writes to its database or its projects.
import { execFileSync, spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import readline from 'node:readline';
import { DatabaseSync } from 'node:sqlite';

const NEVER = [8982, 8983, 9042, 9059, 9070, 9130]; // apps of a person may be there
const children = new Set();
export const sha = (x) => crypto.createHash('sha256').update(x).digest('hex');
export const wait = (ms) => new Promise((r) => { setTimeout(r, ms); });
export async function until(what, look, ms = 15_000) {
  for (const end = Date.now() + ms; ;) { const got = await look(); if (got) return got; if (Date.now() > end) throw new Error(`waited ${ms / 1000} s in vain for: ${what}`); await wait(40); }
}
export async function freePort() {
  for (;;) {
    const port = await new Promise((ok, no) => { const s = net.createServer(); s.once('error', no); s.listen(0, '127.0.0.1', () => { const { port: p } = s.address(); s.close(() => ok(p)); }); });
    if (!NEVER.includes(port)) return port;
  }
}
/** surroundings of our own: nothing of the shell that started this gets in, so no key, no setting, no program and no home of the person */
export const envOf = (home, more = {}) => ({ PATH: `${path.dirname(process.execPath)}:/usr/bin:/bin`, HOME: home, TMPDIR: path.join(home, 'tmp'), LANG: 'en_US.UTF-8', GIT_CONFIG_NOSYSTEM: '1', ...more });
export const git = (cwd, home, ...args) => execFileSync('git', args, { cwd, env: envOf(home), encoding: 'utf8' });

function child(args, options) {
  const c = spawn(process.execPath, args, options); children.add(c);
  c.ended = new Promise((r) => { c.once('exit', (code, signal) => { children.delete(c); r({ code, signal }); }); });
  return c;
}
/** whatever happens, nothing that was started here goes on */
export async function killAll() { const all = [...children]; for (const c of all) c.kill('SIGKILL'); await Promise.all(all.map((c) => c.ended)); }
process.once('exit', () => { for (const c of children) c.kill('SIGKILL'); });

/** node server/latest.ts of this clone. The words of its terminal are kept for a failure, never relied on */
export async function startApp({ clone, dataDir, home, machine, port, env = {} }) {
  const url = `http://127.0.0.1:${port}`;
  const c = child(['server/latest.ts'], { cwd: clone, stdio: ['ignore', 'pipe', 'pipe'], env: envOf(home, { DOTLINE_DATA_DIR: dataDir, DOTLINE_LOCAL_DIR: machine, DOTLINE_PORT: String(port), ...env }) });
  let said = ''; for (const s of [c.stdout, c.stderr]) s.on('data', (d) => { said = (said + d).slice(-6000); });
  let over = null; c.ended.then((x) => { over = x; });
  await until(`the app to answer at ${url}`, async () => { if (over) throw new Error(`the app did not start (${JSON.stringify(over)}):\n${said}`); return fetch(`${url}/api/setup`).then((r) => r.arrayBuffer()).then(() => true, () => false); }, 30_000);
  const end = async (signal) => { c.kill(signal); const x = await Promise.race([c.ended, wait(10_000)]); if (!x) throw new Error(`the app did not end after ${signal}`); return x; };
  return { url, port, pid: c.pid, said: () => said, stop: () => end('SIGTERM'), kill: () => end('SIGKILL') };
}

/** a person at the pages: one sign-in, kept as a cookie, as the browser does */
export class Person {
  cookie = ''; project = '';
  constructor(url) { this.url = url; }
  async raw(method, at, { body, headers = {} } = {}) {
    const r = await fetch(this.url + at, { method, body, redirect: 'manual', headers: { ...(this.cookie ? { cookie: this.cookie } : {}), ...(this.project ? { 'x-touchstone-project': this.project } : {}), ...headers } });
    const set = r.headers.get('set-cookie'); if (set) this.cookie = set.split(';')[0];
    return r;
  }
  async ask(method, at, body) { const r = await this.raw(method, at, body === undefined ? {} : { body: JSON.stringify(body), headers: { 'content-type': 'application/json' } }), text = await r.text(); let data; try { data = JSON.parse(text); } catch { data = text; } return { status: r.status, data }; }
  async ok(method, at, body) { const { status, data } = await this.ask(method, at, body); if (status !== 200) throw new Error(`${method} ${at} → ${status} ${JSON.stringify(data).slice(0, 500)}`); return data; }
  get(at) { return this.ok('GET', at); }
  post(at, body = {}) { return this.ok('POST', at, body); }
  in(project) { const p = new Person(this.url); p.cookie = this.cookie; p.project = project; return p; }
}

/** the pretend AI of the person: a real MCP client of `node mcp.ts`, whose answers are written in this test */
export async function mcp({ clone, home, url, key }) {
  const c = child(['mcp.ts'], { cwd: clone, stdio: ['pipe', 'pipe', 'ignore'], env: envOf(home, { DOTLINE_URL: url, DOTLINE_MCP_KEY: key }) }), waiting = new Map();
  readline.createInterface({ input: c.stdout }).on('line', (l) => { const m = JSON.parse(l); waiting.get(m.id)?.ok(m); waiting.delete(m.id); });
  c.ended.then(() => { for (const w of waiting.values()) w.no(new Error('mcp.ts ended before it answered')); });
  let n = 0; const send = (method, params) => new Promise((ok, no) => { const id = ++n; waiting.set(id, { ok, no }); c.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`); });
  await send('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'pretend-ai', version: '1.0' } });
  return {
    async call(tool, args = {}) { const { result, error } = await send('tools/call', { name: tool, arguments: args }), text = result?.content?.[0]?.text; let out; try { out = JSON.parse(text); } catch { throw new Error(`${tool}: ${text ?? JSON.stringify(error)}`); } if (out.refused) throw new Error(`${tool} refused: ${JSON.stringify(out).slice(0, 500)}`); return out; },
    close: () => { c.kill(); return c.ended; },
  };
}

// ---------- the data, while the app is stopped ----------
export const filesIn = (dir) => (fs.existsSync(dir) ? Object.fromEntries(fs.readdirSync(dir, { recursive: true, withFileTypes: true }).filter((f) => f.isFile()).map((f) => path.join(f.parentPath, f.name)).sort().map((f) => [path.relative(dir, f), sha(fs.readFileSync(f))])) : {});
/** every row of every table, read from a copy of the database file and of its journal: the data itself is not even opened */
export function readDb(dataDir, scratch) {
  const at = fs.mkdtempSync(path.join(scratch, 'look-'));
  const name = ['dotline.db', 'touchstone.db'].find((f) => fs.existsSync(path.join(dataDir, f))); // the second: data of an older app keeps its name
  for (const f of [name, `${name}-wal`]) if (fs.existsSync(path.join(dataDir, f))) fs.copyFileSync(path.join(dataDir, f), path.join(at, f));
  const db = new DatabaseSync(path.join(at, name));
  try {
    const sound = db.prepare('PRAGMA integrity_check').get().integrity_check, names = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all().map((t) => t.name);
    return { sound, tables: Object.fromEntries(names.map((t) => [t, db.prepare(`SELECT * FROM "${t}"`).all().map((r) => JSON.stringify(r, (_, v) => (v instanceof Uint8Array ? `blob ${sha(v)}` : v))).sort()])) };
  } finally { db.close(); fs.rmSync(at, { recursive: true, force: true }); }
}
