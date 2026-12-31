// The first opening of a fresh install: one person proves they are at this machine with a secret that lies in a file only they can read, and makes the first company and the one operator (operator.ts).
// It is open only while there has never been an operator, and only in an app started with "setup" on. The server keeps the hash of the secret, in memory; the file goes away with its use, and every start makes a new one.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { layShipped } from './appAgents/ships.ts';
import { record } from './audit.ts';
import { createUser, randomPassword } from './auth.ts';
import type { Config } from './config.ts';
import type { AppContext } from './context.ts';
import { inTransaction, type Db } from './db.ts';
import { goodName, goodPassword, layOperator } from './operator.ts';
import { clearTries, countTry, mayTry } from './tries.ts';
import { nowIso, Refusal } from './util.ts';

const secrets = new WeakMap<Db, Buffer>(), hash = (x: string): Buffer => crypto.createHash('sha256').update(x).digest();
export const secretFile = (config: Pick<Config, 'localDir'>): string => path.join(config.localDir, 'setup-secret.txt');
export const setupOpen = ({ config, db }: Pick<AppContext, 'config' | 'db'>): boolean => config.setup && config.latest && !db.prepare('SELECT 1 FROM operators').get();
/** has this app one person who runs it, or does it wait for them? Then its pages are shut to whoever is not signed in */
export const isGated = (x: Pick<AppContext, 'config' | 'db'>): boolean => x.config.latest && (setupOpen(x) || Boolean(x.db.prepare('SELECT 1 FROM operators WHERE ended_at IS NULL').get()));

/** at a start: a new secret while setup is open; else the file of an earlier start goes. Gives the path, which the terminal says (setupWords) */
export function laySecret(context: Pick<AppContext, 'config' | 'db'>): string | null {
  const file = secretFile(context.config);
  if (!context.config.setup) return null;
  fs.rmSync(file, { force: true });
  if (!setupOpen(context)) return null;
  const secret = crypto.randomBytes(15).toString('hex').match(/.{5}/g)!.join('-');
  fs.mkdirSync(context.config.localDir, { recursive: true, mode: 0o700 });
  fs.writeFileSync(file, `${secret}\n`, { mode: 0o600, flag: 'wx' });
  secrets.set(context.db, hash(secret));
  return file;
}

/** the command that prints a file, for a shell: in double quotes, or in single ones when the path holds a sign that means something there */
export const showCommand = (file: string): string => `cat ${/["$`\\!]/.test(file) ? `'${file.replaceAll("'", `'\\''`)}'` : `"${file}"`}`;
/** what the terminal says while setup is open. The secret itself is never printed */
export const setupWords = (url: string, file: string): string => `
Set up dotline:
  1. Open this address in your browser:
     ${url}
  2. In another terminal, print the setup secret and copy it into the page:
     ${showCommand(path.resolve(file))}

The secret works once. Every start makes a new one until setup is done.`;

const text = (x: unknown): string => String(x ?? '').replace(/\s+/g, ' ').trim();
const wrong = (field: string, words: string): Refusal => new Refusal(words, 400, { field }), shut = (): Refusal => new Refusal('Setup is closed: this app has its owner. Sign in instead.', 409, { code: 'setup_closed' });
/** setup is open and this is its secret, or it is refused. A wrong one counts, wherever it was given */
function mustKnow(context: AppContext, given: unknown): void {
  const { db } = context;
  if (!setupOpen(context)) throw shut();
  mayTry(db, 'setup');
  const kept = secrets.get(db);
  if (!kept || !crypto.timingSafeEqual(hash(text(given).toLowerCase()), kept)) { countTry(db, 'setup'); throw new Refusal('This setup secret is not right. Copy it again from the file named in the terminal.', 403, { field: 'secret', code: 'setup_secret' }); }
}
/** the first step of the page: is the secret right? Nothing is spent or kept, so doSetup asks for it again */
export function checkSecret(context: AppContext, body: Record<string, unknown>): { right: true } { mustKnow(context, body.secret); return { right: true }; }
export function doSetup(context: AppContext, body: Record<string, unknown>): { username: string } {
  const { db, config } = context;
  mustKnow(context, body.secret);
  const name = text(body.name), company = text(body.company);
  if (name.length < 2 || name.length > 60) throw wrong('name', 'Write your name, 2 to 60 characters.');
  let username = '', password = '';
  try { username = goodName(body.username); } catch (e) { throw wrong('username', (e as Error).message); }
  try { password = goodPassword(body.password); } catch (e) { throw wrong('password', (e as Error).message); }
  if (company.length < 2 || company.length > 60) throw wrong('company', 'Write the name of the company or workspace, 2 to 60 characters.');
  // hashing is slow, so it is done before the database is held; all rows or none
  inTransaction(db, () => {
    if (!setupOpen(context)) throw shut();
    const id = `company-${crypto.randomBytes(4).toString('hex')}`;
    db.prepare('INSERT INTO companies (id, name, created_at) VALUES (?, ?, ?)').run(id, company, nowIso());
    // nobody knows the passwords of the two accounts: the way in is the identity
    const owner = createUser(db, { username: `${username}-admin`, displayName: name, role: 'owner', password: randomPassword(), companyId: null }), engineer = createUser(db, { username: `${username}-engineer`, displayName: name, role: 'builder', password: randomPassword(), companyId: id });
    db.prepare("UPDATE users SET department = '', lang = 'en' WHERE id IN (?, ?)").run(owner.id, engineer.id);
    layOperator(db, { username, password, owner: owner.username, engineer: engineer.username });
    layShipped(db, owner.id);
    record(db, owner, 'company.add', id, { name: company });
  });
  secrets.delete(db); clearTries(db, 'setup');
  fs.rmSync(secretFile(config), { force: true });
  return { username };
}
