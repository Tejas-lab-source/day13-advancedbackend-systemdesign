CREATE TABLE IF NOT EXISTS orders (
  order_id       UUID PRIMARY KEY,
  correlation_id UUID NOT NULL,
  customer       TEXT NOT NULL,
  item_id        TEXT NOT NULL,
  quantity       INT NOT NULL,
  amount_paise   BIGINT NOT NULL,
  status         TEXT NOT NULL DEFAULT 'PLACED',
  status_step    INT NOT NULL DEFAULT 0,   -- lets a late event never move an order backwards
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);
