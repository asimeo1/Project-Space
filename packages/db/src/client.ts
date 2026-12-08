import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import pg from "pg";
import * as schema from "./schema/index.js";

const { Pool } = pg;

export type DbSchema = typeof schema;
export type Database = NodePgDatabase<DbSchema>;

export type CreateDbOptions = {
  connectionString: string;
  /** Defaults to 10. */
  max?: number;
  idleTimeoutMillis?: number;
  connectionTimeoutMillis?: number;
  applicationName?: string;
};

export type DbHandle = {
  db: Database;
  pool: pg.Pool;
  /** End pool; safe to call multiple times. */
  close: () => Promise<void>;
};

/**
 * Create a pooled Drizzle client. Import from `@retro-social/db/client` only in
 * server processes (api/worker/migrate/seed/tests) — never from `apps/web` or sandbox.
 */
export function createDb(options: CreateDbOptions): DbHandle {
  const pool = new Pool({
    connectionString: options.connectionString,
    max: options.max ?? 10,
    idleTimeoutMillis: options.idleTimeoutMillis ?? 30_000,
    connectionTimeoutMillis: options.connectionTimeoutMillis ?? 10_000,
    application_name: options.applicationName ?? "retro-social",
  });

  const db = drizzle(pool, { schema });

  let closed = false;
  const close = async () => {
    if (closed) return;
    closed = true;
    await pool.end();
  };

  return { db, pool, close };
}
