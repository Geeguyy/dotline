import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createUser, hashPassword, login, randomPassword, userFromToken, verifyPassword } from '../server/auth.ts';
import { openDb } from '../server/db.ts';

test('a password is kept only as a scrypt hash', () => {
  const hash = hashPassword('ทดลอง-1234');
  assert.match(hash, /^scrypt\$/);
  assert.ok(!hash.includes('ทดลอง-1234'));
  assert.ok(verifyPassword('ทดลอง-1234', hash));
  assert.ok(!verifyPassword('ทดลอง-1235', hash));
  assert.notEqual(hashPassword('same'), hashPassword('same'), 'each hash has its own salt');
});

test('login gives a session; only its hash is stored', () => {
  const db = openDb(':memory:');
  const password = randomPassword();
  createUser(db, { username: 'a', displayName: 'เอ', role: 'user', password, companyId: 'home' });
  assert.equal(login(db, 'a', 'wrong'), null);
  assert.equal(login(db, 'nobody', password), null);
  const session = login(db, 'a', password);
  assert.ok(session);
  assert.equal(userFromToken(db, session.token)?.username, 'a');
  const stored = db.prepare('SELECT token_hash FROM sessions').get() as { token_hash: string };
  assert.notEqual(stored.token_hash, session.token);
  assert.equal(userFromToken(db, stored.token_hash), null, 'the stored hash itself does not log in');
});
