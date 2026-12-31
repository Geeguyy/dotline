-- The link to an Agent Lab (server/appAgents/link/, docs/lab-link/CONTRACT.md): where it is, how the last try went, and what its catalog said at the last success. The token is not here: secrets.json.
-- Nothing in these tables is installed or active: a version comes into use only by import and the owner's press (inbox.ts, manage.ts).
-- state: not_connected | connected | unauthorized | unreachable | contract_mismatch | bad_data. ok_at: the last success; what the catalog holds is from then, and said so
CREATE TABLE lab_link (
  id          INTEGER PRIMARY KEY CHECK (id = 1),
  base        TEXT    NOT NULL,
  state       TEXT    NOT NULL CHECK (state IN ('not_connected', 'connected', 'unauthorized', 'unreachable', 'contract_mismatch', 'bad_data')),
  reason      TEXT    NOT NULL DEFAULT '',
  tried_at    TEXT,
  ok_at       TEXT,
  lab         TEXT,                       -- JSON {name, commit, instance} from /health at the last success
  scopes      TEXT    NOT NULL DEFAULT '[]',
  revision    TEXT,
  etag        TEXT
);
-- every version the catalog listed at a success, approved or not. package_sha256: the first hash Lab gave for it; another one later for the same version is refused, never written over
CREATE TABLE lab_link_versions (
  kind        TEXT    NOT NULL CHECK (kind IN ('agent', 'team')),
  id          TEXT    NOT NULL,
  version     INTEGER NOT NULL CHECK (version > 0),
  role        TEXT,
  name        TEXT    NOT NULL DEFAULT '',
  does        TEXT    NOT NULL DEFAULT '',
  status      TEXT    NOT NULL CHECK (status IN ('draft', 'tested', 'approved', 'withdrawn')),
  changed     TEXT    NOT NULL DEFAULT '',
  package_sha256 TEXT,
  approval    TEXT,                       -- JSON, as Lab said it
  evidence    TEXT,                       -- JSON {real, passed, of, model}, as Lab said it
  at          TEXT,
  listed      INTEGER NOT NULL DEFAULT 1, -- 0: the last catalog no longer lists it
  seen_at     TEXT    NOT NULL,
  PRIMARY KEY (kind, id, version)
);
-- what was refused, and why: the only thing kept of data that did not pass
CREATE TABLE lab_link_refusals (
  id          INTEGER PRIMARY KEY,
  at          TEXT    NOT NULL,
  kind        TEXT,
  agent       TEXT,
  version     INTEGER,
  why         TEXT    NOT NULL,
  sha256      TEXT
);
