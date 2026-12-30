-- Sales and stock of each product on a portal, as last read. The two readings are apart: run numbers say which lines belong to the newest one.
CREATE TABLE figures (
  portal TEXT NOT NULL, code TEXT NOT NULL, upc TEXT NOT NULL DEFAULT '', name TEXT NOT NULL DEFAULT '',
  units7 INTEGER, units30 INTEGER, amount30 REAL, sales_run INTEGER NOT NULL DEFAULT 0,
  stock INTEGER, coming INTEGER, price REAL, fee REAL, charge REAL, stock_run INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (portal, code)
) WITHOUT ROWID;
-- All sales of a portal on one day, with and without ads. Needed for TACOS.
CREATE TABLE sales_days (portal TEXT NOT NULL, day TEXT NOT NULL, units INTEGER NOT NULL, amount REAL NOT NULL, PRIMARY KEY (portal, day)) WITHOUT ROWID;
-- A portal's second number for a product (Zepto has one in its POs and another in its sales).
CREATE TABLE ids (portal TEXT NOT NULL, id TEXT NOT NULL, code TEXT NOT NULL, upc TEXT NOT NULL, PRIMARY KEY (portal, id)) WITHOUT ROWID;
