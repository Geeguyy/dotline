-- SQL keeps what happens (people, jobs, runs, steps, approvals, test results).
-- Files keep what people write and approve (Brain notes, workflow versions, test cases).
-- Every statement is "IF NOT EXISTS" so opening an old database is safe.

CREATE TABLE IF NOT EXISTS users (
  id            INTEGER PRIMARY KEY,
  username      TEXT    NOT NULL UNIQUE,
  display_name  TEXT    NOT NULL,
  role          TEXT    NOT NULL CHECK (role IN ('user', 'builder', 'admin')),
  password_hash TEXT    NOT NULL,
  active        INTEGER NOT NULL DEFAULT 1,
  created_at    TEXT    NOT NULL
);

-- only a hash of the session token is stored, so a copied database cannot log anyone in
CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT    PRIMARY KEY,
  user_id    INTEGER NOT NULL REFERENCES users(id),
  created_at TEXT    NOT NULL,
  expires_at TEXT    NOT NULL
);

-- message is stored after phone numbers and addresses were masked; the raw text is never kept
CREATE TABLE IF NOT EXISTS jobs (
  id           TEXT    PRIMARY KEY,
  project      TEXT    NOT NULL,
  message      TEXT    NOT NULL,
  masked_count INTEGER NOT NULL DEFAULT 0,
  state        TEXT    NOT NULL CHECK (state IN ('queued', 'running', 'waiting', 'approved', 'returned', 'failed')),
  created_by   INTEGER NOT NULL REFERENCES users(id),
  created_at   TEXT    NOT NULL,
  updated_at   TEXT    NOT NULL,
  error        TEXT
);
CREATE INDEX IF NOT EXISTS jobs_by_state ON jobs(state, created_at);
CREATE INDEX IF NOT EXISTS jobs_by_owner ON jobs(created_by, created_at);

-- one run = one pass of the workflow over a job (round 2 comes when a person sends it back)
CREATE TABLE IF NOT EXISTS runs (
  id         TEXT    PRIMARY KEY,
  job_id     TEXT    NOT NULL REFERENCES jobs(id),
  round      INTEGER NOT NULL,
  workflow   TEXT    NOT NULL,
  version    TEXT    NOT NULL,
  notes_used TEXT    NOT NULL,
  llm_mode   TEXT    NOT NULL,
  state      TEXT    NOT NULL CHECK (state IN ('running', 'done', 'failed')),
  draft      TEXT,
  passed     INTEGER,
  started_at TEXT    NOT NULL,
  ended_at   TEXT,
  error      TEXT
);
CREATE INDEX IF NOT EXISTS runs_by_job ON runs(job_id, round);

CREATE TABLE IF NOT EXISTS steps (
  id         INTEGER PRIMARY KEY,
  run_id     TEXT    NOT NULL REFERENCES runs(id),
  position   INTEGER NOT NULL,
  step       TEXT    NOT NULL,
  name       TEXT    NOT NULL,
  kind       TEXT    NOT NULL,
  ok         INTEGER,
  detail     TEXT,
  ms         INTEGER NOT NULL,
  tokens_in  INTEGER NOT NULL DEFAULT 0,
  tokens_out INTEGER NOT NULL DEFAULT 0,
  cost_usd   REAL    NOT NULL DEFAULT 0,
  llm_mode   TEXT
  -- more columns are added by db.ts (COLUMNS_ADDED_LATER), so older database files get them too
);
CREATE INDEX IF NOT EXISTS steps_by_run ON steps(run_id, position);

-- draft_hash ties a decision to the exact text that was read; a changed text needs a new decision
CREATE TABLE IF NOT EXISTS approvals (
  id         INTEGER PRIMARY KEY,
  job_id     TEXT    NOT NULL REFERENCES jobs(id),
  run_id     TEXT    NOT NULL REFERENCES runs(id),
  decision   TEXT    NOT NULL CHECK (decision IN ('approve', 'return')),
  reason     TEXT,
  draft_hash TEXT    NOT NULL,
  decided_by INTEGER NOT NULL REFERENCES users(id),
  decided_at TEXT    NOT NULL
);
CREATE INDEX IF NOT EXISTS approvals_by_job ON approvals(job_id);

-- fingerprint = hash of the version, its notes, the cases and the check code at the time of the run
CREATE TABLE IF NOT EXISTS eval_runs (
  id          TEXT    PRIMARY KEY,
  workflow    TEXT    NOT NULL,
  version     TEXT    NOT NULL,
  fingerprint TEXT    NOT NULL,
  llm_mode    TEXT    NOT NULL,
  passed      INTEGER NOT NULL,
  results     TEXT    NOT NULL,
  run_by      INTEGER NOT NULL REFERENCES users(id),
  run_at      TEXT    NOT NULL,
  ms          INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS eval_runs_by_version ON eval_runs(workflow, version, run_at);

CREATE TABLE IF NOT EXISTS settings (
  key        TEXT PRIMARY KEY,
  value      TEXT NOT NULL,
  updated_by INTEGER REFERENCES users(id),
  updated_at TEXT NOT NULL
);

-- every question to Brain and every practice round: what was searched, what was sent, what came back, what it cost.
-- kind: ask (a question), quiz (the AI asks the person), grade (the AI checks the person's answer)
CREATE TABLE IF NOT EXISTS brain_questions (
  id                 TEXT    PRIMARY KEY,
  conversation_id    TEXT    NOT NULL,
  parent_id          TEXT,
  user_id            INTEGER NOT NULL REFERENCES users(id),
  layer              TEXT    NOT NULL CHECK (layer IN ('shop', 'system')),
  kind               TEXT    NOT NULL CHECK (kind IN ('ask', 'quiz', 'grade')),
  question           TEXT    NOT NULL,
  person_answer      TEXT,
  answer             TEXT,
  found              INTEGER,
  notes_found        TEXT    NOT NULL,
  notes_cited        TEXT    NOT NULL,
  citations_dropped  TEXT    NOT NULL,
  result             TEXT,
  input_text         TEXT,
  output_text        TEXT,
  model              TEXT,
  llm_mode           TEXT,
  ms                 INTEGER NOT NULL DEFAULT 0,
  tokens_in          INTEGER NOT NULL DEFAULT 0,
  tokens_out         INTEGER NOT NULL DEFAULT 0,
  price_in_per_mtok  REAL,
  price_out_per_mtok REAL,
  cost_usd           REAL    NOT NULL DEFAULT 0,
  note               TEXT,
  created_at         TEXT    NOT NULL
);
CREATE INDEX IF NOT EXISTS brain_questions_by_user ON brain_questions(user_id, created_at);

-- projects: one folder each under projects/. Rows are copied from project.json on start, then kept here.
-- admin is a role in the whole system; builder and user are roles inside one project (project_members).
CREATE TABLE IF NOT EXISTS projects (
  id         TEXT    PRIMARY KEY,
  name       TEXT    NOT NULL,
  owner_id   INTEGER NOT NULL REFERENCES users(id),
  status     TEXT    NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'archived')),
  created_at TEXT    NOT NULL
);

CREATE TABLE IF NOT EXISTS project_members (
  project_id TEXT    NOT NULL REFERENCES projects(id),
  user_id    INTEGER NOT NULL REFERENCES users(id),
  role       TEXT    NOT NULL CHECK (role IN ('builder', 'user')),
  PRIMARY KEY (project_id, user_id)
);

-- keys for an AI outside the app (MCP). Only an admin makes or cancels one. Only a hash of the key is kept,
-- so the key is shown once when it is made and a copied database cannot use it.
CREATE TABLE IF NOT EXISTS mcp_keys (
  id          TEXT    PRIMARY KEY,
  user_id     INTEGER NOT NULL REFERENCES users(id),
  label       TEXT    NOT NULL,
  key_hash    TEXT    NOT NULL UNIQUE,
  hint        TEXT    NOT NULL,
  created_by  INTEGER NOT NULL REFERENCES users(id),
  created_at  TEXT    NOT NULL,
  revoked_by  INTEGER REFERENCES users(id),
  revoked_at  TEXT,
  last_used_at TEXT
);

-- every read through MCP: who (the key's person), from which AI, which tool, what was asked, which notes went out
CREATE TABLE IF NOT EXISTS mcp_calls (
  id         INTEGER PRIMARY KEY,
  key_id     TEXT    NOT NULL REFERENCES mcp_keys(id),
  user_id    INTEGER NOT NULL REFERENCES users(id),
  client     TEXT    NOT NULL,
  tool       TEXT    NOT NULL,
  arguments  TEXT    NOT NULL,
  notes_out  TEXT    NOT NULL,
  ok         INTEGER NOT NULL,
  created_at TEXT    NOT NULL
);
CREATE INDEX IF NOT EXISTS mcp_calls_by_time ON mcp_calls(created_at);

-- money held and spent on the paid API ways, one row per call. Before a call the most it could cost is held;
-- after it the real cost replaces that. A call that fails or runs out of time keeps the held amount, to be safe.
-- state: held (asking now), done (answered, usd = real cost), failed (no answer, usd = held amount)
CREATE TABLE IF NOT EXISTS api_money (
  id         INTEGER PRIMARY KEY,
  route      TEXT    NOT NULL,
  model      TEXT    NOT NULL,
  held_usd   REAL    NOT NULL,
  usd        REAL    NOT NULL,
  state      TEXT    NOT NULL CHECK (state IN ('held', 'done', 'failed')),
  created_at TEXT    NOT NULL,
  settled_at TEXT
);
CREATE INDEX IF NOT EXISTS api_money_by_time ON api_money(created_at);

-- a step or one workflow of a step set aside on the map (target "S2" or "S4/strict"); a core step is never here
CREATE TABLE IF NOT EXISTS plan_switches (
  project    TEXT    NOT NULL,
  target     TEXT    NOT NULL,
  off        INTEGER NOT NULL,
  changed_by INTEGER NOT NULL REFERENCES users(id),
  changed_at TEXT    NOT NULL,
  PRIMARY KEY (project, target)
);
