import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import pg from "pg";
import * as schema from "./schema/index.js";
import { resolvePostgresTlsConfig, type PostgresTlsOptions } from "./tls.js";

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
  /** Optional verified TLS configuration (e.g. custom Root CA PEM for hosted Supabase). */
  tls?: PostgresTlsOptions;
};

export type DbHandle = {
  db: Database;
  pool: pg.Pool;
  /** End pool; safe to call multiple times. */
  close: () => Promise<void>;
};

/**
 * Create a pooled Drizzle client. Import from `@retro-social/db/client` ONLY in
 * server processes (`apps/api`, `apps/worker`, CLI scripts, server integration tests) —
 * never from `apps/web`, `apps/sandbox-renderer`, or browser-shared packages.
 */
export function createDb(options: CreateDbOptions): DbHandle {
  const ssl = resolvePostgresTlsConfig(options.connectionString, options.tls);
  const pool = new Pool({
    connectionString: options.connectionString,
    max: options.max ?? 10,
    idleTimeoutMillis: options.idleTimeoutMillis ?? 30_000,
    connectionTimeoutMillis: options.connectionTimeoutMillis ?? 10_000,
    application_name: options.applicationName ?? "retro-social",
    options: "-c search_path=app,pg_catalog",
    ...(ssl ? { ssl } : {}),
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

export { checkDatabaseHealth } from "./health.js";
export { withTransaction, type Tx } from "./tx.js";
export {
  consumeAccountToken,
  type AccountTokenPurpose,
  type ConsumedAccountToken,
  type ConsumeAccountTokenOptions,
} from "./tokens.js";
export { recordAuditLog, recordSecurityEvent, enqueueOutboxEvent } from "./events.js";
export { resolvePostgresTlsConfig, type PostgresTlsOptions } from "./tls.js";
