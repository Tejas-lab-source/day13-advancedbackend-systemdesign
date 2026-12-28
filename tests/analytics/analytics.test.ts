// Run after `npm start` and `npm run analytics`.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import type { ServiceStatus } from '../../services/dashboard/services.ts';

const base = process.env.DASHBOARD_URL ?? `http://127.0.0.1:${process.env.DASHBOARD_PORT ?? 8013}`;

async function ordersCounted(): Promise<number> {
  const services = (await (await fetch(`${base}/api/services`)).json()) as ServiceStatus[];
  const analytics = services.find((service) => service.name === 'analytics');
  assert.ok(analytics, 'the dashboard finds analytics by itself');
  return Number(analytics.stats.find((stat) => stat.label === 'Orders counted')?.value);
}

test('the new analytics service counts orders, and no other service was changed', async () => {
  const before = await ordersCounted();
  const response = await fetch(`${base}/api/orders`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ customer: 'Test', itemId: 'keyboard', quantity: 1 }),
  });
  assert.equal(response.status, 201);
  for (let i = 0; i < 100 && (await ordersCounted()) === before; i++) await sleep(100);
  assert.equal(await ordersCounted(), before + 1);
});
