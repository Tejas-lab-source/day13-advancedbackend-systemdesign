import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildTimeline, outcome } from '../../web/src/timeline.ts';

const time = (second: number) => new Date(Date.UTC(2026, 0, 1, 0, 0, second)).toISOString();
const placed = {
  eventId: 'e1', type: 'OrderPlaced', version: 2, producer: 'orders',
  occurredAt: time(0), publishedAt: time(8),
  data: { customer: 'Asha', itemName: 'Keyboard', quantity: 1 },
};
const handled = {
  service: 'inventory', eventId: 'e1', eventType: 'OrderPlaced',
  startedAt: time(9), finishedAt: time(10), outcome: 'handled' as const,
};

test('shows the outbox wait, the queue wait and the work', () => {
  const { rows, totalMs } = buildTimeline({ events: [placed], work: [handled] });
  assert.equal(totalMs, 10_000);
  assert.deepEqual(rows.map((row) => row.service), ['orders', 'inventory']);
  assert.deepEqual(
    rows.flatMap((row) => row.bars.map((bar) => [bar.kind, bar.startMs, bar.endMs])),
    [['outbox', 0, 8000], ['queue', 8000, 9000], ['work', 9000, 10_000]],
  );
});

test('a skipped duplicate adds no bar', () => {
  const again = { ...handled, finishedAt: time(60), outcome: 'duplicate' as const };
  assert.equal(buildTimeline({ events: [placed], work: [handled, again] }).totalMs, 10_000);
});

test('an order with no events yet is shown as saved, not sent', () => {
  assert.deepEqual(buildTimeline({ events: [], work: [] }), { rows: [], totalMs: 0 });
  assert.match(outcome({ events: [] }).text, /not sent/);
});
