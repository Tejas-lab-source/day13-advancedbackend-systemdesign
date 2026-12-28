CREATE TABLE IF NOT EXISTS messages (
  id       BIGSERIAL PRIMARY KEY,
  order_id UUID NOT NULL,
  customer TEXT NOT NULL,
  body     TEXT NOT NULL,
  saved_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
