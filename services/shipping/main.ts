import { count, runService } from '../shared/service.ts';
import { handlers } from './handlers.ts';

await runService({
  name: 'shipping',
  schema: new URL('./schema.sql', import.meta.url),
  handlers,
  stats: async (db) => [{ label: 'Shipped', value: await count(db, 'SELECT count(*) FROM shipments') }],
});
