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
  sessionUser: string;
  isSuperuser: boolean;
  privileges?: {
    rolsuper: boolean;
    rolcreatedb: boolean;
    rolcreaterole: boolean;
    rolreplication: boolean;
    rolbypassrls: boolean;
    rolinherit: boolean;
    hasDbCreate: boolean;
    directMemberships: string[];
  };
}

export interface VerifyIdentityOptions {
  /**
   * Whether a PostgreSQL superuser connection is permitted for this operation.
   * Defaults to `false` (fail closed) — destructive test and migration operations MUST run under
   * dedicated non-superuser roles.
   */
  allowSuperuser?: boolean;
  /**
   * When `true` (mandatory for hosted migrations), queries `pg_roles`, `session_user`,
   * database `CREATE` privilege, and `pg_auth_members` on the pinned connection to prove
   * the actual authenticated role is a strictly restricted migrator (rejecting `postgres`,
   * runtime/ops roles, superusers, `CREATEROLE`, `CREATEDB`, `REPLICATION`, `BYPASSRLS`,
   * `INHERIT`, database-wide `CREATE`, and any inherited role memberships).
   */
  strictMigratorPrivileges?: boolean;
}

export interface MigrationExecutionPolicy {
  mode: "hosted" | "test" | "local";
  target: ParsedPostgresTarget;
  verifyIdentity: {
    expectedDatabase: string;
    allowedRolePattern: RegExp;
    allowSuperuser: false;
    strictMigratorPrivileges: boolean;
  };
}

export interface Queryable {
  query: <R extends Record<string, unknown> = Record<string, unknown>>(
    text: string,
    values?: unknown[],
  ) => Promise<{ rows: R[] }>;
}

const LOOPBACK_HOSTS = new Set(["127.0.0.1", "localhost", "::1", "[::1]"]);

/**
 * Known hosted Supabase project references that MUST NEVER be targeted by
 * destructive test, reset, truncate, or local development seed scripts.
 */
export const KNOWN_HOSTED_PROJECT_REFS = ["tiwkuxgetostpherkpsp"] as const;

const SUPABASE_HOST_RE = /(?:^|\.)supabase\.(?:co|com|net|in)$/i;
const IPV4_LITERAL_RE = /^\d{1,3}(?:\.\d{1,3}){3}$/;
const IPV6_LITERAL_RE = /^\[?[0-9a-f:]+\]?$/i;
const SAFE_DISPOSABLE_SERVICE_ALIAS_RE = /^[a-z0-9][a-z0-9_-]{0,62}$/;

/**
 * Strict allowlist of connection URL query parameters permitted in validated PostgreSQL URLs.
 * Rejects libpq/node-postgres override options such as `host`, `hostaddr`, `port`, `dbname`,
 * `database`, `user`, `password`, `options`, `service`, `passfile`, `sslkey`, etc.
 */
const ALLOWED_URL_QUERY_PARAMS = new Set(["sslmode", "application_name", "connect_timeout"]);
const ALLOWED_SSLMODES = new Set([
  "disable",
  "allow",
  "prefer",
  "require",
  "verify-ca",
  "verify-full",
]);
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
  /(?:^|[.-])(prod|production|staging|live|rds\.amazonaws\.com|neon\.tech|supabase\.(?:co|com|net|in)|cloudsql|googleapis\.com|azure\.com|render\.com|railway\.app|fly\.dev)(?:$|[.-])/i;

export function isLoopbackHost(host: string): boolean {
  return LOOPBACK_HOSTS.has(host.trim().toLowerCase());
}

export function isIpLiteralHost(host: string): boolean {
  const normalized = host.trim().toLowerCase();
  if (IPV4_LITERAL_RE.test(normalized)) return true;
  if (normalized.includes(":") && IPV6_LITERAL_RE.test(normalized)) return true;
  return false;
}

export function isHostedSupabaseHost(host: string): boolean {
  return SUPABASE_HOST_RE.test(host.trim().toLowerCase());
}

/** Exact disposable test database naming rule. */
export const DISPOSABLE_TEST_DB_NAME_RE = /^retrosocial_test(?:_[a-z0-9_]{1,40})?$/;

/** Dedicated test database credential role naming rule. */
export const DISPOSABLE_TEST_ROLE_RE =
  /^(?:retrosocial_test|retrosocial_ci|retro_test_runner|retro_migrator)$/;

/** Local development database naming rule (for dev seed only, never destructive test resets). */
export const LOCAL_DEV_DB_NAME_RE = /^retrosocial_dev(?:_[a-z0-9_]{1,40})?$/;

/** Dedicated local dev / seed role naming rule. */
export const LOCAL_DEV_ROLE_RE = /^(?:retrosocial_dev|retrosocial_seed|retro_migrator)$/;

/** Approved local / disposable test migration roles (never postgres or runtime/ops roles). */
export const LOCAL_OR_TEST_MIGRATION_ROLE_RE =
  /^(?:retrosocial_dev|retrosocial_seed|retrosocial_test|retrosocial_ci|retro_test_runner|retro_migrator)$/;

/** Strictly restricted hosted migrator PostgreSQL role name. */
export const HOSTED_MIGRATOR_ROLE_RE = /^retro_migrator$/;

const SUPABASE_POOLER_HOST_RE = /^[a-z0-9-]+\.pooler\.supabase\.com$/i;
const SUPABASE_PROJECT_REF_RE = /^[a-z0-9]{10,40}$/;
const FORBIDDEN_HOSTED_MIGRATION_ROLES = new Set([
  "postgres",
  "supabase_admin",
  "supabase_auth_admin",
  "supabase_storage_admin",
  "supabase_realtime_admin",
  "supabase_replication_admin",
  "supabase_read_only_user",
  "supabase_privileged_role",
  "authenticator",
  "dashboard_user",
  "anon",
  "authenticated",
  "service_role",
  "retro_api_runtime",
  "retro_worker_runtime",
  "retro_ops_readonly",
  "retro_test_runner",
]);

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

function assertNoHostedProjectMarkers(
  target: ParsedPostgresTarget,
  rawUrl: string,
  env: NodeJS.ProcessEnv,
  context: string,
): void {
  const refs = new Set<string>(KNOWN_HOSTED_PROJECT_REFS.map((r) => r.toLowerCase()));
  const envRef = env.SUPABASE_PROJECT_REF?.trim().toLowerCase();
  if (envRef && envRef.length >= 8) {
    refs.add(envRef);
  }

  let queryString = "";
  try {
    queryString = new URL(rawUrl).search.toLowerCase();
  } catch {
    // Already validated by parsePostgresUrl
  }

  const hostLower = target.host.toLowerCase();
  const userLower = target.username.toLowerCase();
  const dbLower = target.database.toLowerCase();

  for (const ref of refs) {
    if (
      hostLower.includes(ref) ||
      userLower.includes(ref) ||
      dbLower.includes(ref) ||
      queryString.includes(ref)
    ) {
      throw new Error(
        `Refusing ${context}: target references hosted Supabase project ref "${ref}" (target: ${target.redacted})`,
      );
    }
  }

  // Supavisor pooler usernames are tenant-qualified as `<role>.<project_ref>`.
  if (target.username.includes(".")) {
    throw new Error(
      `Refusing ${context}: dot-qualified pooler username "${target.username}" is forbidden for local/test operations`,
    );
  }
}

function assertAllowedHost(
  target: ParsedPostgresTarget,
  env: NodeJS.ProcessEnv,
  context: string,
): void {
  if (isHostedSupabaseHost(target.host) || PRODUCTION_LIKE_HOST_RE.test(target.host)) {
    throw new Error(
      `Refusing ${context}: host "${target.host}" matches a forbidden hosted/production pattern (cannot be overridden)`,
    );
  }

  if (isLoopbackHost(target.host)) {
    return;
  }

  // Never permit non-loopback IPv4/IPv6 literals even if TEST_DB_ALLOWED_HOST is set.
  if (isIpLiteralHost(target.host)) {
    throw new Error(
      `Refusing ${context}: non-loopback IP literal "${target.host}" is forbidden for disposable test operations`,
    );
  }

  // Allow only a single-label internal Docker/CI service alias (no dots/FQDNs, no hosted/prod patterns).
  const explicitAllowedHost = env.TEST_DB_ALLOWED_HOST?.trim().toLowerCase();
  if (
    explicitAllowedHost &&
    target.host === explicitAllowedHost &&
    SAFE_DISPOSABLE_SERVICE_ALIAS_RE.test(explicitAllowedHost) &&
    !PRODUCTION_LIKE_HOST_RE.test(explicitAllowedHost) &&
    !isHostedSupabaseHost(explicitAllowedHost)
  ) {
    return;
  }

  throw new Error(
    `Refusing ${context}: host "${target.host}" is not an approved loopback or single-label disposable service host`,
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

  assertNoHostedProjectMarkers(target, rawUrl, env, "destructive test DB operation");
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
  assertNoHostedProjectMarkers(target, rawUrl!, env, "local development seed");
  if (!isLoopbackHost(target.host)) {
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
 * Determine whether a parsed PostgreSQL target + environment represents a hosted
 * (non-disposable, non-local-loopback) migration target requiring strict fail-closed
 * hosted migration verification.
 */
export function isHostedMigrationTarget(
  target: ParsedPostgresTarget,
  env: NodeJS.ProcessEnv = process.env,
): boolean {
  const appEnv = env.APP_ENV?.trim();
  const isHostedEnv =
    appEnv === "staging" || appEnv === "production" || env.NODE_ENV === "production";
  if (isHostedEnv) {
    return true;
  }

  if (
    isHostedSupabaseHost(target.host) ||
    PRODUCTION_LIKE_HOST_RE.test(target.host) ||
    target.username.includes(".")
  ) {
    return true;
  }

  if (isLoopbackHost(target.host)) {
    return false;
  }

  // Only a single-label allowlisted disposable test container alias under APP_ENV=test is non-hosted.
  const explicitAllowedHost = env.TEST_DB_ALLOWED_HOST?.trim().toLowerCase();
  if (
    appEnv === "test" &&
    explicitAllowedHost &&
    target.host === explicitAllowedHost &&
    SAFE_DISPOSABLE_SERVICE_ALIAS_RE.test(explicitAllowedHost) &&
    !PRODUCTION_LIKE_HOST_RE.test(explicitAllowedHost) &&
    !isHostedSupabaseHost(explicitAllowedHost)
  ) {
    return false;
  }

  return true;
}

/**
 * Resolve fail-closed migration execution policy for `migrate-cli.ts` and `applyMigrations()`.
 *
 * - **Hosted targets** (`staging`/`production` or any non-loopback/hosted host):
 *   Enforces explicit hosted `APP_ENV`, approved target/project-ref match, direct or
 *   session-affine connection mode (port `5432`, rejecting Supavisor transaction port `6543`),
 *   verified TLS (`sslmode=verify-full` + pinned Root CA), expected database identity,
 *   restricted `retro_migrator` URL pre-check, and mandatory live `strictMigratorPrivileges`
 *   verification on the connected backend session before any DDL.
 * - **Disposable test (`APP_ENV=test`)** and **local loopback (`APP_ENV=local` / unset)**:
 *   Preserves normal local development and CI workflows while still enforcing non-superuser
 *   live connected identity verification and rejecting `postgres` / runtime / ops roles.
 */
export function resolveMigrationExecutionPolicy(
  rawUrl: string | undefined,
  env: NodeJS.ProcessEnv = process.env,
  tlsOptions?: { ca?: string; caPath?: string; rejectUnauthorized?: boolean },
): MigrationExecutionPolicy {
  const target = parsePostgresUrl(rawUrl);
  const appEnv = env.APP_ENV?.trim();

  if (isHostedMigrationTarget(target, env)) {
    if (appEnv !== "staging" && appEnv !== "production") {
      throw new Error(
        `Refusing hosted migration: APP_ENV must be explicitly "staging" or "production" (got ${appEnv ? `"${appEnv}"` : "unset"}) for target ${target.redacted}`,
      );
    }

    if (target.port === 6543) {
      throw new Error(
        `Refusing hosted migration over Supavisor transaction-mode port 6543: session-affine port 5432 is required for advisory locks and deterministic search_path (target: ${target.redacted})`,
      );
    }

    // Verified TLS + explicit CA pinning are mandatory for hosted migrations
    if (tlsOptions?.rejectUnauthorized === false) {
      throw new Error(
        "Refusing hosted migration with rejectUnauthorized=false; verified TLS is mandatory",
      );
    }
    const parsedUrl = new URL(rawUrl!.trim());
    const sslModes = parsedUrl.searchParams.getAll("sslmode").map((v) => v.trim().toLowerCase());
    if (sslModes.length !== 1 || sslModes[0] !== "verify-full") {
      throw new Error(
        `Refusing hosted migration without sslmode=verify-full (target: ${target.redacted})`,
      );
    }
    const hasPinnedCa = Boolean(
      tlsOptions?.ca?.trim() ||
      tlsOptions?.caPath?.trim() ||
      env.DATABASE_SSL_CA?.trim() ||
      env.DATABASE_SSL_CA_PATH?.trim(),
    );
    if (!hasPinnedCa) {
      throw new Error(
        `Refusing hosted migration without pinned Root CA certificate (set DATABASE_SSL_CA or DATABASE_SSL_CA_PATH for target ${target.redacted})`,
      );
    }

    // Validate approved hosted target & URL migrator role pre-check (live check still runs on connect)
    if (isHostedSupabaseHost(target.host)) {
      if (target.port !== 5432) {
        throw new Error(
          `Refusing hosted Supabase migration on port ${target.port}: only direct or Supavisor session-mode port 5432 is approved (target: ${target.redacted})`,
        );
      }

      const projectRef = env.SUPABASE_PROJECT_REF?.trim().toLowerCase();
      if (!projectRef || !SUPABASE_PROJECT_REF_RE.test(projectRef)) {
        throw new Error(
          `Refusing hosted Supabase migration: SUPABASE_PROJECT_REF must be explicitly configured (target: ${target.redacted})`,
        );
      }

      const expectedDirectHost = `db.${projectRef}.supabase.co`;
      const isApprovedDirect =
        target.host === expectedDirectHost && target.username === "retro_migrator";
      const isApprovedSessionPooler =
        SUPABASE_POOLER_HOST_RE.test(target.host) &&
        target.username === `retro_migrator.${projectRef}`;

      if (!isApprovedDirect && !isApprovedSessionPooler) {
        throw new Error(
          `Refusing hosted Supabase migration: target host "${target.host}" and username "${target.username || "<empty>"}" do not match approved direct ("${expectedDirectHost}" as "retro_migrator") or Supavisor session-mode ("*.pooler.supabase.com" as "retro_migrator.${projectRef}") configuration`,
        );
      }
    } else {
      const expectedHost = env.MIGRATION_EXPECTED_HOST?.trim().toLowerCase();
      if (!expectedHost || target.host !== expectedHost) {
        throw new Error(
          `Refusing hosted migration to unapproved host "${target.host}": set MIGRATION_EXPECTED_HOST to match the approved target host`,
        );
      }
      if (target.username !== "retro_migrator") {
        throw new Error(
          `Refusing hosted migration as "${target.username || "<empty>"}": only restricted role "retro_migrator" is permitted`,
        );
      }
    }

    const expectedDatabase =
      env.MIGRATION_EXPECTED_DATABASE?.trim() ||
      (isHostedSupabaseHost(target.host) ? "postgres" : "");
    if (!expectedDatabase) {
      throw new Error(
        `Refusing hosted migration: MIGRATION_EXPECTED_DATABASE must be explicitly set (target: ${target.redacted})`,
      );
    }
    if (target.database !== expectedDatabase) {
      throw new Error(
        `Refusing hosted migration: URL database "${target.database}" does not match expected database "${expectedDatabase}"`,
      );
    }

    return {
      mode: "hosted",
      target,
      verifyIdentity: {
        expectedDatabase,
        allowedRolePattern: HOSTED_MIGRATOR_ROLE_RE,
        allowSuperuser: false,
        strictMigratorPrivileges: true,
      },
    };
  }

  if (appEnv === "test") {
    assertDisposableTestDatabaseUrl(rawUrl, env);
    return {
      mode: "test",
      target,
      verifyIdentity: {
        expectedDatabase: target.database,
        allowedRolePattern: DISPOSABLE_TEST_ROLE_RE,
        allowSuperuser: false,
        strictMigratorPrivileges: false,
      },
    };
  }

  if (appEnv === "local" || !appEnv) {
    assertNoHostedProjectMarkers(target, rawUrl!, env, "local migration");
    if (!isLoopbackHost(target.host)) {
      throw new Error(
        `Refusing local migration: host "${target.host}" must be loopback (127.0.0.1 / localhost)`,
      );
    }
    if (
      FORBIDDEN_DB_NAMES.has(target.database.toLowerCase()) ||
      PRODUCTION_LIKE_NAME_RE.test(target.database)
    ) {
      throw new Error(`Refusing local migration against protected database "${target.database}"`);
    }
    if (
      !LOCAL_DEV_DB_NAME_RE.test(target.database) &&
      !DISPOSABLE_TEST_DB_NAME_RE.test(target.database)
    ) {
      throw new Error(
        `Refusing local migration: database "${target.database}" must match local dev (${LOCAL_DEV_DB_NAME_RE}) or disposable test (${DISPOSABLE_TEST_DB_NAME_RE}) naming`,
      );
    }
    if (!target.username || !LOCAL_OR_TEST_MIGRATION_ROLE_RE.test(target.username)) {
      throw new Error(
        `Refusing local migration as role "${target.username || "<empty>"}": use an approved non-superuser local/test migration role`,
      );
    }
    return {
      mode: "local",
      target,
      verifyIdentity: {
        expectedDatabase: target.database,
        allowedRolePattern: LOCAL_OR_TEST_MIGRATION_ROLE_RE,
        allowSuperuser: false,
        strictMigratorPrivileges: false,
      },
    };
  }

  throw new Error(
    `Refusing migration with unrecognized APP_ENV="${appEnv}" (expected "local", "test", "staging", or "production")`,
  );
}

/**
 * Query PostgreSQL server metadata to prove the actual connected database, role,
 * session user, superuser status, and (when `strictMigratorPrivileges` is enabled)
 * least-privilege role attributes and memberships match the validated target BEFORE
 * executing any DDL or destructive operation.
 */
export async function verifyConnectedDatabaseIdentity(
  queryable: Queryable,
  expectedDatabase: string,
  allowedRolePattern: RegExp,
  options: VerifyIdentityOptions = {},
): Promise<ConnectedDatabaseIdentity> {
  if (options.strictMigratorPrivileges && options.allowSuperuser) {
    throw new Error(
      "Invalid identity verification options: allowSuperuser cannot be enabled with strictMigratorPrivileges",
    );
  }

  const result = await queryable.query<{
    db_name: string;
    role_name: string;
    session_role_name?: string;
    is_superuser: string;
  }>(
    `SELECT current_database() AS db_name, current_user AS role_name, session_user AS session_role_name, current_setting('is_superuser') AS is_superuser`,
  );

  const row = result.rows[0];
  if (!row) {
    throw new Error("Unable to verify connected PostgreSQL database identity");
  }

  const sessionUser = row.session_role_name ?? row.role_name;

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

  if (row.session_role_name !== undefined && !allowedRolePattern.test(row.session_role_name)) {
    throw new Error(
      `Connected session user "${row.session_role_name}" is not authorized for this operation`,
    );
  }

  const isSuperuser = row.is_superuser === "on";
  if (isSuperuser && options.allowSuperuser !== true) {
    throw new Error(
      `Refusing operation on superuser PostgreSQL connection "${row.role_name}"; use a dedicated non-superuser role`,
    );
  }

  if (options.strictMigratorPrivileges) {
    if (!row.session_role_name || row.session_role_name !== row.role_name) {
      throw new Error(
        `Refusing strict migration: session_user "${sessionUser}" must match current_user "${row.role_name}"`,
      );
    }

    if (
      FORBIDDEN_HOSTED_MIGRATION_ROLES.has(row.role_name.toLowerCase()) ||
      FORBIDDEN_HOSTED_MIGRATION_ROLES.has(sessionUser.toLowerCase())
    ) {
      throw new Error(`Refusing hosted migration on prohibited PostgreSQL role "${row.role_name}"`);
    }

    const privResult = await queryable.query<{
      rolsuper: boolean;
      rolcreatedb: boolean;
      rolcreaterole: boolean;
      rolreplication: boolean;
      rolbypassrls: boolean;
      rolinherit: boolean;
      has_db_create: boolean;
      direct_memberships: string[] | null;
    }>(
      `SELECT
         r.rolsuper,
         r.rolcreatedb,
         r.rolcreaterole,
         r.rolreplication,
         r.rolbypassrls,
         r.rolinherit,
         has_database_privilege(current_user, current_database(), 'CREATE') AS has_db_create,
         COALESCE(
           ARRAY(
             SELECT p.rolname
             FROM pg_auth_members m
             JOIN pg_roles p ON p.oid = m.roleid
             WHERE m.member = r.oid
             ORDER BY p.rolname
           ),
           ARRAY[]::text[]
         ) AS direct_memberships
       FROM pg_roles r
       WHERE r.rolname = current_user`,
    );

    const priv = privResult.rows[0];
    if (!priv) {
      throw new Error(
        `Unable to inspect pg_roles attributes for connected migrator "${row.role_name}"`,
      );
    }

    const directMemberships = Array.isArray(priv.direct_memberships) ? priv.direct_memberships : [];

    const violations: string[] = [];
    if (priv.rolsuper) violations.push("SUPERUSER");
    if (priv.rolcreatedb) violations.push("CREATEDB");
    if (priv.rolcreaterole) violations.push("CREATEROLE");
    if (priv.rolreplication) violations.push("REPLICATION");
    if (priv.rolbypassrls) violations.push("BYPASSRLS");
    if (priv.rolinherit) violations.push("INHERIT");
    if (priv.has_db_create) violations.push("CREATE ON DATABASE");
    if (directMemberships.length > 0) {
      violations.push(`role memberships [${directMemberships.join(", ")}]`);
    }

    if (violations.length > 0) {
      throw new Error(
        `Refusing hosted migration on privileged role "${row.role_name}": prohibited privileges detected (${violations.join(", ")})`,
      );
    }

    return {
      database: row.db_name,
      user: row.role_name,
      sessionUser,
      isSuperuser,
      privileges: {
        rolsuper: priv.rolsuper,
        rolcreatedb: priv.rolcreatedb,
        rolcreaterole: priv.rolcreaterole,
        rolreplication: priv.rolreplication,
        rolbypassrls: priv.rolbypassrls,
        rolinherit: priv.rolinherit,
        hasDbCreate: priv.has_db_create,
        directMemberships,
      },
    };
  }

  return {
    database: row.db_name,
    user: row.role_name,
    sessionUser,
    isSuperuser,
  };
}
