CREATE TABLE IF NOT EXISTS totals (
  name  TEXT PRIMARY KEY,
  value BIGINT NOT NULL
);
INSERT INTO totals (name, value) VALUES ('orders', 0), ('revenue_paise', 0) ON CONFLICT DO NOTHING;
