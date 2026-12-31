-- แจ้งปัญหา of a person of a company (server/reports.ts), kept where the owner's own findings are (matters): the words, the address and the answer are the company's own, the page, the role and the codes are what the owner of the app reads.
-- via 'wish': the same words went to the makers as a wish about one job, which is answered there; this row is only for the owner of the app.
ALTER TABLE matters ADD COLUMN address TEXT NOT NULL DEFAULT '';
ALTER TABLE matters ADD COLUMN via TEXT;
ALTER TABLE matters ADD COLUMN answer TEXT CHECK (answer IN ('seen', 'done'));
ALTER TABLE matters ADD COLUMN answered_by INTEGER REFERENCES users(id);
ALTER TABLE matters ADD COLUMN answered_at TEXT;
CREATE INDEX matters_by_company ON matters(company_id, at);
-- ลองใช้แอปครั้งแรก on the sign-in page: this session belongs to a journey through the test company (auth.ts openJourney). It is a session of one of its people, never of the owner of the app.
ALTER TABLE sessions ADD COLUMN journey INTEGER NOT NULL DEFAULT 0;
