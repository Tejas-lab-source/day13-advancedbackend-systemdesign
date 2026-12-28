import { short } from '../shared/log.ts';
import { count, runService } from '../shared/service.ts';
import { CATALOGUE } from './catalogue.ts';
import { armCrash, crashIfArmed } from './crash.ts';
import { handlers } from './handlers.ts';
import { InvalidOrderError, placeOrder } from './place-order.ts';

await runService({
  name: 'orders',
  schema: new URL('./schema.sql', import.meta.url),
  handlers,
  beforePublish: crashIfArmed,
  stats: async (db) => [
    { label: 'Orders saved', value: await count(db, 'SELECT count(*) FROM orders') },
    { label: 'Waiting in outbox', value: await count(db, 'SELECT count(*) FROM outbox WHERE published_at IS NULL') },
  ],
  routes: (app, db, log) => {
    app.get('/items', (_req, res) => {
      res.json(CATALOGUE);
    });

    app.post('/orders', async (req, res) => {
      try {
        const event = await placeOrder(db, req.body ?? {});
        const { orderId, customer, itemName, quantity } = event.data;
        log.info(
          `order saved + OrderPlaced in outbox (one transaction): ${customer}, ${quantity} x ${itemName}` +
            ` corr=${short(event.correlationId)}`,
        );
        // We answer now. Stock, payment, shipping and notifications happen later.
        res.status(201).json({ orderId, correlationId: event.correlationId, status: 'PLACED' });
      } catch (error) {
        if (!(error instanceof InvalidOrderError)) throw error;
        res.status(400).json({ error: error.message });
      }
    });

    app.get('/orders/:orderId', async (req, res) => {
      const { rows } = await db.query('SELECT * FROM orders WHERE order_id::text = $1', [req.params.orderId]);
      if (rows[0]) res.json(rows[0]);
      else res.status(404).json({ error: 'order not found' });
    });

    if (process.env.DEMO_MODE === 'true') {
      app.post('/demo/crash-before-publish', (_req, res) => {
        armCrash();
        res.json({ armed: true });
      });
    }
  },
});
