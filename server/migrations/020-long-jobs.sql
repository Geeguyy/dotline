-- M2: work of an hour on this machine. A script runs only when the owner of the app has allowed exactly this content; a step of a job is made in parts, and each part keeps how far it came.
-- sha256: of the entry in local/steps.json and of every file in local/ · ended_at: a change ends it, or the owner of the app does
CREATE TABLE local_approvals (
  id          INTEGER PRIMARY KEY,
  project     TEXT NOT NULL REFERENCES projects(id),
  entry       TEXT NOT NULL,
  sha256      TEXT NOT NULL,
  runner      TEXT NOT NULL,
  approved_by INTEGER NOT NULL REFERENCES users(id),
  approved_at TEXT NOT NULL,
  ended_at    TEXT,
  ended_why   TEXT
);
CREATE UNIQUE INDEX local_approvals_one ON local_approvals(project, entry) WHERE ended_at IS NULL;

-- one part of one step of one round. Made again: a new row, and the one before says 'replaced'
-- state: queued · running · stopping · stopped (by a person) · held (it cannot go on by itself) · done · replaced
-- made: the files kept with the job (JSON) · tree: one hash of everything the part left · asked: the event that asked for this part again
-- pid, born: the process and when the machine says it began, so that another one with the same number is never taken for it
CREATE TABLE job_tasks (
  id          INTEGER PRIMARY KEY,
  job_id      TEXT NOT NULL REFERENCES jobs(id),
  run_id      TEXT NOT NULL REFERENCES runs(id),
  step        TEXT NOT NULL,
  entry       TEXT NOT NULL,
  part        TEXT NOT NULL,
  part_name   TEXT NOT NULL,
  seq         INTEGER NOT NULL,
  unit_name   TEXT NOT NULL DEFAULT '',
  unit_from   INTEGER NOT NULL,
  unit_to     INTEGER NOT NULL,
  unit_done   INTEGER NOT NULL,
  state       TEXT NOT NULL,
  pid         INTEGER,
  born        TEXT,
  queued_at   TEXT NOT NULL,
  started_at  TEXT,
  ended_at    TEXT,
  beat_at     TEXT,
  tries       INTEGER NOT NULL DEFAULT 0,
  restarts    INTEGER NOT NULL DEFAULT 0,
  stops       INTEGER NOT NULL DEFAULT 0,
  waited_ms   INTEGER NOT NULL DEFAULT 0,
  worked_ms   INTEGER NOT NULL DEFAULT 0,
  exit_code   INTEGER,
  why         TEXT,
  log_tail    TEXT,
  sha256      TEXT NOT NULL,
  made        TEXT,
  tree        TEXT,
  bytes       INTEGER NOT NULL DEFAULT 0,
  asked       INTEGER REFERENCES job_events(id)
);
CREATE INDEX job_tasks_by_job ON job_tasks(job_id, run_id, step);
CREATE INDEX job_tasks_in_line ON job_tasks(state, queued_at);

-- what happened to a job on the machine, in order: only added to
CREATE TABLE job_events (
  id      INTEGER PRIMARY KEY,
  job_id  TEXT NOT NULL REFERENCES jobs(id),
  task_id INTEGER REFERENCES job_tasks(id),
  at      TEXT NOT NULL,
  kind    TEXT NOT NULL,
  user_id INTEGER REFERENCES users(id),
  unit    INTEGER,
  ms      INTEGER,
  more    TEXT
);
CREATE INDEX job_events_by_job ON job_events(job_id, id);

-- a file somebody gave with a form. It lies in <data>/uploads/<id>; job_id: the job it went into (none yet: it is taken away after a day)
CREATE TABLE uploads (
  id         TEXT PRIMARY KEY,
  project    TEXT NOT NULL REFERENCES projects(id),
  user_id    INTEGER NOT NULL REFERENCES users(id),
  job_id     TEXT REFERENCES jobs(id),
  field      TEXT NOT NULL,
  name       TEXT NOT NULL,
  kind       TEXT NOT NULL,
  bytes      INTEGER NOT NULL,
  sha256     TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX uploads_by_job ON uploads(job_id);

-- words that stand wherever a file of the job is shown or downloaded ("คลิปทดสอบ ..."), from the version that made it
ALTER TABLE jobs ADD COLUMN mark TEXT;
