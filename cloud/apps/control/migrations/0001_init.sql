-- Used by shared/ in every app.
CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL) WITHOUT ROWID;
INSERT INTO meta (key, value) VALUES ('wver', '0'), ('chat_seq', '0'), ('task_ver', '0'), ('daily_on', '0'), ('daily_time', '08:30');
CREATE TABLE kv (key TEXT PRIMARY KEY, value TEXT NOT NULL, exp INTEGER NOT NULL) WITHOUT ROWID;
CREATE TABLE rids (rid TEXT PRIMARY KEY, at INTEGER NOT NULL, response TEXT) WITHOUT ROWID;
CREATE TABLE sessions (token TEXT PRIMARY KEY, person TEXT NOT NULL, until INTEGER NOT NULL) WITHOUT ROWID;

-- The computers that may send readings. The key itself is never kept, only its fingerprint.
CREATE TABLE computers (id TEXT PRIMARY KEY, name TEXT NOT NULL, key_hash TEXT NOT NULL UNIQUE, version TEXT NOT NULL DEFAULT '', created_at INTEGER NOT NULL, seen_at INTEGER NOT NULL DEFAULT 0) WITHOUT ROWID;

-- One row for each reading, and one for each thing that it read.
CREATE TABLE runs (id INTEGER PRIMARY KEY AUTOINCREMENT, day TEXT NOT NULL, computer TEXT NOT NULL, started_at INTEGER NOT NULL, ended_at INTEGER);
CREATE INDEX runs_day ON runs (day);
CREATE TABLE parts (run INTEGER NOT NULL, portal TEXT NOT NULL, kind TEXT NOT NULL, state TEXT NOT NULL, text TEXT NOT NULL, count INTEGER NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (run, portal, kind)) WITHOUT ROWID;

-- Blinkit ROs and Swiggy / Zepto POs as the portal shows them. Nothing is deleted.
CREATE TABLE pos (
  portal TEXT NOT NULL, po TEXT NOT NULL, status TEXT NOT NULL, open INTEGER NOT NULL, location TEXT NOT NULL,
  ordered INTEGER, received INTEGER, released TEXT NOT NULL, expires TEXT NOT NULL,
  has_lines INTEGER NOT NULL DEFAULT 0, first_seen INTEGER NOT NULL, read_at INTEGER NOT NULL, PRIMARY KEY (portal, po)
) WITHOUT ROWID;
CREATE INDEX pos_open ON pos (open, released);
CREATE TABLE po_lines (portal TEXT NOT NULL, po TEXT NOT NULL, code TEXT NOT NULL, upc TEXT NOT NULL, name TEXT NOT NULL, qty INTEGER NOT NULL, price REAL, PRIMARY KEY (portal, po, code)) WITHOUT ROWID;
