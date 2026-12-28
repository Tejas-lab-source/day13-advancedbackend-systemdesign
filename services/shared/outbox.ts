// The transactional outbox. It solves the "dual write" problem:
// we cannot save to the database AND send to RabbitMQ in one atomic step.
// So we save the event in the database first, and a relay sends it later.
import { setTimeout as sleep } from 'node:timers/promises';
import type { PublishEvent } from './broker.ts';
import { type Db, inTransaction, type Transaction } from './db.ts';
import type { AppEvent } from './events.ts';
import { type Logger, short } from './log.ts';

/** Must be called with the same transaction that saves the business data. */
export async function saveToOutbox(tx: Transaction, event: AppEvent) {
  await tx.query('INSERT INTO outbox (type, event, occurred_at) VALUES ($1, $2, $3)', [
    event.type,
    event,
    event.occurredAt,
  ]);
}

/** Sends events that are not sent yet, oldest first. Returns the events it sent. */
export async function publishPending(db: Db, publish: PublishEvent, beforePublish?: () => Promise<void>) {
  return inTransaction(db, async (tx) => {
    // SKIP LOCKED: if two copies of this service run, they do not pick the same rows.
    const { rows } = await tx.query<{ id: string; event: AppEvent }>(
      'SELECT id, event FROM outbox WHERE published_at IS NULL ORDER BY id LIMIT 20 FOR UPDATE SKIP LOCKED',
    );
    if (rows.length > 0) await beforePublish?.();
    for (const row of rows) {
      await publish(row.event);
      // A crash right here would send the event again after restart.
      // That is fine: consumers skip duplicates. "At least once", never "lost".
      // clock_timestamp() is the real time now. In Postgres, now() means "when the transaction started".
      await tx.query('UPDATE outbox SET published_at = clock_timestamp() WHERE id = $1', [row.id]);
    }
    return rows.map((row) => row.event);
  });
}

export function startOutboxRelay(options: {
  db: Db;
  publish: PublishEvent;
  log: Logger;
  pollMs: number;
  beforePublish?: () => Promise<void>;
}) {
  const { db, publish, log, pollMs, beforePublish } = options;
  const startedAt = Date.now();
  let running = true;

  const loop = async () => {
    while (running) {
      try {
        for (const event of await publishPending(db, publish, beforePublish)) {
          const leftover = Date.parse(event.occurredAt) < startedAt;
          log.info(
            `outbox -> sent ${event.type} corr=${short(event.correlationId)}` +
              (leftover ? '  <-- RECOVERED: saved before this process started' : ''),
          );
        }
      } catch (error) {
        log.error('outbox keeps the event and will try again', error);
        await sleep(1000);
      }
      await sleep(pollMs);
    }
  };
  const done = loop();

  return async () => {
    running = false;
    await done;
  };
}
