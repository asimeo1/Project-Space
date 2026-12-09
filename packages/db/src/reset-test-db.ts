/**
 * DESTRUCTIVE: drops and recreates disposable test schemas (both `public` and
 * Drizzle's `drizzle` migration metadata schema) and cleanly reapplies migrations.
 *
 * Safeguards (P1B-01, P1B-02, REV1-04):
 * - Requires explicit TEST_DATABASE_URL (no DATABASE_URL fallback).
 * - Requires APP_ENV=test and dedicated non-superuser disposable test DB & credentials.
 * - Pins ONE PoolClient across live DB identity verification, advisory lock acquisition,
 *   schema drop/recreate, AND migration rebuild — eliminating race windows and avoiding
 *   deadlocks caused by attempting to reacquire the lock on a second connection.
 * - Always closes the pool even when `pool.connect()` fails.
 * - Removes broad PUBLIC schema grants (`REVOKE ALL ON SCHEMA public FROM PUBLIC`).
 */
import pg from "pg";
import { pathToFileURL } from "node:url";
import {
  assertDisposableTestDatabaseUrl,
  DISPOSABLE_TEST_ROLE_RE,
  verifyConnectedDatabaseIdentity,
} from "./db-guard.js";
import {
  acquireMigrationAdvisoryLock,
  applyMigrationsOnLockedClient,
  MIGRATIONS_FOLDER,
  releaseMigrationAdvisoryLock,
  type ApplyMigrationsOptions,
} from "./migrate.js";
import { buildPostgresPoolConfig } from "./tls.js";

const { Pool } = pg;

export async function resetTestDatabase(
  connectionString: string | undefined,
  env: NodeJS.ProcessEnv = process.env,
  options: Pick<
    ApplyMigrationsOptions,
    "lockTimeoutMs" | "pollIntervalMs" | "migrationsFolder"
  > = {},
): Promise<void> {
  const target = assertDisposableTestDatabaseUrl(connectionString, env);
  const migrationsFolder = options.migrationsFolder ?? MIGRATIONS_FOLDER;

  const pool = new Pool(
    buildPostgresPoolConfig(connectionString!, {
      max: 1,
      applicationName: "retro-social-reset-test-db",
      connectionTimeoutMillis: 10_000,
    }),
  );

  let client: pg.PoolClient | undefined;
  let lockAcquired = false;

  try {
    client = await pool.connect();

    // Verify live connected DB identity AND enforce non-superuser role on the pinned client.
    const identity = await verifyConnectedDatabaseIdentity(
      client,
      target.database,
      DISPOSABLE_TEST_ROLE_RE,
      { allowSuperuser: false },
    );

    // Coordinate reset AND rebuild under the shared migration advisory lock on this single client.
    await acquireMigrationAdvisoryLock(client, options);
    lockAcquired = true;

    const safeRoleIdent = `"${identity.user.replaceAll('"', '""')}"`;

    await client.query("BEGIN");
    try {
      // Reset Drizzle's migration metadata schema, dedicated application `app` schema,
      // and legacy `public` schema (needed for clean replay of committed migrations 0000 -> 0003).
      await client.query(`DROP SCHEMA IF EXISTS drizzle CASCADE`);
      await client.query(`DROP SCHEMA IF EXISTS app CASCADE`);
      await client.query(`DROP SCHEMA IF EXISTS public CASCADE`);
      await client.query(`CREATE SCHEMA public AUTHORIZATION ${safeRoleIdent}`);
      // Explicitly revoke default PUBLIC privileges — never GRANT ALL TO PUBLIC.
      await client.query(`REVOKE ALL ON SCHEMA public FROM PUBLIC`);
      await client.query(`GRANT USAGE, CREATE ON SCHEMA public TO ${safeRoleIdent}`);
      await client.query("COMMIT");
    } catch (err) {
      await client.query("ROLLBACK").catch(() => {});
      throw err;
    }

    // Rebuild migrations on the EXACT SAME locked client (no second pool, zero deadlock risk).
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

async function main(): Promise<void> {
  // Explicitly require TEST_DATABASE_URL — never fall back to DATABASE_URL.
  const url = process.env.TEST_DATABASE_URL;
  await resetTestDatabase(url, process.env);
  console.log("Disposable test database reset and migrations re-applied");
}

const isCliEntry =
  typeof process.argv[1] === "string" && import.meta.url === pathToFileURL(process.argv[1]).href;

if (isCliEntry) {
  main().catch((err) => {
    console.error(err instanceof Error ? err.message : String(err));
    process.exit(1);
  });
}
