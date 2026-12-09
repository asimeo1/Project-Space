import { readFileSync } from "node:fs";
import tls, { type ConnectionOptions } from "node:tls";
import type pg from "pg";
import { isLoopbackHost, parsePostgresUrl } from "./db-guard.js";

export interface PostgresTlsOptions {
  /** PEM-encoded Root CA certificate(s) (e.g. Supabase Root CA) for verified TLS. */
  ca?: string;
  /** Filesystem path to a PEM-encoded Root CA bundle. */
  caPath?: string;
  /**
   * Explicitly forbidden to set `false` — included in the type only so callers
   * attempting to disable certificate verification fail closed at runtime.
   */
  rejectUnauthorized?: boolean;
}

export interface BuildPostgresPoolConfigOptions {
  max?: number;
  idleTimeoutMillis?: number;
  connectionTimeoutMillis?: number;
  applicationName?: string;
  /** Optional PostgreSQL startup options (e.g. `-c search_path=app,pg_catalog`). */
  options?: string;
  /** Verified TLS options (CA pinning, etc.). */
  tls?: PostgresTlsOptions;
}

const PEM_CERT_MARKER = "-----BEGIN CERTIFICATE-----";

function loadOptionalCaPem(
  options: PostgresTlsOptions | undefined,
  env: NodeJS.ProcessEnv,
): string | undefined {
  const inlineCa = options?.ca?.trim() || env.DATABASE_SSL_CA?.trim();
  if (inlineCa) {
    if (!inlineCa.includes(PEM_CERT_MARKER)) {
      throw new Error("Invalid DATABASE_SSL_CA / tls.ca value: expected PEM-encoded certificate");
    }
    return inlineCa;
  }

  const caPath = options?.caPath?.trim() || env.DATABASE_SSL_CA_PATH?.trim();
  if (caPath) {
    const content = readFileSync(caPath, "utf8").trim();
    if (!content.includes(PEM_CERT_MARKER)) {
      throw new Error(`Invalid CA bundle at "${caPath}": expected PEM-encoded certificate`);
    }
    return content;
  }

  return undefined;
}

/**
 * Resolve verified `node-postgres` (`pg`) TLS options for a PostgreSQL connection string.
 *
 * IMPORTANT: Do NOT pass `{ connectionString, ssl }` together to `new pg.Pool(...)` or
 * `new pg.Client(...)`, because `pg@8.x` merges `pg-connection-string`'s `parse(connectionString)`
 * OVER `config`, silently replacing `config.ssl` with `{}` whenever `sslmode=` appears in the URL
 * (which drops custom `ca` and `servername`). Always construct `pg.PoolConfig` via
 * `buildPostgresPoolConfig(...)`, which sets discrete connection fields without `connectionString`.
 */
export function resolvePostgresTlsConfig(
  connectionString: string,
  options?: PostgresTlsOptions,
  env: NodeJS.ProcessEnv = process.env,
): ConnectionOptions | undefined {
  if (options?.rejectUnauthorized === false) {
    throw new Error(
      "Refusing insecure PostgreSQL TLS configuration: rejectUnauthorized=false is forbidden",
    );
  }

  const target = parsePostgresUrl(connectionString);
  const parsedUrl = new URL(connectionString.trim());

  // Reject duplicate or conflicting sslmode query parameters (e.g. ?sslmode=verify-full&sslmode=disable).
  const sslModes = parsedUrl.searchParams.getAll("sslmode").map((v) => v.trim().toLowerCase());
  if (sslModes.length > 1) {
    throw new Error(
      `Refusing PostgreSQL URL with conflicting/duplicate sslmode parameters (target: ${target.redacted})`,
    );
  }
  const rawSslMode = sslModes[0];

  if (isLoopbackHost(target.host)) {
    if (!rawSslMode || rawSslMode === "disable" || rawSslMode === "prefer") {
      return undefined;
    }
    if (rawSslMode !== "verify-full") {
      throw new Error(
        `Refusing weak PostgreSQL sslmode="${rawSslMode}" on loopback target ${target.redacted}; use sslmode=verify-full or omit for local loopback`,
      );
    }
    const ca = loadOptionalCaPem(options, env);
    return {
      rejectUnauthorized: true,
      servername: target.host,
      checkServerIdentity: tls.checkServerIdentity,
      ...(ca ? { ca } : {}),
    };
  }

  // Non-loopback / hosted target: verified TLS with full CA + hostname verification is mandatory.
  if (rawSslMode !== "verify-full") {
    throw new Error(
      `Refusing non-loopback PostgreSQL connection without verified TLS: expected sslmode=verify-full (got ${rawSslMode ? `"${rawSslMode}"` : "unset"}) for target ${target.redacted}`,
    );
  }

  const ca = loadOptionalCaPem(options, env);
  return {
    rejectUnauthorized: true,
    servername: target.host,
    checkServerIdentity: tls.checkServerIdentity,
    ...(ca ? { ca } : {}),
  };
}

/**
 * Single authoritative builder for `pg.PoolConfig` / `pg.ClientConfig` across all
 * server, migration, worker, and operational PostgreSQL connections.
 *
 * - Strictly parses & validates the connection URL (rejecting disallowed/conflicting options).
 * - Resolves verified TLS (`resolvePostgresTlsConfig`).
 * - Emits discrete `host`, `port`, `database`, `user`, `password`, and `ssl` fields WITHOUT
 *   `connectionString`, so `pg-connection-string` can NEVER override `ssl`, `ca`, or `servername`.
 */
export function buildPostgresPoolConfig(
  connectionString: string,
  poolOptions: BuildPostgresPoolConfigOptions = {},
  env: NodeJS.ProcessEnv = process.env,
): pg.PoolConfig {
  const target = parsePostgresUrl(connectionString);
  const parsedUrl = new URL(connectionString.trim());
  const ssl = resolvePostgresTlsConfig(connectionString, poolOptions.tls, env);

  const urlAppName = parsedUrl.searchParams.get("application_name")?.trim();
  const urlConnectTimeout = parsedUrl.searchParams.get("connect_timeout")?.trim();
  const connectionTimeoutMillis =
    poolOptions.connectionTimeoutMillis ??
    (urlConnectTimeout ? Number.parseInt(urlConnectTimeout, 10) * 1_000 : 10_000);

  const decodedPassword = parsedUrl.password ? decodeURIComponent(parsedUrl.password) : undefined;
  // Strip IPv6 brackets for node `net.connect` / `tls.connect` host compatibility.
  const host =
    target.host.startsWith("[") && target.host.endsWith("]")
      ? target.host.slice(1, -1)
      : target.host;

  const config: pg.PoolConfig = {
    host,
    port: target.port,
    database: target.database,
    ...(target.username ? { user: target.username } : {}),
    ...(decodedPassword !== undefined ? { password: decodedPassword } : {}),
    ...(poolOptions.max !== undefined ? { max: poolOptions.max } : {}),
    ...(poolOptions.idleTimeoutMillis !== undefined
      ? { idleTimeoutMillis: poolOptions.idleTimeoutMillis }
      : {}),
    connectionTimeoutMillis,
    application_name: poolOptions.applicationName ?? urlAppName ?? "retro-social",
    ...(poolOptions.options ? { options: poolOptions.options } : {}),
    ...(ssl ? { ssl } : {}),
  };

  return config;
}
