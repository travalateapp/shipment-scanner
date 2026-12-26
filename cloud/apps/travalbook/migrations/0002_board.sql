-- The Tasks board: time of the deadline, money, repeating and private tasks, and everyone's own lists.
ALTER TABLE tasks ADD COLUMN acked INTEGER NOT NULL DEFAULT 0;
ALTER TABLE tasks ADD COLUMN due_time TEXT NOT NULL DEFAULT '';
ALTER TABLE tasks ADD COLUMN amount REAL NOT NULL DEFAULT 0;
ALTER TABLE tasks ADD COLUMN money TEXT NOT NULL DEFAULT '';
ALTER TABLE tasks ADD COLUMN repeat TEXT NOT NULL DEFAULT '';
ALTER TABLE tasks ADD COLUMN private INTEGER NOT NULL DEFAULT 0;
CREATE TABLE board_lists (
  employee_id TEXT PRIMARY KEY,
  data TEXT NOT NULL DEFAULT '{}'
) WITHOUT ROWID;
