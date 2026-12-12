/**
 * Phase 12 log redaction (`phase12-log-redaction-v1`).
 *
 * Applied to every metadata blob returned by the central log viewer. Redaction is defence in depth:
 * write paths already validate/limit metadata, but the viewer never trusts stored JSON.
 * Key-based AND value-based: secrets, tokens, credentials, personal identifiers, network
 * addresses, and long opaque strings are replaced with `[REDACTED]`.
 */

export const LOG_REDACTION_POLICY = "phase12-log-redaction-v1";
export const REDACTED = "[REDACTED]";

const SENSITIVE_KEY_RE =
  /pass(word|phrase)?|secret|token|cookie|authorization|bearer|credential|api[_-]?key|private|seed|mnemonic|otp|totp|recovery|session|csrf|hash|salt|signature|e[_-]?mail|birth|dob|phone|address|\bip\b|ip[_-]?(addr|address|hash)|user[_-]?agent|fingerprint|user[_-]?id|actor[_-]?id|target[_-]?id|account[_-]?id|xpub|wallet|iban|card|ssn/i;

const EMAIL_RE = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i;
const IPV4_RE = /\b(?:\d{1,3}\.){3}\d{1,3}\b/;
const IPV6_RE = /\b(?:[0-9a-f]{1,4}:){3,7}[0-9a-f]{1,4}\b/i;
const JWT_RE = /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{4,}\b/;
const BEARER_RE = /\bbearer\s+[A-Za-z0-9._~+/=-]{8,}/i;
const OPAQUE_SECRET_RE = /\b[A-Fa-f0-9]{32,}\b|\b[A-Za-z0-9+/_-]{40,}={0,2}(?![A-Za-z0-9+/_-])/;

const MAX_DEPTH = 6;
const MAX_ARRAY_ITEMS = 20;
const MAX_OBJECT_KEYS = 40;
const MAX_STRING_LENGTH = 240;

export function isSensitiveLogKey(key: string): boolean {
  return SENSITIVE_KEY_RE.test(key);
}

/** True when a string value looks like an email, IP, bearer/JWT, or long opaque secret. */
export function stringLooksSensitive(value: string): boolean {
  return (
    EMAIL_RE.test(value) ||
    IPV4_RE.test(value) ||
    IPV6_RE.test(value) ||
    JWT_RE.test(value) ||
    BEARER_RE.test(value) ||
    OPAQUE_SECRET_RE.test(value)
  );
}

export function redactLogString(value: string): string {
  if (stringLooksSensitive(value)) return REDACTED;
  return value.length > MAX_STRING_LENGTH ? `${value.slice(0, MAX_STRING_LENGTH)}…` : value;
}

export function redactLogValue(value: unknown, depth = 0): unknown {
  if (value === null || value === undefined) return null;
  if (typeof value === "string") return redactLogString(value);
  if (typeof value === "number" || typeof value === "boolean") return value;
  if (depth >= MAX_DEPTH) return "[TRUNCATED]";
  if (Array.isArray(value)) {
    const items = value.slice(0, MAX_ARRAY_ITEMS).map((v) => redactLogValue(v, depth + 1));
    if (value.length > MAX_ARRAY_ITEMS) items.push(`[+${value.length - MAX_ARRAY_ITEMS} more]`);
    return items;
  }
  if (typeof value === "object") {
    const out: Record<string, unknown> = {};
    const entries = Object.entries(value as Record<string, unknown>);
    for (const [k, v] of entries.slice(0, MAX_OBJECT_KEYS)) {
      out[k] = isSensitiveLogKey(k) ? REDACTED : redactLogValue(v, depth + 1);
    }
    if (entries.length > MAX_OBJECT_KEYS)
      out["[truncated_keys]"] = entries.length - MAX_OBJECT_KEYS;
    return out;
  }
  return REDACTED;
}

export function redactLogMetadata(meta: unknown): Record<string, unknown> {
  if (meta === null || typeof meta !== "object" || Array.isArray(meta)) return {};
  return redactLogValue(meta) as Record<string, unknown>;
}
