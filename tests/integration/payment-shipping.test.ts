import assert from 'node:assert/strict';
import { test } from 'node:test';
import pg from 'pg';
import { handlers as payment } from '../../services/payment/handlers.ts';
import { handlers as shipping } from '../../services/shipping/handlers.ts';
import { handleOnce } from '../../services/shared/consumer.ts';
import { databaseUrl, openDb, orderEvent } from './helpers.ts';

test('payment says yes up to the limit and no above it', async () => {
  const db = await openDb('payment');
  await handleOnce(db, 'payment', payment, orderEvent('StockReserved', { amountPaise: 5_000_000 }));
  await handleOnce(db, 'payment', payment, orderEvent('StockReserved', { amountPaise: 5_000_001 }));
  const { rows } = await db.query('SELECT type FROM outbox ORDER BY id');
  assert.deepEqual(rows.map((row) => row.type), ['PaymentCompleted', 'PaymentFailed']);
  await db.end();
});

test('shipping announces a tracking code', async () => {
  const db = await openDb('shipping');
  await handleOnce(db, 'shipping', shipping, orderEvent('PaymentCompleted', { paymentId: 'p1' }));
  const { rows } = await db.query('SELECT event FROM outbox');
  assert.equal(rows[0].event.type, 'OrderShipped');
  assert.match(rows[0].event.data.trackingCode, /^SIM-/);
  await db.end();
});

test('a service cannot connect to the database of another service', async () => {
  const client = new pg.Client({ connectionString: databaseUrl('inventory', 'orders') });
  await assert.rejects(client.connect(), /permission denied for database "orders"/);
});
