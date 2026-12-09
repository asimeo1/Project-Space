import { randomUUID } from "node:crypto";
import { isIP } from "node:net";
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
export const MAX_FREE_FORM_ID_LENGTH = 128;

export const NAMESPACED_IDENTIFIER_RE = /^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)+$/;
export const SAFE_REQUEST_ID_RE = /^[A-Za-z0-9._:-]{1,128}$/;
export const SAFE_SOURCE_CONTEXT_RE = /^[a-z0-9][a-z0-9._:/-]{0,127}$/;
export const SAFE_IDEMPOTENCY_KEY_RE = /^[A-Za-z0-9._:-]{1,128}$/;
export const ISO_COUNTRY_ALPHA2_RE = /^[A-Z]{2}$/;

export type EventOutcome = "success" | "failure" | "denied" | "error";

const ALLOWED_OUTCOMES = new Set<EventOutcome>(["success", "failure", "denied", "error"]);

/**
 * PRELIMINARY DEFENSIVE LAYER ONLY (REV1-05):
 *
 * Generic key-fragment and regex pattern checks below are a baseline safety net —
 * they are NOT comprehensive secret detection and CANNOT catch arbitrary opaque secrets,
 * custom PII formats, or high-entropy values stored under innocuous keys.
 *
 * Mandatory architectural rules for Phase 1C+ callers:
 * 1. Future authentication, recovery, and MFA events MUST define strict, allowlisted
 *    event-specific payload/metadata schemas rather than arbitrary `Record<string, unknown>`.
 * 2. Privileged event writers (`recordAuditLog`, `recordSecurityEvent`) must NEVER accept
 *    arbitrary user-controlled metadata objects.
 * 3. Direct database `INSERT`s bypass these application writers and are NOT equivalent to
 *    validated event-writing contracts (PostgreSQL CHECK constraints enforce structural bounds
 *    and safe free-form formats, not semantic allowlists).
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

/** Value patterns that indicate leaked credentials or raw secrets (preliminary defense only). */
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

function assertNoProhibitedStringPattern(value: string, label: string): void {
  for (const pattern of PROHIBITED_VALUE_PATTERNS) {
    if (pattern.re.test(value)) {
      throw new Error(`Prohibited sensitive value (${pattern.name}) rejected in ${label}`);
    }
  }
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
    assertNoProhibitedStringPattern(value, `metadata/payload at "${path}"`);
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
 * Preliminary defensive validator for JSON objects stored in audit/security/outbox records:
 * enforces plain JSON object, bounded UTF-8 byte size, bounded nesting depth, and rejects
 * obvious sensitive key fragments and credential-shaped strings.
 *
 * Does NOT replace event-specific allowlisted contracts in Phase 1C+.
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
 * Validate optional `requestId` so free-form headers, URLs, query strings, or secrets
 * cannot be persisted into correlation columns.
 */
export function validateOptionalRequestId(value: string | null | undefined): string | null {
  if (value === undefined || value === null) return null;
  const trimmed = value.trim();
  if (!SAFE_REQUEST_ID_RE.test(trimmed)) {
    throw new Error(
      `Invalid requestId: must match ${SAFE_REQUEST_ID_RE} (1..${MAX_FREE_FORM_ID_LENGTH} safe identifier characters)`,
    );
  }
  assertNoProhibitedStringPattern(trimmed, "requestId");
  return trimmed;
}

/**
 * Validate optional `sourceContext` as a bounded structured subsystem identifier
 * (e.g. "api.admin.roles" or "worker.age.reconcile"), never arbitrary prose, URLs, or headers.
 */
export function validateOptionalSourceContext(value: string | null | undefined): string | null {
  if (value === undefined || value === null) return null;
  const trimmed = value.trim();
  if (!SAFE_SOURCE_CONTEXT_RE.test(trimmed)) {
    throw new Error(
      `Invalid sourceContext: must match ${SAFE_SOURCE_CONTEXT_RE} (bounded lowercase structured identifier)`,
    );
  }
  assertNoProhibitedStringPattern(trimmed, "sourceContext");
  return trimmed;
}

/**
 * Validate optional IP address strictly using Node's `net.isIP` (IPv4 or IPv6 only).
 */
export function validateOptionalIpAddress(value: string | null | undefined): string | null {
  if (value === undefined || value === null) return null;
  const trimmed = value.trim();
  if (trimmed.length > 64 || isIP(trimmed) === 0) {
    throw new Error("Invalid security event IP address: expected strict IPv4 or IPv6 literal");
  }
  return trimmed;
}

/**
 * Validate optional approximate country code as ISO 3166-1 alpha-2 uppercase (e.g. "US", "GB", "ZZ").
 */
export function validateOptionalCountryApprox(value: string | null | undefined): string | null {
  if (value === undefined || value === null) return null;
  const trimmed = value.trim();
  if (!ISO_COUNTRY_ALPHA2_RE.test(trimmed)) {
    throw new Error(
      `Invalid countryApprox "${trimmed}": expected 2-letter uppercase ISO 3166-1 alpha-2 code`,
    );
  }
  return trimmed;
}

/**
 * Validate optional outbox `idempotencyKey` as a bounded safe identifier.
 */
export function validateOptionalIdempotencyKey(value: string | null | undefined): string | null {
  if (value === undefined || value === null) return null;
  const trimmed = value.trim();
  if (!SAFE_IDEMPOTENCY_KEY_RE.test(trimmed)) {
    throw new Error(
      `Invalid idempotencyKey: must match ${SAFE_IDEMPOTENCY_KEY_RE} (1..${MAX_FREE_FORM_ID_LENGTH} safe identifier characters)`,
    );
  }
  assertNoProhibitedStringPattern(trimmed, "idempotencyKey");
  return trimmed;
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
 * Callers must NEVER pass arbitrary user-controlled metadata blobs; future privileged actions
 * must use event-specific allowlisted metadata schemas.
 */
export async function recordAuditLog(db: DbOrTx, input: AuditLogInput): Promise<{ id: string }> {
  assertNamespacedIdentifier(input.category, "audit category");
  assertOutcome(input.outcome);
  const requestId = validateOptionalRequestId(input.requestId);
  const sourceContext = validateOptionalSourceContext(input.sourceContext);
  const safeMeta = validateSafeJsonObject(input.meta ?? {}, MAX_AUDIT_META_BYTES, "audit meta");

  const rows = await db
    .insert(auditLogs)
    .values({
      category: input.category,
      actorUserId: input.actorUserId ?? null,
      targetUserId: input.targetUserId ?? null,
      requestId,
      outcome: input.outcome,
      meta: safeMeta,
      sourceContext,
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
 * Callers must NEVER pass arbitrary user-controlled metadata blobs; future auth, recovery,
 * and MFA events must use explicit allowlisted event-specific schemas.
 */
export async function recordSecurityEvent(
  db: DbOrTx,
  input: SecurityEventInput,
): Promise<{ id: string }> {
  assertNamespacedIdentifier(input.category, "security event category");
  assertOutcome(input.outcome);
  const requestId = validateOptionalRequestId(input.requestId);
  const ip = validateOptionalIpAddress(input.ip);
  const countryApprox = validateOptionalCountryApprox(input.countryApprox);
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
      requestId,
      outcome: input.outcome,
      ip,
      countryApprox,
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
  const idempotencyKey = validateOptionalIdempotencyKey(input.idempotencyKey);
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
      idempotencyKey,
    })
    .returning({ id: outboxEvents.id, eventId: outboxEvents.eventId });

  return rows[0]!;
}
