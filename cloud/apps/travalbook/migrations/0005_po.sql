-- The PO tracker beside the Whiteboard: orders placed with vendors, until they are received.
CREATE TABLE po_rows (
  n INTEGER PRIMARY KEY AUTOINCREMENT,
  id TEXT NOT NULL UNIQUE,
  sku TEXT NOT NULL,
  order_id TEXT NOT NULL DEFAULT '',        -- the order in the Production app (FO-…), empty when typed by hand
  po_no TEXT NOT NULL DEFAULT '',
  po_qty INTEGER NOT NULL DEFAULT 0,
  po_date TEXT NOT NULL,                    -- yyyy-MM-dd
  dispatch_date TEXT NOT NULL DEFAULT '',
  delivery_qty INTEGER NOT NULL DEFAULT 0,  -- 0 = not entered yet
  status TEXT NOT NULL DEFAULT 'ordered',   -- ordered | dispatched | received
  received_qty INTEGER NOT NULL DEFAULT 0,
  active INTEGER NOT NULL DEFAULT 1,
  created_by TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  updated_by TEXT NOT NULL DEFAULT '',
  updated_at TEXT NOT NULL
);
CREATE INDEX po_rows_date ON po_rows (active, po_date);
