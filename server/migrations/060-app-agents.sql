-- The app's own agents (server/appAgents/): the versions after the one that comes with the code · which set of them the app uses · what the admin of a company allows · every call, by agent and version · measurements · the tries by hand of the owner of the app
-- orders: the text of orders.md, whole. made: lab, taken in from a package · hand, written by the owner of the app. A row is never changed: work was approved with it
CREATE TABLE app_agent_versions (
  agent       TEXT    NOT NULL,
  version     INTEGER NOT NULL CHECK (version > 1),
  contract    INTEGER NOT NULL,
  model       TEXT,                       -- NULL: the one the workflow, or the person, chose
  effort      TEXT    NOT NULL,
  limits      TEXT    NOT NULL DEFAULT '{}',
  orders      TEXT    NOT NULL,
  changed     TEXT    NOT NULL DEFAULT '',
  evidence    TEXT    NOT NULL DEFAULT 'null',
  made        TEXT    NOT NULL CHECK (made IN ('lab', 'hand')),
  source      TEXT    NOT NULL,           -- the folder it came from, and its print; or the version it was made from
  taken_by    INTEGER NOT NULL REFERENCES users(id),
  taken_at    TEXT    NOT NULL,
  PRIMARY KEY (agent, version)
);

-- a set: which of the app's agents work, in which version. One set is in use for the whole app, and no company has another. what: JSON {agents: {id: {version, off?, gone?}}, slots: {}} (server/appAgents/sets.ts).
-- Set 1 comes with the code and is no row: every agent in version 1. A row is never changed
CREATE TABLE app_agent_sets (
  version     INTEGER PRIMARY KEY CHECK (version > 1),
  what        TEXT    NOT NULL,
  made_by     INTEGER NOT NULL REFERENCES users(id),
  made_at     TEXT    NOT NULL
);
-- which set was put in use when; the last row says the one in use now, none: set 1. moved: JSON of what it changed, [{agent, was: {version, off?, gone?}, now: {...}}]
CREATE TABLE app_agent_set_uses (
  id          INTEGER PRIMARY KEY,
  version     INTEGER NOT NULL,
  back        INTEGER NOT NULL DEFAULT 0,
  moved       TEXT    NOT NULL DEFAULT '[]',
  by_user     INTEGER NOT NULL REFERENCES users(id),
  at          TEXT    NOT NULL
);
-- the changes that are gathered and not in use yet: at most one row. base: the set it was begun from
CREATE TABLE app_agent_set_draft (id INTEGER PRIMARY KEY CHECK (id = 1), what TEXT NOT NULL, base INTEGER NOT NULL, by_user INTEGER NOT NULL REFERENCES users(id), at TEXT NOT NULL);
-- for safety, at once, beside every set: nobody may use this version, also not work that was approved with it. The last row of a version says whether it is stopped
CREATE TABLE app_agent_stops (
  id          INTEGER PRIMARY KEY,
  agent       TEXT    NOT NULL,
  version     INTEGER NOT NULL,
  stopped     INTEGER NOT NULL,
  why         TEXT    NOT NULL DEFAULT '',
  by_user     INTEGER NOT NULL REFERENCES users(id),
  at          TEXT    NOT NULL
);

-- the switch of a company's admin; no row: on, for everybody who builds. people: JSON of the ids of those who may use it, NULL = all
CREATE TABLE company_agents (
  company_id  TEXT    NOT NULL REFERENCES companies(id),
  agent       TEXT    NOT NULL,
  is_on       INTEGER NOT NULL DEFAULT 1,
  people      TEXT,
  changed_by  INTEGER NOT NULL REFERENCES users(id),
  changed_at  TEXT    NOT NULL,
  PRIMARY KEY (company_id, agent)
);

-- one row for every call an agent of the app made, whatever way answered (mode); never what was asked or answered. company_id NULL: the owner measured
CREATE TABLE app_agent_calls (
  id          INTEGER PRIMARY KEY,
  agent       TEXT    NOT NULL,
  version     INTEGER NOT NULL,
  company_id  TEXT    REFERENCES companies(id),
  at          TEXT    NOT NULL,
  mode        TEXT    NOT NULL,
  model       TEXT,
  ok          INTEGER NOT NULL,
  tokens_in   INTEGER NOT NULL DEFAULT 0,
  tokens_out  INTEGER NOT NULL DEFAULT 0,
  cost_usd    REAL    NOT NULL DEFAULT 0,
  ms          INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX app_agent_calls_by_agent ON app_agent_calls(agent, at);
CREATE INDEX app_agent_calls_by_company ON app_agent_calls(company_id, at);

-- the calls from before this was kept, as far as the rows say which agent made them: all in version 1. A person's own AI is none of ours
INSERT INTO app_agent_calls (agent, version, company_id, at, mode, model, ok, tokens_in, tokens_out, cost_usd, ms)
  SELECT CASE steps.kind WHEN 'risk-sort' THEN 'risk' ELSE 'judge' END, 1, projects.company_id, runs.started_at, steps.llm_mode, steps.model, 1 - steps.failed, steps.tokens_in, steps.tokens_out, steps.cost_usd, steps.ms
  FROM steps JOIN runs ON runs.id = steps.run_id JOIN jobs ON jobs.id = runs.job_id JOIN projects ON projects.id = jobs.project
  WHERE steps.kind IN ('llm-judge', 'check', 'risk-sort') AND steps.llm_mode IS NOT NULL AND steps.llm_mode <> 'client' AND projects.company_id IN (SELECT id FROM companies);
INSERT INTO app_agent_calls (agent, version, company_id, at, mode, model, ok, tokens_in, tokens_out, cost_usd, ms)
  SELECT CASE q.kind WHEN 'ask' THEN 'brain-ask' ELSE 'brain-quiz' END, 1, users.company_id, q.created_at, q.llm_mode, q.model, 1, q.tokens_in, q.tokens_out, q.cost_usd, q.ms
  FROM brain_questions q JOIN users ON users.id = q.user_id WHERE q.output_text IS NOT NULL AND q.llm_mode IS NOT NULL;

-- วัดผล: two versions (or one) on the same cases, by the owner of the app
CREATE TABLE app_agent_measures (
  id          TEXT    PRIMARY KEY,
  agent       TEXT    NOT NULL,
  setup       TEXT    NOT NULL,           -- JSON: versions, rounds, way, model
  state       TEXT    NOT NULL CHECK (state IN ('running', 'done', 'stopped')),
  told        TEXT    NOT NULL DEFAULT '',
  run_by      INTEGER NOT NULL REFERENCES users(id),
  run_at      TEXT    NOT NULL,
  ended_at    TEXT
);
CREATE TABLE app_agent_measure_cells (
  id          INTEGER PRIMARY KEY,
  measure_id  TEXT    NOT NULL REFERENCES app_agent_measures(id),
  case_id     TEXT    NOT NULL,
  version     INTEGER NOT NULL,
  round       INTEGER NOT NULL,
  verdict     TEXT    NOT NULL CHECK (verdict IN ('right', 'wrong', 'none')),
  why         TEXT    NOT NULL DEFAULT '',
  answer      TEXT    NOT NULL DEFAULT '',
  mode        TEXT,
  model       TEXT,
  tokens      INTEGER NOT NULL DEFAULT 0,
  cost_usd    REAL    NOT NULL DEFAULT 0,
  ms          INTEGER NOT NULL DEFAULT 0,
  at          TEXT    NOT NULL,
  UNIQUE (measure_id, case_id, version, round)
);

-- The Playground of the app's owner (server/appAgents/playground.ts): the app's own agents tried by hand, on what the owner typed. Nothing of a company is ever in these three tables, and no address of a company reads them.
-- given: JSON of the fields of the agent (agents/<id>/try.json). A try is removed by the app 30 days after it was made; a case that was kept from it stays
CREATE TABLE app_agent_tries (
  id          TEXT    PRIMARY KEY,
  agent       TEXT    NOT NULL,
  versions    TEXT    NOT NULL,           -- JSON: one or two
  given       TEXT    NOT NULL,
  way         TEXT    NOT NULL CHECK (way IN ('stand-in', 'account')),
  by_user     INTEGER NOT NULL REFERENCES users(id),
  at          TEXT    NOT NULL
);
-- one question to one version. turn 2 and on: after the owner answered what it asked back
CREATE TABLE app_agent_try_turns (
  id          INTEGER PRIMARY KEY,
  try_id      TEXT    NOT NULL REFERENCES app_agent_tries(id) ON DELETE CASCADE,
  version     INTEGER NOT NULL,
  turn        INTEGER NOT NULL,
  said        TEXT    NOT NULL DEFAULT '[]', -- JSON: [{q, a}], what was answered so far
  state       TEXT    NOT NULL CHECK (state IN ('running', 'done', 'failed')),
  told        TEXT    NOT NULL DEFAULT '',   -- why there is no result
  shown       TEXT,                          -- JSON: the result as a person meets it (tries.ts Shown)
  form        TEXT,                          -- JSON: what the AI filled in
  sent        TEXT,                          -- JSON: {system, prompt}, exactly
  mode        TEXT,
  model       TEXT,
  calls       INTEGER NOT NULL DEFAULT 0,
  tokens_in   INTEGER NOT NULL DEFAULT 0,
  tokens_out  INTEGER NOT NULL DEFAULT 0,
  cost_usd    REAL    NOT NULL DEFAULT 0,
  ms          INTEGER NOT NULL DEFAULT 0,
  at          TEXT    NOT NULL,
  UNIQUE (try_id, version, turn)
);
-- เก็บเป็นข้อสอบ: apart from the cases that came with the code (agents/<id>/cases.json). wants: JSON {end, must, never}. before: the form of the turn before, when the case begins after a question back
CREATE TABLE app_agent_cases (
  id          TEXT    PRIMARY KEY,
  agent       TEXT    NOT NULL,
  name        TEXT    NOT NULL,
  given       TEXT    NOT NULL,
  said        TEXT    NOT NULL DEFAULT '[]',
  before      TEXT,
  wants       TEXT    NOT NULL,
  kept_by     INTEGER NOT NULL REFERENCES users(id),
  kept_at     TEXT    NOT NULL,
  gone_at     TEXT                            -- taken out of the exam; the results that name it stay readable
);
