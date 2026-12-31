-- M4. Many rows of one app at once: each row becomes one job and keeps it for life, so a row that is done is never run or paid again.
CREATE TABLE batches (
  id TEXT PRIMARY KEY, project TEXT NOT NULL REFERENCES projects(id), user_id INTEGER NOT NULL REFERENCES users(id), name TEXT NOT NULL,
  release TEXT NOT NULL,                      -- the one its rows began on; a row done again may be moved to the newest (batch_rows.release)
  state TEXT NOT NULL CHECK (state IN ('running', 'paused', 'cancelled')),
  told TEXT,                                  -- why the app paused it by itself; none: a person did
  request_id TEXT, follow TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, UNIQUE (user_id, request_id)
);
CREATE TABLE batch_rows (
  batch_id TEXT NOT NULL REFERENCES batches(id), n INTEGER NOT NULL,
  input TEXT NOT NULL,                        -- what was filled in, by field, already without phones and addresses
  state TEXT NOT NULL CHECK (state IN ('wait', 'lacks', 'begun', 'cancelled')), -- begun: its job says the rest
  lacks TEXT,                                 -- what the form misses, in words
  release TEXT NOT NULL, job_id TEXT UNIQUE REFERENCES jobs(id), tries INTEGER NOT NULL DEFAULT 0, updated_at TEXT NOT NULL,
  PRIMARY KEY (batch_id, n)
);
CREATE INDEX batch_rows_waiting ON batch_rows (state, batch_id, n);
-- start · pause · go-on · cancel · again (more: picked, kept, callsSaved, latest) · pass · done
CREATE TABLE batch_events (id INTEGER PRIMARY KEY, batch_id TEXT NOT NULL REFERENCES batches(id), at TEXT NOT NULL, kind TEXT NOT NULL, user_id INTEGER REFERENCES users(id), more TEXT);

-- A system of the company a workflow may read. The secret itself is never here: secrets.json of this machine holds it.
CREATE TABLE connectors (
  id INTEGER PRIMARY KEY, company_id TEXT NOT NULL REFERENCES companies(id), code TEXT NOT NULL, name TEXT NOT NULL, about TEXT NOT NULL DEFAULT '',
  kind TEXT NOT NULL CHECK (kind IN ('file-table', 'http-get')), project TEXT REFERENCES projects(id), -- none: every project of the company may use it
  spec TEXT NOT NULL,                         -- file-table: { file } · http-get: { origin, path, header }
  state TEXT NOT NULL DEFAULT 'on' CHECK (state IN ('on', 'off')), key_since TEXT, made_by INTEGER NOT NULL REFERENCES users(id), made_at TEXT NOT NULL, updated_at TEXT NOT NULL,
  UNIQUE (company_id, code)
);
CREATE TABLE connector_calls (
  id INTEGER PRIMARY KEY, connector_id INTEGER NOT NULL REFERENCES connectors(id), project TEXT REFERENCES projects(id), job_id TEXT REFERENCES jobs(id), user_id INTEGER REFERENCES users(id),
  sort TEXT NOT NULL CHECK (sort IN ('job', 'try', 'test')), host TEXT NOT NULL, ms INTEGER NOT NULL, result TEXT NOT NULL, at TEXT NOT NULL
);
CREATE INDEX connector_calls_by ON connector_calls (connector_id, id);
-- a machine inside the network, which only the owner of the app lets anybody reach
CREATE TABLE allowed_hosts (company_id TEXT NOT NULL REFERENCES companies(id), host TEXT NOT NULL, allowed_by INTEGER NOT NULL REFERENCES users(id), at TEXT NOT NULL, ended_at TEXT, PRIMARY KEY (company_id, host));

CREATE TABLE tool_tries (id INTEGER PRIMARY KEY, project TEXT NOT NULL REFERENCES projects(id), tool TEXT NOT NULL, print TEXT NOT NULL, user_id INTEGER NOT NULL REFERENCES users(id), at TEXT NOT NULL, input TEXT NOT NULL, ok INTEGER NOT NULL, output TEXT NOT NULL, ms INTEGER NOT NULL, files TEXT);

-- work that begins by the clock, in the name of the owner of the workflow
CREATE TABLE schedules (
  project TEXT PRIMARY KEY REFERENCES projects(id), days TEXT NOT NULL, at_time TEXT NOT NULL, input TEXT NOT NULL, state TEXT NOT NULL CHECK (state IN ('on', 'off', 'held')), why TEXT,
  next_at TEXT, set_by INTEGER NOT NULL REFERENCES users(id), set_at TEXT NOT NULL
);
CREATE TABLE schedule_starts (id INTEGER PRIMARY KEY, project TEXT NOT NULL REFERENCES projects(id), due_at TEXT NOT NULL, began_at TEXT, job_id TEXT REFERENCES jobs(id), result TEXT NOT NULL CHECK (result IN ('on time', 'late', 'missed', 'refused')), why TEXT);
