-- M1: a job waited for somebody whose account was closed, or who was taken out of the project: it goes to the owner of the workflow. Whom it waited for before; NULL = nobody left
ALTER TABLE jobs ADD COLUMN waits_from INTEGER REFERENCES users(id);
