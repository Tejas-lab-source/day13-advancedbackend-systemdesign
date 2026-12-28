// SIMULATED shipping: no real courier is called.
import { randomUUID } from 'node:crypto';
import type { Handlers } from '../shared/consumer.ts';

export const handlers: Handlers = {
  PaymentCompleted: async (event, tx) => {
    const { orderId, customer, itemId, itemName, quantity, amountPaise } = event.data;
    const trackingCode = `SIM-${randomUUID().slice(0, 8).toUpperCase()}`;
    await tx.query('INSERT INTO shipments (tracking_code, order_id, customer) VALUES ($1, $2, $3)', [
      trackingCode,
      orderId,
      customer,
    ]);
    return [
      { type: 'OrderShipped', data: { orderId, customer, itemId, itemName, quantity, amountPaise, trackingCode } },
    ];
  },
};
