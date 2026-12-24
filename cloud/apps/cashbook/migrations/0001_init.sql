-- Travalate Cash Book on Cloudflare D1. First the tables shared/ uses, then one table per Sheet tab.
-- "n" keeps the order rows were added in (like the row order in the Sheet).

CREATE TABLE meta (               -- was: Script Properties
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL             -- NOT NULL is used by the write check in src/lib.js
) WITHOUT ROWID;
INSERT INTO meta (key, value) VALUES ('wver', '0');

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

CREATE INDEX files_cleanup ON files (delete_at) WHERE delete_at IS NOT NULL;

CREATE TABLE users (
  n INTEGER PRIMARY KEY AUTOINCREMENT,
  id TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'STAFF',       -- OWNER or STAFF
  pin_hash TEXT NOT NULL,
  salt TEXT NOT NULL,
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT ''
);
CREATE TABLE sessions (
  token TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL
) WITHOUT ROWID;
CREATE TABLE entries (                      -- every Cash In / Cash Out; deleted ones stay, marked
  n INTEGER PRIMARY KEY AUTOINCREMENT,
  id TEXT NOT NULL UNIQUE,
  date TEXT NOT NULL,                       -- yyyy-MM-dd
  time TEXT NOT NULL DEFAULT '',
  type TEXT NOT NULL,                       -- IN or OUT
  amount REAL NOT NULL,
  party_name TEXT NOT NULL DEFAULT '',
  party_phone TEXT NOT NULL DEFAULT '',
  mode TEXT NOT NULL DEFAULT 'Bank',
  category TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  attachments TEXT NOT NULL DEFAULT '[]',   -- JSON list of { id, name, mimeType }; the files are in R2
  created_by TEXT NOT NULL DEFAULT '',
  created_by_name TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT '',
  updated_at TEXT NOT NULL DEFAULT '',
  updated_by_name TEXT NOT NULL DEFAULT '',
  deleted INTEGER NOT NULL DEFAULT 0,
  cash_part TEXT NOT NULL DEFAULT '',       -- only for "Bank + Cash"
  bank_part TEXT NOT NULL DEFAULT ''
);
CREATE INDEX entries_date ON entries (deleted, date);
CREATE TABLE edit_requests (
  n INTEGER PRIMARY KEY AUTOINCREMENT,
  id TEXT NOT NULL UNIQUE,
  entry_id TEXT NOT NULL,
  action TEXT NOT NULL,                     -- EDIT or DELETE
  changes TEXT NOT NULL DEFAULT '{}',
  reason TEXT NOT NULL DEFAULT '',
  requested_by TEXT NOT NULL DEFAULT '',
  requested_by_name TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'PENDING',
  reviewed_by_name TEXT NOT NULL DEFAULT '',
  review_note TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT '',
  reviewed_at TEXT NOT NULL DEFAULT ''
);
CREATE INDEX edit_requests_status ON edit_requests (status, entry_id);
CREATE TABLE settings (
  n INTEGER PRIMARY KEY AUTOINCREMENT,
  key TEXT NOT NULL UNIQUE,
  value TEXT NOT NULL DEFAULT ''
);
