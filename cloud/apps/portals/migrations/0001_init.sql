CREATE TABLE people (
  id TEXT PRIMARY KEY,                      -- 12 letters and digits; also the start of the tag of every login made in the apps
  name TEXT NOT NULL,
  user TEXT NOT NULL UNIQUE,                -- what they type to sign in, small letters
  hash TEXT NOT NULL,
  salt TEXT NOT NULL,
  admin INTEGER NOT NULL DEFAULT 0,
  owner INTEGER NOT NULL DEFAULT 0,         -- Pramil: made with his TravalBook login
  active INTEGER NOT NULL DEFAULT 1,
  access TEXT NOT NULL DEFAULT '{}',        -- { app: the person's login in that app }, and { 'link:<id>': '1' }
  blocks TEXT NOT NULL DEFAULT '[]',        -- the order of the blocks this person chose
  created_at TEXT NOT NULL
);
CREATE TABLE sessions (
  id TEXT PRIMARY KEY,                      -- fingerprint of the cookie
  sid TEXT NOT NULL,
  person TEXT NOT NULL,
  until INTEGER NOT NULL
);
CREATE INDEX sessions_person ON sessions (person);
CREATE TABLE links (id TEXT PRIMARY KEY, name TEXT NOT NULL, url TEXT NOT NULL, created_at TEXT NOT NULL);
CREATE TABLE kv (key TEXT PRIMARY KEY, value TEXT NOT NULL, exp INTEGER NOT NULL);
