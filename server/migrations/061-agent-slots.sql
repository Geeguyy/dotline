-- Slots of a main agent (server/appAgents/slots.ts): a subagent may do one part of its work. Which subagent stands where is part of the set (app_agent_sets.what: slots)
ALTER TABLE app_agent_calls ADD COLUMN slot TEXT;    -- which part of a draft this call was; NULL: the agent worked by itself
ALTER TABLE app_agent_calls ADD COLUMN team INTEGER; -- the version of the set that was at work; NULL: no slot was filled

-- the Playground is a chat: one try is one conversation, a turn is one message and what each version answered. given: JSON of all the agent was given in this turn · thread: JSON {form, change, past}, what it goes on from
ALTER TABLE app_agent_try_turns ADD COLUMN message TEXT NOT NULL DEFAULT '';
ALTER TABLE app_agent_try_turns ADD COLUMN given TEXT NOT NULL DEFAULT '{}';
ALTER TABLE app_agent_try_turns ADD COLUMN thread TEXT;
-- a talk with a whole team: JSON, which part who did, what it was given and gave back, in order; filled while the team works
ALTER TABLE app_agent_try_turns ADD COLUMN parts TEXT;
-- who answered in this turn: JSON [{agent, version}], the one agent or everybody of the team that did a part. A version that stands here was tried
ALTER TABLE app_agent_try_turns ADD COLUMN who TEXT NOT NULL DEFAULT '[]';

-- a subagent: it comes by a package or from the hand of the owner, and stands in a slot. slots: JSON {slot: contract}. card: JSON {name, does, reads}. A row is never changed
CREATE TABLE app_subagents (
  agent       TEXT    NOT NULL,
  version     INTEGER NOT NULL CHECK (version > 0),
  card        TEXT    NOT NULL,
  slots       TEXT    NOT NULL,
  model       TEXT    NOT NULL,
  effort      TEXT    NOT NULL,
  limits      TEXT    NOT NULL DEFAULT '{}',
  orders      TEXT    NOT NULL,
  changed     TEXT    NOT NULL DEFAULT '',
  evidence    TEXT    NOT NULL DEFAULT 'null',
  made        TEXT    NOT NULL CHECK (made IN ('lab', 'hand')),
  source      TEXT    NOT NULL,
  taken_by    INTEGER NOT NULL REFERENCES users(id),
  taken_at    TEXT    NOT NULL,
  PRIMARY KEY (agent, version)
);

-- the admin of a company read that the team reads what stands IN the notes, not only their names, and said yes. No row: that part is done by the main agent for this company, whatever the set says
CREATE TABLE company_reads_notes (
  company_id  TEXT    PRIMARY KEY REFERENCES companies(id),
  by_user     INTEGER NOT NULL REFERENCES users(id),
  at          TEXT    NOT NULL
);
