// The idempotent consumer. RabbitMQ can deliver the same message twice,
// so each service remembers which event ids it has already handled.
import { setTimeout as sleep } from 'node:timers/promises';
import { type Connection, ConsumerStatus } from 'rabbitmq-client';
import { DEAD_LETTERS, EVENTS, type HandledReport } from './broker.ts';
import { type Db, inTransaction, type Transaction } from './db.ts';
import { type AppEvent, BadEventError, createEvent, type EventData, type EventType, readEvent } from './events.ts';
import { type Logger, short } from './log.ts';
import { saveToOutbox } from './outbox.ts';

/** A handler returns the events that should be announced next. */
export type NextEvent = { [T in EventType]: { type: T; data: EventData[T] } }[EventType];
export type Handlers = {
  [T in EventType]?: (event: AppEvent<T>, tx: Transaction) => Promise<NextEvent[]>;
};

/**
 * One transaction holds: "I have seen this event" + the business change + the next events.
 * So a crash at any point leaves either all of it or none of it.
 */
export async function handleOnce(db: Db, service: string, handlers: Handlers, event: AppEvent) {
  const handler = handlers[event.type] as ((e: AppEvent, tx: Transaction) => Promise<NextEvent[]>) | undefined;
  if (!handler) throw new BadEventError(`${service} has no handler for ${event.type}`);

  return inTransaction(db, async (tx): Promise<HandledReport['outcome']> => {
    const inserted = await tx.query(
      'INSERT INTO processed_events (event_id, type) VALUES ($1, $2) ON CONFLICT DO NOTHING',
      [event.eventId, event.type],
    );
    if (inserted.rowCount === 0) {
      await tx.query('UPDATE processed_events SET duplicates_skipped = duplicates_skipped + 1 WHERE event_id = $1', [
        event.eventId,
      ]);
      return 'duplicate';
    }
    for (const next of await handler(event, tx)) {
      const nextEvent = createEvent({
        ...next,
        producer: service,
        correlationId: event.correlationId, // passed along, so the whole order can be traced
        causationId: event.eventId,
      });
      await saveToOutbox(tx, nextEvent);
    }
    return 'handled';
  });
}

export function startConsumer(options: {
  rabbit: Connection;
  db: Db;
  service: string;
  handlers: Handlers;
  log: Logger;
  simulatedWorkMs: number;
  reportHandled: (report: HandledReport) => Promise<void>;
  retryDelayMs?: number;
}) {
  const { rabbit, db, service, handlers, log, simulatedWorkMs, reportHandled, retryDelayMs = 1000 } = options;

  const consumer = rabbit.createConsumer(
    {
      queue: service, // one queue per service. It stays there when the service is down.
      queueOptions: {
        durable: true,
        arguments: {
          'x-queue-type': 'quorum',
          'x-delivery-limit': 5, // stop retrying after this, and move the message to the dead-letter queue
          'x-dead-letter-exchange': DEAD_LETTERS.exchange,
          'x-dead-letter-routing-key': service,
        },
      },
      exchanges: [EVENTS, DEAD_LETTERS],
      queueBindings: Object.keys(handlers).map((type) => ({ exchange: EVENTS.exchange, routingKey: type })),
      // One message at a time: slower, but simple and in order. See "many servers" in docs/CONCEPT.md.
      qos: { prefetchCount: 1 },
      concurrency: 1,
    },
    async (message) => {
      const startedAt = new Date().toISOString();
      try {
        const event = readEvent(message.body);
        const tag = `${event.type} corr=${short(event.correlationId)}`;
        if (simulatedWorkMs > 0) await sleep(simulatedWorkMs); // SIMULATED work, so people can see it
        const outcome = await handleOnce(db, service, handlers, event);
        log.info(outcome === 'handled' ? `handled ${tag}` : `duplicate skipped: ${tag}`);

        // Only for the dashboard. If this report is lost, the business is not affected.
        reportHandled({
          service,
          eventId: event.eventId,
          eventType: event.type,
          correlationId: event.correlationId,
          startedAt,
          finishedAt: new Date().toISOString(),
          outcome,
        }).catch((error) => log.error('trace report', error));
        return ConsumerStatus.ACK;
      } catch (error) {
        if (error instanceof BadEventError) {
          log.error('moved to dead-letter queue', error);
          return ConsumerStatus.DROP;
        }
        log.error('handler failed, will try again', error);
        await sleep(retryDelayMs);
        return ConsumerStatus.REQUEUE;
      }
    },
  );
  consumer.on('error', (error) => log.error('consumer', error));
  return consumer;
}

/** The place where messages wait for a person after too many failed tries. */
export async function declareDeadLetterQueue(rabbit: Connection, service: string) {
  await rabbit.exchangeDeclare(DEAD_LETTERS);
  await rabbit.queueDeclare({ queue: `${service}.dead`, durable: true, arguments: { 'x-queue-type': 'quorum' } });
  await rabbit.queueBind({ queue: `${service}.dead`, exchange: DEAD_LETTERS.exchange, routingKey: service });
}
