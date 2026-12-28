import assert from 'node:assert/strict';
import { after, before, beforeEach, test } from 'node:test';
import { handlers } from '../../services/orders/handlers.ts';
import { InvalidOrderError, placeOrder } from '../../services/orders/place-order.ts';
import { handleOnce } from '../../services/shared/consumer.ts';
import type { Db } from '../../services/shared/db.ts';
import type { AppEvent } from '../../services/shared/events.ts';
import { publishPending } from '../../services/shared/outbox.ts';
import { openDb, orderEvent, rowCount } from './helpers.ts';

let db: Db;
before(async () => { db = await openDb('orders'); });
beforeEach(async () => { await db.query('TRUNCATE orders, outbox, processed_events'); });
after(async () => { await db.end(); });

const order = { customer: 'Asha', itemId: 'keyboard', quantity: 2 };

test('the order and its event are saved together', async () => {
  const event = await placeOrder(db, order);
  assert.equal(event.data.amountPaise, 500_000);
  assert.equal(await rowCount(db, 'orders'), 1);
  assert.equal(await rowCount(db, 'outbox WHERE published_at IS NULL'), 1);
});

test('if the event cannot be saved, the order is not saved either', async () => {
  await db.query('ALTER TABLE outbox RENAME TO outbox_broken');
  try {
    await assert.rejects(placeOrder(db, order));
  } finally {
    await db.query('ALTER TABLE outbox_broken RENAME TO outbox');
  }
  assert.equal(await rowCount(db, 'orders'), 0);
});

test('if the broker is down, the event stays in the outbox and is sent later', async () => {
  const saved = await placeOrder(db, order);
  await assert.rejects(publishPending(db, async () => { throw new Error('broker is down'); }));
  assert.equal(await rowCount(db, 'outbox WHERE published_at IS NULL'), 1);

  const sent: AppEvent[] = [];
  await publishPending(db, async (event) => void sent.push(event));
  assert.deepEqual(sent, [saved]);
  assert.equal((await publishPending(db, async () => {})).length, 0, 'it is sent only once');
});

test('a crash before publishing leaves the event waiting', async () => {
  await placeOrder(db, order);
  const publish = async () => assert.fail('must not publish');
  await assert.rejects(publishPending(db, publish, async () => { throw new Error('crash'); }));
  assert.equal(await rowCount(db, 'outbox WHERE published_at IS NULL'), 1);
});

test('a late event never moves an order backwards', async () => {
  const { data } = await placeOrder(db, order);
  await handleOnce(db, 'orders', handlers, orderEvent('OrderShipped', { orderId: data.orderId }));
  await handleOnce(db, 'orders', handlers, orderEvent('StockReserved', { orderId: data.orderId }));
  const { rows } = await db.query('SELECT status FROM orders');
  assert.equal(rows[0].status, 'SHIPPED');
});

test('bad input is refused and saves nothing', async () => {
  for (const bad of [{}, { ...order, itemId: 'x' }, { ...order, quantity: 0 }, { ...order, customer: ' ' }]) {
    await assert.rejects(placeOrder(db, bad), InvalidOrderError);
  }
  assert.equal(await rowCount(db, 'outbox'), 0);
});
