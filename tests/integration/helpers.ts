import { randomUUID } from 'node:crypto';
import { Connection } from 'rabbitmq-client';
import { connectDb, createTables, type Db } from '../../services/shared/db.ts';
import { createEvent, type EventData, type EventType } from '../../services/shared/events.ts';

export const databaseUrl = (user: string, database = user) =>
  `postgres://${user}:${process.env.SERVICE_DB_PASSWORD}@${process.env.POSTGRES_HOST}:5432/${database}`;

/** Opens the real database of one service, with empty tables. Each test file uses a different service. */
export async function openDb(service: string): Promise<Db> {
  const db = connectDb(databaseUrl(service));
  await db.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public');
  await createTables(db, new URL(`../../services/${service}/schema.sql`, import.meta.url));
  return db;
}

export const openBroker = () => new Connection(process.env.RABBITMQ_URL!);

export function orderEvent<T extends EventType>(type: T, changes: Partial<EventData[T]> = {}) {
  const data = {
    orderId: randomUUID(), customer: 'Asha', itemId: 'keyboard', itemName: 'Keyboard', quantity: 1, amountPaise: 250_000,
    ...changes,
  } as EventData[T];
  return createEvent({ type, data, producer: 'test', correlationId: randomUUID() });
}

export async function rowCount(db: Db, table: string) {
  const { rows } = await db.query(`SELECT count(*)::int AS n FROM ${table}`);
  return rows[0].n as number;
}

export async function waitFor(what: string, check: () => Promise<boolean> | boolean, timeoutMs = 20_000) {
  const deadline = Date.now() + timeoutMs;
  while (!(await check())) {
    if (Date.now() > deadline) throw new Error(`timed out waiting for: ${what}`);
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
}
