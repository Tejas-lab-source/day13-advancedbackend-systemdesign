CREATE TABLE IF NOT EXISTS shipments (
  tracking_code TEXT PRIMARY KEY,
  order_id      UUID NOT NULL UNIQUE,
  customer      TEXT NOT NULL
);
