-- Who answers in a project of the operator (server/ai/choice.ts): the program, its model and the effort, chosen by the person who owns the project. No row: what the active agent version names. It is checked against the lists of the connected programs at every question, so an old row opens nothing.
CREATE TABLE studio_choices (
  project  TEXT    PRIMARY KEY,
  provider TEXT    NOT NULL CHECK (provider IN ('claude', 'codex')),
  model    TEXT    NOT NULL,
  effort   TEXT    NOT NULL,
  by_user  INTEGER NOT NULL REFERENCES users(id),
  at       TEXT    NOT NULL
);
-- What a run really asked (appAgents/trace.ts asks). NULL: not kept, as in every run before this file; old rows are not filled in
ALTER TABLE agent_runs ADD COLUMN provider TEXT;
ALTER TABLE agent_runs ADD COLUMN effort TEXT;
