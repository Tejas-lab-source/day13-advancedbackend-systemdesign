import type { Handlers } from '../shared/consumer.ts';

export const handlers: Handlers = {
  OrderPlaced: async (event, tx) => {
    const { itemId, quantity } = event.data;
    // Check and update in one statement, so two orders can never take the same last item.
    const result = await tx.query(
      `UPDATE stock SET available = available - $2, reserved = reserved + $2
       WHERE item_id = $1 AND available >= $2`,
      [itemId, quantity],
    );
    if (result.rowCount === 1) return [{ type: 'StockReserved', data: event.data }];
    return [{ type: 'StockRejected', data: { ...event.data, reason: 'out of stock' } }];
  },
};
