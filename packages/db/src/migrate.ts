import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import path from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";
import * as schema from "./schema/index.js";

const { Pool } = pg;

const here = path.dirname(fileURLToPath(import.meta.url));
export const MIGRATIONS_FOLDER = path.resolve(here, "../migrations");

/**
 * Stable application-specific PostgreSQL session advisory lock keys (P1B-03).
 * ASCII hex: "RSDB" (0x52534442) and "MIGR" (0x4d494752).
 */
export const MIGRATION_ADVISORY_LOCK_KEY_1 = 0x52534442;
export const MIGRATION_ADVISORY_LOCK_KEY_2 = 0x4d494752;

export class MigrationLockTimeoutError extends Error {
  readonly code = "MIGRATION_LOCK_TIMEOUT";
  constructor(timeoutMs: number) {
    super(
      `Could not acquire PostgreSQL migration advisory lock within ${timeoutMs}ms; another migration runner holds the lock`,
    );
    this.name = "MigrationLockTimeoutError";
  }
}

export interface ApplyMigrationsOptions {
  /** Maximum milliseconds to wait for advisory lock acquisition. Default: 30_000. Set 0 for immediate fail on contention. */
  lockTimeoutMs?: number;
  /** Polling interval between pg_try_advisory_lock attempts. Default: 100ms. */
  pollIntervalMs?: number;
  /** Override migrations directory (primarily for failure/recovery tests). */
  migrationsFolder?: string;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Apply committed migrations under a pinned PostgreSQL session advisory lock (P1B-03).
 *
 * - Acquires one dedicated PoolClient so lock acquisition, migration DDL, and unlock
 *   all execute on the exact same PostgreSQL backend session.
 * - Uses bounded waiting via pg_try_advisory_lock and throws MigrationLockTimeoutError
 *   on contention timeout.
 * - Always releases the lock in finally; abrupt process termination also causes
 *   PostgreSQL to automatically release session advisory locks on disconnect.
 * - Intended for CLI / CI — never automatic production app startup.
 */
export async function applyMigrations(
  connectionString: string,
  options: ApplyMigrationsOptions = {},
): Promise<void> {
  const lockTimeoutMs = options.lockTimeoutMs ?? 30_000;
  const pollIntervalMs = Math.max(10, options.pollIntervalMs ?? 100);
  const migrationsFolder = options.migrationsFolder ?? MIGRATIONS_FOLDER;

  const pool = new Pool({
    connectionString,
    max: 1,
    application_name: "retro-social-migrate",
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 10_000,
  });

  const client = await pool.connect();
  let lockAcquired = false;

  try {
    const deadline = Date.now() + lockTimeoutMs;
    while (!lockAcquired) {
      const res = await client.query<{ acquired: boolean }>(
        `SELECT pg_try_advisory_lock($1::int, $2::int) AS acquired`,
        [MIGRATION_ADVISORY_LOCK_KEY_1, MIGRATION_ADVISORY_LOCK_KEY_2],
      );
      if (res.rows[0]?.acquired === true) {
        lockAcquired = true;
        break;
      }
      if (Date.now() >= deadline) {
        throw new MigrationLockTimeoutError(lockTimeoutMs);
      }
      await sleep(Math.min(pollIntervalMs, Math.max(1, deadline - Date.now())));
    }

    // Bind Drizzle directly to the pinned PoolClient that owns the advisory lock.
    const db = drizzle(client, { schema });
    await migrate(db, { migrationsFolder });
  } finally {
    if (lockAcquired) {
      try {
        await client.query(`SELECT pg_advisory_unlock($1::int, $2::int)`, [
          MIGRATION_ADVISORY_LOCK_KEY_1,
          MIGRATION_ADVISORY_LOCK_KEY_2,
        ]);
      } catch {
        // Session termination below also releases any held advisory lock; do not mask migration error.
      }
    }
    client.release(true);
    await pool.end();
  }
}
