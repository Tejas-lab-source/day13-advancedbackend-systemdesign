-- The dashboard's own copy of what it heard. It never reads another service's tables.
CREATE TABLE IF NOT EXISTS traces (
  correlation_id UUID PRIMARY KEY,
  order_id       UUID NOT NULL,
  accepted_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS events_seen (
  event_id       UUID PRIMARY KEY,
  correlation_id UUID NOT NULL,
  event          JSONB NOT NULL,
  published_at   TIMESTAMPTZ NOT NULL
);
CREATE INDEX IF NOT EXISTS events_seen_correlation ON events_seen (correlation_id);
CREATE TABLE IF NOT EXISTS work_seen (
  id             BIGSERIAL PRIMARY KEY,
  correlation_id UUID NOT NULL,
  report         JSONB NOT NULL
);
CREATE INDEX IF NOT EXISTS work_seen_correlation ON work_seen (correlation_id);
