-- Saved versions of a workflow (studio/versions.ts): what a person kept of an applied draft, exactly as it was. They are apart from the releases of publish.ts on purpose: a file in workflows/ is what a release is
-- made live from and what Execution MCP opens, so a checkpoint there could be taken for one. Nothing reads this table but Engineering.
CREATE TABLE studio_versions (
  project  TEXT    NOT NULL,
  n        INTEGER NOT NULL,       -- V1, V2 … of this project
  at       TEXT    NOT NULL,
  by_user  INTEGER NOT NULL REFERENCES users(id),
  via      TEXT,                   -- the program that asked for it over MCP; null: the app
  note     TEXT    NOT NULL,
  revision TEXT    NOT NULL,       -- the draft with its cases and its canvas, as Engineering names a revision
  print    TEXT    NOT NULL,       -- what runs, with the words of its notes and Skills
  held     TEXT    NOT NULL,       -- JSON: draft, canvas, requirements, the version that runs, what it lacked, the pieces it is bound to
  PRIMARY KEY (project, n)
);
CREATE TRIGGER studio_versions_fixed BEFORE UPDATE ON studio_versions BEGIN SELECT RAISE(ABORT, 'a saved version does not change'); END;
ALTER TABLE studio_tests ADD COLUMN saved INTEGER;   -- the saved version that was chosen to run; null: the draft
ALTER TABLE studio_tests ADD COLUMN step TEXT;       -- a round of one step alone
ALTER TABLE studio_tests ADD COLUMN via TEXT;        -- the program that began it over MCP; null: the app
-- one answer for one request of an AI outside, however often it is sent (capability/engineer.ts)
CREATE TABLE studio_requests (
  by_user INTEGER NOT NULL REFERENCES users(id),
  id      TEXT    NOT NULL,
  project TEXT,
  tool    TEXT    NOT NULL,
  asked   TEXT    NOT NULL,        -- the print of what was asked
  answer  TEXT,                    -- null: it is being answered
  at      TEXT    NOT NULL,
  PRIMARY KEY (by_user, id)
);
