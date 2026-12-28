// Uses a real RabbitMQ, to test what happens when a service is down or a message is bad.
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { after, before, test } from 'node:test';
import type { Connection } from 'rabbitmq-client';
import { handlers } from '../../services/notifications/handlers.ts';
import { createPublisher, type HandledReport } from '../../services/shared/broker.ts';
import { declareDeadLetterQueue, type Handlers, startConsumer } from '../../services/shared/consumer.ts';
import type { Db } from '../../services/shared/db.ts';
import { createLogger } from '../../services/shared/log.ts';
import { openBroker, openDb, orderEvent, rowCount, waitFor } from './helpers.ts';

let db: Db;
let rabbit: Connection;
let publisher: ReturnType<typeof createPublisher>;
const reports: HandledReport[] = [];
const waiting = async (queue: string) => (await rabbit.queueDeclare({ queue, passive: true })).messageCount;

async function start(service: string, use: Handlers) {
  await declareDeadLetterQueue(rabbit, service);
  const consumer = startConsumer({
    rabbit, db, service, handlers: use, log: createLogger(service), simulatedWorkMs: 0, retryDelayMs: 10,
    reportHandled: async (report) => void reports.push(report),
  });
  await once(consumer, 'ready');
  return consumer;
}

before(async () => {
  db = await openDb('notifications');
  rabbit = openBroker();
  publisher = createPublisher(rabbit);
});
after(async () => {
  await publisher.close();
  await rabbit.close();
  await db.end();
});

test('events wait while the service is down, and are handled when it comes back', async () => {
  const first = await start('test-catch-up', handlers);
  await first.close(); // the service goes down, its queue stays

  const events = [orderEvent('OrderShipped'), orderEvent('OrderShipped'), orderEvent('PaymentFailed')];
  for (const event of events) await publisher.publishEvent(event);
  await publisher.publishEvent(events[0]!); // and one duplicate
  await waitFor('4 waiting messages', async () => (await waiting('test-catch-up')) === 4);
  assert.equal(await rowCount(db, 'messages'), 0);

  const second = await start('test-catch-up', handlers);
  await waitFor('4 reports', () => reports.length === 4);
  assert.equal(await rowCount(db, 'messages'), 3, 'three messages, because the duplicate is skipped');
  assert.deepEqual(reports.map((r) => r.outcome), ['handled', 'handled', 'handled', 'duplicate']);
  await second.close();
});

test('an event version we cannot read goes to the dead-letter queue', async () => {
  const consumer = await start('test-version', handlers);
  await publisher.publishEvent({ ...orderEvent('OrderShipped'), version: 99 });
  await waitFor('a dead letter', async () => (await waiting('test-version.dead')) === 1);
  await consumer.close();
});

test('a handler that always fails is retried 5 times, then the message goes to the dead-letter queue', async () => {
  let tries = 0;
  const consumer = await start('test-poison', {
    StockRejected: async () => { tries += 1; throw new Error('simulated bug'); },
  });
  await publisher.publishEvent(orderEvent('StockRejected'));
  await waitFor('a dead letter', async () => (await waiting('test-poison.dead')) === 1);
  assert.equal(tries, 6, 'the first try and 5 retries');
  await consumer.close();
});
