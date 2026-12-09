import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import path from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";
import { verifyConnectedDatabaseIdentity, type VerifyIdentityOptions } from "./db-guard.js";
import * as schema from "./schema/index.js";
import { resolvePostgresTlsConfig, type PostgresTlsOptions } from "./tls.js";

const { Pool } = pg;

const here = path.dirname(fileURLToPath(import.meta.url));
export const MIGRATIONS_FOLDER = path.resolve(here, "../migrations");

/**
 * Stable application-specific PostgreSQL session advisory lock keys (P1B-03, REV1-04).
 * ASCII hex: "RSDB" (0x52534442) and "MIGR" (0x4d494752).
 */
export const MIGRATION_ADVISORY_LOCK_KEY_1 = 0x52534442;
export const MIGRATION_ADVISORY_LOCK_KEY_2 = 0x4d494752;

export class MigrationLockTimeoutError extends Error {
  readonly code = "MIGRATION_LOCK_TIMEOUT";
  constructor(timeoutMs: number) {
    super(
      `Could not acquire PostgreSQL migration advisory lock within ${timeoutMs}ms; another migration or reset runner holds the lock`,
    );
    this.name = "MigrationLockTimeoutError";
  }
}

export interface MigrationIdentityExpectation extends VerifyIdentityOptions {
  expectedDatabase: string;
  allowedRolePattern: RegExp;
}

export interface ApplyMigrationsOptions {
  /** Maximum milliseconds to wait for advisory lock acquisition. Default: 30_000. Set 0 for immediate fail on contention. */
  lockTimeoutMs?: number;
  /** Polling interval between pg_try_advisory_lock attempts. Default: 100ms. */
  pollIntervalMs?: number;
  /** Override migrations directory (primarily for failure/recovery tests). */
  migrationsFolder?: string;
  /** Optional live PostgreSQL identity verification executed on the pinned client BEFORE DDL. */
  verifyIdentity?: MigrationIdentityExpectation;
  /** Optional verified TLS configuration (e.g. custom Root CA PEM for hosted Supabase). */
  tls?: PostgresTlsOptions;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Acquire the migration/reset session advisory lock on an already-pinned `PoolClient`.
 * Uses bounded polling via `pg_try_advisory_lock` and throws `MigrationLockTimeoutError` on timeout.
 */
export async function acquireMigrationAdvisoryLock(
  client: pg.PoolClient,
  options: Pick<ApplyMigrationsOptions, "lockTimeoutMs" | "pollIntervalMs"> = {},
): Promise<void> {
  const lockTimeoutMs = options.lockTimeoutMs ?? 30_000;
  const pollIntervalMs = Math.max(10, options.pollIntervalMs ?? 100);
  const deadline = Date.now() + lockTimeoutMs;

  while (true) {
    const res = await client.query<{ acquired: boolean }>(
      `SELECT pg_try_advisory_lock($1::int, $2::int) AS acquired`,
      [MIGRATION_ADVISORY_LOCK_KEY_1, MIGRATION_ADVISORY_LOCK_KEY_2],
    );
    if (res.rows[0]?.acquired === true) {
      return;
    }
    if (Date.now() >= deadline) {
      throw new MigrationLockTimeoutError(lockTimeoutMs);
    }
    await sleep(Math.min(pollIntervalMs, Math.max(1, deadline - Date.now())));
  }
}

/**
 * Best-effort release of the migration/reset session advisory lock on the pinned `PoolClient`.
 */
export async function releaseMigrationAdvisoryLock(client: pg.PoolClient): Promise<void> {
  try {
    await client.query(`SELECT pg_advisory_unlock($1::int, $2::int)`, [
      MIGRATION_ADVISORY_LOCK_KEY_1,
      MIGRATION_ADVISORY_LOCK_KEY_2,
    ]);
  } catch {
    // Disconnecting the pinned session also causes PostgreSQL to release session advisory locks.
  }
}

/**
 * Apply migrations directly on an ALREADY-LOCKED pinned `PoolClient` without opening a second
 * connection or attempting to reacquire the advisory lock (prevents lock-reacquisition deadlocks
 * during coordinated reset-and-rebuild operations).
 */
export async function applyMigrationsOnLockedClient(
  client: pg.PoolClient,
  migrationsFolder: string = MIGRATIONS_FOLDER,
): Promise<void> {
  const db = drizzle(client, { schema });
  await migrate(db, { migrationsFolder });
}

/**
 * Apply committed migrations under a pinned PostgreSQL session advisory lock (P1B-03, REV1-04).
 *
 * - Acquires one dedicated PoolClient inside try/finally so pool cleanup ALWAYS runs even if
 *   `pool.connect()` fails.
 * - Optionally verifies live PostgreSQL connected identity on the pinned client BEFORE DDL.
 * - Executes lock acquisition, migration DDL, and unlock on the exact same backend session.
 * - Intended for CLI / CI — never automatic production app startup.
 */
export async function applyMigrations(
  connectionString: string,
  options: ApplyMigrationsOptions = {},
): Promise<void> {
  const migrationsFolder = options.migrationsFolder ?? MIGRATIONS_FOLDER;
  const ssl = resolvePostgresTlsConfig(connectionString, options.tls);

  const pool = new Pool({
    connectionString,
    max: 1,
    application_name: "retro-social-migrate",
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 10_000,
    ...(ssl ? { ssl } : {}),
  });

  let client: pg.PoolClient | undefined;
  let lockAcquired = false;

  try {
    client = await pool.connect();

    if (options.verifyIdentity) {
      await verifyConnectedDatabaseIdentity(
        client,
        options.verifyIdentity.expectedDatabase,
        options.verifyIdentity.allowedRolePattern,
        { allowSuperuser: options.verifyIdentity.allowSuperuser },
      );
    }

    await acquireMigrationAdvisoryLock(client, options);
    lockAcquired = true;

    await applyMigrationsOnLockedClient(client, migrationsFolder);
  } finally {
    if (client && lockAcquired) {
      await releaseMigrationAdvisoryLock(client);
    }
    if (client) {
      client.release(true);
    }
    await pool.end();
  }
}
