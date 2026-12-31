-- The trace of a run of one of the app's own agents (server/appAgents/trace.ts), written while it goes: the run, and every step of it, which is what was sent, what came back and what code did.
-- place: playground (the owner's own try), studio (a maker's project), measure. company_id NULL: nobody's company, the owner's own. kept: JSON, what a later press of the run needs (Apply: the operations and the print they were asked on)
CREATE TABLE agent_runs (
  id          TEXT    PRIMARY KEY,
  place       TEXT    NOT NULL, -- playground | studio | measure
  company_id  TEXT,
  project_id  TEXT,
  by_user     INTEGER REFERENCES users(id),
  at          TEXT    NOT NULL,
  agent       TEXT    NOT NULL,
  version     INTEGER NOT NULL,
  team        INTEGER,
  model       TEXT,
  evidence    TEXT    NOT NULL, -- live | recorded | simulated
  state       TEXT    NOT NULL CHECK (state IN ('running', 'done', 'failed', 'stopped')),
  ms          INTEGER NOT NULL DEFAULT 0,
  tokens_in   INTEGER NOT NULL DEFAULT 0,
  tokens_out  INTEGER NOT NULL DEFAULT 0,
  usd         REAL,
  usd_from    TEXT    NOT NULL DEFAULT 'none', -- subscription | price-list | none
  tests       TEXT,
  kept        TEXT
);
CREATE INDEX agent_runs_by_agent ON agent_runs (agent, at);
CREATE INDEX agent_runs_by_project ON agent_runs (project_id, at);
-- one step: kind agent | tool | check | decision; by_name: the person who pressed (Apply, Discard, back), as the page says them
CREATE TABLE agent_run_steps (
  run_id      TEXT    NOT NULL REFERENCES agent_runs(id) ON DELETE CASCADE,
  seq         INTEGER NOT NULL,
  parent      INTEGER,
  kind        TEXT    NOT NULL CHECK (kind IN ('agent', 'tool', 'check', 'decision')),
  name        TEXT    NOT NULL,
  agent       TEXT,
  version     INTEGER,
  model       TEXT,
  evidence    TEXT    NOT NULL, -- live | recorded | simulated | code
  state       TEXT    NOT NULL CHECK (state IN ('running', 'done', 'failed', 'refused', 'skipped')),
  at          TEXT    NOT NULL,
  ms          INTEGER NOT NULL DEFAULT 0,
  tokens_in   INTEGER NOT NULL DEFAULT 0,
  tokens_out  INTEGER NOT NULL DEFAULT 0,
  input       TEXT,
  output      TEXT,
  error       TEXT,
  tries       INTEGER NOT NULL DEFAULT 1,
  by_name     TEXT,
  PRIMARY KEY (run_id, seq)
);
-- a turn of the Playground names its run, also while it is running
ALTER TABLE app_agent_try_turns ADD COLUMN run_id TEXT;
