-- Every service has its own copy of these two tables, in its own database.

-- OUTBOX: events we have promised to send. Saved in the same transaction as the business data.
CREATE TABLE IF NOT EXISTS outbox (
  id           BIGSERIAL PRIMARY KEY,
  type         TEXT NOT NULL,
  event        JSONB NOT NULL,
  occurred_at  TIMESTAMPTZ NOT NULL,
  published_at TIMESTAMPTZ             -- NULL means "not sent yet"
);
CREATE INDEX IF NOT EXISTS outbox_not_sent ON outbox (id) WHERE published_at IS NULL;

-- INBOX: events we have already handled. The primary key is what stops a duplicate.
CREATE TABLE IF NOT EXISTS processed_events (
  event_id           UUID PRIMARY KEY,
  type               TEXT NOT NULL,
  processed_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  duplicates_skipped INT NOT NULL DEFAULT 0
);
