import { count, runService } from '../shared/service.ts';
import { handlers } from './handlers.ts';

await runService({
  name: 'notifications',
  schema: new URL('./schema.sql', import.meta.url),
  handlers,
  stats: async (db) => [
    { label: 'Messages sent (simulated)', value: await count(db, 'SELECT count(*) FROM messages') },
  ],
});
