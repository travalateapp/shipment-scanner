-- What the extension learned about an ads page (portal-extension/ads.js): its address and which field is what. No figures and nothing about signing in.
CREATE TABLE lessons (portal TEXT NOT NULL, level TEXT NOT NULL, lesson TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (portal, level)) WITHOUT ROWID;
-- 1: read by the extension, 0: uploaded.
ALTER TABLE reports ADD COLUMN auto INTEGER NOT NULL DEFAULT 0;
