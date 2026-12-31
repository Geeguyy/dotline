// Login: passwords are kept only as scrypt hashes, sessions only as hashes of their token.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { record } from './audit.ts';
import { appOwners, type Account, type CompanyFile } from './companies.ts';
import { inTransaction, type Db } from './db.ts';
import { setPassword, signInAs } from './operator.ts';
import type { Role } from './permissions.ts';
import { nowIso } from './util.ts';
import { Refusal } from './util.ts';

// companyId: the company this person is in; null only for the owner, who runs the app and is in no company
// mustChangePassword: came in with a temporary password; nothing works until they set their own
// lang: the language of the menus and buttons this person chose
// trial: this session came from the "เข้าดูเป็น ..." button, which proves no password: it can set or give none
export type User = { id: number; username: string; displayName: string; role: Role; companyId: string | null; mustChangePassword?: boolean; trial?: boolean; lang?: 'th' | 'en';
  journey?: true; // came in by ลองใช้แอปครั้งแรก on the sign-in page (owner/journeys.ts): a person of the test company, and nobody behind them
  operator?: true; // this session was opened by the one identity that holds two accounts (operator.ts), and is one of them now
  walker?: { id: number; name: string } }; // the owner of the app stands in this person's shoes, in the test room (owner/lab.ts): who it really is

const SESSION_HOURS = 12;
const SCRYPT_KEY_LENGTH = 32;

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16);
  const key = crypto.scryptSync(password, salt, SCRYPT_KEY_LENGTH);
  return `scrypt$${salt.toString('base64')}$${key.toString('base64')}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  const [scheme, saltText, keyText] = stored.split('$');
  if (scheme !== 'scrypt' || !saltText || !keyText) return false;
  const expected = Buffer.from(keyText, 'base64');
  const actual = crypto.scryptSync(password, Buffer.from(saltText, 'base64'), expected.length);
  // same time whether the first or the last byte differs
  return crypto.timingSafeEqual(actual, expected);
}

export const hashToken = (token: string): string => crypto.createHash('sha256').update(token).digest('hex');

type UserRow = { id: number; username: string; display_name: string; role: Role; password_hash: string; active: number; company_id: string | null; must_change_password: number; temp_until: string | null; lang: 'th' | 'en' };

const toUser = (row: UserRow): User => ({ id: row.id, username: row.username, displayName: row.display_name, role: row.role, companyId: row.company_id, mustChangePassword: row.must_change_password === 1, lang: row.lang });

/** returns a session token, or null when the name or password is wrong (the caller does not learn which) */
export function login(db: Db, username: string, password: string): { token: string; user: User } | null {
  const both = signInAs(db, username, password);
  if (both !== undefined) {
    if (!both) return null;
    const token = openSession(db, both.user);
    db.prepare('UPDATE sessions SET operator = ? WHERE token_hash = ?').run(both.id, hashToken(token));
    const user = userFromToken(db, token);
    return user && { token, user };
  }
  const row = db.prepare('SELECT * FROM users WHERE username = ? AND active = 1').get(username) as UserRow | undefined;
  // a made-up hash keeps the time the same when the name does not exist
  const stored = row?.password_hash ?? 'scrypt$AAAAAAAAAAAAAAAAAAAAAA==$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=';
  const passwordOk = verifyPassword(password, stored);
  if (!row || !passwordOk) return null;
  if (row.must_change_password === 1) {
    // a temporary password works once, within its 24 hours: this login is the one that sets the new password
    if (!row.temp_until || row.temp_until < nowIso()) throw new Refusal('รหัสชั่วคราวหมดอายุหรือใช้ไปแล้ว ขอรหัสใหม่จากผู้ดูแลของบริษัท', 401);
    db.prepare('UPDATE users SET temp_until = NULL WHERE id = ?').run(row.id);
  }
  return { token: openSession(db, row.id), user: toUser(row) };
}

/**
 * The person sets their own password: right after a temporary one (which they just came in with), or any time with the
 * current one. Every other session of theirs closes, and it is in the log. A session from the "เข้าดูเป็น ..." button
 * proved no password, so it can set none: whoever pressed it would take the account over.
 */
export function setOwnPassword(db: Db, user: User, token: string | undefined, input: { password?: unknown; current?: unknown }): void {
  const session = hashToken(token ?? '');
  if (user.operator) return setPassword(db, user, session, input); // it is the identity's, not that of either account
  if (user.trial) throw new Refusal('เข้ามาด้วยปุ่มทดลองที่ไม่ใส่รหัส จึงเปลี่ยนรหัสผ่านไม่ได้ เข้าด้วยชื่อและรหัสผ่านก่อน', 403);
  const stored = (db.prepare('SELECT password_hash FROM users WHERE id = ?').get(user.id) as { password_hash: string }).password_hash;
  if (!user.mustChangePassword && (typeof input.current !== 'string' || !verifyPassword(input.current, stored))) throw new Refusal('รหัสผ่านปัจจุบันไม่ถูก', 403);
  const { password } = input;
  if (typeof password !== 'string' || password.length < 10) throw new Refusal('รหัสผ่านต้องยาวอย่างน้อย 10 ตัวอักษร');
  if (verifyPassword(password, stored)) throw new Refusal(user.mustChangePassword ? 'ใช้รหัสชั่วคราวเดิมไม่ได้ ผู้ดูแลเห็นรหัสนั้นแล้ว ตั้งรหัสใหม่ของคุณเอง' : 'รหัสใหม่ต้องไม่เหมือนรหัสเดิม');
  inTransaction(db, () => {
    db.prepare('UPDATE users SET password_hash = ?, must_change_password = 0, temp_until = NULL WHERE id = ?').run(hashPassword(password), user.id);
    db.prepare('UPDATE sessions SET expires_at = created_at WHERE user_id = ? AND token_hash != ?').run(user.id, session);
    record(db, user, 'person.password', user.username);
  });
}

/** the person's own choice, for every place they sign in */
export function setLang(db: Db, user: User, lang: unknown): 'th' | 'en' {
  if (lang !== 'th' && lang !== 'en') throw new Refusal('เลือกได้แค่ภาษาไทยหรืออังกฤษ');
  db.prepare('UPDATE users SET lang = ? WHERE id = ?').run(lang, user.id);
  return lang;
}

export function userFromToken(db: Db, token: string | undefined): User | null {
  if (!token) return null;
  const row = db.prepare(`
    SELECT users.*, sessions.trial, sessions.shoes, sessions.journey, sessions.operator FROM sessions JOIN users ON users.id = sessions.user_id LEFT JOIN operators ON operators.id = sessions.operator
    WHERE sessions.token_hash = ? AND sessions.expires_at > ? AND users.active = 1 AND (sessions.operator IS NULL OR operators.ended_at IS NULL)
  `).get(hashToken(token), nowIso()) as (UserRow & { trial: number; shoes: number | null; journey: number; operator: number | null }) | undefined;
  if (!row) return null;
  // shoes count only for the owner of the app, and only when they are those of an open account of an open test room, whatever the row of the session says. They prove no password, as a trial does
  const shoes = row.shoes !== null && row.role === 'owner' ? db.prepare(`SELECT users.* ${IN_THE_ROOM}`).get(row.shoes) as UserRow | undefined : undefined;
  return shoes ? { ...toUser(shoes), mustChangePassword: false, trial: true, walker: { id: row.id, name: row.display_name } } : { ...toUser(row), trial: row.trial === 1, ...(row.journey === 1 ? { journey: true as const } : {}), ...(row.operator !== null ? { operator: true as const } : {}) };
}
const IN_THE_ROOM = "FROM users JOIN companies ON companies.id = users.company_id WHERE users.id = ? AND users.active = 1 AND companies.lab = 1 AND companies.status = 'active'";
/** the owner of this session steps into the shoes of a person of the test room, or out of them (null). Anybody else's session, and any other person, is refused here too */
export function stepInto(db: Db, token: string | undefined, person: number | null): void {
  const session = hashToken(token ?? '');
  if (person !== null && !db.prepare(`SELECT 1 ${IN_THE_ROOM}`).get(person)) throw new Refusal('เข้าแทนได้เฉพาะคนในบริษัททดลอง', 403);
  const { changes } = db.prepare("UPDATE sessions SET shoes = ? WHERE token_hash = ? AND user_id IN (SELECT id FROM users WHERE role = 'owner')").run(person, session);
  if (!changes) throw new Refusal('หน้านี้เป็นของเจ้าของแอปเท่านั้น', 403);
}
/** the owner as they are without the shoes */
export function ownerBehind(db: Db, user: User): User { return user.walker ? toUser(db.prepare("SELECT * FROM users WHERE id = ? AND role = 'owner'").get(user.walker.id) as UserRow) : user; }

/** ends the session; its row stays, so the admin still sees when this person last came in */
export function logout(db: Db, token: string | undefined): void {
  if (token) db.prepare('UPDATE sessions SET expires_at = created_at WHERE token_hash = ?').run(hashToken(token));
}

export function createUser(db: Db, user: { username: string; displayName: string; role: Role; password: string; companyId: string | null }): User {
  const result = db.prepare('INSERT INTO users (username, display_name, role, password_hash, created_at, company_id) VALUES (?, ?, ?, ?, ?, ?)')
    .run(user.username, user.displayName, user.role, hashPassword(user.password), nowIso(), user.companyId);
  return { id: Number(result.lastInsertRowid), username: user.username, displayName: user.displayName, role: user.role, companyId: user.companyId };
}

/** a password nobody chose: 14 letters and digits without look-alikes (0/O, 1/l) */
export function randomPassword(): string {
  const letters = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKMNPQRSTUVWXYZ23456789';
  return [...crypto.randomBytes(14)].map((b) => letters[b % letters.length]).join('');
}

/**
 * Trial accounts with random passwords, for the people the files of the companies name (companies.ts). A company gets all of its own at once, while it has nobody yet:
 * one from before keeps the people it has. role here is the role in the whole system; builder and user get their roles per project (project_members).
 * The passwords go to a file only this machine's owner can read; they are never printed or kept in code.
 */
export function ensureStarterAccounts(db: Db, passwordFile: string, companies: CompanyFile[]): boolean {
  const free = (a: Account) => !db.prepare('SELECT 1 FROM users WHERE username = ?').get(a.username), nobodyIn = (company: string | null) => !db.prepare('SELECT 1 FROM users WHERE company_id IS ?').get(company);
  const groups = [...companies.filter((c) => !c.lab && db.prepare('SELECT 1 FROM companies WHERE id = ?').get(c.id) && nobodyIn(c.id)).map((c) => c.accounts), nobodyIn(null) ? appOwners() : []].map((g) => g.filter(free)).filter((g) => g.length);
  if (!groups.length) return false;
  fs.mkdirSync(path.dirname(passwordFile), { recursive: true });
  if (!fs.existsSync(passwordFile)) fs.writeFileSync(passwordFile, 'บัญชีทดลองของ dotline (ไฟล์นี้ git ไม่เก็บ)\n\n', { mode: 0o600 });
  for (const accounts of groups) inTransaction(db, () => { // all of a company or none: half of one would never be finished
    const made = accounts.map((account) => ({ ...account, password: randomPassword() }));
    for (const account of made) createUser(db, account);
    fs.appendFileSync(passwordFile, made.map((a) => `${a.role.padEnd(8)} ชื่อ: ${a.username.padEnd(14)} รหัส: ${a.password}\n`).join(''));
  });
  return true;
}

/** who may be gone in as with one press: those the files name and the app itself made. Somebody an admin added under such a name is not one of them */
export function trialAccounts(db: Db, companies: CompanyFile[]): Account[] {
  return [...companies.filter((c) => !c.lab).flatMap((c) => c.accounts), ...appOwners()].flatMap((a) => {
    const row = db.prepare(`SELECT display_name AS displayName, role FROM users WHERE username = ? AND company_id IS ? AND active = 1
      AND NOT EXISTS (SELECT 1 FROM audit_log WHERE action = 'person.add' AND target = users.username)`).get(a.username, a.companyId) as { displayName: string; role: Role } | undefined;
    return row ? [{ ...a, ...row }] : [];
  });
}

/**
 * "เข้าดูเป็น ..." with no password, for trying the app on this machine.
 * Allowed only when local/config.json turns it on AND the request comes from this machine itself.
 * Anywhere else (a server online, another computer) it is refused, whatever the request says.
 */
export function trialLoginAllowed(enabled: boolean, remoteAddress: string | undefined): boolean {
  const local = remoteAddress === '127.0.0.1' || remoteAddress === '::1' || remoteAddress === '::ffff:127.0.0.1';
  return enabled && local;
}

export function trialLogin(db: Db, username: string, companies: CompanyFile[]): { token: string; user: User } | null {
  if (!trialAccounts(db, companies).some((a) => a.username === username)) return null;
  const row = db.prepare('SELECT * FROM users WHERE username = ? AND active = 1').get(username) as UserRow | undefined;
  if (!row) return null;
  return { token: openSession(db, row.id, true), user: { ...toUser(row), trial: true } };
}

function openSession(db: Db, userId: number, trial = false): string {
  const token = crypto.randomBytes(32).toString('hex');
  const expires = new Date(Date.now() + SESSION_HOURS * 3600_000).toISOString();
  db.prepare('INSERT INTO sessions (token_hash, user_id, created_at, expires_at, trial) VALUES (?, ?, ?, ?, ?)').run(hashToken(token), userId, nowIso(), expires, trial ? 1 : 0);
  return token;
}
