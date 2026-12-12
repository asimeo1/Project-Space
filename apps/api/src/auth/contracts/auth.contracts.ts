import { z } from "zod";
import type { AccountStatus, AgeAssuranceStatus, AgeEligibility } from "@retro-social/shared";
import type { AgeRestrictionsRecord } from "@retro-social/db";
import type { SessionScope } from "../token.service.js";

/** Strict maximum body size for JSON auth endpoints (16 KiB). */
export const MAX_AUTH_REQUEST_BODY_BYTES = 16_384;

/** Proposed default password bounds (see Decision Register `AUTH-PASSWORD-POLICY`). */
export const MIN_NEW_PASSWORD_CODEPOINTS = 15;
export const MAX_PASSWORD_CODEPOINTS = 128;
export const MAX_PASSWORD_UTF8_BYTES = 1_024;

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const OPAQUE_TOKEN_RE = /^[A-Za-z0-9_-]{32,128}$/;
const POLICY_VERSION_RE = /^[a-zA-Z0-9._-]{1,64}$/;

/**
 * New-password DTO validator:
 * - Enforces >= 15 Unicode codepoints, <= 128 codepoints, <= 1024 UTF-8 bytes without truncation.
 * - No arbitrary composition requirements.
 */
const newPasswordSchema = z
  .string()
  .refine((v) => Array.from(v).length >= MIN_NEW_PASSWORD_CODEPOINTS, {
    message: `Password must be at least ${MIN_NEW_PASSWORD_CODEPOINTS} characters`,
  })
  .refine((v) => Array.from(v).length <= MAX_PASSWORD_CODEPOINTS, {
    message: `Password must not exceed ${MAX_PASSWORD_CODEPOINTS} characters`,
  })
  .refine((v) => Buffer.byteLength(v, "utf8") <= MAX_PASSWORD_UTF8_BYTES, {
    message: `Password exceeds maximum byte limit (${MAX_PASSWORD_UTF8_BYTES} bytes)`,
  });

/**
 * Existing-credential password DTO validator (login / currentPassword):
 * - Preserves verification compatibility for existing legitimate credentials shorter than 15 chars,
 *   while still rejecting empty or oversized inputs without silent truncation.
 */
const existingPasswordSchema = z
  .string()
  .min(1)
  .refine((v) => Array.from(v).length <= MAX_PASSWORD_CODEPOINTS, {
    message: `Password must not exceed ${MAX_PASSWORD_CODEPOINTS} characters`,
  })
  .refine((v) => Buffer.byteLength(v, "utf8") <= MAX_PASSWORD_UTF8_BYTES, {
    message: `Password exceeds maximum byte limit (${MAX_PASSWORD_UTF8_BYTES} bytes)`,
  });

export const registerRequestSchema = z
  .object({
    username: z.string().min(3).max(32),
    displayName: z.string().min(1).max(50).optional(),
    email: z.string().min(5).max(254),
    password: newPasswordSchema,
    passwordConfirmation: newPasswordSchema,
    dateOfBirth: z.string().regex(ISO_DATE_RE, "Date of birth must use YYYY-MM-DD format"),
    acceptedTermsVersion: z.string().regex(POLICY_VERSION_RE),
    acceptedPrivacyVersion: z.string().regex(POLICY_VERSION_RE),
    acceptedCommunityRulesVersion: z.string().regex(POLICY_VERSION_RE),
    antiBotToken: z.string().min(1).max(4096),
    /**
     * Phase 13 controlled-launch invite token (opaque). Required when public registration is
     * disabled and invite-only registration is enabled. Never logged in plaintext.
     */
    inviteToken: z.string().min(32).max(128).regex(OPAQUE_TOKEN_RE).optional(),
  })
  .strict()
  .refine((data) => data.password === data.passwordConfirmation, {
    message: "Password confirmation does not match",
    path: ["passwordConfirmation"],
  });

export type RegisterRequest = z.infer<typeof registerRequestSchema>;

export const loginRequestSchema = z
  .object({
    identifier: z.string().min(1).max(254),
    password: existingPasswordSchema,
    antiBotToken: z.string().min(1).max(4096).optional(),
    redirectTo: z.string().max(512).optional(),
  })
  .strict();

export type LoginRequest = z.infer<typeof loginRequestSchema>;

export const emailVerifyRequestSchema = z
  .object({
    token: z.string().regex(OPAQUE_TOKEN_RE, "Invalid verification token format"),
  })
  .strict();

export type EmailVerifyRequest = z.infer<typeof emailVerifyRequestSchema>;

export const emailResendRequestSchema = z
  .object({
    email: z.string().min(5).max(254).optional(),
    antiBotToken: z.string().min(1).max(4096).optional(),
  })
  .strict();

export type EmailResendRequest = z.infer<typeof emailResendRequestSchema>;

export const passwordForgotRequestSchema = z
  .object({
    email: z.string().min(5).max(254),
    antiBotToken: z.string().min(1).max(4096),
  })
  .strict();

export type PasswordForgotRequest = z.infer<typeof passwordForgotRequestSchema>;

export const passwordResetRequestSchema = z
  .object({
    token: z.string().regex(OPAQUE_TOKEN_RE, "Invalid recovery token format"),
    newPassword: newPasswordSchema,
    newPasswordConfirmation: newPasswordSchema,
  })
  .strict()
  .refine((data) => data.newPassword === data.newPasswordConfirmation, {
    message: "Password confirmation does not match",
    path: ["newPasswordConfirmation"],
  });

export type PasswordResetRequest = z.infer<typeof passwordResetRequestSchema>;

export const passwordChangeRequestSchema = z
  .object({
    currentPassword: existingPasswordSchema,
    newPassword: newPasswordSchema,
    newPasswordConfirmation: newPasswordSchema,
  })
  .strict()
  .refine((data) => data.newPassword === data.newPasswordConfirmation, {
    message: "Password confirmation does not match",
    path: ["newPasswordConfirmation"],
  });

export type PasswordChangeRequest = z.infer<typeof passwordChangeRequestSchema>;

export const emailChangeRequestSchema = z
  .object({
    newEmail: z.string().min(5).max(254),
    currentPassword: existingPasswordSchema,
  })
  .strict();

export type EmailChangeRequest = z.infer<typeof emailChangeRequestSchema>;

export const emailChangeConfirmRequestSchema = z
  .object({
    token: z.string().regex(OPAQUE_TOKEN_RE, "Invalid email change confirmation token format"),
  })
  .strict();

export type EmailChangeConfirmRequest = z.infer<typeof emailChangeConfirmRequestSchema>;

export const revokeSessionParamsSchema = z
  .object({
    sessionId: z.string().uuid(),
  })
  .strict();

export type RevokeSessionParams = z.infer<typeof revokeSessionParamsSchema>;

const TOTP_CODE_RE = /^\d{6}$/;

export const mfaEnrollStartRequestSchema = z
  .object({
    challengeToken: z.string().regex(OPAQUE_TOKEN_RE, "Invalid challenge token format").optional(),
    label: z.string().trim().min(1).max(64).optional(),
  })
  .strict();

export type MfaEnrollStartRequest = z.infer<typeof mfaEnrollStartRequestSchema>;

export const mfaEnrollConfirmRequestSchema = z
  .object({
    factorId: z.string().uuid(),
    code: z.string().regex(TOTP_CODE_RE, "Verification code must be 6 digits"),
    challengeToken: z.string().regex(OPAQUE_TOKEN_RE, "Invalid challenge token format").optional(),
  })
  .strict();

export type MfaEnrollConfirmRequest = z.infer<typeof mfaEnrollConfirmRequestSchema>;

export const mfaChallengeVerifyRequestSchema = z
  .object({
    challengeToken: z.string().regex(OPAQUE_TOKEN_RE, "Invalid challenge token format"),
    method: z.enum(["totp", "recovery_code"]),
    code: z.string().trim().min(6).max(32),
  })
  .strict();

export type MfaChallengeVerifyRequest = z.infer<typeof mfaChallengeVerifyRequestSchema>;

export const mfaStepUpRequestSchema = z
  .object({
    code: z.string().regex(TOTP_CODE_RE, "Verification code must be 6 digits"),
  })
  .strict();

export type MfaStepUpRequest = z.infer<typeof mfaStepUpRequestSchema>;

export const mfaRegenerateRecoveryCodesRequestSchema = z
  .object({
    currentPassword: existingPasswordSchema,
    totpCode: z.string().regex(TOTP_CODE_RE, "Verification code must be 6 digits"),
  })
  .strict();

export type MfaRegenerateRecoveryCodesRequest = z.infer<
  typeof mfaRegenerateRecoveryCodesRequestSchema
>;

/** Problem+JSON style structured API error contract. Never includes secrets or hashes. */
export interface AuthErrorResponse {
  code: string;
  message: string;
  requestId: string;
  retryAfterSeconds?: number;
  details?: Record<string, string>;
}

/** Public-safe authenticated session summary (no credential hashes, DOB, or raw tokens). */
export interface AuthenticatedAccountSummary {
  publicAccountId: string;
  username: string;
  displayName: string;
  accountStatus: AccountStatus;
  emailVerified: boolean;
  ageEligibility: AgeEligibility | "unresolved";
  ageAssuranceStatus: AgeAssuranceStatus;
  effectiveAgeRestrictions: AgeRestrictionsRecord;
}

export interface AuthSessionResponse {
  authenticated: boolean;
  publicRegistrationEnabled: boolean;
  /** Phase 13 controlled-launch path (independent of public registration). */
  inviteOnlyRegistrationEnabled: boolean;
  csrfToken: string | null;
  sessionScope: SessionScope | null;
  sessionPrivilegeTier?: "user" | "staff" | null;
  mfaVerifiedAt?: string | null;
  isStaff?: boolean;
  account: AuthenticatedAccountSummary | null;
}

export interface ActiveSessionView {
  id: string;
  isCurrent: boolean;
  scope: SessionScope;
  deviceSummary: string;
  countryApprox: string | null;
  createdAt: string;
  lastSeenAt: string;
  idleExpiresAt: string;
}

export interface ActiveSessionsResponse {
  sessions: ActiveSessionView[];
}

export interface AccountSecurityOverviewResponse {
  primaryEmailMasked: string;
  emailVerified: boolean;
  pendingEmailMasked: string | null;
  passwordChangedAt: string;
  activeSessionCount: number;
  mfaEnabled: boolean;
}

export interface GenericAcceptedResponse {
  accepted: true;
  message: string;
}
