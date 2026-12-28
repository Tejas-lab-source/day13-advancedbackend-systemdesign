// Collects every event and every "I handled it" report, grouped by correlation id.
import type { HandledReport } from '../shared/broker.ts';
import type { Db } from '../shared/db.ts';
import type { AppEvent } from '../shared/events.ts';

export interface Trace {
  correlationId: string;
  orderId: string;
  acceptedAt: string;
  events: (AppEvent & { publishedAt: string })[];
  work: HandledReport[];
}

export async function saveAccepted(db: Db, correlationId: string, orderId: string) {
  await db.query('INSERT INTO traces (correlation_id, order_id) VALUES ($1, $2) ON CONFLICT DO NOTHING', [
    correlationId,
    orderId,
  ]);
}

export async function saveEvent(db: Db, event: AppEvent, publishedAt: string) {
  await saveAccepted(db, event.correlationId, event.data.orderId);
  await db.query(
    'INSERT INTO events_seen (event_id, correlation_id, event, published_at) VALUES ($1, $2, $3, $4) ON CONFLICT DO NOTHING',
    [event.eventId, event.correlationId, event, publishedAt],
  );
}

export async function saveWork(db: Db, report: HandledReport) {
  await db.query('INSERT INTO work_seen (correlation_id, report) VALUES ($1, $2)', [report.correlationId, report]);
}

export async function getTraces(db: Db, filter: { correlationIds?: string[]; limit?: number }): Promise<Trace[]> {
  const { rows } = await db.query(
    `SELECT t.correlation_id AS "correlationId", t.order_id AS "orderId", t.accepted_at AS "acceptedAt",
       (SELECT coalesce(jsonb_agg(e.event || jsonb_build_object('publishedAt', e.published_at) ORDER BY e.published_at), '[]')
          FROM events_seen e WHERE e.correlation_id = t.correlation_id) AS events,
       (SELECT coalesce(jsonb_agg(w.report ORDER BY w.id), '[]')
          FROM work_seen w WHERE w.correlation_id = t.correlation_id) AS work
     FROM traces t
     WHERE $1::uuid[] IS NULL OR t.correlation_id = ANY($1)
     ORDER BY t.accepted_at DESC LIMIT $2`,
    [filter.correlationIds ?? null, filter.limit ?? 100],
  );
  return rows;
}

export async function getEvent(db: Db, eventId: string): Promise<AppEvent | undefined> {
  const { rows } = await db.query('SELECT event FROM events_seen WHERE event_id::text = $1', [eventId]);
  return rows[0]?.event;
}
