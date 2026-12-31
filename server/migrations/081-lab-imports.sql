-- What came from an Agent Lab keeps where it came from (docs/lab-link/CONTRACT.md 5 and 8): the sha256 of the exact bytes, the role it fills, and the link it came by (JSON {base, lab, kind, id, version, approval, harness}).
-- role NULL: the agent of the same id, as every row before this. A version of another id may be number 1; one of the role's own id still begins at 2, since 1 comes with the code. Rows are never changed
CREATE TABLE app_agent_versions_new (
  agent       TEXT    NOT NULL,
  version     INTEGER NOT NULL CHECK (version > 1 OR (role IS NOT NULL AND role <> agent AND version > 0)),
  contract    INTEGER NOT NULL,
  model       TEXT,
  effort      TEXT    NOT NULL,
  limits      TEXT    NOT NULL DEFAULT '{}',
  orders      TEXT    NOT NULL,
  changed     TEXT    NOT NULL DEFAULT '',
  evidence    TEXT    NOT NULL DEFAULT 'null',
  made        TEXT    NOT NULL CHECK (made IN ('lab', 'hand')),
  source      TEXT    NOT NULL,
  taken_by    INTEGER NOT NULL REFERENCES users(id),
  taken_at    TEXT    NOT NULL,
  role        TEXT,
  package_sha256 TEXT,
  link        TEXT,
  PRIMARY KEY (agent, version)
);
INSERT INTO app_agent_versions_new (agent, version, contract, model, effort, limits, orders, changed, evidence, made, source, taken_by, taken_at)
  SELECT agent, version, contract, model, effort, limits, orders, changed, evidence, made, source, taken_by, taken_at FROM app_agent_versions;
DROP TABLE app_agent_versions;
ALTER TABLE app_agent_versions_new RENAME TO app_agent_versions;
ALTER TABLE app_subagents ADD COLUMN package_sha256 TEXT;
ALTER TABLE app_subagents ADD COLUMN link TEXT;
-- a team from Lab (touchstone.team/1), kept as it came; its seats are laid into the draft of the set as one. seats: JSON as in the file
CREATE TABLE app_agent_teams (
  team        TEXT    NOT NULL,
  version     INTEGER NOT NULL CHECK (version > 0),
  name        TEXT    NOT NULL DEFAULT '',
  changed     TEXT    NOT NULL DEFAULT '',
  seats       TEXT    NOT NULL,
  harness     TEXT,
  evidence    TEXT    NOT NULL DEFAULT 'null',
  package_sha256 TEXT NOT NULL,
  link        TEXT    NOT NULL,
  taken_by    INTEGER NOT NULL REFERENCES users(id),
  taken_at    TEXT    NOT NULL,
  PRIMARY KEY (team, version)
);
