-- ลบบริษัท (server/owner/companyDelete.ts). The row of a company that was deleted stays, because the log that nobody can change points at it: its name, when, where its project folders went, and the file that was kept.
ALTER TABLE companies ADD COLUMN deleted_at TEXT;
ALTER TABLE companies ADD COLUMN deleted_to TEXT;
ALTER TABLE companies ADD COLUMN export_file TEXT;
