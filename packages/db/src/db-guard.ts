/**
 * Fail-closed database target & environment safety guards (P1B-01, P1B-05, REV1-04).
 *
 * - Never matches substrings across the whole connection URL.
 * - Parses PostgreSQL URLs strictly and validates protocol, host, username, exact DB name,
 *   and allowlisted query parameters (rejecting libpq/pg override options).
 * - Never exposes connection credentials or passwords in error messages.
 * - Rejects superuser connections by default unless an explicit opt-in is passed.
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

export interface VerifyIdentityOptions {
  /**
   * Whether a PostgreSQL superuser connection is permitted for this operation.
   * Defaults to `false` (fail closed) — destructive test operations MUST run under
   * dedicated non-superuser roles.
   */
  allowSuperuser?: boolean;
}

export interface Queryable {
  query: <R extends Record<string, unknown> = Record<string, unknown>>(
    text: string,
    values?: unknown[],
  ) => Promise<{ rows: R[] }>;
}

const LOOPBACK_HOSTS = new Set(["127.0.0.1", "localhost", "::1", "[::1]"]);

/**
 * Strict allowlist of connection URL query parameters permitted in validated PostgreSQL URLs.
 * Rejects libpq/node-postgres override options such as `host`, `hostaddr`, `port`, `dbname`,
 * `database`, `user`, `password`, `options`, `service`, `passfile`, `sslkey`, etc.
 */
const ALLOWED_URL_QUERY_PARAMS = new Set(["sslmode", "application_name", "connect_timeout"]);
const ALLOWED_SSLMODES = new Set(["disable", "prefer", "require", "verify-ca", "verify-full"]);
const SAFE_APPLICATION_NAME_RE = /^[A-Za-z0-9._:-]{1,63}$/;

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

function assertAllowedQueryParams(parsed: URL, redacted: string): void {
  for (const [rawKey, rawValue] of parsed.searchParams.entries()) {
    const key = rawKey.toLowerCase();
    if (!ALLOWED_URL_QUERY_PARAMS.has(key)) {
      throw new Error(
        `Refusing database URL with disallowed connection option "${rawKey}" (target: ${redacted})`,
      );
    }
    if (key === "sslmode" && !ALLOWED_SSLMODES.has(rawValue.toLowerCase())) {
      throw new Error(`Invalid sslmode "${rawValue}" in database URL (target: ${redacted})`);
    }
    if (key === "connect_timeout") {
      if (!/^\d+$/.test(rawValue) || Number.parseInt(rawValue, 10) < 1) {
        throw new Error(
          `Invalid connect_timeout "${rawValue}" in database URL (target: ${redacted})`,
        );
      }
    }
    if (key === "application_name" && !SAFE_APPLICATION_NAME_RE.test(rawValue)) {
      throw new Error(`Invalid application_name option in database URL (target: ${redacted})`);
    }
  }
}

/**
 * Strictly parse a PostgreSQL connection URL without leaking secrets on failure.
 * Rejects multi-host specs and any query parameter that could override validated target fields.
 */
export function parsePostgresUrl(rawUrl: string | undefined): ParsedPostgresTarget {
  if (!rawUrl || !rawUrl.trim()) {
    throw new Error("Database connection URL is missing or empty");
  }

  const trimmed = rawUrl.trim();
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error("Invalid PostgreSQL connection URL syntax");
  }

  if (parsed.protocol !== "postgres:" && parsed.protocol !== "postgresql:") {
    throw new Error(
      `Unsupported database URL protocol "${parsed.protocol}"; expected postgres: or postgresql:`,
    );
  }

  const redacted = redactPostgresUrl(trimmed);

  // Reject multi-host libpq connection URLs (e.g. postgres://user:pw@host1,host2/db)
  if (parsed.host.includes(",") || parsed.hostname.includes(",")) {
    throw new Error(`Multi-host PostgreSQL URLs are not permitted (target: ${redacted})`);
  }

  const host = parsed.hostname.toLowerCase();
  if (!host) {
    throw new Error("Database URL must specify a hostname");
  }

  const rawPath = parsed.pathname.replace(/^\/+/, "");
  if (!rawPath || rawPath.includes("/")) {
    throw new Error(
      `Database URL must specify a single concrete database name (target: ${redacted})`,
    );
  }

  assertAllowedQueryParams(parsed, redacted);

  const database = decodeURIComponent(rawPath);
  const username = decodeURIComponent(parsed.username || "");
  const port = parsed.port ? Number.parseInt(parsed.port, 10) : 5432;
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error(`Invalid PostgreSQL port in target ${redacted}`);
  }

  return {
    protocol: parsed.protocol,
    host,
    port,
    database,
    username,
    redacted,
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
 * - Rejects non-disposable DB names, non-loopback/unapproved hosts, disallowed URL options, and non-test roles.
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
 * Query PostgreSQL server metadata to prove the actual connected database, role,
 * and superuser status match the validated target (guards against proxy/pooler aliases
 * and prevents accidental superuser execution).
 */
export async function verifyConnectedDatabaseIdentity(
  queryable: Queryable,
  expectedDatabase: string,
  allowedRolePattern: RegExp,
  options: VerifyIdentityOptions = {},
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

  const isSuperuser = row.is_superuser === "on";
  if (isSuperuser && options.allowSuperuser !== true) {
    throw new Error(
      `Refusing operation on superuser PostgreSQL connection "${row.role_name}"; use a dedicated non-superuser role`,
    );
  }

  return {
    database: row.db_name,
    user: row.role_name,
    isSuperuser,
  };
}
