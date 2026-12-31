-- The number of the set of agents in use that a run took its agents from (server/appAgents/trace.ts). NULL: the run was asked on something else, such as the owner's try of a draft or of a version chosen by hand,
-- or it is older than this file. Old rows are not filled in: which set stood then was not kept with them
ALTER TABLE agent_runs ADD COLUMN set_version INTEGER;
