// The start-up code every service shares: database, broker, outbox relay, consumer, health check.
import { once } from 'node:events';
import express, { type Express } from 'express';
import { connectBroker, createPublisher } from './broker.ts';
import { declareDeadLetterQueue, type Handlers, startConsumer } from './consumer.ts';
import { connectDb, createTables, type Db } from './db.ts';
import { createLogger, type Logger } from './log.ts';
import { startOutboxRelay } from './outbox.ts';

export interface Stat {
  label: string;
  value: number | string;
}

export function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Missing environment variable ${name}`);
  return value;
}

export async function runService(options: {
  name: string;
  schema: URL;
  handlers: Handlers;
  /** Key numbers for the dashboard. The dashboard asks for them over HTTP; it never reads our tables. */
  stats: (db: Db) => Promise<Stat[]>;
  routes?: (app: Express, db: Db, log: Logger) => void;
  beforePublish?: () => Promise<void>;
}) {
  const { name, handlers } = options;
  const log = createLogger(name);
  const db = connectDb(requireEnv('DATABASE_URL'));
  await createTables(db, options.schema);

  const rabbit = connectBroker(requireEnv('RABBITMQ_URL'), name, log);
  const publisher = createPublisher(rabbit);
  await declareDeadLetterQueue(rabbit, name);
  const consumer = startConsumer({
    rabbit,
    db,
    service: name,
    handlers,
    log,
    simulatedWorkMs: Number(process.env.SIMULATED_WORK_MS ?? 0),
    reportHandled: publisher.reportHandled,
  });
  await once(consumer, 'ready');

  const stopRelay = startOutboxRelay({
    db,
    log,
    publish: publisher.publishEvent,
    pollMs: Number(process.env.OUTBOX_POLL_MS ?? 250),
    beforePublish: options.beforePublish,
  });

  const app = express();
  app.use(express.json());
  // HTTP opens only after our queue exists. So "healthy" also means "no event can miss us".
  app.get('/health', async (_req, res) => {
    const databaseOk = await db.query('SELECT 1').then(() => true, () => false);
    res.status(databaseOk ? 200 : 503).json({ service: name, databaseOk });
  });
  app.get('/stats', async (_req, res) => {
    const { rows } = await db.query<{ n: number }>(
      'SELECT coalesce(sum(duplicates_skipped), 0)::int AS n FROM processed_events',
    );
    res.json({ stats: await options.stats(db), duplicatesSkipped: rows[0]?.n ?? 0 });
  });
  options.routes?.(app, db, log);
  const server = app.listen(Number(process.env.PORT ?? 3000));
  await once(server, 'listening');
  log.info(`ready. Listening for: ${Object.keys(handlers).join(', ')}`);

  const shutDown = async () => {
    log.info('stopping: finishing the current message first');
    await consumer.close();
    await stopRelay();
    await publisher.close();
    await rabbit.close();
    process.exit(0);
  };
  process.once('SIGTERM', shutDown);
  process.once('SIGINT', shutDown);
}

/** Small helper for the stats queries. */
export async function count(db: Db, sql: string): Promise<number> {
  const { rows } = await db.query<{ n: number }>(`SELECT coalesce((${sql}), 0)::int AS n`);
  return rows[0]?.n ?? 0;
}
