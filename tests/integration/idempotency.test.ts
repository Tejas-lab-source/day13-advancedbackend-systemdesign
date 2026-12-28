import assert from 'node:assert/strict';
import { after, before, beforeEach, test } from 'node:test';
import { handlers } from '../../services/inventory/handlers.ts';
import { handleOnce } from '../../services/shared/consumer.ts';
import type { Db } from '../../services/shared/db.ts';
import type { AppEvent } from '../../services/shared/events.ts';
import { openDb, orderEvent, rowCount } from './helpers.ts';

let db: Db;
before(async () => { db = await openDb('inventory'); });
beforeEach(async () => {
  await db.query('TRUNCATE outbox, processed_events');
  await db.query("UPDATE stock SET available = 10, reserved = 0 WHERE item_id = 'keyboard'");
});
after(async () => { await db.end(); });

const handle = (event: AppEvent) => handleOnce(db, 'inventory', handlers, event);
const reserved = async () =>
  (await db.query("SELECT reserved FROM stock WHERE item_id = 'keyboard'")).rows[0].reserved as number;
const nextEvents = async () => (await db.query('SELECT event FROM outbox ORDER BY id')).rows.map((r) => r.event as AppEvent);

test('the same event twice reserves stock once', async () => {
  const event = orderEvent('OrderPlaced');
  assert.equal(await handle(event), 'handled');
  assert.equal(await handle(event), 'duplicate');
  assert.equal(await reserved(), 1);
  assert.equal(await rowCount(db, 'outbox'), 1);
});

test('the same event twice at the same moment still reserves stock once', async () => {
  const event = orderEvent('OrderPlaced');
  const results = await Promise.all([handle(event), handle(event), handle(event)]);
  assert.deepEqual(results.sort(), ['duplicate', 'duplicate', 'handled']);
  assert.equal(await reserved(), 1);
});

test('if a handler fails, the event is not marked as done, so a retry works', async () => {
  const event = orderEvent('OrderPlaced');
  const failing = { OrderPlaced: async () => { throw new Error('simulated failure'); } };
  await assert.rejects(handleOnce(db, 'inventory', failing, event));
  assert.equal(await rowCount(db, 'processed_events'), 0);
  assert.equal(await handle(event), 'handled');
});

test('the next event keeps the correlation id and points to its cause', async () => {
  const event = orderEvent('OrderPlaced');
  await handle(event);
  const [next] = await nextEvents();
  assert.equal(next?.type, 'StockReserved');
  assert.equal(next?.correlationId, event.correlationId);
  assert.equal(next?.causationId, event.eventId);
});

test('not enough stock announces StockRejected and changes nothing', async () => {
  await handle(orderEvent('OrderPlaced', { quantity: 11 }));
  assert.equal((await nextEvents())[0]?.type, 'StockRejected');
  assert.equal(await reserved(), 0);
});
