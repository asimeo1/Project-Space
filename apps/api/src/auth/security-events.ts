import { z } from "zod";
import type { Database, Tx } from "@retro-social/db/client";
import { recordSecurityEvent } from "@retro-social/db/client";
import type { EventOutcome } from "@retro-social/db";

const shortCode = z.string().regex(/^[a-z0-9_.-]{1,64}$/);
const shortEnum = <T extends readonly [string, ...string[]]>(vals: T) => z.enum(vals);

/**
 * Explicit allowlisted metadata schemas for ALL 18 required Phase 1C `auth.*` security events.
 * Every schema uses `.strict()` so arbitrary request fields, passwords, raw tokens, cookies,
 * or PII are rejected before reaching `recordSecurityEvent`.
 */
export const AUTH_SECURITY_EVENT_SCHEMAS = {
  "auth.registration.requested": z
    .object({
      antiBotProvider: shortCode,
      registrationEnabled: z.boolean(),
    })
    .strict(),
  "auth.registration.completed": z
    .object({
      ageBand: shortEnum(["minor_16_17", "adult"]),
      ageAssuranceStatus: shortEnum(["self_declared", "pending_vendor", "verified"]),
      verificationEmailQueued: z.boolean(),
    })
    .strict(),
  "auth.registration.rejected": z
    .object({
      reason: shortEnum([
        "registration_disabled",
        "underage",
        "invalid_dob",
        "username_reserved",
        "username_impersonation",
        "username_taken",
        "email_taken",
        "policy_mismatch",
        "breached_password",
        "antibot_failed",
        "rate_limited",
        "validation_failed",
      ]),
    })
    .strict(),
  "auth.login.succeeded": z
    .object({
      identifierKind: shortEnum(["username", "email"]),
      sessionScope: shortEnum(["standard", "restricted_appeals"]),
      credentialRehashed: z.boolean(),
    })
    .strict(),
  "auth.login.failed": z
    .object({
      identifierKind: shortEnum(["username", "email", "invalid"]),
      reason: shortEnum([
        "invalid_credentials",
        "email_unverified",
        "account_suspended",
        "account_terminated",
        "account_deleted",
        "age_ineligible",
        "synthetic_disabled",
        "rate_limited",
        "antibot_required",
        "antibot_failed",
        "mfa_required",
      ]),
    })
    .strict(),
  "auth.activity.suspicious": z
    .object({
      signal: shortEnum([
        "credential_stuffing_burst",
        "token_purpose_mismatch",
        "cookie_smuggling_detected",
        "csrf_origin_mismatch",
        "invalid_request_id_header",
        "excessive_failed_logins",
        "unsafe_stored_password_hash",
        "totp_replay_detected",
        "mfa_challenge_replay",
      ]),
      severity: shortEnum(["low", "medium", "high"]),
    })
    .strict(),
  "auth.session.created": z
    .object({
      sessionScope: shortEnum(["standard", "restricted_appeals"]),
      rotatedFromSessionId: z.string().uuid().optional(),
    })
    .strict(),
  "auth.session.revoked": z
    .object({
      revokedSessionId: z.string().uuid(),
      reason: shortEnum([
        "user_logout",
        "user_revoked_device",
        "session_rotated",
        "idle_expired",
        "absolute_expired",
        "admin_revoked",
      ]),
    })
    .strict(),
  "auth.session.revoked_all": z
    .object({
      revokedCount: z.number().int().min(0).max(10_000),
      reason: shortEnum([
        "logout_all",
        "password_changed",
        "password_reset",
        "account_suspended",
        "account_terminated",
        "security_incident",
        "staff_role_revoked",
        "mfa_changed",
      ]),
    })
    .strict(),
  "auth.email_verification.requested": z
    .object({
      trigger: shortEnum(["registration", "resend"]),
      outboxQueued: z.boolean(),
    })
    .strict(),
  "auth.email_verification.completed": z
    .object({
      targetEmailId: z.string().uuid(),
      accountActivated: z.boolean(),
    })
    .strict(),
  "auth.password_recovery.requested": z
    .object({
      accountMatched: z.boolean(),
      outboxQueued: z.boolean(),
    })
    .strict(),
  "auth.password_reset.completed": z
    .object({
      sessionsRevoked: z.number().int().min(0).max(10_000),
      notificationQueued: z.boolean(),
    })
    .strict(),
  "auth.password.changed": z
    .object({
      otherSessionsRevoked: z.number().int().min(0).max(10_000),
      currentSessionRotated: z.boolean(),
      notificationQueued: z.boolean(),
    })
    .strict(),
  "auth.email_change.requested": z
    .object({
      pendingEmailId: z.string().uuid(),
      oldEmailNotified: z.boolean(),
    })
    .strict(),
  "auth.email_change.completed": z
    .object({
      newPrimaryEmailId: z.string().uuid(),
      revokedPendingTokens: z.number().int().min(0).max(1_000),
    })
    .strict(),
  "auth.rate_limit.triggered": z
    .object({
      control: shortCode,
      dimension: shortEnum(["ip", "identifier", "account", "session", "global"]),
      retryAfterSeconds: z.number().int().min(1).max(86_400),
    })
    .strict(),
  "auth.antibot.rejected": z
    .object({
      provider: shortCode,
      action: shortCode,
      reason: shortEnum([
        "missing_token",
        "invalid_token",
        "expired_token",
        "replayed_token",
        "hostname_mismatch",
        "action_mismatch",
        "provider_unavailable",
      ]),
    })
    .strict(),
  "auth.mfa.challenge_created": z
    .object({
      purpose: shortEnum(["mfa_login_verify", "mfa_enrollment_required"]),
      isStaff: z.boolean(),
    })
    .strict(),
  "auth.mfa.enrolled": z
    .object({
      method: shortEnum(["totp"]),
      keyVersion: shortCode,
      codesIssuedCount: z.number().int().min(1).max(20),
    })
    .strict(),
  "auth.mfa.verified": z
    .object({
      method: shortEnum(["totp", "recovery_code"]),
      context: shortEnum(["login_challenge", "step_up"]),
      sessionPrivilegeTier: shortEnum(["user", "staff"]),
    })
    .strict(),
  "auth.mfa.failed": z
    .object({
      method: shortEnum(["totp", "recovery_code"]),
      reason: shortEnum([
        "invalid_code",
        "totp_replay",
        "challenge_expired",
        "challenge_exhausted",
        "crypto_error",
      ]),
    })
    .strict(),
  "auth.mfa.recovery_codes_regenerated": z
    .object({
      codesIssued: z.number().int().min(1).max(20),
      otherSessionsRevoked: z.number().int().min(0).max(10_000),
    })
    .strict(),
  "auth.rbac.role_assigned": z
    .object({
      roleKey: shortCode,
      targetUserId: z.string().uuid(),
    })
    .strict(),
  "auth.rbac.role_revoked": z
    .object({
      roleKey: shortCode,
      targetUserId: z.string().uuid(),
      sessionsRevoked: z.number().int().min(0).max(10_000),
    })
    .strict(),
} as const;

export type AuthSecurityEventCategory = keyof typeof AUTH_SECURITY_EVENT_SCHEMAS;

export type AuthSecurityEventMeta<C extends AuthSecurityEventCategory> = z.infer<
  (typeof AUTH_SECURITY_EVENT_SCHEMAS)[C]
>;

export interface RecordAuthSecurityEventInput<C extends AuthSecurityEventCategory> {
  category: C;
  outcome: EventOutcome;
  userId?: string | null;
  sessionId?: string | null;
  requestId?: string | null;
  ip?: string | null;
  countryApprox?: string | null;
  meta: AuthSecurityEventMeta<C>;
}

/**
 * Validate allowlisted metadata for an `auth.*` security event strictly against its
 * event-specific `.strict()` Zod schema before persistence.
 */
export function validateAuthSecurityEventMeta<C extends AuthSecurityEventCategory>(
  category: C,
  meta: unknown,
): AuthSecurityEventMeta<C> {
  const schema = AUTH_SECURITY_EVENT_SCHEMAS[category];
  return schema.parse(meta) as AuthSecurityEventMeta<C>;
}

export async function recordAuthSecurityEvent<C extends AuthSecurityEventCategory>(
  db: Database | Tx,
  input: RecordAuthSecurityEventInput<C>,
): Promise<{ id: string }> {
  const validatedMeta = validateAuthSecurityEventMeta(input.category, input.meta);
  return recordSecurityEvent(db, {
    category: input.category,
    outcome: input.outcome,
    userId: input.userId ?? null,
    sessionId: input.sessionId ?? null,
    requestId: input.requestId ?? null,
    ip: input.ip ?? null,
    countryApprox: input.countryApprox ?? null,
    meta: validatedMeta as Record<string, unknown>,
  });
}
