// SIMULATED payment: no real bank or card is used.
import { randomUUID } from 'node:crypto';
import type { Handlers } from '../shared/consumer.ts';

const LIMIT_PAISE = 5_000_000; // the pretend bank says no above 50,000 rupees

export const handlers: Handlers = {
  StockReserved: async (event, tx) => {
    const { orderId, amountPaise } = event.data;
    const paymentId = randomUUID();
    const approved = amountPaise <= LIMIT_PAISE;
    await tx.query('INSERT INTO payments (payment_id, order_id, amount_paise, status) VALUES ($1, $2, $3, $4)', [
      paymentId,
      orderId,
      amountPaise,
      approved ? 'COMPLETED' : 'FAILED',
    ]);
    if (approved) return [{ type: 'PaymentCompleted', data: { ...event.data, paymentId } }];

    // Kept simple on purpose: the stock stays reserved after a failed payment.
    // Releasing it is an "undo step", which is the Saga pattern (Day 18).
    return [{ type: 'PaymentFailed', data: { ...event.data, reason: 'over the simulated card limit' } }];
  },
};
