-- What each campaign advertises, as the portal says it. code: the portal's product number; sales: of this product in the campaign, 0 when the portal does not say.
CREATE TABLE campaign_products (portal TEXT NOT NULL, campaign TEXT NOT NULL, code TEXT NOT NULL, name TEXT NOT NULL, sales REAL NOT NULL, PRIMARY KEY (portal, campaign, code)) WITHOUT ROWID;
