-- One person who runs this app alone: one name and one password, with the account of the owner of the app and one engineer account behind it.
-- The two accounts stay two accounts: what each may do is asked as before, at every request. A session says which of the two it is now.
CREATE TABLE operators (
  id            INTEGER PRIMARY KEY,
  username      TEXT    NOT NULL,
  password_hash TEXT    NOT NULL,
  owner         INTEGER NOT NULL REFERENCES users(id),
  engineer      INTEGER NOT NULL REFERENCES users(id),
  made_at       TEXT    NOT NULL,
  ended_at      TEXT
);
CREATE UNIQUE INDEX operators_one ON operators ((1)) WHERE ended_at IS NULL;
-- the identity this session was opened by; NULL: an account of its own, as before
ALTER TABLE sessions ADD COLUMN operator INTEGER REFERENCES operators(id);
