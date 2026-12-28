CREATE TABLE IF NOT EXISTS stock (
  item_id   TEXT PRIMARY KEY,
  available INT NOT NULL CHECK (available >= 0),
  reserved  INT NOT NULL DEFAULT 0
);
-- SIMULATED stock. "Do nothing" keeps the current numbers after a restart.
INSERT INTO stock (item_id, available) VALUES
  ('keyboard', 1000), ('headphones', 1000), ('laptop', 1000), ('poster', 0)
ON CONFLICT DO NOTHING;
