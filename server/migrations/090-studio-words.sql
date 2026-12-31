-- The words of a note or a Skill that a person is writing in Engineering and nobody has approved (studio/words.ts). One for each note or Skill of a project; the versions stand in the project's files and know nothing of these. Approve and Discard take the row away.
CREATE TABLE studio_words (
  project TEXT    NOT NULL,
  kind    TEXT    NOT NULL CHECK (kind IN ('note', 'skill')),
  id      TEXT    NOT NULL,
  name    TEXT    NOT NULL,
  content TEXT    NOT NULL,
  seen    TEXT    NOT NULL,        -- JSON: what they were begun on, as Approve asks for it: the hash of the note, the version of the Skill, or null for a new one
  begun   TEXT,                    -- the number of that version, for the page
  rev     TEXT    NOT NULL,        -- the mark of the save that made them so: a save that is sent twice is done once
  by_user INTEGER NOT NULL REFERENCES users(id),
  at      TEXT    NOT NULL,
  PRIMARY KEY (project, kind, id)
);
