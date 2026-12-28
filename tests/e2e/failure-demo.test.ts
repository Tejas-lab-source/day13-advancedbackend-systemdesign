// Runs against the real stack: first `docker compose up --build -d --wait`, then `npm run test:e2e`.
// It stops and kills real containers, through the same API the dashboard buttons use.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import type { DemoState } from '../../services/dashboard/demo.ts';
import type { Trace } from '../../services/dashboard/traces.ts';

const base = process.env.DASHBOARD_URL ?? `http://127.0.0.1:${process.env.DASHBOARD_PORT ?? 8013}`;
const get = async <T>(path: string) => (await (await fetch(base + path)).json()) as T;
const post = (path: string, body: unknown = {}) =>
  fetch(base + path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });

async function waitFor<T>(what: string, check: () => Promise<T | undefined | false>): Promise<T> {
  for (const deadline = Date.now() + 60_000; Date.now() < deadline; await sleep(200)) {
    const result = await check();
    if (result) return result;
  }
  throw new Error(`timed out waiting for: ${what}`);
}

const traceWith = (correlationId: string, ready: (trace: Trace) => boolean) =>
  waitFor('the trace', async () =>
    (await get<Trace[]>('/api/traces')).find((trace) => trace.correlationId === correlationId && ready(trace)));

async function placeOrder(itemId: string) {
  const response = await post('/api/orders', { customer: 'Test', itemId, quantity: 1 });
  assert.equal(response.status, 201);
  return ((await response.json()) as { correlationId: string }).correlationId;
}

async function runDemo(name: string) {
  assert.equal((await post(`/api/demo/${name}`)).status, 202);
  const demo = await waitFor('the demo to finish', async () => {
    const state = await get<DemoState>('/api/demo');
    return state.status !== 'running' && state;
  });
  assert.equal(demo.status, 'passed', JSON.stringify(demo.steps, null, 2));
}

const types = (trace: Trace) => trace.events.map((event) => event.type);
const notified = (trace: Trace) => trace.work.some((work) => work.service === 'notifications');

test('a normal order: 4 events, one correlation id, and a duplicate is skipped', async () => {
  const trace = await traceWith(await placeOrder('keyboard'), notified);
  assert.deepEqual(types(trace), ['OrderPlaced', 'StockReserved', 'PaymentCompleted', 'OrderShipped']);

  assert.equal((await post(`/api/events/${trace.events[0]!.eventId}/resend`)).status, 200);
  const after = await traceWith(trace.correlationId, (t) => t.work.some((work) => work.outcome === 'duplicate'));
  assert.equal(after.events.length, 4, 'the duplicate must not start the pipeline again');
});

test('a failed payment stops the pipeline and the customer is told', async () => {
  const trace = await traceWith(await placeOrder('laptop'), notified);
  assert.deepEqual(types(trace), ['OrderPlaced', 'StockReserved', 'PaymentFailed']);
});

test('no stock stops the pipeline and the customer is told', async () => {
  const trace = await traceWith(await placeOrder('poster'), notified);
  assert.deepEqual(types(trace), ['OrderPlaced', 'StockRejected']);
});

test('FAILURE DEMO 1: notifications down, 3 orders succeed, then it catches up', () => runDemo('catch-up'));
test('FAILURE DEMO 2: order service killed between save and send, the outbox still sends', () => runDemo('crash'));
