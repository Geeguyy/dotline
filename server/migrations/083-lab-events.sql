-- What a Lab has taken back, by the hash of the package. It outlives a switch to another Lab and a disconnect: the bytes are what was withdrawn, not a name and a number that another Lab may use too.
-- A row is never taken away (a withdrawal in Lab is final: a new version takes its place)
CREATE TABLE lab_link_withdrawn (
  package_sha256 TEXT NOT NULL PRIMARY KEY,
  kind        TEXT    NOT NULL,
  id          TEXT    NOT NULL,
  version     INTEGER NOT NULL,
  lab         TEXT,                       -- the name the Lab gave itself
  at          TEXT    NOT NULL
);
INSERT INTO lab_link_withdrawn (package_sha256, kind, id, version, lab, at)
  SELECT package_sha256, kind, id, version, (SELECT json_extract(lab, '$.name') FROM lab_link WHERE id = 1), seen_at FROM lab_link_versions WHERE status = 'withdrawn' AND package_sha256 IS NOT NULL GROUP BY package_sha256;
-- every press on the link and on the set in use, done or refused, and by whom. Never a key: base is the address alone
-- what: connect | replace | switch | forget | sync (only one that failed) | import | team | activate | back
CREATE TABLE lab_link_events (
  id          INTEGER PRIMARY KEY,
  at          TEXT    NOT NULL,
  by_user     INTEGER NOT NULL REFERENCES users(id),
  what        TEXT    NOT NULL,
  ok          INTEGER NOT NULL,           -- 1 done · 0 refused or failed, and why says it
  base        TEXT,
  lab         TEXT,
  kind        TEXT,
  agent       TEXT,
  version     INTEGER,
  sha256      TEXT,
  set_version INTEGER,                    -- the set a press of activation or of going back was for
  why         TEXT    NOT NULL DEFAULT ''
);
-- raised by every connect and disconnect: an answer that was asked for under an earlier number is thrown away
ALTER TABLE lab_link ADD COLUMN conn INTEGER NOT NULL DEFAULT 0;
