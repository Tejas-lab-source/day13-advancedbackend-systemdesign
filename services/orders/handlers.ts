// Orders listens to the other services only to keep its own status up to date.
import type { Transaction } from '../shared/db.ts';
import type { AppEvent } from '../shared/events.ts';
import type { Handlers } from '../shared/consumer.ts';

const setStatus = (status: string, step: number) => async (event: AppEvent, tx: Transaction) => {
  // "status_step < $3" ignores an event that arrives late, after a newer one.
  await tx.query('UPDATE orders SET status = $2, status_step = $3 WHERE order_id = $1 AND status_step < $3', [
    event.data.orderId,
    status,
    step,
  ]);
  return []; // nothing new to announce
};

export const handlers: Handlers = {
  StockReserved: setStatus('STOCK_RESERVED', 1),
  StockRejected: setStatus('REJECTED', 2),
  PaymentCompleted: setStatus('PAID', 2),
  PaymentFailed: setStatus('PAYMENT_FAILED', 3),
  OrderShipped: setStatus('SHIPPED', 3),
};
