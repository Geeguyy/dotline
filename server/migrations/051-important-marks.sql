-- M5: important cases have a record of their own: who marked, unmarked, retired or changed one, when and why (important.ts). Rows are only added.
-- what: mark = important from here on · change = it asks something else now, and is still important · unmark, retire = it no longer holds a version back
-- about: the print of what it asked (askedBy) · asked: the same in words, so that a second person can read what was taken off · by_user NULL: the file was changed outside the app
CREATE TABLE important_marks (
  id        INTEGER PRIMARY KEY,
  project   TEXT    NOT NULL REFERENCES projects(id),
  case_id   TEXT    NOT NULL,
  name      TEXT    NOT NULL,
  what      TEXT    NOT NULL CHECK (what IN ('mark', 'change', 'unmark', 'retire')),
  about     TEXT    NOT NULL,
  asked     TEXT    NOT NULL,
  why       TEXT    NOT NULL DEFAULT '',
  by_user   INTEGER REFERENCES users(id),
  at        TEXT    NOT NULL
);
CREATE INDEX important_marks_by_case ON important_marks(project, case_id, id);
-- what a case asked when a comparison asked it: a result of the case as it was then is no result of the case as it is now
ALTER TABLE compare_cells ADD COLUMN about TEXT NOT NULL DEFAULT '';
-- which important cases that were taken off the second person had before them, each with its last result
ALTER TABLE version_reviews ADD COLUMN approved_off TEXT;
