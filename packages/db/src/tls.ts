import { readFileSync } from "node:fs";
import type { ConnectionOptions } from "node:tls";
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
 * Why this exists:
 * - `node-postgres` / `pg-connection-string` does NOT guarantee strict CA + hostname
 *   verification for `sslmode=require` (and depending on driver version can silently
 *   weaken certificate verification unless explicit `tls.ConnectionOptions` are supplied).
 * - For all non-loopback targets (including hosted Supabase direct & Supavisor pooler),
 *   this helper enforces `sslmode=verify-full`, `rejectUnauthorized: true`, default
 *   RFC 2818 hostname identity verification (`servername: target.host`), and optional
 *   Root CA pinning (`ca` / `DATABASE_SSL_CA` / `DATABASE_SSL_CA_PATH`).
 * - Unconditionally rejects `rejectUnauthorized: false` and insecure `sslmode` values
 *   (`disable`, `allow`, `prefer`, `require`, `verify-ca`, or omitted) on non-loopback hosts.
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
  const rawSslMode = parsedUrl.searchParams.get("sslmode")?.trim().toLowerCase();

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
    ...(ca ? { ca } : {}),
  };
}
