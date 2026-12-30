-- What a portal really paid out for a period (Blinkit). The charges are with GST, as in its Payout Details.
CREATE TABLE payouts (portal TEXT NOT NULL, from_day TEXT NOT NULL, to_day TEXT NOT NULL, sales REAL NOT NULL, orders REAL NOT NULL, stock REAL NOT NULL, other REAL NOT NULL, added REAL NOT NULL, paid REAL NOT NULL, PRIMARY KEY (portal, to_day)) WITHOUT ROWID;
