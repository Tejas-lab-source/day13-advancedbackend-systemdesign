// Added last. No other service was changed: analytics only starts listening to events that already exist.
import type { Handlers } from '../shared/consumer.ts';
import type { Transaction } from '../shared/db.ts';

// "Add to a total" goes wrong if it runs twice, so the duplicate check really matters here.
async function addTo(tx: Transaction, name: string, amount: number) {
  await tx.query('UPDATE totals SET value = value + $2 WHERE name = $1', [name, amount]);
  return [];
}

export const handlers: Handlers = {
  OrderPlaced: (_event, tx) => addTo(tx, 'orders', 1),
  PaymentCompleted: (event, tx) => addTo(tx, 'revenue_paise', event.data.amountPaise),
};
