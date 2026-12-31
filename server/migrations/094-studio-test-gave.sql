-- The result of a case as it was judged (studio/tests.ts): what the workflow gave out, whole. '': it gave none, as when a check stopped it. NULL: a round from before this file, of which only the output of its steps is known.
ALTER TABLE studio_test_cases ADD COLUMN gave TEXT;
