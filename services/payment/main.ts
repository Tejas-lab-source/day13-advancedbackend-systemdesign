import { count, runService } from '../shared/service.ts';
import { handlers } from './handlers.ts';

await runService({
  name: 'payment',
  schema: new URL('./schema.sql', import.meta.url),
  handlers,
  stats: async (db) => [
    { label: 'Paid', value: await count(db, "SELECT count(*) FROM payments WHERE status = 'COMPLETED'") },
    { label: 'Failed', value: await count(db, "SELECT count(*) FROM payments WHERE status = 'FAILED'") },
  ],
});
