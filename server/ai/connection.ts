// The one record of the AI providers this app is joined to: Claude Code and Codex, through their own programs on this machine. AI Connection, the health row, /api/owner/models and the door to the AI (llm.ts) all read it here.
// Three facts, never one: connected (the program says it is signed in), ready (the rest is there too: ai/operator.ts), verified (a real answer came).
// The program does its own sign-in in a folder of the app, <localDir>/ai/<provider>. The app starts it and waits; what it prints is thrown away, and no token, code, e-mail or name is read, kept or shown. Nothing here asks an AI, and nothing signs anybody out.
// It is for one person on their own computer: the unmodified program of the provider, their own account, the provider's own sign-in page. That is an own install (config.aiOperator "own") or a start for a test. Everywhere else, as in the samples, both are Unsupported. The rules of the providers are in README.md.
import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { Config } from '../config.ts';
import type { Db } from '../db.ts';
import { nowIso, Refusal } from '../util.ts';
import { cleanEnv, runCli, type CliResult } from './cli.ts';
import { realCallsMade, shareOf } from './realCalls.ts';
import type { Brand, Route } from './types.ts';

export const PROVIDERS: Brand[] = ['claude', 'codex'];
export const NAMES: Record<Brand, string> = { claude: 'Claude Code', codex: 'Codex' };
export const CHECK_MS = 5 * 60_000, LOGIN_MS = 10 * 60_000;
const FILE_STORE = 'cli_auth_credentials_store="file"';

/** what one look at the program said. other_method: signed in, but not with a subscription, so it would be paid by use */
type Seen = 'connected' | 'signed_out' | 'other_method' | 'not_installed' | 'check_failed' | 'by_hand' | 'hand_missing';
export type State = Exclude<Seen, 'signed_out' | 'hand_missing'> | 'unsupported' | 'checking' | 'signing_in' | 'signed_out' | 'hand_missing' | 'disconnected' | 'ended';
export type Failed = 'signin' | 'timeout' | 'failed';
/** why a provider cannot answer now; null: it can */
export type Closed = 'provider_unsupported' | 'provider_not_installed' | 'provider_not_connected' | 'provider_checking' | 'provider_check_failed' | 'signin_ended' | 'signin_refused' | 'calls_not_given' | 'calls_used' | 'calls_unreadable';
type Row = { bound: number; bound_at: string | null; checked_at: string | null; checked: Seen | null; verified_at: string | null; verified_model: string | null; failed_at: string | null; failed: Failed | null };
const NONE: Row = { bound: 0, bound_at: null, checked_at: null, checked: null, verified_at: null, verified_model: null, failed_at: null, failed: null };
type Login = { child: ChildProcess | null; since: string; until: string; stop: 'login_cancelled' | 'login_timeout' | null; done: Promise<void> };
type Now = { seen: Seen | null; at: number; version: string | null; busy: Promise<void> | null; login: Login | null; ended: 'login_cancelled' | 'login_timeout' | 'login_failed' | null };

const kill = (child: ChildProcess | null): void => { if (!child?.pid || child.exitCode !== null || child.signalCode !== null) return; const pid = child.pid, end = (how: NodeJS.Signals): void => { try { process.kill(-pid, how); } catch { child.kill(how); } }; end('SIGTERM'); setTimeout(() => { if (child.exitCode === null && child.signalCode === null) end('SIGKILL'); }, 3000).unref(); }; // the group this app made, and nothing else
const running = new Set<ChildProcess>();
process.once('exit', () => { for (const c of running) kill(c); }); // a sign-in does not go on without the app

/** what a failed answer was, as a kind. The words of the program stay here */
export function kindOf(error: unknown): Failed {
  const t = String((error as Error)?.message ?? error);
  return /หมดเวลา/.test(t) ? 'timeout' : /\b401\b|authenticat|oauth|\/login|not logged in|log ?in again|token (?:has )?expired/i.test(t) ? 'signin' : 'failed';
}
const PLAIN: Record<Failed, string> = { signin: 'ตอบไม่ได้: authentication', timeout: 'ไม่ตอบ: หมดเวลา', failed: 'ตอบไม่ได้' };

export type Connection = ReturnType<typeof make>;
const kept = new WeakMap<Db, Connection>();
export function connectionOf({ config, db }: { config: Config; db: Db }): Connection {
  const had = kept.get(db) ?? make(config, db);
  kept.set(db, had);
  return had;
}
export function event(db: Db, user: number, what: string, provider: Brand | null, ok: boolean, why = ''): void {
  db.prepare('INSERT INTO ai_events (at, by_user, what, provider, ok, why) VALUES (?, ?, ?, ?, ?, ?)').run(nowIso(), user, what, provider, ok ? 1 : 0, why);
}

function make(config: Config, db: Db) {
  const fresh = (): Now => ({ seen: null, at: 0, version: null, busy: null, login: null, ended: null });
  const now: Record<Brand, Now> = { claude: fresh(), codex: fresh() };
  const open = config.aiOperator !== null;
  const dir = (p: Brand): string => path.join(config.aiDir ?? path.join(config.localDir, 'ai'), p);
  const hand = (p: Brand): string | null => (p === 'claude' ? config.claudeTokenFile : config.codexHome);
  const bin = (p: Brand): string => (p === 'claude' ? config.claudeBin : config.codexBin);
  const row = (p: Brand): Row => (db.prepare('SELECT * FROM ai_connections WHERE provider = ?').get(p) as Row | undefined) ?? NONE;
  const write = (p: Brand, what: Partial<Row>): void => {
    db.prepare('INSERT OR IGNORE INTO ai_connections (provider) VALUES (?)').run(p);
    const keys = Object.keys(what);
    db.prepare(`UPDATE ai_connections SET ${keys.map((k) => `${k} = ?`).join(', ')} WHERE provider = ?`).run(...Object.values(what) as (string | number | null)[], p);
  };
  /** the clean surroundings of the program: its settings are the app's own folder, so no sign-in of this machine is met. Claude Code keeps its sign-in in the Keychain of the Mac, which is found through the real home;
   *  the entry is named after its settings folder, so the entry of this app is apart from the one of the person's own Claude Code */
  const env = (p: Brand): Record<string, string> => cleanEnv(p === 'claude' ? { HOME: os.homedir(), CLAUDE_CONFIG_DIR: path.join(dir(p), 'config') } : { HOME: path.join(dir(p), 'home'), CODEX_HOME: path.join(dir(p), 'config') });

  // ---------- looking: local, and it asks no AI ----------
  const missing = (r: CliResult): boolean => r.code === -1 && /ENOENT|EACCES/.test(r.err);
  async function look(p: Brand): Promise<{ seen: Seen; version: string | null }> {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'dotline-look-'));
    try {
      const v = await runCli(bin(p), ['--version'], { env: cleanEnv({ HOME: tmp, CLAUDE_CONFIG_DIR: tmp, CODEX_HOME: tmp }), cwd: tmp, timeoutMs: 15_000 }), version = /\d+\.\d+\.\d+/.exec(v.out)?.[0] ?? null;
      if (missing(v)) return { seen: 'not_installed', version: null };
      const own = hand(p);
      if (own && !fs.existsSync(own)) return { seen: 'hand_missing', version };
      if (own && p === 'claude') return { seen: 'by_hand', version }; // a token somebody made by hand: that its file is there is no sign-in, and it is not opened to look
      if (!own && !fs.existsSync(path.join(dir(p), 'config'))) return { seen: 'signed_out', version }; // never connected here, or the folder of the sign-in is gone: there is nothing to ask the program about
      const at = own ? cleanEnv({ HOME: tmp, CODEX_HOME: own }) : env(p);
      const r = await runCli(bin(p), p === 'claude' ? ['auth', 'status', '--json'] : ['login', 'status', '-c', FILE_STORE], { env: at, cwd: tmp, timeoutMs: 15_000 });
      return { seen: r.timedOut ? 'check_failed' : p === 'claude' ? claudeSaid(r) : codexSaid(r), version };
    } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
  }
  /** takes a new look when the last one is older than five minutes, or when it is asked for. One at a time */
  function check(p: Brand, force = false): Promise<void> {
    const n = now[p];
    if (n.busy) return n.busy;
    if (n.login || (!force && n.seen !== null && Date.now() - n.at < CHECK_MS)) return Promise.resolve();
    n.busy = look(p).catch(() => ({ seen: 'check_failed' as const, version: n.version })).then(({ seen, version }) => { n.seen = seen; n.version = version; n.at = Date.now(); write(p, { checked_at: nowIso(), checked: seen }); }).finally(() => { n.busy = null; });
    return n.busy;
  }
  /** for a reading that must not wait: the look goes on by itself */
  const wake = (): void => { for (const p of PROVIDERS) check(p).catch((e) => console.error(`ai connection: ${p} could not be looked at (${(e as Error)?.name ?? 'error'})`)); };

  function stateOf(p: Brand): State {
    const n = now[p], bound = row(p).bound === 1;
    if (n.login) return 'signing_in';
    if (!hand(p) && !open) return 'unsupported';
    if (n.seen === null) return 'checking';
    if (hand(p) || !['connected', 'signed_out'].includes(n.seen)) return n.seen;
    return n.seen === 'connected' ? (bound ? 'connected' : 'disconnected') : bound ? 'ended' : 'signed_out';
  }
  /** the calls somebody gave this provider when the app was started (realCalls.ts) */
  function calls(p: Brand): { given: number | null; left: number | null; code: 'calls_not_given' | 'calls_used' | 'calls_unreadable' | null } {
    const given = shareOf(config, p), made = realCallsMade(config, p);
    if (given === null) return { given, left: null, code: 'calls_not_given' };
    if (made === null) return { given, left: null, code: 'calls_unreadable' };
    return { given, left: Math.max(0, given - made), code: made < given ? null : 'calls_used' };
  }
  function closed(p: Brand): Closed | null {
    const s = stateOf(p), r = row(p);
    const no: Partial<Record<State, Closed>> = { unsupported: 'provider_unsupported', other_method: 'provider_unsupported', not_installed: 'provider_not_installed', checking: 'provider_checking', check_failed: 'provider_check_failed', ended: 'signin_ended', signed_out: 'provider_not_connected', disconnected: 'provider_not_connected', signing_in: 'provider_not_connected', hand_missing: 'provider_not_connected' };
    return no[s] ?? (r.failed === 'signin' && (r.failed_at ?? '') > (r.verified_at ?? '') ? 'signin_refused' : calls(p).code);
  }

  // ---------- signing in: the program does it ----------
  function mustBeOurs(p: Brand): void {
    if (hand(p)) throw new Refusal(`${NAMES[p]} is set by hand in local/config.json on this machine. Change it there.`, 409);
    if (!open) throw new Refusal(`${NAMES[p]} is not supported here: only the owner of an install of their own connects their own account.`, 409);
  }
  const bind = (p: Brand): void => write(p, { bound: 1, bound_at: nowIso(), verified_at: null, verified_model: null, failed_at: null, failed: null });
  /** again: a new sign-in even when the program says it has one (Reconnect). Without it, a sign-in that is still in the app's folder is joined again and no page opens */
  async function connect(p: Brand, user: number, again: boolean): Promise<void> {
    mustBeOurs(p);
    const n = now[p], what = again ? 'reconnect' : 'connect', borrowed = () => new Refusal(`This copy uses the ${NAMES[p]} sign-in of another copy of dotline, and begins no sign-in of its own. Sign in there, then press Connect here.`, 409);
    if (config.aiDir && again) throw borrowed();
    if (n.login) throw new Refusal(`A sign-in to ${NAMES[p]} is already open. Finish it, or cancel it.`, 409);
    let end = (): void => {};
    const login: Login = { child: null, since: nowIso(), until: new Date(Date.now() + LOGIN_MS).toISOString(), stop: null, done: new Promise((r) => { end = r; }) };
    await n.busy;
    if (n.login) throw new Refusal(`A sign-in to ${NAMES[p]} is already open. Finish it, or cancel it.`, 409);
    n.login = login; n.ended = null; // held from here on, so two presses cannot open two
    const over = (): void => { n.login = null; end(); };
    try {
      if (!config.aiDir) for (const d of [dir(p), path.join(dir(p), 'home'), path.join(dir(p), 'config')]) { fs.mkdirSync(d, { recursive: true, mode: 0o700 }); fs.chmodSync(d, 0o700); }
      const had = await look(p);
      n.seen = had.seen; n.version = had.version; n.at = Date.now(); write(p, { checked_at: nowIso(), checked: had.seen });
      if (had.seen === 'not_installed') { event(db, user, what, p, false, had.seen); throw new Refusal(`${NAMES[p]} is not installed on this machine.`, 409); }
      if (login.stop) { n.ended = login.stop; over(); return; }
      if (had.seen === 'connected' && !again) { bind(p); event(db, user, what, p, true, 'kept_signin'); over(); return; }
      if (config.aiDir) { event(db, user, what, p, false, had.seen); throw borrowed(); }
    } catch (e) { over(); throw e; }
    const child = spawn(bin(p), p === 'claude' ? ['auth', 'login', '--claudeai'] : ['login', '-c', FILE_STORE], { env: env(p), cwd: dir(p), detached: true, stdio: ['pipe', 'ignore', 'ignore'] }); // its words hold an address with a secret of the sign-in: nobody reads them
    login.child = child; running.add(child); child.stdin?.on('error', () => {});
    event(db, user, what, p, true, 'opened');
    const timer = setTimeout(() => { login.stop ??= 'login_timeout'; kill(child); }, LOGIN_MS);
    let closedOnce = false;
    const ended = (code: number | null): void => {
      if (closedOnce) return; closedOnce = true;
      clearTimeout(timer); running.delete(child);
      n.login = null; n.seen = null; // not known until the look after it
      check(p, true).then(() => {
        n.ended = login.stop ?? (code === 0 && n.seen === 'connected' ? null : 'login_failed');
        if (!n.ended) bind(p);
        event(db, user, 'login', p, !n.ended, n.ended ?? '');
      }).catch((e) => console.error(`ai connection: the end of a sign-in could not be kept (${(e as Error)?.name ?? 'error'})`)).finally(end);
    };
    child.once('error', () => ended(-1)); child.once('close', ended);
  }
  /** ends the sign-in this app opened, and only that program */
  async function cancel(p: Brand, user: number): Promise<void> {
    const login = now[p].login;
    if (!login) throw new Refusal(`No sign-in to ${NAMES[p]} is open.`, 409);
    login.stop ??= 'login_cancelled'; event(db, user, 'cancel', p, true); kill(login.child);
    await login.done;
  }
  /** the app lets go of it. The sign-in stays in the app's folder, as it was: nobody is signed out */
  function disconnect(p: Brand, user: number): void {
    if (hand(p)) mustBeOurs(p);
    if (now[p].login) throw new Refusal(`A sign-in to ${NAMES[p]} is open. Cancel it first.`, 409);
    if (!row(p).bound) throw new Refusal(`${NAMES[p]} is not connected.`, 409);
    write(p, { bound: 0 }); now[p].ended = null; event(db, user, 'disconnect', p, true);
  }

  /** a real question of this route ended: kept as a time or a kind. Gives back the error to throw: of a sign-in of the app's own, without what the program said */
  function said(route: Route, model: string, error: unknown = null): unknown {
    const p = route.brand;
    if (!error) { write(p, { verified_at: nowIso(), verified_model: model }); return null; }
    const kind = kindOf(error); write(p, { failed_at: nowIso(), failed: kind });
    if (kind === 'signin') now[p].at = 0; // looked at again next time
    return hand(p) ? error : new Error(`${p === 'claude' ? 'Claude' : 'Codex'} ${PLAIN[kind]}`);
  }

  return {
    test: config.aiOperator === 'test', dir, hand, check, wake, stateOf, calls, closed, connect, cancel, disconnect, said,
    record: (p: Brand) => { const r = row(p), n = now[p]; return { version: n.version, installed: n.seen === null ? null : n.seen !== 'not_installed', checkedAt: n.seen === null ? null : r.checked_at, bound: r.bound === 1, boundAt: r.bound ? r.bound_at : null, verified: r.verified_at && (r.bound || hand(p)) ? { at: r.verified_at, model: r.verified_model } : null, failed: r.failed_at && r.failed && (r.failed_at > (r.verified_at ?? '')) ? { at: r.failed_at, kind: r.failed } : null, login: n.login ? { since: n.login.since, until: n.login.until } : null, ended: n.ended }; },
    /** what the door to the AI needs of a sign-in of the app's own; null: there is none to use here (set by hand, or not open), and the way works as it always did */
    signIn: (p: Brand) => (hand(p) || !open ? null : {
      status: async (): Promise<{ ok: true } | { ok: false; reason: string }> => { await check(p); const no = closed(p); return !no || no === 'signin_refused' ? { ok: true } : { ok: false, reason: REASONS[no] }; }, // refused before: a person may still try it (Test AI); an agent may not (ai/operator.ts)
      env: () => env(p), key: `${dir(p)} ${row(p).bound_at}`,
    }),
  };
}
export type SignIn = NonNullable<ReturnType<Connection['signIn']>>;

function claudeSaid(r: CliResult): Seen {
  let x: { loggedIn?: unknown; authMethod?: unknown };
  try { x = JSON.parse(r.out); } catch { return 'check_failed'; }
  if (x?.loggedIn === false) return 'signed_out';
  return x?.loggedIn !== true ? 'check_failed' : x.authMethod === 'claude.ai' ? 'connected' : 'other_method';
}
function codexSaid(r: CliResult): Seen {
  const t = `${r.out}\n${r.err}`;
  return /not logged in/i.test(t) ? 'signed_out' : r.code !== 0 ? 'check_failed' : /logged in using chatgpt/i.test(t) ? 'connected' : /logged in/i.test(t) ? 'other_method' : 'check_failed';
}

/** every reason a question is not sent, for a person to read. The code beside it is what a page asks for */
export const REASONS = {
  provider_unsupported: 'This provider is not supported here: only the owner of an install of their own connects their own account.',
  provider_not_installed: 'The program of this provider is not installed on this machine.',
  provider_not_connected: 'This provider is not connected. The Platform Admin connects it on AI Connection.',
  provider_checking: 'The sign-in of this provider is being checked. Try again in a moment.',
  provider_check_failed: 'The sign-in of this provider could not be checked.',
  signin_ended: 'The sign-in of this provider has ended. The Platform Admin reconnects it on AI Connection.',
  signin_refused: 'The provider refused the sign-in at the last real question. The Platform Admin reconnects it on AI Connection.',
  calls_not_given: 'No number of real calls was given to this provider when the app was started, so none is made.',
  calls_used: 'All real calls given to this provider when the app was started are used.',
  calls_unreadable: 'The count of real AI calls could not be read, so none is made.',
  provider_closed: 'The owner of the app switched this way to the AI off.',
  provider_closed_company: 'The company does not allow this provider.',
  model_open: 'This agent names no model of its own: the workflow chooses it, so it is not answered this way.',
  model_not_offered: 'No connected provider offers the model of this agent version. No other model is used instead.',
  models_unread: 'The model of this agent is not one of Claude, and the list of Codex could not be read. If Codex is not connected, the Platform Admin connects it on AI Connection.',
  effort_not_offered: 'The model of this agent version does not take its effort level.',
  chosen_model_gone: 'The model chosen for this project is not in the list of the connected program. Nothing was sent, and no other model is taken in its place. Choose another one.',
  chosen_effort_gone: 'The model chosen for this project does not take the chosen effort. Nothing was sent. Choose another effort.',
  list_unread: 'The list of models of this provider could not be read, so nothing is sent to it.',
  choice_not_yours: 'Only the owner of a project chooses who answers in it.',
  agent_stopped: 'The owner of the app stopped this agent version.',
  agent_unread: 'This agent version is not on the shelf of the app.',
  agent_not_in_set: 'This agent version is not in the active set.',
  position_unknown: 'The active set has no such position, or nobody fills it.',
  choice_not_allowed: 'The model, effort and provider come from the agent version, or from what the owner chose for the project; the route is the app’s own. A question cannot name them.',
  operator_off: 'Using the owner’s AI in Engineering is open only in an install of your own (begun with setup), or in an app started for a test (DOTLINE_AI_OPERATOR=test).',
  not_operator: 'This account is not joined to the owner of the AI connection.',
  operator_ended: 'The join of this account with the owner of the AI connection has ended.',
  not_engineer: 'Only an engineer account can be joined to the owner of the AI connection.',
  code_wrong: 'This code is not right.',
  code_old: 'This code was used already, or is older than five minutes. Make a new one on AI Connection.',
  code_tries: 'Too many wrong codes. Wait five minutes, then use a new one.',
} as const;
export type Reason = keyof typeof REASONS;
/** a refusal with its code */
export const refuse = (code: Reason, status = 409): Refusal => new Refusal(REASONS[code], status, { code });
