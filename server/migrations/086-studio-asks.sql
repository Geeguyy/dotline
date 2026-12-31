-- Questions an engineer asked about a draft in Engineering, each with its answer (studio/ask.ts). They stand here and not in the files of the project: asking writes nothing there.
CREATE TABLE studio_asks (
  id         INTEGER PRIMARY KEY,
  project    TEXT    NOT NULL,
  run_id     TEXT    NOT NULL,
  by_user    INTEGER NOT NULL REFERENCES users(id),
  at         TEXT    NOT NULL,
  about      TEXT,             -- the node on the canvas it was asked from; NULL: the whole workflow
  about_name TEXT,             -- its name on that day
  print      TEXT    NOT NULL, -- the draft it was asked about
  words      TEXT    NOT NULL,
  answered   TEXT    NOT NULL, -- when the answer came
  answer     TEXT    NOT NULL,
  mode       TEXT    NOT NULL,
  model      TEXT
);
CREATE INDEX studio_asks_of ON studio_asks (project, id);
