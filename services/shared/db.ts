import { readFile } from 'node:fs/promises';
import pg from 'pg';

export type Db = pg.Pool;
export type Transaction = pg.PoolClient;

export function connectDb(url: string): Db {
  const db = new pg.Pool({ connectionString: url, max: 5 });
  // Without this listener, a lost idle connection would crash the whole process.
  db.on('error', () => {});
  return db;
}

/** Runs `work` so that everything in it is saved together, or nothing is. */
export async function inTransaction<T>(db: Db, work: (tx: Transaction) => Promise<T>): Promise<T> {
  const tx = await db.connect();
  let failure: Error | undefined;
  try {
    await tx.query('BEGIN');
    const result = await work(tx);
    await tx.query('COMMIT');
    return result;
  } catch (error) {
    failure = error as Error;
    await tx.query('ROLLBACK').catch(() => {});
    throw error;
  } finally {
    // After a failure we throw the connection away, in case it is broken.
    tx.release(failure);
  }
}

/** Each service creates its own tables, plus its own copy of the two messaging tables. */
export async function createTables(db: Db, serviceSchema: URL) {
  await db.query(await readFile(new URL('./messaging.sql', import.meta.url), 'utf8'));
  await db.query(await readFile(serviceSchema, 'utf8'));
}
