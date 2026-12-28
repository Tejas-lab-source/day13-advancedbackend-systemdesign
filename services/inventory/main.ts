import { count, runService } from '../shared/service.ts';
import { handlers } from './handlers.ts';

await runService({
  name: 'inventory',
  schema: new URL('./schema.sql', import.meta.url),
  handlers,
  stats: async (db) => [{ label: 'Items reserved', value: await count(db, 'SELECT sum(reserved) FROM stock') }],
});
