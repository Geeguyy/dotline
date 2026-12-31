-- The owner's own pages (M6). Counts, codes and times: no table here holds a word of a company, the name of a project or of a person.
-- every start of the app: the line in the graph of what breaks, and the first thing one asks when something does
CREATE TABLE app_starts (id INTEGER PRIMARY KEY, at TEXT NOT NULL, version TEXT NOT NULL, code TEXT);
CREATE INDEX app_starts_by_time ON app_starts(at);
-- the owner said that this trouble is mended. One that comes again after that is open again, and says that it came back. key: what breaks, in words of the code ("GET /api/jobs/:id", "round ai")
CREATE TABLE trouble_marks (key TEXT PRIMARY KEY, at TEXT NOT NULL, by_id INTEGER NOT NULL REFERENCES users(id));
-- one row for each copy of the data (owner/backup.ts). result: whole, or failed with why, a word of the code. rehearsed: the last time it was opened again in a folder of its own and every count was the same
CREATE TABLE backups (
  id            TEXT    PRIMARY KEY,
  at            TEXT    NOT NULL,
  kind          TEXT    NOT NULL CHECK (kind IN ('pressed', 'before-restore')),
  app           TEXT    NOT NULL,
  result        TEXT    NOT NULL CHECK (result IN ('whole', 'failed')),
  why           TEXT,
  files         INTEGER NOT NULL DEFAULT 0,
  bytes         INTEGER NOT NULL DEFAULT 0,
  rows_kept     INTEGER NOT NULL DEFAULT 0,
  ms            INTEGER NOT NULL DEFAULT 0,
  by_id         INTEGER NOT NULL REFERENCES users(id),
  rehearsed_at  TEXT,
  rehearsed_ok  INTEGER,
  rehearsed_ms  INTEGER,
  rehearsed_why TEXT,
  gone_at       TEXT
);
