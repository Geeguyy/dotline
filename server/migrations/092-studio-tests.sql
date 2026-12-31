-- Rounds of tests that a person pressed in Engineering (studio/tests.ts): the draft as it stood, each case, each step. A round goes on on the server; one that is cut off is found again and goes on only on a press.
CREATE TABLE studio_tests (
  id       TEXT    PRIMARY KEY,
  project  TEXT    NOT NULL,
  by_user  INTEGER NOT NULL REFERENCES users(id),
  at       TEXT    NOT NULL,
  ended_at TEXT,
  state    TEXT    NOT NULL CHECK (state IN ('running', 'waiting', 'held', 'stopped', 'done')), -- waiting: at a step a person approves · held: it could not go on, and what was done is kept
  why      TEXT,                   -- held: the reason, in words, and its code
  code     TEXT,
  revision TEXT    NOT NULL,       -- the draft with its cases and its canvas, as Engineering names a revision
  print    TEXT    NOT NULL,       -- the same with the words of its notes and Skills
  version  TEXT    NOT NULL,       -- JSON: the draft as a version, which is what runs
  most     INTEGER NOT NULL        -- the calls to an AI it may make at most
);
CREATE INDEX studio_tests_of ON studio_tests (project, at);
-- two presses at once cannot begin two rounds
CREATE UNIQUE INDEX studio_tests_one ON studio_tests (project) WHERE state IN ('running', 'waiting', 'held');
CREATE TABLE studio_test_cases (
  run     TEXT    NOT NULL REFERENCES studio_tests(id),
  n       INTEGER NOT NULL,
  held    TEXT    NOT NULL,        -- JSON: the case as it was
  state   TEXT    NOT NULL DEFAULT 'queued' CHECK (state IN ('queued', 'running', 'waiting', 'done')),
  at_step TEXT,                    -- the step that comes, by its id
  now     TEXT,                    -- the step under way, by its name
  kept    TEXT,                    -- JSON: what the round knows after the last step that ended (workflow.ts RoundState)
  ms      INTEGER NOT NULL DEFAULT 0,
  got     TEXT,
  ok      INTEGER,
  why     TEXT,
  step    TEXT,                    -- where it went wrong
  PRIMARY KEY (run, n)
);
CREATE TABLE studio_test_steps (
  id         INTEGER PRIMARY KEY,
  run        TEXT    NOT NULL REFERENCES studio_tests(id),
  n          INTEGER NOT NULL,     -- the case
  step       TEXT    NOT NULL,
  name       TEXT    NOT NULL,
  kind       TEXT    NOT NULL,
  ok         INTEGER,
  failed     INTEGER NOT NULL DEFAULT 0,
  said       TEXT    NOT NULL,
  input      TEXT    NOT NULL,
  output     TEXT    NOT NULL,
  evidence   TEXT    NOT NULL CHECK (evidence IN ('live', 'simulated', 'code', 'person')),
  provider   TEXT,
  model      TEXT,
  effort     TEXT,
  asked      INTEGER NOT NULL DEFAULT 0, -- 1: a question went out
  tokens_in  INTEGER NOT NULL DEFAULT 0,
  tokens_out INTEGER NOT NULL DEFAULT 0,
  ms         INTEGER NOT NULL,
  at         TEXT    NOT NULL,
  by_user    INTEGER REFERENCES users(id) -- a step a person decided
);
CREATE INDEX studio_test_steps_of ON studio_test_steps (run, n);
-- A test session for a person's own AI over MCP (studio/sessions.ts): a kept copy of a draft that is not released, and the one key that opens it. The key itself is never here; mcp_keys has its print.
CREATE TABLE studio_sessions (
  id       TEXT    PRIMARY KEY,    -- also the name of the version its jobs are pinned to; the copy itself is a file of the project (workflows/trials)
  project  TEXT    NOT NULL,
  by_user  INTEGER NOT NULL REFERENCES users(id),
  at       TEXT    NOT NULL,
  until    TEXT    NOT NULL,
  ended_at TEXT,
  revision TEXT    NOT NULL,
  key_id   TEXT    NOT NULL REFERENCES mcp_keys(id)
);
CREATE INDEX studio_sessions_of ON studio_sessions (project, at);
