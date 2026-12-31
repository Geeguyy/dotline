-- Made tools (server/made/): Python a Tool Builder wrote for one company, tried in the strict box, tested by an independent Evaluator, registered by a person.
-- A tool belongs to one company and may be used in all its projects; no other company sees that it exists. A registered version never changes (trigger below).
CREATE TABLE made_tools (
  company_id  TEXT    NOT NULL,
  id          TEXT    NOT NULL,
  project_id  TEXT    NOT NULL,             -- where it was proposed
  requirement TEXT    NOT NULL DEFAULT '',  -- the user's words it is built for
  created_by  INTEGER,
  created_at  TEXT    NOT NULL,
  off_at      TEXT,                         -- the whole tool switched off: no flow may use any version of it
  off_why     TEXT,
  PRIMARY KEY (company_id, id)
);
-- one version is one print (spec.ts printOf). state: proposed | building | built | tested | registered | off | refused
CREATE TABLE made_versions (
  company_id    TEXT    NOT NULL,
  tool          TEXT    NOT NULL,
  version       INTEGER NOT NULL,
  print         TEXT    NOT NULL,
  spec          TEXT    NOT NULL,           -- JSON, the whole ToolSpec with its code; tests apart
  tests         TEXT    NOT NULL DEFAULT '[]', -- JSON, every test of it: builder's, evaluator's and a person's, each with by
  tests_print   TEXT    NOT NULL DEFAULT '',   -- fixed before the first run of them
  state         TEXT    NOT NULL CHECK (state IN ('proposed', 'building', 'built', 'tested', 'registered', 'off', 'refused')),
  simulated     INTEGER NOT NULL DEFAULT 0,   -- code or tests came from a stand-in: never registered
  why           TEXT,                         -- of refused, of built (what fails), of off
  made_by       TEXT    NOT NULL DEFAULT 'proposal', -- proposal | builder | person
  repairs       INTEGER NOT NULL DEFAULT 0,
  at            TEXT    NOT NULL,
  registered_at TEXT,
  registered_by INTEGER,
  PRIMARY KEY (company_id, tool, version)
);
CREATE TRIGGER made_versions_fixed BEFORE UPDATE OF print, spec, tests, tests_print, simulated ON made_versions
  WHEN OLD.registered_at IS NOT NULL BEGIN SELECT RAISE(ABORT, 'a registered version of a made tool never changes'); END;
-- no trigger against DELETE: a company that is deleted, or the test room cleared (owner/lab.ts ROWS_OF), takes its tools with it
-- the two presses of a person, each naming the print it said yes to: build ("let it be built and tried"), register ("put into the registry"); off is a third
CREATE TABLE made_approvals (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  company_id TEXT    NOT NULL,
  tool       TEXT    NOT NULL,
  version    INTEGER NOT NULL,
  print      TEXT    NOT NULL,
  press      TEXT    NOT NULL, -- build | register | off | code | repair
  by_user    INTEGER NOT NULL,
  at         TEXT    NOT NULL,
  words      TEXT
);
CREATE INDEX made_approvals_by_tool ON made_approvals (company_id, tool, version);
-- what each test of a print got, the last time it ran
CREATE TABLE made_results (
  company_id  TEXT    NOT NULL,
  tool        TEXT    NOT NULL,
  version     INTEGER NOT NULL,
  print       TEXT    NOT NULL,
  tests_print TEXT    NOT NULL,
  test        TEXT    NOT NULL,
  passed      INTEGER NOT NULL,
  got         TEXT    NOT NULL,
  ms          INTEGER NOT NULL,
  at          TEXT    NOT NULL,
  PRIMARY KEY (company_id, tool, version, print, test)
);
-- every run is a row: a job, a try, a test or the probe; inputs only by their hashes
CREATE TABLE made_runs (
  id         TEXT    PRIMARY KEY,
  company_id TEXT    NOT NULL,
  tool       TEXT    NOT NULL,
  version    INTEGER NOT NULL,
  print      TEXT    NOT NULL,
  project_id TEXT,
  sort       TEXT    NOT NULL CHECK (sort IN ('job', 'try', 'test')),
  job_id     TEXT,
  test       TEXT,
  inputs     TEXT    NOT NULL,  -- JSON id → sha256 of the value or file
  outputs    TEXT,              -- JSON: values of text, number and json; files by name, bytes, sha256
  ms         INTEGER NOT NULL,
  ended      TEXT    NOT NULL,
  error      TEXT,
  at         TEXT    NOT NULL
);
CREATE INDEX made_runs_by_tool ON made_runs (company_id, tool, version, at);
CREATE INDEX made_runs_by_job ON made_runs (job_id);
