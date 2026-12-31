-- M1: a round can stop at any step and go on from it; a job keeps what was filled in, the app it was sent to and its follow code.
-- at_step: the step the round stands at, or goes on with · wait: what it waits for there (person, client, task), NULL = nothing, the worker may go on
-- kept: what the steps before it made (JSON), so none of them runs again
ALTER TABLE runs ADD COLUMN at_step TEXT;
ALTER TABLE runs ADD COLUMN wait TEXT;
ALTER TABLE runs ADD COLUMN kept TEXT;
ALTER TABLE runs ADD COLUMN follow TEXT;
-- path: the way a step took when it failed ('stop', 'set answer', 'person'); NULL = it did not fail, or it is from before this was kept
ALTER TABLE steps ADD COLUMN path TEXT;
ALTER TABLE steps ADD COLUMN follow TEXT;
-- told: why the job stopped, in words the person who sent it may read · waits_user, waits_dept: who a waiting job waits for; both NULL = the person who sent it
ALTER TABLE jobs ADD COLUMN input_json TEXT;
ALTER TABLE jobs ADD COLUMN app TEXT;
ALTER TABLE jobs ADD COLUMN follow TEXT;
ALTER TABLE jobs ADD COLUMN told TEXT;
ALTER TABLE jobs ADD COLUMN waits_user INTEGER REFERENCES users(id);
ALTER TABLE jobs ADD COLUMN waits_dept TEXT;
CREATE INDEX jobs_by_follow ON jobs(follow);

-- what the app found by itself while nobody looked (notices.ts). key: one thing is told once while it stands
-- user_id NULL = every admin of the company; company_id NULL = the owner of the app
CREATE TABLE notices (
  id         INTEGER PRIMARY KEY,
  rule       TEXT NOT NULL,
  key        TEXT NOT NULL,
  company_id TEXT REFERENCES companies(id),
  user_id    INTEGER REFERENCES users(id),
  project    TEXT,
  words      TEXT NOT NULL,
  more       TEXT NOT NULL DEFAULT '',
  href       TEXT NOT NULL DEFAULT '',
  at         TEXT NOT NULL,
  ended_at   TEXT
);
CREATE UNIQUE INDEX notices_one_open ON notices(key) WHERE ended_at IS NULL;
CREATE INDEX notices_by_time ON notices(at);
