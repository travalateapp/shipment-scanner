-- TravalBook on Cloudflare D1. One table per sheet tab, plus small helper tables.
-- "n" keeps the order rows were added in (like the row order in the Sheet).

CREATE TABLE meta (               -- was: Script Properties
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL             -- NOT NULL is used by the write check in src/lib.js
) WITHOUT ROWID;
INSERT INTO meta (key, value) VALUES ('wver', '0'), ('chat_seq', '0'), ('task_ver', '0'), ('meet_link', '');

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

CREATE TABLE departments (
  n INTEGER PRIMARY KEY AUTOINCREMENT,
  id TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE employees (
  n INTEGER PRIMARY KEY AUTOINCREMENT,
  id TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  email TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  salt TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'employee',
  departments TEXT NOT NULL DEFAULT '[]',   -- JSON list of department ids
  active INTEGER NOT NULL DEFAULT 1,
  can_cut INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT '',          -- JSON: on leave, in meeting, ...
  created_at TEXT NOT NULL
);
CREATE UNIQUE INDEX employees_email ON employees (lower(trim(email)));

CREATE TABLE sessions (
  token TEXT PRIMARY KEY,
  employee_id TEXT NOT NULL,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL
) WITHOUT ROWID;
CREATE INDEX sessions_employee ON sessions (employee_id);

CREATE TABLE tasks (
  n INTEGER PRIMARY KEY AUTOINCREMENT,
  id TEXT NOT NULL UNIQUE,
  department_id TEXT NOT NULL,
  date TEXT NOT NULL,                       -- yyyy-MM-dd
  status TEXT NOT NULL DEFAULT 'todo',      -- todo | scheduled | progress | complete
  sort_order REAL NOT NULL DEFAULT 0,
  name TEXT NOT NULL DEFAULT '',
  priority TEXT NOT NULL DEFAULT '',
  subtasks TEXT NOT NULL DEFAULT '[]',      -- JSON
  assigned_to TEXT NOT NULL DEFAULT '',     -- one id, or several joined by commas
  created_by TEXT NOT NULL DEFAULT '',
  due_date TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  scheduled_for TEXT NOT NULL DEFAULT '',
  log TEXT NOT NULL DEFAULT '[]',           -- JSON: the task's history and comments
  last_log_at TEXT NOT NULL DEFAULT ''
);
CREATE INDEX tasks_date ON tasks (date);
CREATE INDEX tasks_open ON tasks (date) WHERE status <> 'complete';
CREATE INDEX tasks_last ON tasks (last_log_at);

CREATE TABLE conversations (                -- groups and direct chats (department channels are made by code)
  n INTEGER PRIMARY KEY AUTOINCREMENT,
  id TEXT NOT NULL UNIQUE,
  type TEXT NOT NULL,
  name TEXT NOT NULL DEFAULT '',
  members TEXT NOT NULL DEFAULT '[]',
  created_by TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL
);

CREATE TABLE messages (                     -- Whiteboard posts (conv = 'feed') and chat messages
  n INTEGER PRIMARY KEY AUTOINCREMENT,
  id TEXT NOT NULL UNIQUE,
  conv TEXT NOT NULL,
  seq INTEGER NOT NULL,                     -- goes up on every change: phones ask for "seq > what I have"
  cseq INTEGER NOT NULL,                    -- the number it was created with
  from_id TEXT NOT NULL,
  kind TEXT NOT NULL DEFAULT 'msg',
  text TEXT NOT NULL DEFAULT '',
  reply_to TEXT NOT NULL DEFAULT '',
  mentions TEXT NOT NULL DEFAULT '{"people":[],"depts":[]}',
  att TEXT NOT NULL DEFAULT '[]',
  att_names TEXT NOT NULL DEFAULT '',       -- lower-case file names, for search
  task_ids TEXT NOT NULL DEFAULT '[]',
  similar TEXT NOT NULL DEFAULT '[]',
  cuttings TEXT NOT NULL DEFAULT '[]',
  poll TEXT NOT NULL DEFAULT '',
  reactions TEXT NOT NULL DEFAULT '{}',
  pinned INTEGER NOT NULL DEFAULT 0,
  deleted INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  edited_at TEXT NOT NULL DEFAULT ''
);
CREATE INDEX messages_seq ON messages (seq);
CREATE INDEX messages_conv ON messages (conv, cseq);
CREATE INDEX messages_reply ON messages (reply_to) WHERE reply_to <> '';
CREATE INDEX messages_pinned ON messages (conv) WHERE pinned = 1;

CREATE TABLE chat_reads (
  conv TEXT NOT NULL,
  employee_id TEXT NOT NULL,
  last_seq INTEGER NOT NULL DEFAULT 0,
  delivered_seq INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (conv, employee_id)
) WITHOUT ROWID;

CREATE TABLE devices (                      -- phones that get notifications
  token TEXT PRIMARY KEY,
  employee_id TEXT NOT NULL,
  updated_at TEXT NOT NULL
) WITHOUT ROWID;
CREATE INDEX devices_employee ON devices (employee_id);

CREATE TABLE reminders (
  n INTEGER PRIMARY KEY AUTOINCREMENT,
  id TEXT NOT NULL UNIQUE,
  employee_id TEXT NOT NULL,
  at TEXT NOT NULL,
  text TEXT NOT NULL,
  ref TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  done INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX reminders_due ON reminders (at) WHERE done = 0;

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
