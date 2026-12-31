// One person, both roles: the owner of the app and one engineer. One name and one password open one session, and a press of theirs says which of the two accounts it is now.
// Nothing is allowed here that the account of the moment may not do: every request is asked as that account. The join of ai/operator.ts is made with the identity, so the sign-ins of the owner answer this engineer and no other.
import type { User } from './auth.ts';
import { hashPassword, verifyPassword } from './auth.ts';
import { inTransaction, type Db } from './db.ts';
import { record } from './audit.ts';
import { clearTries, countTry, mayTry } from './tries.ts';
import { nowIso, Refusal } from './util.ts';

type Row = { id: number; username: string; password_hash: string; owner: number; engineer: number };
export type Side = 'owner' | 'engineer';
const NOW = 'SELECT * FROM operators WHERE ended_at IS NULL';
export const operatorNow = (db: Db): Row | undefined => db.prepare(NOW).get() as Row | undefined;

/** the rules every password of this app follows (auth.ts setOwnPassword) */
export function goodPassword(password: unknown): string {
  if (typeof password !== 'string' || password.length < 10) throw new Refusal('The password needs at least 10 characters.');
  return password;
}
export function goodName(name: unknown): string {
  const username = String(name ?? '').trim().toLowerCase();
  if (!/^[a-z][a-z0-9._-]{2,39}$/.test(username)) throw new Refusal('The name needs 3 to 40 of a-z, 0-9, dot, dash or underscore, and begins with a letter.');
  return username;
}
/** made once. The two accounts have to be there, open, and the engineer in an open company */
export const makeOperator = (db: Db, input: Asked): void => inTransaction(db, () => layOperator(db, input));
type Asked = { username: string; password: string; owner: string; engineer: string };
/** the rows of it, inside a transaction of the caller (setup.ts makes the two accounts in the same one) */
export function layOperator(db: Db, input: Asked): void {
  const username = goodName(input.username), password = goodPassword(input.password);
  if (operatorNow(db)) throw new Refusal('This app has its operator already.', 409);
  if (db.prepare('SELECT 1 FROM users WHERE username = ?').get(username)) throw new Refusal('This name belongs to an account already.', 409);
  const owner = db.prepare("SELECT id FROM users WHERE username = ? AND role = 'owner' AND active = 1").get(input.owner) as { id: number } | undefined;
  const engineer = db.prepare("SELECT users.id FROM users JOIN companies ON companies.id = users.company_id WHERE username = ? AND role = 'builder' AND active = 1 AND companies.status = 'active'").get(input.engineer) as { id: number } | undefined;
  if (!owner || !engineer) throw new Refusal('An open owner account and an open engineer account are needed.', 409);
  const at = nowIso();
  db.prepare('INSERT INTO operators (username, password_hash, owner, engineer, made_at) VALUES (?, ?, ?, ?, ?)').run(username, hashPassword(password), owner.id, engineer.id, at);
  // one join at a time: an earlier one, by a code, ends here
  db.prepare('UPDATE ai_operators SET ended_at = ? WHERE ended_at IS NULL').run(at);
  db.prepare('INSERT INTO ai_operators (owner, engineer, at) VALUES (?, ?, ?)').run(owner.id, engineer.id, at);
}
/** the operator's own new password, for both roles. Every other session of theirs ends; this one goes on */
export function setPassword(db: Db, user: User, tokenHash: string, input: { password?: unknown; current?: unknown }): void {
  const row = db.prepare('SELECT operators.* FROM sessions JOIN operators ON operators.id = sessions.operator WHERE sessions.token_hash = ? AND operators.ended_at IS NULL').get(tokenHash) as Row | undefined;
  if (!row) throw new Refusal('Only the operator of this app changes this password.', 403);
  mayTry(db, row.username);
  if (typeof input.current !== 'string' || !verifyPassword(input.current, row.password_hash)) { countTry(db, row.username); throw new Refusal('The current password is not right.', 403, { field: 'current' }); }
  const password = goodPassword(input.password);
  if (verifyPassword(password, row.password_hash)) throw new Refusal('The new password is the same as the current one.', 400, { field: 'password' });
  const made = hashPassword(password);
  inTransaction(db, () => {
    db.prepare('UPDATE operators SET password_hash = ? WHERE id = ?').run(made, row.id);
    db.prepare('UPDATE sessions SET expires_at = created_at WHERE operator = ? AND token_hash != ?').run(row.id, tokenHash);
    record(db, user, 'person.password', row.username);
  });
  clearTries(db, row.username);
}
/** the identity this name and password are of; undefined: no such identity (the caller goes on to the accounts); null: the password is wrong */
export function signInAs(db: Db, username: string, password: string): { id: number; user: number } | null | undefined {
  const row = operatorNow(db);
  if (!row || row.username !== username.trim().toLowerCase()) return undefined;
  return verifyPassword(password, row.password_hash) ? { id: row.id, user: row.owner } : null;
}
/** the session becomes the other of its two accounts. Only a session that this identity opened, and only to these two */
export function switchSide(db: Db, tokenHash: string, to: unknown): void {
  if (to !== 'owner' && to !== 'engineer') throw new Refusal('There is no such role.', 400);
  const row = db.prepare('SELECT operators.* FROM sessions JOIN operators ON operators.id = sessions.operator WHERE sessions.token_hash = ? AND sessions.expires_at > ? AND operators.ended_at IS NULL').get(tokenHash, nowIso()) as Row | undefined;
  if (!row) throw new Refusal('Only the operator of this app has two roles.', 403);
  const open = db.prepare("SELECT 1 FROM users LEFT JOIN companies ON companies.id = users.company_id WHERE users.id = ? AND users.active = 1 AND (users.company_id IS NULL OR companies.status = 'active')").get(row[to]);
  if (!open) throw new Refusal('The account of this role is closed.', 409);
  db.prepare('UPDATE sessions SET user_id = ? WHERE token_hash = ?').run(row[to], tokenHash);
}
/** what a session of the identity is now, for the page. An identity that has ended opens nothing more */
export const sideOf = (user: User): { side: Side } | null => (user.operator ? { side: user.role === 'owner' ? 'owner' : 'engineer' } : null);
