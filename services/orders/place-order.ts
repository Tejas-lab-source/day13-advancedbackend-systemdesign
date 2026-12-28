import { randomUUID } from 'node:crypto';
import { type Db, inTransaction } from '../shared/db.ts';
import { createEvent } from '../shared/events.ts';
import { saveToOutbox } from '../shared/outbox.ts';
import { CATALOGUE } from './catalogue.ts';

export class InvalidOrderError extends Error {}

export async function placeOrder(db: Db, input: { customer?: unknown; itemId?: unknown; quantity?: unknown }) {
  const item = CATALOGUE.find((candidate) => candidate.itemId === input.itemId);
  const customer = typeof input.customer === 'string' ? input.customer.trim() : '';
  const quantity = Number(input.quantity);
  if (!item) throw new InvalidOrderError('unknown itemId');
  if (!customer || customer.length > 40) throw new InvalidOrderError('customer must be 1 to 40 characters');
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > 5) {
    throw new InvalidOrderError('quantity must be 1 to 5');
  }

  const event = createEvent({
    type: 'OrderPlaced',
    producer: 'orders',
    correlationId: randomUUID(), // born here, then copied to every later event of this order
    data: {
      orderId: randomUUID(),
      customer,
      itemId: item.itemId,
      itemName: item.name,
      quantity,
      amountPaise: item.pricePaise * quantity,
    },
  });

  // The heart of the outbox pattern: the order and its event are saved in ONE transaction.
  // We do not talk to RabbitMQ here at all.
  await inTransaction(db, async (tx) => {
    const { orderId, itemId, amountPaise } = event.data;
    await tx.query(
      `INSERT INTO orders (order_id, correlation_id, customer, item_id, quantity, amount_paise)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [orderId, event.correlationId, customer, itemId, quantity, amountPaise],
    );
    await saveToOutbox(tx, event);
  });
  return event;
}
