// Turns one trace into rows of bars. Pure function: no React, so it is easy to test.
import type { Trace } from './api.ts';

export interface Bar {
  kind: 'outbox' | 'queue' | 'work';
  label: string;
  startMs: number; // milliseconds after the order was saved
  endMs: number;
}
export interface Row {
  service: string;
  bars: Bar[];
}

export function buildTimeline(trace: Pick<Trace, 'events' | 'work'>): { rows: Row[]; totalMs: number } {
  if (trace.events.length === 0) return { rows: [], totalMs: 0 };
  const zero = Math.min(...trace.events.map((event) => Date.parse(event.occurredAt)));
  const at = (time: string) => Math.max(0, Date.parse(time) - zero);
  const rows = new Map<string, Row>();
  const add = (service: string, bar: Bar) => {
    if (!rows.has(service)) rows.set(service, { service, bars: [] });
    rows.get(service)!.bars.push(bar);
  };

  for (const event of trace.events) {
    // Saved in the database, but not sent to the broker yet.
    add(event.producer, {
      kind: 'outbox',
      label: `${event.type} waited in the outbox`,
      startMs: at(event.occurredAt),
      endMs: at(event.publishedAt),
    });
    for (const work of trace.work) {
      // A skipped duplicate did no work, so it gets no bar.
      if (work.eventId !== event.eventId || work.outcome === 'duplicate') continue;
      add(work.service, {
        kind: 'queue',
        label: `${event.type} waited in the queue`,
        startMs: at(event.publishedAt),
        endMs: at(work.startedAt),
      });
      add(work.service, {
        kind: 'work',
        label: `handled ${event.type}`,
        startMs: at(work.startedAt),
        endMs: at(work.finishedAt),
      });
    }
  }
  const totalMs = Math.max(1, ...[...rows.values()].flatMap((row) => row.bars.map((bar) => bar.endMs)));
  return { rows: [...rows.values()], totalMs };
}

export function outcome(trace: Pick<Trace, 'events'>): { text: string; tone: 'good' | 'bad' | 'busy' } {
  const has = (type: string) => trace.events.some((event) => event.type === type);
  if (has('OrderShipped')) return { text: 'Shipped', tone: 'good' };
  if (has('PaymentFailed')) return { text: 'Payment failed', tone: 'bad' };
  if (has('StockRejected')) return { text: 'Out of stock', tone: 'bad' };
  if (has('PaymentCompleted')) return { text: 'Paid', tone: 'busy' };
  if (has('StockReserved')) return { text: 'Stock reserved', tone: 'busy' };
  if (has('OrderPlaced')) return { text: 'Placed', tone: 'busy' };
  return { text: 'Saved, event not sent yet', tone: 'busy' };
}
