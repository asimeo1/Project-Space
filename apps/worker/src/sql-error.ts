/**
 * Sanitize PostgreSQL / driver errors for structured worker diagnostics.
 * Never includes connection strings, passwords, or query parameter values.
 */
export function extractSqlState(err: unknown): string | null {
  if (!err || typeof err !== "object") return null;
  const rec = err as { code?: unknown; cause?: { code?: unknown } };
  if (typeof rec.code === "string" && /^[0-9A-Z]{5}$/.test(rec.code)) return rec.code;
  if (typeof rec.cause?.code === "string" && /^[0-9A-Z]{5}$/.test(rec.cause.code)) {
    return rec.cause.code;
  }
  return null;
}

export function sanitizeDbErrorMeta(err: unknown): {
  sqlstate: string | null;
  errorName: string;
  errorMessage: string;
} {
  const sqlstate = extractSqlState(err);
  const errorName = err instanceof Error ? err.name : "Error";
  const raw = err instanceof Error ? err.message : String(err ?? "unknown");
  const errorMessage = raw
    .replace(/postgresql:\/\/[^\s"']+/gi, "postgresql://REDACTED")
    .replace(/password=[^&\s]+/gi, "password=REDACTED")
    .replace(/:[^:@/\s]+@/g, ":***@")
    .slice(0, 180);
  return { sqlstate, errorName, errorMessage };
}
