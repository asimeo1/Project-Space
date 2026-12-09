import { createDb, type DbHandle } from "./client.js";
import {
  assertDisposableTestDatabaseUrl,
  DISPOSABLE_TEST_ROLE_RE,
  verifyConnectedDatabaseIdentity,
} from "./db-guard.js";
import { applyMigrations } from "./migrate.js";

/**
 * Explicit allowlist of all 26 application tables owned by `@retro-social/db`.
 * Truncation is restricted exclusively to these tables without open-ended CASCADE
 * so unrelated tables can never be affected.
 */
export const OWNED_APP_TABLES = [
  "account_tokens",
  "age_assurance_records",
  "audit_logs",
  "branding_config",
  "credentials",
  "data_deletion_requests",
  "device_sessions",
  "legal_consent_records",
  "legal_policies",
  "mfa_factors",
  "mfa_recovery_codes",
  "outbox_events",
  "permissions",
  "platform_settings",
  "privacy_settings",
  "reserved_usernames",
  "role_assignment_history",
  "role_permissions",
  "roles",
  "security_events",
  "sessions",
  "staff_invites",
  "user_age_state",
  "user_emails",
  "user_roles",
  "users",
] as const;

/**
 * Read and strictly validate TEST_DATABASE_URL (no DATABASE_URL fallback).
 */
export function requireDisposableTestDatabaseUrl(env: NodeJS.ProcessEnv = process.env): string {
  const url = env.TEST_DATABASE_URL;
  assertDisposableTestDatabaseUrl(url, env);
  return url!;
}

/**
 * Create a migrated test DB handle after validating URL, environment, and connected identity.
 */
export async function createMigratedTestDb(
  connectionString: string,
  env: NodeJS.ProcessEnv = process.env,
): Promise<DbHandle> {
  const target = assertDisposableTestDatabaseUrl(connectionString, env);
  await applyMigrations(connectionString);

  const handle = createDb({
    connectionString,
    applicationName: "retro-social-test",
    max: 5,
  });

  try {
    await verifyConnectedDatabaseIdentity(handle.pool, target.database, DISPOSABLE_TEST_ROLE_RE);
    return handle;
  } catch (err) {
    await handle.close();
    throw err;
  }
}

/**
 * Truncate only explicitly owned `@retro-social/db` application tables.
 * Independently enforces environment and live PostgreSQL database identity checks
 * before issuing TRUNCATE, and avoids uncontrolled CASCADE.
 */
export async function truncateAllAppTables(
  handle: DbHandle,
  env: NodeJS.ProcessEnv = process.env,
): Promise<void> {
  const expectedTarget = assertDisposableTestDatabaseUrl(env.TEST_DATABASE_URL, env);
  await verifyConnectedDatabaseIdentity(
    handle.pool,
    expectedTarget.database,
    DISPOSABLE_TEST_ROLE_RE,
  );

  const quoted = OWNED_APP_TABLES.map((t) => `"public"."${t}"`).join(", ");
  await handle.pool.query(`TRUNCATE TABLE ${quoted} RESTART IDENTITY`);
}
