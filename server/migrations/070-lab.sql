-- The test room of the owner of the app (owner/lab.ts). lab = 1: a company made only to try things in. It stands in no count, graph, queue or list of the real companies.
ALTER TABLE companies ADD COLUMN lab INTEGER NOT NULL DEFAULT 0;
-- whose shoes the owner of this session stands in, or nobody's. auth.ts reads it only for a person of a lab company, so a row written by hand opens no real one
ALTER TABLE sessions ADD COLUMN shoes INTEGER REFERENCES users(id);
-- the owner who really pressed, when the person of the row was only their shoes
ALTER TABLE audit_log ADD COLUMN really_by INTEGER REFERENCES users(id);

-- one mark for each line of the list of tests (config/lab-walk.json): the last one counts. app: the version of the app it was tried on
CREATE TABLE lab_marks (
  line   TEXT    PRIMARY KEY,
  passed INTEGER NOT NULL CHECK (passed IN (0, 1)),
  note   TEXT    NOT NULL DEFAULT '',
  matter TEXT,
  app    TEXT    NOT NULL,
  by_id  INTEGER NOT NULL REFERENCES users(id),
  at     TEXT    NOT NULL
);

-- what somebody said is wrong (เรื่องที่ต้องแก้). kind lab: a line of the list that did not pass, in the owner's own words · report: a person of a company, whose words only that company reads.
-- codes: the last requests before it, [{ at, code, what, result }], each address as it stands in routes.ts
CREATE TABLE matters (
  id         TEXT    PRIMARY KEY,
  kind       TEXT    NOT NULL CHECK (kind IN ('lab', 'report')),
  company_id TEXT    REFERENCES companies(id),
  project    TEXT,
  line       TEXT,
  role       TEXT    NOT NULL,
  page       TEXT    NOT NULL,
  words      TEXT    NOT NULL,
  codes      TEXT    NOT NULL DEFAULT '[]',
  app        TEXT    NOT NULL,
  by_id      INTEGER NOT NULL REFERENCES users(id),
  at         TEXT    NOT NULL,
  state      TEXT    NOT NULL DEFAULT 'open' CHECK (state IN ('open', 'fixed')),
  state_at   TEXT,
  state_by   INTEGER REFERENCES users(id)
);
CREATE INDEX matters_by_state ON matters(state, at);
