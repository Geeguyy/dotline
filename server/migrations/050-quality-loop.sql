-- M5: the quality loop. A comparison and every cell of it · the cases held back from whoever builds · what an AI proposed to change in a note · the free words of returns, grouped · the answer of a wish
-- kind: ways = a bare AI with the policy, the version in use, the new one, on the same cases · architect = the drafts of the Architect on a fixed set of briefs
-- setup: JSON of what was chosen (arms, rounds, the AI, the judge, how many cases) · print: what it was about (versions, notes, cases), as eval_runs.fingerprint
CREATE TABLE compare_runs (
  id          TEXT    PRIMARY KEY,
  project     TEXT    NOT NULL REFERENCES projects(id),
  kind        TEXT    NOT NULL CHECK (kind IN ('ways', 'architect')),
  live        TEXT    NOT NULL DEFAULT '',
  next        TEXT    NOT NULL DEFAULT '',
  setup       TEXT    NOT NULL,
  print       TEXT    NOT NULL DEFAULT '',
  state       TEXT    NOT NULL CHECK (state IN ('running', 'done', 'stopped')),
  told        TEXT    NOT NULL DEFAULT '',
  run_by      INTEGER NOT NULL REFERENCES users(id),
  run_at      TEXT    NOT NULL,
  ended_at    TEXT
);
CREATE INDEX compare_runs_by_project ON compare_runs(project, kind, run_at);

-- verdict: right, wrong · none = nobody could tell (no judge) · broke = no answer came · skip = this way has nothing that could be asked about it
CREATE TABLE compare_cells (
  id          INTEGER PRIMARY KEY,
  run_id      TEXT    NOT NULL REFERENCES compare_runs(id),
  case_id     TEXT    NOT NULL,
  held        INTEGER NOT NULL DEFAULT 0, -- 1 = a case held back: its words are for whoever chose it, never for the builder
  arm         TEXT    NOT NULL,
  round       INTEGER NOT NULL,
  verdict     TEXT    NOT NULL CHECK (verdict IN ('right', 'wrong', 'none', 'broke', 'skip')),
  why         TEXT    NOT NULL DEFAULT '',
  answer      TEXT    NOT NULL DEFAULT '',
  llm_mode    TEXT,
  model       TEXT,
  judge       TEXT,                       -- 'code', or the model that judged
  calls       INTEGER NOT NULL DEFAULT 0,
  tokens_in   INTEGER NOT NULL DEFAULT 0,
  tokens_out  INTEGER NOT NULL DEFAULT 0,
  cost_usd    REAL    NOT NULL DEFAULT 0,
  ms          INTEGER NOT NULL DEFAULT 0,
  at          TEXT    NOT NULL,
  UNIQUE (run_id, held, case_id, arm, round)
);

-- must, never: words that have to be in the answer, or may not be: what code judges by. job_id: the decided job it came from, never sent to a builder
CREATE TABLE holdout_cases (
  id          INTEGER PRIMARY KEY,
  project     TEXT    NOT NULL REFERENCES projects(id),
  job_id      TEXT    NOT NULL REFERENCES jobs(id),
  message     TEXT    NOT NULL,
  input       TEXT    NOT NULL DEFAULT '{}',
  accepted    TEXT    NOT NULL DEFAULT '',
  must        TEXT    NOT NULL DEFAULT '[]',
  never       TEXT    NOT NULL DEFAULT '[]',
  chosen_by   INTEGER NOT NULL REFERENCES users(id),
  chosen_at   TEXT    NOT NULL,
  ended_by    INTEGER REFERENCES users(id),
  ended_at    TEXT
);
CREATE UNIQUE INDEX holdout_once ON holdout_cases(project, job_id) WHERE ended_at IS NULL;

-- before: the note as it was when the words were proposed; another one now, and the proposal is no longer about it
-- rule: it touches a rule of the company, so the admin decides · state: open → (sent →) taken or refused
CREATE TABLE note_proposals (
  id          INTEGER PRIMARY KEY,
  project     TEXT    NOT NULL REFERENCES projects(id),
  note        TEXT    NOT NULL,
  before      TEXT,
  after       TEXT    NOT NULL,
  why         TEXT    NOT NULL,
  jobs        TEXT    NOT NULL DEFAULT '[]',
  rule        INTEGER NOT NULL DEFAULT 0,
  llm_mode    TEXT    NOT NULL,
  model       TEXT,
  made_by     INTEGER NOT NULL REFERENCES users(id),
  made_at     TEXT    NOT NULL,
  state       TEXT    NOT NULL DEFAULT 'open' CHECK (state IN ('open', 'sent', 'taken', 'refused')),
  sent_by     INTEGER REFERENCES users(id),
  sent_at     TEXT,
  sent_why    TEXT,
  decided_by  INTEGER REFERENCES users(id),
  decided_at  TEXT,
  decided_why TEXT
);
CREATE INDEX note_proposals_by_project ON note_proposals(project, state, made_at);

-- the free lines of "ให้แก้", put together by an AI once: groups = [{ name, returns: [approvals.id] }]
CREATE TABLE reason_groups (
  id          INTEGER PRIMARY KEY,
  project     TEXT    NOT NULL REFERENCES projects(id),
  groups      TEXT    NOT NULL,
  lines       INTEGER NOT NULL,
  llm_mode    TEXT    NOT NULL,
  model       TEXT,
  cost_usd    REAL    NOT NULL DEFAULT 0,
  made_by     INTEGER NOT NULL REFERENCES users(id),
  made_at     TEXT    NOT NULL
);

-- taken = it is on the list · done = in the version named · no = with the reason. NULL = nobody has answered
ALTER TABLE wishes ADD COLUMN result TEXT CHECK (result IN ('taken', 'done', 'no'));
ALTER TABLE wishes ADD COLUMN result_version TEXT;
ALTER TABLE wishes ADD COLUMN result_why TEXT;
ALTER TABLE wishes ADD COLUMN answered_by INTEGER REFERENCES users(id);
ALTER TABLE wishes ADD COLUMN answered_at TEXT;
