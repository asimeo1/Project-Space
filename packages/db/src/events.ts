import { randomUUID } from "node:crypto";
import type { Database } from "./client.js";
import type { Tx } from "./tx.js";
import { auditLogs } from "./schema/audit.js";
import { securityEvents } from "./schema/security.js";
import { outboxEvents } from "./schema/outbox.js";

type DbOrTx = Database | Tx;

export const MAX_AUDIT_META_BYTES = 16_384;
export const MAX_OUTBOX_PAYLOAD_BYTES = 65_536;
export const MAX_NESTING_DEPTH = 6;
export const MAX_SAFE_ERROR_LENGTH = 2_000;

export const NAMESPACED_IDENTIFIER_RE = /^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)+$/;

export type EventOutcome = "success" | "failure" | "denied" | "error";

const ALLOWED_OUTCOMES = new Set<EventOutcome>(["success", "failure", "denied", "error"]);

/**
 * Keys that must never appear inside audit metadata, security event metadata, or outbox payloads.
 * Checked case-insensitively after stripping separators (`_`, `-`).
 */
const PROHIBITED_KEY_FRAGMENTS = [
  "password",
  "passwd",
  "pwd",
  "secret",
  "rawtoken",
  "sessiontoken",
  "accesstoken",
  "refreshtoken",
  "authtoken",
  "bearertoken",
  "tokenhash",
  "mfasecret",
  "totpsecret",
  "recoverycode",
  "privatekey",
  "apikey",
  "authorization",
  "cookie",
  "setcookie",
  "dateofbirth",
  "ssn",
  "creditcard",
] as const;

const EXACT_PROHIBITED_KEYS = new Set(["token", "dob", "jwt", "hash"]);

/** Value patterns that indicate leaked credentials or raw secrets. */
const PROHIBITED_VALUE_PATTERNS: Array<{ name: string; re: RegExp }> = [
  { name: "Argon2 PHC hash", re: /\$argon2(?:id|i|d)\$/i },
  { name: "PEM private key", re: /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----/ },
  {
    name: "JWT bearer token",
    re: /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/,
  },
  { name: "AWS access key", re: /\bAKIA[0-9A-Z]{16}\b/ },
  { name: "PostgreSQL URL with credentials", re: /postgres(?:ql)?:\/\/[^:\s/]+:[^@\s/]+@/i },
];

function normalizeKeyForCheck(key: string): string {
  return key.toLowerCase().replaceAll(/[_-]/g, "");
}

function inspectValue(value: unknown, path: string, depth: number): void {
  if (depth > MAX_NESTING_DEPTH) {
    throw new Error(
      `Metadata/payload exceeds maximum nesting depth (${MAX_NESTING_DEPTH}) at "${path}"`,
    );
  }

  if (value === null || typeof value === "boolean" || typeof value === "number") {
    if (typeof value === "number" && !Number.isFinite(value)) {
      throw new Error(`Non-finite numeric value rejected at "${path}"`);
    }
    return;
  }

  if (typeof value === "string") {
    for (const pattern of PROHIBITED_VALUE_PATTERNS) {
      if (pattern.re.test(value)) {
        throw new Error(
          `Prohibited sensitive value (${pattern.name}) rejected in metadata/payload at "${path}"`,
        );
      }
    }
    return;
  }

  if (Array.isArray(value)) {
    value.forEach((item, idx) => inspectValue(item, `${path}[${idx}]`, depth + 1));
    return;
  }

  if (typeof value === "object") {
    for (const [key, nested] of Object.entries(value as Record<string, unknown>)) {
      const normalized = normalizeKeyForCheck(key);
      if (
        EXACT_PROHIBITED_KEYS.has(normalized) ||
        PROHIBITED_KEY_FRAGMENTS.some((frag) => normalized.includes(frag))
      ) {
        throw new Error(
          `Prohibited sensitive field "${key}" rejected in metadata/payload at "${path}.${key}"`,
        );
      }
      inspectValue(nested, `${path}.${key}`, depth + 1);
    }
    return;
  }

  throw new Error(`Unsupported value type "${typeof value}" in metadata/payload at "${path}"`);
}

/**
 * Validate that a JSON object is safe for audit/security/outbox storage:
 * plain JSON object, bounded UTF-8 byte size, bounded nesting depth, and zero sensitive keys/values.
 */
export function validateSafeJsonObject(
  input: Record<string, unknown>,
  maxBytes: number,
  label = "metadata",
): Record<string, unknown> {
  if (input === null || typeof input !== "object" || Array.isArray(input)) {
    throw new Error(`${label} must be a plain JSON object`);
  }

  inspectValue(input, "$", 0);

  const serialized = JSON.stringify(input);
  const byteLength = Buffer.byteLength(serialized, "utf8");
  if (byteLength > maxBytes) {
    throw new Error(
      `${label} size (${byteLength} bytes) exceeds maximum allowed (${maxBytes} bytes)`,
    );
  }

  return input;
}

/**
 * Produce a safe, bounded error summary for `outbox_events.last_error`
 * stripping embedded credentials and enforcing max length.
 */
export function formatSafeOutboxError(err: unknown): string {
  const raw = err instanceof Error ? `${err.name}: ${err.message}` : String(err);
  const scrubbed = raw
    .replaceAll(/postgres(?:ql)?:\/\/[^:\s/]+:[^@\s/]+@/gi, "postgres://***:***@")
    .replaceAll(/\$argon2(?:id|i|d)\$\S+/gi, "[redacted-hash]")
    .replaceAll(/eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/g, "[redacted-jwt]");
  return scrubbed.slice(0, MAX_SAFE_ERROR_LENGTH);
}

function assertNamespacedIdentifier(value: string, label: string): void {
  if (!NAMESPACED_IDENTIFIER_RE.test(value)) {
    throw new Error(
      `Invalid ${label} "${value}": must be dot-namespaced lowercase identifier (e.g. "staff.role.assign")`,
    );
  }
}

function assertOutcome(outcome: EventOutcome): void {
  if (!ALLOWED_OUTCOMES.has(outcome)) {
    throw new Error(`Invalid outcome "${String(outcome)}"`);
  }
}

export interface AuditLogInput {
  category: string;
  actorUserId?: string | null;
  targetUserId?: string | null;
  requestId?: string | null;
  outcome: EventOutcome;
  meta?: Record<string, unknown>;
  sourceContext?: string | null;
}

/**
 * Validated write contract for privileged `audit_logs`.
 */
export async function recordAuditLog(db: DbOrTx, input: AuditLogInput): Promise<{ id: string }> {
  assertNamespacedIdentifier(input.category, "audit category");
  assertOutcome(input.outcome);
  const safeMeta = validateSafeJsonObject(input.meta ?? {}, MAX_AUDIT_META_BYTES, "audit meta");

  const rows = await db
    .insert(auditLogs)
    .values({
      category: input.category,
      actorUserId: input.actorUserId ?? null,
      targetUserId: input.targetUserId ?? null,
      requestId: input.requestId ?? null,
      outcome: input.outcome,
      meta: safeMeta,
      sourceContext: input.sourceContext ?? null,
    })
    .returning({ id: auditLogs.id });

  return rows[0]!;
}

export interface SecurityEventInput {
  category: string;
  userId?: string | null;
  sessionId?: string | null;
  requestId?: string | null;
  outcome: EventOutcome;
  ip?: string | null;
  countryApprox?: string | null;
  meta?: Record<string, unknown>;
}

/**
 * Validated write contract for `security_events`.
 */
export async function recordSecurityEvent(
  db: DbOrTx,
  input: SecurityEventInput,
): Promise<{ id: string }> {
  assertNamespacedIdentifier(input.category, "security event category");
  assertOutcome(input.outcome);
  const safeMeta = validateSafeJsonObject(
    input.meta ?? {},
    MAX_AUDIT_META_BYTES,
    "security event meta",
  );

  const rows = await db
    .insert(securityEvents)
    .values({
      category: input.category,
      userId: input.userId ?? null,
      sessionId: input.sessionId ?? null,
      requestId: input.requestId ?? null,
      outcome: input.outcome,
      ip: input.ip ?? null,
      countryApprox: input.countryApprox ?? null,
      meta: safeMeta,
    })
    .returning({ id: securityEvents.id });

  return rows[0]!;
}

export interface OutboxEventInput {
  eventId?: string;
  eventType: string;
  payloadVersion?: number;
  payload: Record<string, unknown>;
  idempotencyKey?: string | null;
}

/**
 * Validated write contract for `outbox_events`.
 * Call inside the same `withTransaction(db, ...)` as the domain state change.
 */
export async function enqueueOutboxEvent(
  db: DbOrTx,
  input: OutboxEventInput,
): Promise<{ id: string; eventId: string }> {
  assertNamespacedIdentifier(input.eventType, "outbox eventType");
  const payloadVersion = input.payloadVersion ?? 1;
  if (!Number.isInteger(payloadVersion) || payloadVersion < 1) {
    throw new Error(`Invalid outbox payloadVersion "${payloadVersion}": must be positive integer`);
  }
  const safePayload = validateSafeJsonObject(
    input.payload,
    MAX_OUTBOX_PAYLOAD_BYTES,
    "outbox payload",
  );

  const eventId = input.eventId ?? randomUUID();
  const rows = await db
    .insert(outboxEvents)
    .values({
      eventId,
      eventType: input.eventType,
      payloadVersion,
      payload: safePayload,
      status: "pending",
      attemptCount: 0,
      idempotencyKey: input.idempotencyKey ?? null,
    })
    .returning({ id: outboxEvents.id, eventId: outboxEvents.eventId });

  return rows[0]!;
}
