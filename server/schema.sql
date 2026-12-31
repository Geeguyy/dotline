-- SQL keeps what happens (people, jobs, runs, steps, approvals, test results).
-- Files keep what people write and approve (Brain notes, workflow versions, test cases).
-- Every statement is "IF NOT EXISTS" so opening an old database is safe.

-- a company bought the app: its admin, builders and users see only its own projects.
-- The owner (the one who runs the app itself) belongs to no company.
CREATE TABLE IF NOT EXISTS companies (
  id         TEXT PRIMARY KEY,
  name       TEXT NOT NULL,
  package    TEXT NOT NULL DEFAULT 'preview',
  status     TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'closed')),
  created_at TEXT NOT NULL
);

-- role 'owner' runs the app (no company); admin, builder and user are people of one company
CREATE TABLE IF NOT EXISTS users (
  id                   INTEGER PRIMARY KEY,
  username             TEXT    NOT NULL UNIQUE,
  display_name         TEXT    NOT NULL,
  role                 TEXT    NOT NULL CHECK (role IN ('user', 'builder', 'admin', 'owner')),
  password_hash        TEXT    NOT NULL,
  active               INTEGER NOT NULL DEFAULT 1,
  created_at           TEXT    NOT NULL,
  company_id           TEXT    REFERENCES companies(id),
  must_change_password INTEGER NOT NULL DEFAULT 0,
  temp_until           TEXT,
  CHECK ((role = 'owner') = (company_id IS NULL))
);

-- only a hash of the session token is stored, so a copied database cannot log anyone in
CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT    PRIMARY KEY,
  user_id    INTEGER NOT NULL REFERENCES users(id),
  created_at TEXT    NOT NULL,
  expires_at TEXT    NOT NULL
);

-- message is stored after phone numbers and addresses were masked; the raw text is never kept
-- state: which states follow which is in server/jobState.ts (returned and failed are kept only for rows made before it)
-- request_id: made by the page once per press of "send", so pressing twice or sending again after the network dropped gives one job
CREATE TABLE IF NOT EXISTS jobs (
  id           TEXT    PRIMARY KEY,
  project      TEXT    NOT NULL,
  message      TEXT    NOT NULL,
  masked_count INTEGER NOT NULL DEFAULT 0,
  state        TEXT    NOT NULL CHECK (state IN ('queued', 'running', 'asking', 'waiting', 'approved', 'sent', 'held', 'returned', 'failed')),
  created_by   INTEGER NOT NULL REFERENCES users(id),
  created_at   TEXT    NOT NULL,
  updated_at   TEXT    NOT NULL,
  error        TEXT,
  request_id   TEXT,
  risk         TEXT    CHECK (risk IN ('normal', 'high')),
  risk_why     TEXT,
  risk_by      TEXT    CHECK (risk_by IN ('code', 'ai')),
  attempts     INTEGER NOT NULL DEFAULT 0,
  queued_at    TEXT,
  step_now     TEXT,
  sent_by      INTEGER REFERENCES users(id),
  sent_at      TEXT
);
CREATE INDEX IF NOT EXISTS jobs_by_state ON jobs(state, created_at);
CREATE INDEX IF NOT EXISTS jobs_by_owner ON jobs(created_by, created_at);
CREATE UNIQUE INDEX IF NOT EXISTS jobs_by_request ON jobs(created_by, request_id);

-- questions back to the customer when the message lacks something; the answers are masked like the message
CREATE TABLE IF NOT EXISTS job_questions (
  id          INTEGER PRIMARY KEY,
  job_id      TEXT    NOT NULL REFERENCES jobs(id),
  run_id      TEXT    NOT NULL REFERENCES runs(id),
  position    INTEGER NOT NULL,
  question    TEXT    NOT NULL,
  answer      TEXT,
  answered_at TEXT
);
CREATE INDEX IF NOT EXISTS job_questions_by_job ON job_questions(job_id, position);

-- "อยากให้ทำได้มากกว่านี้": what a user wishes the app could do; shown to the engineer on the map
CREATE TABLE IF NOT EXISTS wishes (
  id         INTEGER PRIMARY KEY,
  project    TEXT    NOT NULL,
  user_id    INTEGER NOT NULL REFERENCES users(id),
  text       TEXT    NOT NULL,
  created_at TEXT    NOT NULL
);
CREATE INDEX IF NOT EXISTS wishes_by_project ON wishes(project, created_at);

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

-- what the app offers (the owner's layer): a brand, a way to reach it, a model ('*' = every model of that way).
-- state: added (not offered yet) · on · retiring (retire_on, replacement) · off. A company admin chooses only inside this.
CREATE TABLE IF NOT EXISTS app_ai (
  brand       TEXT NOT NULL,
  way         TEXT NOT NULL,
  model       TEXT NOT NULL,
  state       TEXT NOT NULL CHECK (state IN ('added', 'on', 'retiring', 'off')),
  retire_on   TEXT,
  replacement TEXT,
  changed_by  INTEGER REFERENCES users(id),
  changed_at  TEXT NOT NULL,
  PRIMARY KEY (brand, way, model)
);

-- a company's own settings (which brands it allows, its API money limit); settings of the whole app stay in settings
CREATE TABLE IF NOT EXISTS company_settings (
  company_id TEXT    NOT NULL REFERENCES companies(id),
  key        TEXT    NOT NULL,
  value      TEXT    NOT NULL,
  updated_by INTEGER REFERENCES users(id),
  updated_at TEXT    NOT NULL,
  PRIMARY KEY (company_id, key)
);

-- AI calls that belong to no job: trying one message, a test run, and a Brain question the AI failed to answer
-- (one it answered is in brain_questions). Kept only to count them: no text of anyone is here
CREATE TABLE IF NOT EXISTS other_ai_calls (
  id         INTEGER PRIMARY KEY,
  user_id    INTEGER NOT NULL REFERENCES users(id),
  project    TEXT,             -- NULL = a Brain question
  kind       TEXT    NOT NULL CHECK (kind IN ('try', 'test', 'brain')),
  failed     INTEGER NOT NULL, -- 1 = the AI was asked and did not answer: its tokens are not known
  llm_mode   TEXT    NOT NULL,
  tokens_in  INTEGER NOT NULL DEFAULT 0,
  tokens_out INTEGER NOT NULL DEFAULT 0,
  cost_usd   REAL    NOT NULL DEFAULT 0,
  ms         INTEGER NOT NULL DEFAULT 0,
  created_at TEXT    NOT NULL
);

-- how much a company, one project or one person may use in a day or a month; NULL = no limit on that measure, no row = no limit at all.
-- used amounts are never kept: they are counted from jobs and steps each time (usage.ts). warn_at: tell the admin from this share on
CREATE TABLE IF NOT EXISTS quotas (
  company_id   TEXT    NOT NULL REFERENCES companies(id),
  scope        TEXT    NOT NULL CHECK (scope IN ('company', 'project', 'user')),
  scope_id     TEXT    NOT NULL,
  per          TEXT    NOT NULL CHECK (per IN ('day', 'month')),
  max_jobs     INTEGER,
  max_ai_calls INTEGER,
  max_tokens   INTEGER,
  max_api_usd  REAL,
  warn_at      REAL    NOT NULL DEFAULT 0.8,
  set_by       INTEGER REFERENCES users(id),
  set_at       TEXT    NOT NULL,
  PRIMARY KEY (scope, scope_id, per)
);

-- the version real jobs use, per project workflow. Only an admin changes it, in the app (in the latest app also the owner
-- of the project, or the second person who looked: releasePolicy.ts); every change is in audit_log.
-- live.json in the project folder is read once as the starting value and never again.
CREATE TABLE IF NOT EXISTS live_versions (
  project   TEXT NOT NULL,
  workflow  TEXT NOT NULL,
  version   TEXT NOT NULL,
  set_by    TEXT NOT NULL,
  set_at    TEXT NOT NULL,
  previous  TEXT,
  review_id INTEGER,
  PRIMARY KEY (project, workflow)
);

-- a version a builder sent to the admin: only through one of these does a version become the one real jobs use.
-- version_hash is what was tested when it was sent (versions.ts fingerprint): when it changes, the request no longer counts.
-- result: NULL waiting · 'live' set for real jobs · 'returned' with a reason · 'expired' replaced by a newer request
CREATE TABLE IF NOT EXISTS version_reviews (
  id           INTEGER PRIMARY KEY,
  project      TEXT NOT NULL,
  workflow     TEXT NOT NULL,
  version      TEXT NOT NULL,
  version_hash TEXT NOT NULL,
  note         TEXT NOT NULL,
  sent_by      INTEGER NOT NULL REFERENCES users(id),
  sent_at      TEXT NOT NULL,
  result       TEXT CHECK (result IN ('live', 'returned', 'expired')),
  reason       TEXT,
  decided_by   INTEGER REFERENCES users(id),
  decided_at   TEXT
);
CREATE UNIQUE INDEX IF NOT EXISTS version_reviews_one_waiting ON version_reviews (project, workflow, version) WHERE result IS NULL;

-- who did what in a company, when. Rows are only ever added: the three triggers refuse any change, removal, or a new row
-- written over an old one (INSERT OR REPLACE), also from someone typing SQL by hand.
CREATE TABLE IF NOT EXISTS audit_log (
  id         INTEGER PRIMARY KEY,
  company_id TEXT,
  actor_id   INTEGER REFERENCES users(id),
  action     TEXT    NOT NULL,
  target     TEXT    NOT NULL,
  detail     TEXT    NOT NULL DEFAULT '{}',
  at         TEXT    NOT NULL
);
CREATE INDEX IF NOT EXISTS audit_by_company ON audit_log(company_id, at);
CREATE TRIGGER IF NOT EXISTS audit_log_no_update BEFORE UPDATE ON audit_log BEGIN SELECT RAISE(ABORT, 'บันทึกแก้ไม่ได้'); END;
CREATE TRIGGER IF NOT EXISTS audit_log_no_delete BEFORE DELETE ON audit_log BEGIN SELECT RAISE(ABORT, 'บันทึกลบไม่ได้'); END;
-- an ordinary new row has no id yet here (SQLite gives -1), so only a row that names the id of an old one is refused
CREATE TRIGGER IF NOT EXISTS audit_log_no_replace BEFORE INSERT ON audit_log
  WHEN NEW.id > 0 AND EXISTS (SELECT 1 FROM audit_log WHERE id = NEW.id)
  BEGIN SELECT RAISE(ABORT, 'บันทึกเขียนทับไม่ได้'); END;

-- the app's own failures: a request the server could not answer (500). address: as it is written in routes.ts, never the one that was asked, so no id, word or content of a company is here
CREATE TABLE IF NOT EXISTS app_failures (
  id         INTEGER PRIMARY KEY,
  at         TEXT    NOT NULL,
  method     TEXT    NOT NULL,
  address    TEXT    NOT NULL,
  code       TEXT    NOT NULL,
  company_id TEXT    REFERENCES companies(id)
);
CREATE INDEX IF NOT EXISTS app_failures_by_time ON app_failures(at);
