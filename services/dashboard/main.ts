// The dashboard is a viewer and a remote control for the demo. It is not part of the business flow:
// if you stop it, orders that are already placed still finish.
import { once } from 'node:events';
import { fileURLToPath } from 'node:url';
import express, { type Response } from 'express';
import { ConsumerStatus } from 'rabbitmq-client';
import { connectBroker, createPublisher, EVENTS, type HandledReport, TELEMETRY } from '../shared/broker.ts';
import { connectDb } from '../shared/db.ts';
import { readEvent } from '../shared/events.ts';
import { createLogger, short } from '../shared/log.ts';
import { requireEnv } from '../shared/service.ts';
import { readFile } from 'node:fs/promises';
import { createDemoRunner } from './demo.ts';
import { switchContainer } from './docker.ts';
import { getServices } from './services.ts';
import { getEvent, getTraces, saveAccepted, saveEvent, saveWork } from './traces.ts';

const project = requireEnv('COMPOSE_PROJECT');
const ORDERS_URL = 'http://orders:3000';
const log = createLogger('dashboard');

const db = connectDb(requireEnv('DATABASE_URL'));
await db.query(await readFile(new URL('./schema.sql', import.meta.url), 'utf8'));
const rabbit = connectBroker(requireEnv('RABBITMQ_URL'), 'dashboard', log);
const publisher = createPublisher(rabbit);

// ---- Live updates to the browser (Server-Sent Events: a one-way stream over normal HTTP) ----
const browsers = new Set<Response>();
const push = (kind: string, data: unknown) => {
  for (const browser of browsers) browser.write(`event: ${kind}\ndata: ${JSON.stringify(data)}\n\n`);
};

// ---- Listen to every event and every report ----
const consumer = rabbit.createConsumer(
  {
    queue: 'dashboard',
    queueOptions: { durable: true, arguments: { 'x-queue-type': 'quorum' } },
    exchanges: [EVENTS, TELEMETRY],
    queueBindings: [
      { exchange: EVENTS.exchange, routingKey: '#' }, // "#" means every event
      { exchange: TELEMETRY.exchange },
    ],
    qos: { prefetchCount: 1 },
    concurrency: 1,
  },
  async (message) => {
    try {
      if (message.exchange === EVENTS.exchange) {
        const event = readEvent(message.body);
        await saveEvent(db, event, String(message.headers?.publishedAt ?? event.occurredAt));
        push('activity', { kind: 'published', service: event.producer, eventType: event.type, id: event.eventId });
      } else {
        const report = message.body as HandledReport;
        await saveWork(db, report);
        push('activity', { kind: report.outcome, service: report.service, eventType: report.eventType, id: report.eventId });
      }
      return ConsumerStatus.ACK;
    } catch (error) {
      log.error('could not record a message', error);
      return ConsumerStatus.DROP;
    }
  },
);
consumer.on('error', (error) => log.error('consumer', error));
await once(consumer, 'ready');

// ---- Actions ----
async function placeOrder(input: unknown) {
  const response = await fetch(`${ORDERS_URL}/orders`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(input),
    signal: AbortSignal.timeout(5000),
  });
  const body = (await response.json()) as { orderId: string; correlationId: string; error?: string };
  if (response.ok) await saveAccepted(db, body.correlationId, body.orderId);
  push('activity', { kind: 'accepted', service: 'orders', eventType: null, id: body.correlationId ?? '' });
  return { status: response.status, body };
}

const demo = createDemoRunner({
  services: () => getServices(project, rabbit),
  switchService: (name, action) => switchContainer(project, name, action),
  placeOrder: async (customer) => {
    const { status, body } = await placeOrder({ customer, itemId: 'keyboard', quantity: 1 });
    if (status !== 201) throw new Error(`order was not accepted: ${body.error}`);
    return body;
  },
  armCrash: async () => {
    const response = await fetch(`${ORDERS_URL}/demo/crash-before-publish`, { method: 'POST' });
    if (!response.ok) throw new Error('DEMO_MODE is off in the order service');
  },
  traces: (correlationIds) => getTraces(db, { correlationIds }),
  onChange: (state) => push('demo', state),
  log,
  pauseMs: Number(process.env.DEMO_PAUSE_MS ?? 2500),
});

// ---- HTTP API ----
const app = express();
app.use(express.json());
// Other websites open in your browser cannot send JSON to us without permission.
// So this check stops them from pressing the stop buttons.
app.use('/api', (req, res, next) => {
  if (req.method === 'POST' && !req.is('application/json')) res.status(415).json({ error: 'send JSON' });
  else next();
});

app.get('/health', (_req, res) => void res.json({ service: 'dashboard', brokerConnected: rabbit.ready }));
app.get('/api/services', async (_req, res) => void res.json(await getServices(project, rabbit)));
app.get('/api/traces', async (_req, res) => void res.json(await getTraces(db, { limit: 12 })));
app.get('/api/demo', (_req, res) => void res.json(demo.state()));

app.get('/api/items', async (_req, res) => {
  try {
    res.json(await (await fetch(`${ORDERS_URL}/items`, { signal: AbortSignal.timeout(2000) })).json());
  } catch {
    res.status(503).json({ error: 'The order service is down' });
  }
});

app.post('/api/orders', async (req, res) => {
  try {
    const { status, body } = await placeOrder(req.body);
    res.status(status).json(body);
  } catch {
    res.status(503).json({ error: 'The order service is down' });
  }
});

app.post('/api/services/:name/:action', async (req, res) => {
  const { name, action } = req.params;
  if (action !== 'start' && action !== 'stop') return void res.status(404).json({ error: 'use start or stop' });
  if (demo.state().status === 'running') return void res.status(409).json({ error: 'A demo is running' });
  await switchContainer(project, name, action);
  res.json({ ok: true });
});

app.post('/api/demo/:name', (req, res) => {
  const { name } = req.params;
  if (name !== 'catch-up' && name !== 'crash') return void res.status(404).json({ error: 'unknown demo' });
  if (!demo.start(name)) return void res.status(409).json({ error: 'A demo is already running' });
  res.status(202).json({ started: name });
});

/** Sends the same event again, with the same event id, to show that consumers skip duplicates. */
app.post('/api/events/:eventId/resend', async (req, res) => {
  const event = await getEvent(db, req.params.eventId);
  if (!event) return void res.status(404).json({ error: 'event not found' });
  await publisher.publishEvent(event);
  log.info(`DEMO: sent ${event.type} a second time, corr=${short(event.correlationId)}`);
  res.json({ ok: true });
});

app.get('/api/live', (req, res) => {
  res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache' });
  res.write(`event: demo\ndata: ${JSON.stringify(demo.state())}\n\n`);
  browsers.add(res);
  req.on('close', () => browsers.delete(res));
});

app.use(express.static(fileURLToPath(new URL('../../web/dist', import.meta.url))));
app.listen(3000, () => log.info('ready'));

const shutDown = async () => {
  await consumer.close();
  process.exit(0);
};
process.once('SIGTERM', shutDown);
process.once('SIGINT', shutDown);

// Refresh the status cards about once a second while somebody is watching.
for (;;) {
  if (browsers.size > 0) {
    await getServices(project, rabbit).then(
      (services) => push('services', services),
      (error) => log.error('status check', error),
    );
  }
  await new Promise((resolve) => setTimeout(resolve, 700));
}
