/**
 * `@retro-social/db` — pure schema types, normalization, age-evaluation, and validation helpers.
 *
 * Server-only database access and write contracts live exclusively under:
 * - `@retro-social/db/client`   (pool, transactions, token consumption, audit/outbox writers)
 * - `@retro-social/db/migrate`  (advisory-locked migrations)
 * - `@retro-social/db/roles`    (local/test PostgreSQL privilege separation)
 * - `@retro-social/db/seed`     (fail-closed local/test seed)
 * - `@retro-social/db/test-utils` (fail-closed disposable test helpers)
 *
 * Browser / Next.js (`apps/web`), `apps/sandbox-renderer`, and browser-shared packages
 * are forbidden from importing `@retro-social/db` (enforced by ESLint + dependency-graph tests).
 */

export const dbPackageVersion = "0.2.0";

export * from "./schema/index.js";
export * from "./starter-assets.js";
export * from "./phase5-seed.js";
export * from "./phase6-seed.js";
export * from "./phase7-emoticons.js";
export * from "./phase7-seed.js";
export * from "./phase8-seed.js";
export * from "./progression-artwork.js";
export * from "./progression-metrics.js";
export * from "./phase9-seed.js";
export * from "./phase9-baseline.js";
export * from "./phase10-seed.js";
export * from "./message-crypto.js";
export * from "./identity.js";
export * from "./age.js";
export * from "./crypto-format.js";
export {
  MAX_AUDIT_META_BYTES,
  MAX_OUTBOX_PAYLOAD_BYTES,
  MAX_SAFE_ERROR_LENGTH,
  MAX_FREE_FORM_ID_LENGTH,
  NAMESPACED_IDENTIFIER_RE,
  SAFE_REQUEST_ID_RE,
  SAFE_SOURCE_CONTEXT_RE,
  SAFE_IDEMPOTENCY_KEY_RE,
  ISO_COUNTRY_ALPHA2_RE,
  validateSafeJsonObject,
  validateOptionalRequestId,
  validateOptionalSourceContext,
  validateOptionalIpAddress,
  validateOptionalCountryApprox,
  validateOptionalIdempotencyKey,
  formatSafeOutboxError,
  type EventOutcome,
  type AuditLogInput,
  type SecurityEventInput,
  type OutboxEventInput,
} from "./events.js";
