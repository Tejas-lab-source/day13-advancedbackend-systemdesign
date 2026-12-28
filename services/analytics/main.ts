import { runService } from '../shared/service.ts';
import { handlers } from './handlers.ts';

await runService({
  name: 'analytics',
  schema: new URL('./schema.sql', import.meta.url),
  handlers,
  stats: async (db) => {
    const { rows } = await db.query<{ name: string; value: string }>('SELECT name, value FROM totals');
    const total = (name: string) => Number(rows.find((row) => row.name === name)?.value ?? 0);
    return [
      { label: 'Orders counted', value: total('orders') },
      { label: 'Revenue', value: `₹${(total('revenue_paise') / 100).toLocaleString('en-IN')}` },
    ];
  },
});
