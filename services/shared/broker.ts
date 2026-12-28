import { Connection } from 'rabbitmq-client';
import type { AppEvent } from './events.ts';
import type { Logger } from './log.ts';

// Business events. "topic" means each queue picks the event names it wants.
export const EVENTS = { exchange: 'events', type: 'topic', durable: true };
// Reports like "payment handled event X in 700 ms". Only the dashboard listens.
export const TELEMETRY = { exchange: 'telemetry', type: 'fanout', durable: true };
// Messages that can never be processed end up here, so a person can look at them.
export const DEAD_LETTERS = { exchange: 'dead-letters', type: 'direct', durable: true };

export type PublishEvent = (event: AppEvent) => Promise<void>;

export interface HandledReport {
  service: string;
  eventId: string;
  eventType: string;
  correlationId: string;
  startedAt: string;
  finishedAt: string;
  outcome: 'handled' | 'duplicate';
}

export function connectBroker(url: string, name: string, log: Logger) {
  // This client reconnects by itself, and sets up queues again after a reconnect.
  const rabbit = new Connection({ url, connectionName: name, retryLow: 500, retryHigh: 3000 });
  rabbit.on('error', (error) => log.error('broker connection', error));
  return rabbit;
}

export function createPublisher(rabbit: Connection) {
  // confirm: wait until RabbitMQ says "I have it". Without this, a lost message looks like a sent one.
  const publisher = rabbit.createPublisher({ confirm: true, exchanges: [EVENTS, TELEMETRY] });

  const publishEvent: PublishEvent = async (event) => {
    // Fail fast when the broker is down. The event stays safe in the outbox.
    if (!rabbit.ready) throw new Error('broker is not connected');
    await publisher.send(
      {
        exchange: EVENTS.exchange,
        routingKey: event.type,
        durable: true, // keep the message on disk
        messageId: event.eventId,
        correlationId: event.correlationId,
        headers: { publishedAt: new Date().toISOString() },
      },
      event,
    );
  };

  const reportHandled = (report: HandledReport) =>
    publisher.send({ exchange: TELEMETRY.exchange, durable: true }, report);

  return { publishEvent, reportHandled, close: () => publisher.close() };
}
