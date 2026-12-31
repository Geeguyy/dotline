-- What a person changed on the pages of Engineering (studio/save.ts), newest last: the way back and forward again, kept on the server so that it outlives a page and a restart. Each person has a list of their own for each project.
CREATE TABLE studio_edits (
  id          INTEGER PRIMARY KEY,
  mark        TEXT    NOT NULL UNIQUE, -- the save it belongs to: a save that was cut off has files and no such row, and is put back
  project     TEXT    NOT NULL,
  by_user     INTEGER NOT NULL REFERENCES users(id),
  at          TEXT    NOT NULL,
  sort        TEXT    NOT NULL,        -- 'draft': the steps and the canvas; 'words': the goal, the name and the description
  label       TEXT    NOT NULL,        -- as the list of changes shows it
  act         TEXT,                    -- the line of Recent activity; NULL: none (a step was only moved)
  ref         TEXT,                    -- JSON: what the line opens
  run_id      TEXT,                    -- the proposal, when the change was its Apply
  before      TEXT    NOT NULL,        -- JSON: only the parts that changed, as they were
  after       TEXT    NOT NULL,        -- JSON: the same parts, as they became
  talk        TEXT,                    -- JSON: what an Apply wrote in the talk, for doing it again
  before_seen TEXT    NOT NULL,        -- the revision it was made on
  after_seen  TEXT    NOT NULL,        -- the revision it left: only while that stands may it be taken back
  state       TEXT    NOT NULL DEFAULT 'done' CHECK (state IN ('done', 'undone'))
);
CREATE INDEX studio_edits_of ON studio_edits (project, by_user, id);
