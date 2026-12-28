// SIMULATED messages: they are saved in our table, and no real email or SMS is sent.
// Each order ends in exactly one of these three events, so each customer gets one message.
import type { Transaction } from '../shared/db.ts';
import type { AppEvent } from '../shared/events.ts';
import type { Handlers } from '../shared/consumer.ts';

async function saveMessage(tx: Transaction, event: AppEvent, body: string) {
  await tx.query('INSERT INTO messages (order_id, customer, body) VALUES ($1, $2, $3)', [
    event.data.orderId,
    event.data.customer,
    body,
  ]);
  return []; // nobody needs to know, so no new event
}

export const handlers: Handlers = {
  OrderShipped: (event, tx) => saveMessage(tx, event, `Shipped! Tracking code ${event.data.trackingCode}`),
  PaymentFailed: (event, tx) => saveMessage(tx, event, `Payment failed: ${event.data.reason}`),
  StockRejected: (event, tx) => saveMessage(tx, event, `Sorry, ${event.data.itemName} is ${event.data.reason}`),
};
