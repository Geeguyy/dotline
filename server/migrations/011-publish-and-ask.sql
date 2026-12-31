-- M1: a version may be in use only as a trial (its tests were not answered by a real AI) · why a person sent work back, one of five · what people ask the admin for
ALTER TABLE live_versions ADD COLUMN trial INTEGER NOT NULL DEFAULT 0;
-- facts, missing, tone, length, other; NULL = it is from before the reasons were asked for
ALTER TABLE approvals ADD COLUMN why TEXT;

-- kind: access (use an app) · project (a project of one's own) · member (somebody into a project) · change (of a project: its name, owner, rest) · tool, connector (written down only, for now)
-- data: the rest of what the form asked, as JSON, for the page of whoever answers
-- project, person: whom and what it is about, when it says so · result NULL = waiting for the admin
CREATE TABLE requests (
  id          INTEGER PRIMARY KEY,
  company_id  TEXT    NOT NULL REFERENCES companies(id),
  kind        TEXT    NOT NULL CHECK (kind IN ('access', 'project', 'member', 'change', 'tool', 'connector')),
  project     TEXT,
  person      INTEGER REFERENCES users(id),
  words       TEXT    NOT NULL DEFAULT '',
  why         TEXT    NOT NULL DEFAULT '',
  data        TEXT    NOT NULL DEFAULT '{}',
  asked_by    INTEGER NOT NULL REFERENCES users(id),
  asked_at    TEXT    NOT NULL,
  result      TEXT    CHECK (result IN ('yes', 'no')),
  answer      TEXT,
  decided_by  INTEGER REFERENCES users(id),
  decided_at  TEXT
);
CREATE INDEX requests_by_company ON requests(company_id, result, asked_at);
-- the same thing is asked once at a time by one person
CREATE UNIQUE INDEX requests_one_waiting ON requests(asked_by, kind, COALESCE(project, ''), COALESCE(person, 0), words) WHERE result IS NULL;
