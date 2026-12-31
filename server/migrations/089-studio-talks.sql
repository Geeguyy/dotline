-- Threads a person deleted in Engineering (studio/talk.ts). draft/talk.json holds the one thread of a project; a deleted one stands here whole, so that Undo gives it back as it was. The runs of its answers stay where they are.
CREATE TABLE studio_talks (
  id      TEXT    PRIMARY KEY,
  mark    TEXT    NOT NULL UNIQUE, -- the save it belongs to: a save that was cut off has files and no such row, and is put back
  project TEXT    NOT NULL,
  by_user INTEGER NOT NULL REFERENCES users(id),
  at      TEXT    NOT NULL,
  held    TEXT    NOT NULL,        -- JSON: what of draft/talk.json was the talk (thread, pending)
  asks    TEXT    NOT NULL,        -- JSON: the ids of its questions in studio_asks
  state   TEXT    NOT NULL DEFAULT 'away' CHECK (state IN ('away', 'back'))
);
CREATE INDEX studio_talks_of ON studio_talks (project, state);
