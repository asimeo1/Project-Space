/**
 * Fail-closed database target & environment safety guards (P1B-01, P1B-05).
 *
 * - Never matches substrings across the whole connection URL.
 * - Parses PostgreSQL URLs strictly and validates protocol, host, username, and exact DB name.
 * - Never exposes connection credentials or passwords in error messages.
 * - No unrestricted environment variable bypass is supported.
 */

export interface ParsedPostgresTarget {
  protocol: "postgres:" | "postgresql:";
  host: string;
  port: number;
  database: string;
  username: string;
  /** Redacted representation safe for logs and errors (no password). */
  redacted: string;
}

export interface ConnectedDatabaseIdentity {
  database: string;
  user: string;
  isSuperuser: boolean;
}

export interface Queryable {
  query: <R extends Record<string, unknown> = Record<string, unknown>>(
    text: string,
    values?: unknown[],
  ) => Promise<{ rows: R[] }>;
}

const LOOPBACK_HOSTS = new Set(["127.0.0.1", "localhost", "::1", "[::1]"]);

const FORBIDDEN_DB_NAMES = new Set([
  "postgres",
  "template0",
  "template1",
  "retrosocial",
  "retrosocial_prod",
  "retrosocial_production",
  "retrosocial_staging",
  "retrosocial_live",
  "production",
  "staging",
]);

const PRODUCTION_LIKE_NAME_RE = /(?:^|[_-])(prod|production|staging|live|main)(?:$|[_-])/i;
const PRODUCTION_LIKE_HOST_RE =
  /(?:^|[.-])(prod|production|rds\.amazonaws\.com|neon\.tech|supabase\.co|cloudsql)(?:$|[.-])/i;

/** Exact disposable test database naming rule. */
export const DISPOSABLE_TEST_DB_NAME_RE = /^retrosocial_test(?:_[a-z0-9_]{1,40})?$/;

/** Dedicated test database credential role naming rule. */
export const DISPOSABLE_TEST_ROLE_RE =
  /^(?:retrosocial_test|retrosocial_ci|retro_test_runner|retro_migrator)$/;

/** Local development database naming rule (for dev seed only, never destructive test resets). */
export const LOCAL_DEV_DB_NAME_RE = /^retrosocial_dev(?:_[a-z0-9_]{1,40})?$/;

/** Dedicated local dev / seed role naming rule. */
export const LOCAL_DEV_ROLE_RE = /^(?:retrosocial_dev|retrosocial_seed|retro_migrator)$/;

/**
 * Redact password/credentials from any PostgreSQL URL string before placing in error messages.
 */
export function redactPostgresUrl(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl);
    const userPart = parsed.username ? `${decodeURIComponent(parsed.username)}:***@` : "";
    const portPart = parsed.port ? `:${parsed.port}` : "";
    return `${parsed.protocol}//${userPart}${parsed.hostname}${portPart}${parsed.pathname}`;
  } catch {
    return "<unparseable-database-url>";
  }
}

/**
 * Strictly parse a PostgreSQL connection URL without leaking secrets on failure.
 */
export function parsePostgresUrl(rawUrl: string | undefined): ParsedPostgresTarget {
  if (!rawUrl || !rawUrl.trim()) {
    throw new Error("Database connection URL is missing or empty");
  }

  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new Error("Invalid PostgreSQL connection URL syntax");
  }

  if (parsed.protocol !== "postgres:" && parsed.protocol !== "postgresql:") {
    throw new Error(
      `Unsupported database URL protocol "${parsed.protocol}"; expected postgres: or postgresql:`,
    );
  }

  const host = parsed.hostname.toLowerCase();
  if (!host) {
    throw new Error("Database URL must specify a hostname");
  }

  const rawPath = parsed.pathname.replace(/^\/+/, "");
  if (!rawPath || rawPath.includes("/")) {
    throw new Error(
      `Database URL must specify a single concrete database name (target: ${redactPostgresUrl(rawUrl)})`,
    );
  }

  const database = decodeURIComponent(rawPath);
  const username = decodeURIComponent(parsed.username || "");
  const port = parsed.port ? Number.parseInt(parsed.port, 10) : 5432;
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error(`Invalid PostgreSQL port in target ${redactPostgresUrl(rawUrl)}`);
  }

  return {
    protocol: parsed.protocol,
    host,
    port,
    database,
    username,
    redacted: redactPostgresUrl(rawUrl),
  };
}

function assertAllowedHost(
  target: ParsedPostgresTarget,
  env: NodeJS.ProcessEnv,
  context: string,
): void {
  if (PRODUCTION_LIKE_HOST_RE.test(target.host)) {
    throw new Error(
      `Refusing ${context}: host "${target.host}" matches a forbidden production/managed host pattern`,
    );
  }

  if (LOOPBACK_HOSTS.has(target.host)) {
    return;
  }

  const explicitAllowedHost = env.TEST_DB_ALLOWED_HOST?.trim().toLowerCase();
  if (
    explicitAllowedHost &&
    target.host === explicitAllowedHost &&
    !PRODUCTION_LIKE_HOST_RE.test(explicitAllowedHost)
  ) {
    return;
  }

  throw new Error(
    `Refusing ${context}: host "${target.host}" is not an approved loopback or allowlisted disposable test host`,
  );
}

/**
 * Fail-closed validation for destructive test operations (reset, truncate, integration tests).
 *
 * - Requires explicit TEST_DATABASE_URL (callers must NOT fall back to DATABASE_URL).
 * - Requires APP_ENV === "test" and NODE_ENV !== "production".
 * - Rejects non-disposable DB names, non-loopback/unapproved hosts, and non-test roles.
 * - Does NOT honor any unrestricted bypass variable.
 */
export function assertDisposableTestDatabaseUrl(
  rawUrl: string | undefined,
  env: NodeJS.ProcessEnv = process.env,
): ParsedPostgresTarget {
  if (env.NODE_ENV === "production") {
    throw new Error("Refusing destructive test DB operation when NODE_ENV=production");
  }

  const appEnv = env.APP_ENV?.trim();
  if (appEnv !== "test") {
    throw new Error(
      `Refusing destructive test DB operation: APP_ENV must be explicitly "test" (got ${appEnv ? `"${appEnv}"` : "unset"})`,
    );
  }

  if (!rawUrl || !rawUrl.trim()) {
    throw new Error(
      "Refusing destructive test DB operation: explicit TEST_DATABASE_URL is required (DATABASE_URL fallback is forbidden)",
    );
  }

  const target = parsePostgresUrl(rawUrl);

  assertAllowedHost(target, env, "destructive test DB operation");

  if (
    FORBIDDEN_DB_NAMES.has(target.database.toLowerCase()) ||
    PRODUCTION_LIKE_NAME_RE.test(target.database) ||
    LOCAL_DEV_DB_NAME_RE.test(target.database)
  ) {
    throw new Error(
      `Refusing destructive test DB operation against protected database "${target.database}" (${target.redacted})`,
    );
  }

  if (!DISPOSABLE_TEST_DB_NAME_RE.test(target.database)) {
    throw new Error(
      `Refusing destructive test DB operation: database name "${target.database}" does not match disposable pattern ${DISPOSABLE_TEST_DB_NAME_RE}`,
    );
  }

  if (!target.username || !DISPOSABLE_TEST_ROLE_RE.test(target.username)) {
    throw new Error(
      `Refusing destructive test DB operation: dedicated test database role required (got "${target.username || "<empty>"}")`,
    );
  }

  return target;
}

/**
 * Fail-closed validation for development seed execution (P1B-05).
 *
 * - Rejects missing, production, staging, or unknown APP_ENV.
 * - Permits only APP_ENV === "local" (retrosocial_dev) or APP_ENV === "test" (retrosocial_test*).
 */
export function assertSeedTargetDatabaseUrl(
  rawUrl: string | undefined,
  env: NodeJS.ProcessEnv = process.env,
): { target: ParsedPostgresTarget; allowedRolePattern: RegExp } {
  if (env.NODE_ENV === "production") {
    throw new Error("Refusing development seed when NODE_ENV=production");
  }

  const appEnv = env.APP_ENV?.trim();
  if (appEnv !== "local" && appEnv !== "test") {
    throw new Error(
      `Refusing development seed: APP_ENV must be explicitly "local" or "test" (got ${appEnv ? `"${appEnv}"` : "unset"})`,
    );
  }

  if (appEnv === "test") {
    const target = assertDisposableTestDatabaseUrl(rawUrl, env);
    return { target, allowedRolePattern: DISPOSABLE_TEST_ROLE_RE };
  }

  // APP_ENV === "local"
  const target = parsePostgresUrl(rawUrl);
  if (!LOOPBACK_HOSTS.has(target.host)) {
    throw new Error(
      `Refusing local development seed: host "${target.host}" must be loopback (127.0.0.1 / localhost)`,
    );
  }

  if (
    FORBIDDEN_DB_NAMES.has(target.database.toLowerCase()) ||
    PRODUCTION_LIKE_NAME_RE.test(target.database)
  ) {
    throw new Error(
      `Refusing local development seed against protected database "${target.database}"`,
    );
  }

  if (!LOCAL_DEV_DB_NAME_RE.test(target.database)) {
    throw new Error(
      `Refusing local development seed: database "${target.database}" does not match ${LOCAL_DEV_DB_NAME_RE}`,
    );
  }

  if (!target.username || !LOCAL_DEV_ROLE_RE.test(target.username)) {
    throw new Error(
      `Refusing local development seed: role "${target.username || "<empty>"}" is not an approved local dev/seed role`,
    );
  }

  return { target, allowedRolePattern: LOCAL_DEV_ROLE_RE };
}

/**
 * Query PostgreSQL server metadata to prove the actual connected database and role
 * match the validated URL target (guards against proxy/pooler aliases or misrouting).
 */
export async function verifyConnectedDatabaseIdentity(
  queryable: Queryable,
  expectedDatabase: string,
  allowedRolePattern: RegExp,
): Promise<ConnectedDatabaseIdentity> {
  const result = await queryable.query<{
    db_name: string;
    role_name: string;
    is_superuser: string;
  }>(
    `SELECT current_database() AS db_name, current_user AS role_name, current_setting('is_superuser') AS is_superuser`,
  );

  const row = result.rows[0];
  if (!row) {
    throw new Error("Unable to verify connected PostgreSQL database identity");
  }

  if (row.db_name !== expectedDatabase) {
    throw new Error(
      `Connected database identity mismatch: expected "${expectedDatabase}", actual "${row.db_name}"`,
    );
  }

  if (!allowedRolePattern.test(row.role_name)) {
    throw new Error(
      `Connected database role "${row.role_name}" is not authorized for this operation`,
    );
  }

  return {
    database: row.db_name,
    user: row.role_name,
    isSuperuser: row.is_superuser === "on",
  };
}
