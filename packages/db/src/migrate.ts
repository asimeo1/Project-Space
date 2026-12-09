import { readMigrationFiles } from "drizzle-orm/migrator";
import path from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";
import {
  isHostedMigrationTarget,
  parsePostgresUrl,
  resolveMigrationExecutionPolicy,
  verifyConnectedDatabaseIdentity,
  type VerifyIdentityOptions,
} from "./db-guard.js";
import { buildPostgresPoolConfig, type PostgresTlsOptions } from "./tls.js";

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
  /** Optional environment object for policy & TLS resolution (defaults to process.env). */
  env?: NodeJS.ProcessEnv;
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

const CREATE_SCHEMA_IF_NOT_EXISTS_RE =
  /^\s*CREATE\s+SCHEMA\s+IF\s+NOT\s+EXISTS\s+"?([a-z_][a-z0-9_]*)"?\s*;?\s*$/i;

function stripLeadingSqlComments(statement: string): string {
  return statement
    .split("\n")
    .filter((line) => !line.trimStart().startsWith("--"))
    .join("\n")
    .trim();
}

async function schemaExists(client: pg.PoolClient, schemaName: string): Promise<boolean> {
  const res = await client.query<{ exists: boolean }>(
    `SELECT EXISTS (SELECT 1 FROM information_schema.schemata WHERE schema_name = $1) AS exists`,
    [schemaName],
  );
  return res.rows[0]?.exists === true;
}

/**
 * Synchronize the session `search_path` to the current schema state inside the migration
 * session/transaction:
 * - While `app.users` does not exist yet (legacy migrations `0000`..`0003`), pin
 *   `public, app, pg_catalog` so unqualified DDL targets `public` deterministically.
 * - Immediately once `app.users` exists (immediately after `0003` — BEFORE executing any
 *   subsequent migration `0004+` in the SAME batch — and on all future runs), pin
 *   `app, pg_catalog` strictly.
 */
async function syncMigrationSearchPath(client: pg.PoolClient): Promise<boolean> {
  const state = await client.query<{ has_app_users: boolean }>(
    `SELECT to_regclass('app.users') IS NOT NULL AS has_app_users`,
  );
  const hasAppUsers = state.rows[0]?.has_app_users === true;
  await client.query(
    hasAppUsers ? `SET search_path = app, pg_catalog` : `SET search_path = public, app, pg_catalog`,
  );
  return hasAppUsers;
}

/**
 * Apply migrations directly on an ALREADY-LOCKED pinned `PoolClient` without opening a second
 * connection or attempting to reacquire the advisory lock (prevents lock-reacquisition deadlocks
 * during coordinated reset-and-rebuild operations).
 *
 * Deterministic search_path & least-privilege schema handling (Phase 1B-S Stage A Rev 1 + P1BS-R1-01):
 * - Uses Drizzle's `readMigrationFiles` parser/hasher and exact `drizzle.__drizzle_migrations`
 *   metadata table format, while checking `information_schema.schemata` before executing
 *   `CREATE SCHEMA IF NOT EXISTS`. That allows a restricted `retro_migrator` role owning
 *   pre-provisioned `app` and `drizzle` schemas to execute all migrations with ZERO permanent
 *   database-wide `CREATE` privilege (PostgreSQL otherwise rejects `CREATE SCHEMA IF NOT EXISTS`
 *   when the caller lacks `CREATE ON DATABASE`, even if the schema already exists).
 * - Committed migrations 0000..0002 create/alter unqualified tables in `public`, and 0003
 *   atomically relocates all 26 tables from `public` into `app`.
 * - Calls `syncMigrationSearchPath(client)` before AND after EVERY pending migration inside the
 *   transaction so that in a fresh single-batch run of `0000 -> 0003 -> 0004+`, `search_path`
 *   switches immediately from `public, app, pg_catalog` to `app, pg_catalog` right after `0003`,
 *   BEFORE `0004` executes.
 */
export async function applyMigrationsOnLockedClient(
  client: pg.PoolClient,
  migrationsFolder: string = MIGRATIONS_FOLDER,
): Promise<void> {
  const migrations = readMigrationFiles({ migrationsFolder });

  if (!(await schemaExists(client, "drizzle"))) {
    await client.query(`CREATE SCHEMA IF NOT EXISTS "drizzle"`);
  }

  await client.query(`
    CREATE TABLE IF NOT EXISTS "drizzle"."__drizzle_migrations" (
      id SERIAL PRIMARY KEY,
      hash text NOT NULL,
      created_at bigint
    )
  `);

  await syncMigrationSearchPath(client);

  const lastRes = await client.query<{ id: number; hash: string; created_at: string }>(
    `SELECT id, hash, created_at FROM "drizzle"."__drizzle_migrations" ORDER BY created_at DESC LIMIT 1`,
  );
  const lastDbMigration = lastRes.rows[0];

  await client.query("BEGIN");
  try {
    for (const migration of migrations) {
      if (!lastDbMigration || Number(lastDbMigration.created_at) < migration.folderMillis) {
        // Re-evaluate search_path immediately before each pending migration so the transition
        // to `app, pg_catalog` takes effect right after 0003, before 0004+ in the same batch.
        await syncMigrationSearchPath(client);

        for (const stmt of migration.sql) {
          const cleaned = stripLeadingSqlComments(stmt);
          if (!cleaned) continue;

          const createSchemaMatch = CREATE_SCHEMA_IF_NOT_EXISTS_RE.exec(cleaned);
          if (createSchemaMatch?.[1] && (await schemaExists(client, createSchemaMatch[1]))) {
            // Pre-provisioned schema already exists; skip redundant CREATE SCHEMA IF NOT EXISTS
            // so restricted migrators do not require database-wide CREATE privilege.
            continue;
          }

          await client.query(stmt);
        }
        await client.query(
          `INSERT INTO "drizzle"."__drizzle_migrations" ("hash", "created_at") VALUES ($1, $2)`,
          [migration.hash, migration.folderMillis],
        );

        // Immediately sync search_path after completing this migration (e.g. immediately after 0003).
        await syncMigrationSearchPath(client);
      }
    }
    await client.query("COMMIT");
  } catch (err) {
    await client.query("ROLLBACK").catch(() => {});
    throw err;
  }

  await syncMigrationSearchPath(client);
}

/**
 * Apply committed migrations under a pinned PostgreSQL session advisory lock (P1B-03, REV1-04).
 *
 * - For hosted/non-loopback targets (or `APP_ENV=staging|production`), fails closed BEFORE
 *   connecting unless `verifyIdentity` with `strictMigratorPrivileges: true` is supplied AND
 *   passes `resolveMigrationExecutionPolicy(...)` (P1BS-R1-02).
 * - Acquires one dedicated PoolClient inside try/finally so pool cleanup ALWAYS runs even if
 *   `pool.connect()` fails.
 * - Verifies live PostgreSQL connected identity & privileges on the pinned client BEFORE DDL.
 * - Executes lock acquisition, migration DDL, and unlock on the exact same backend session.
 * - Intended for CLI / CI — never automatic production app startup.
 */
export async function applyMigrations(
  connectionString: string,
  options: ApplyMigrationsOptions = {},
): Promise<void> {
  const migrationsFolder = options.migrationsFolder ?? MIGRATIONS_FOLDER;
  const env = options.env ?? process.env;
  const target = parsePostgresUrl(connectionString);

  let effectiveVerifyIdentity: MigrationIdentityExpectation | undefined = options.verifyIdentity;

  if (isHostedMigrationTarget(target, env)) {
    const policy = resolveMigrationExecutionPolicy(connectionString, env, options.tls);
    if (
      !options.verifyIdentity ||
      options.verifyIdentity.strictMigratorPrivileges !== true ||
      options.verifyIdentity.allowSuperuser === true
    ) {
      throw new Error(
        `Refusing hosted migration without mandatory strict identity verification (target: ${target.redacted})`,
      );
    }
    if (options.verifyIdentity.expectedDatabase !== policy.verifyIdentity.expectedDatabase) {
      throw new Error(
        `Refusing hosted migration: verifyIdentity.expectedDatabase "${options.verifyIdentity.expectedDatabase}" does not match approved database "${policy.verifyIdentity.expectedDatabase}"`,
      );
    }
    if (
      options.verifyIdentity.allowedRolePattern.source !==
        policy.verifyIdentity.allowedRolePattern.source ||
      options.verifyIdentity.allowedRolePattern.flags !==
        policy.verifyIdentity.allowedRolePattern.flags
    ) {
      throw new Error(
        `Refusing hosted migration: verifyIdentity.allowedRolePattern "${options.verifyIdentity.allowedRolePattern}" does not match authoritative hosted migrator pattern "${policy.verifyIdentity.allowedRolePattern}"`,
      );
    }
    // Enforce the authoritative resolved hosted identity policy directly rather than trusting caller-supplied options.
    effectiveVerifyIdentity = policy.verifyIdentity;
  }

  const poolConfig = buildPostgresPoolConfig(
    connectionString,
    {
      max: 1,
      applicationName: "retro-social-migrate",
      idleTimeoutMillis: 30_000,
      connectionTimeoutMillis: 10_000,
      tls: options.tls,
    },
    env,
  );

  const pool = new Pool(poolConfig);

  let client: pg.PoolClient | undefined;
  let lockAcquired = false;

  try {
    client = await pool.connect();

    if (effectiveVerifyIdentity) {
      await verifyConnectedDatabaseIdentity(
        client,
        effectiveVerifyIdentity.expectedDatabase,
        effectiveVerifyIdentity.allowedRolePattern,
        {
          allowSuperuser: effectiveVerifyIdentity.allowSuperuser,
          strictMigratorPrivileges: effectiveVerifyIdentity.strictMigratorPrivileges,
        },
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
