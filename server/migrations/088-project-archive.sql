-- A person's own Archive (studio/archive.ts), beside the emergency stop of the admin: both make a project rest (status 'archived'), and only this one says by whom and since when.
-- NULL: the project is open, or the admin stopped it (projectAdmin.ts setStatus), or somebody laid its folder there and it waits for the admin (access.ts meet).
ALTER TABLE projects ADD COLUMN archived_by INTEGER REFERENCES users(id);
ALTER TABLE projects ADD COLUMN archived_at TEXT;
