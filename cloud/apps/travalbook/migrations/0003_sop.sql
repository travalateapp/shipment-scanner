-- SOP: work that admins set for fixed days and times. sops = the rule, sop_runs = what happened on one day.
CREATE TABLE sops (
  n INTEGER PRIMARY KEY AUTOINCREMENT,
  id TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  people TEXT NOT NULL DEFAULT '[]',        -- JSON list of employee ids: they do it together
  days TEXT NOT NULL DEFAULT '0123456',     -- 0 = Sunday
  from_time TEXT NOT NULL,                  -- HH:mm, India time
  to_time TEXT NOT NULL,                    -- not started by then = missed
  since TEXT NOT NULL,                      -- yyyy-MM-ddTHH:mm: the days and times count from here
  told TEXT NOT NULL DEFAULT '',            -- the last day its "time to start" notification went out
  active INTEGER NOT NULL DEFAULT 1,
  created_by TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE sop_runs (                     -- keeps its own name, people and times: later changes never rewrite the past
  n INTEGER PRIMARY KEY AUTOINCREMENT,
  id TEXT NOT NULL UNIQUE,                  -- <sop id>_<day>: one per day
  sop_id TEXT NOT NULL,
  day TEXT NOT NULL,
  name TEXT NOT NULL,
  people TEXT NOT NULL DEFAULT '[]',
  from_time TEXT NOT NULL,
  to_time TEXT NOT NULL,
  state TEXT NOT NULL,                      -- doing | done | missed
  log TEXT NOT NULL DEFAULT '[]'            -- JSON: { at, by, type: start | note | done, text }
);
CREATE INDEX sop_runs_day ON sop_runs (day);
