/**
 * DESTRUCTIVE: drops and recreates disposable test schemas (both `public` and
 * Drizzle's `drizzle` migration metadata schema) and cleanly reapplies migrations.
 *
 * Safeguards (P1B-01, P1B-02):
 * - Requires explicit TEST_DATABASE_URL (no DATABASE_URL fallback).
 * - Requires APP_ENV=test and dedicated disposable test DB & credentials.
 * - Verifies live connected PostgreSQL database and role before dropping anything.
 * - Removes broad PUBLIC schema grants (`REVOKE ALL ON SCHEMA public FROM PUBLIC`).
 * - Resets Drizzle's `drizzle.__drizzle_migrations` schema cleanly so migrations re-run accurately.
 */
import pg from "pg";
import { pathToFileURL } from "node:url";
import {
  assertDisposableTestDatabaseUrl,
  DISPOSABLE_TEST_ROLE_RE,
  verifyConnectedDatabaseIdentity,
} from "./db-guard.js";
import { applyMigrations } from "./migrate.js";

const { Pool } = pg;

export async function resetTestDatabase(
  connectionString: string | undefined,
  env: NodeJS.ProcessEnv = process.env,
): Promise<void> {
  const target = assertDisposableTestDatabaseUrl(connectionString, env);

  const pool = new Pool({
    connectionString: connectionString!,
    max: 1,
    application_name: "retro-social-reset-test-db",
    connectionTimeoutMillis: 10_000,
  });

  const client = await pool.connect();
  try {
    const identity = await verifyConnectedDatabaseIdentity(
      client,
      target.database,
      DISPOSABLE_TEST_ROLE_RE,
    );

    const safeRoleIdent = `"${identity.user.replaceAll('"', '""')}"`;

    await client.query("BEGIN");
    try {
      // Reset both Drizzle's migration metadata schema and application `public` schema.
      await client.query(`DROP SCHEMA IF EXISTS drizzle CASCADE`);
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
  } finally {
    client.release();
    await pool.end();
  }

  await applyMigrations(connectionString!);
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
