-- What a SKU costs and sells for. Everything without GST. Empty = not entered yet: then there are no ad suggestions for it.
CREATE TABLE platforms (platform TEXT PRIMARY KEY, fees REAL, freight REAL, gst REAL) WITHOUT ROWID;
CREATE TABLE prices (platform TEXT NOT NULL, sku TEXT NOT NULL, price REAL, fees REAL, freight REAL, PRIMARY KEY (platform, sku)) WITHOUT ROWID;
CREATE TABLE skus (sku TEXT PRIMARY KEY, cost REAL, packing REAL, launched TEXT NOT NULL DEFAULT '', loss REAL) WITHOUT ROWID;

-- Ad reports. The lines are one text: they are only ever read together.
CREATE TABLE reports (id INTEGER PRIMARY KEY AUTOINCREMENT, platform TEXT NOT NULL, name TEXT NOT NULL, from_day TEXT NOT NULL, to_day TEXT NOT NULL, level TEXT NOT NULL, clicks REAL NOT NULL, spend REAL NOT NULL, sales REAL NOT NULL, orders REAL NOT NULL, total REAL, lines INTEGER NOT NULL, body TEXT NOT NULL, at INTEGER NOT NULL);
CREATE INDEX reports_day ON reports (platform, to_day);
CREATE TABLE campaigns (platform TEXT NOT NULL, campaign TEXT NOT NULL, sku TEXT NOT NULL, PRIMARY KEY (platform, campaign)) WITHOUT ROWID;

-- Every answer of Pramil. state: approved (still to do), sending, done, no, undone. Nothing is deleted: this is also the log.
CREATE TABLE decisions (id INTEGER PRIMARY KEY AUTOINCREMENT, key TEXT NOT NULL, kind TEXT NOT NULL, sku TEXT NOT NULL, platform TEXT NOT NULL, title TEXT NOT NULL, why TEXT NOT NULL, was TEXT NOT NULL, becomes TEXT NOT NULL, qty INTEGER, place TEXT NOT NULL, state TEXT NOT NULL, at INTEGER NOT NULL, done_at INTEGER);
CREATE INDEX decisions_state ON decisions (state, at);
