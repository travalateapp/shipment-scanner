-- Every app starts with these five tables: shared/ uses them. Add the app's own tables below.

CREATE TABLE meta (               -- was: Script Properties
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL             -- NOT NULL is used by the write check in src/lib.js
) WITHOUT ROWID;
INSERT INTO meta (key, value) VALUES ('wver', '0'), ('chat_seq', '0'), ('task_ver', '0');

CREATE TABLE kv (                 -- was: the script cache (codes, PIN tries, tokens): rows expire
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  exp INTEGER NOT NULL
) WITHOUT ROWID;

CREATE TABLE rids (               -- one row per saved change, so a retry on bad network never saves twice
  rid TEXT PRIMARY KEY,
  at INTEGER NOT NULL,
  response TEXT
) WITHOUT ROWID;

CREATE TABLE files (                        -- the files themselves are in R2, under the same id
  id TEXT PRIMARY KEY,
  employee_id TEXT NOT NULL,
  name TEXT NOT NULL,
  mime TEXT NOT NULL,
  size INTEGER NOT NULL,
  at INTEGER NOT NULL,
  used INTEGER NOT NULL DEFAULT 0,
  delete_at INTEGER                         -- deleted messages: the file is really removed 30 days later
) WITHOUT ROWID;

CREATE TABLE devices (                      -- phones that get notifications
  token TEXT PRIMARY KEY,
  employee_id TEXT NOT NULL,
  updated_at TEXT NOT NULL
) WITHOUT ROWID;
CREATE INDEX files_cleanup ON files (delete_at) WHERE delete_at IS NOT NULL;

-- ── This app ──
CREATE TABLE entries (
  n INTEGER PRIMARY KEY AUTOINCREMENT,   -- keeps the row order and lets the nightly copy read page by page
  id TEXT NOT NULL UNIQUE,
  sku TEXT NOT NULL,
  qty INTEGER NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX entries_sku ON entries (sku);
