-- M3: a person's own AI (Claude, Codex) does a job of the company through MCP.
-- department: the id of the department in the company's file; '' = in none; NULL = nobody has said yet, and the file is asked once, at the next start (departments.ts)
ALTER TABLE users ADD COLUMN department TEXT;
-- door: where the job came in · key_id: with which key, when it came by MCP
ALTER TABLE jobs ADD COLUMN door TEXT NOT NULL DEFAULT 'web' CHECK (door IN ('web', 'mcp'));
ALTER TABLE jobs ADD COLUMN key_id TEXT REFERENCES mcp_keys(id);
-- scopes: what a key opens, as JSON: "brain:read", "capability:<app>:run". NULL = from before M3: it reads Brain and nothing else, until its day
ALTER TABLE mcp_keys ADD COLUMN scopes TEXT;
-- one row per call: which program and which version of it (as it says itself), the app and the job it was about, how long, and how it ended. rule: which rule refused it (capability/refuse.ts)
ALTER TABLE mcp_calls ADD COLUMN client_version TEXT;
ALTER TABLE mcp_calls ADD COLUMN app TEXT;
ALTER TABLE mcp_calls ADD COLUMN job_id TEXT;
ALTER TABLE mcp_calls ADD COLUMN ms INTEGER;
ALTER TABLE mcp_calls ADD COLUMN result TEXT CHECK (result IN ('ok', 'refused', 'error'));
ALTER TABLE mcp_calls ADD COLUMN rule TEXT;
UPDATE mcp_calls SET result = CASE ok WHEN 1 THEN 'ok' ELSE 'refused' END;
CREATE INDEX mcp_calls_by_key ON mcp_calls(key_id, created_at);
CREATE INDEX mcp_calls_by_job ON mcp_calls(job_id);

-- who may use an app beside its members: a whole department, or one person, through which door. A member of a project (project_members) has the web door by that row, which is not written twice
CREATE TABLE app_grants (
  id         INTEGER PRIMARY KEY,
  company_id TEXT    NOT NULL REFERENCES companies(id),
  project    TEXT    NOT NULL REFERENCES projects(id),
  dept       TEXT,
  user_id    INTEGER REFERENCES users(id),
  door       TEXT    NOT NULL CHECK (door IN ('web', 'mcp')),
  set_by     INTEGER NOT NULL REFERENCES users(id),
  set_at     TEXT    NOT NULL,
  CHECK ((dept IS NULL) <> (user_id IS NULL))
);
CREATE UNIQUE INDEX app_grants_once ON app_grants(project, COALESCE(dept, ''), COALESCE(user_id, 0), door);

-- an address that works once, for ten minutes: 'in' takes one file for one field of an app, 'out' gives one file of one job. Only the hash of its secret is kept
CREATE TABLE file_slots (
  token_hash TEXT    PRIMARY KEY,
  key_id     TEXT    NOT NULL REFERENCES mcp_keys(id),
  user_id    INTEGER NOT NULL REFERENCES users(id),
  way        TEXT    NOT NULL CHECK (way IN ('in', 'out')),
  project    TEXT    NOT NULL,
  field      TEXT,
  job_id     TEXT REFERENCES jobs(id),
  name       TEXT    NOT NULL,
  created_at TEXT    NOT NULL,
  expires_at TEXT    NOT NULL,
  used_at    TEXT
);
