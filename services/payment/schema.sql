CREATE TABLE IF NOT EXISTS payments (
  payment_id   UUID PRIMARY KEY,
  order_id     UUID NOT NULL UNIQUE,   -- a second safety net: one payment per order
  amount_paise BIGINT NOT NULL,
  status       TEXT NOT NULL CHECK (status IN ('COMPLETED', 'FAILED'))
);
