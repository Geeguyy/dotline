-- The AI connection of the app (ai/connection.ts): one row for each provider. What stands here is that the owner bound it, when it was looked at, and when a real answer came. Never a token, a code of a sign-in, an e-mail or a name of an account.
CREATE TABLE ai_connections (
  provider       TEXT    NOT NULL PRIMARY KEY CHECK (provider IN ('claude', 'codex')),
  bound          INTEGER NOT NULL DEFAULT 0,
  bound_at       TEXT,
  checked_at     TEXT,                       -- the last look at the sign-in, and what it said. After a start of the app it is history: a new look is taken
  checked        TEXT,
  verified_at    TEXT,                       -- the last real answer since it was bound
  verified_model TEXT,
  failed_at      TEXT,                       -- the last real question that brought nothing, as a kind
  failed         TEXT
);
-- every press on it, done or refused, and by whom
CREATE TABLE ai_events (
  id       INTEGER PRIMARY KEY,
  at       TEXT    NOT NULL,
  by_user  INTEGER NOT NULL,                 -- no reference: who tried a wrong code may go with their company, the row stays
  what     TEXT    NOT NULL,                 -- connect | reconnect | cancel | login | disconnect | test | code | operator | operator_end
  provider TEXT,
  ok       INTEGER NOT NULL,
  why      TEXT    NOT NULL DEFAULT ''       -- a kind, never what a program said
);
-- a code that joins the owner to one engineer: good for five minutes and one use, kept as a hash
CREATE TABLE ai_operator_codes (
  id        INTEGER PRIMARY KEY,
  code_hash TEXT    NOT NULL,
  owner     INTEGER NOT NULL REFERENCES users(id),
  made_at   TEXT    NOT NULL,
  until     TEXT    NOT NULL,
  closed_at TEXT                             -- used, or a newer one was made
);
-- the owner and the engineer that one person signed in as. Ended, it stays as a record
CREATE TABLE ai_operators (
  id       INTEGER PRIMARY KEY,
  owner    INTEGER NOT NULL REFERENCES users(id),
  engineer INTEGER NOT NULL REFERENCES users(id),
  at       TEXT    NOT NULL,
  ended_at TEXT
);
CREATE UNIQUE INDEX ai_operators_one ON ai_operators ((1)) WHERE ended_at IS NULL;
