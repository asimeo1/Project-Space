import { z } from "zod";
import type { AccountStatus, AgeAssuranceStatus, AgeEligibility } from "@retro-social/shared";
import type { AgeRestrictionsRecord } from "@retro-social/db";
import type { SessionScope } from "../token.service.js";

/** Strict maximum body size for JSON auth endpoints (16 KiB). */
export const MAX_AUTH_REQUEST_BODY_BYTES = 16_384;

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const OPAQUE_TOKEN_RE = /^[A-Za-z0-9_-]{32,128}$/;
const POLICY_VERSION_RE = /^[a-zA-Z0-9._-]{1,64}$/;

export const registerRequestSchema = z
  .object({
    username: z.string().min(3).max(32),
    displayName: z.string().min(1).max(50).optional(),
    email: z.string().min(5).max(254),
    password: z.string().min(1).max(256),
    passwordConfirmation: z.string().min(1).max(256),
    dateOfBirth: z.string().regex(ISO_DATE_RE, "Date of birth must use YYYY-MM-DD format"),
    acceptedTermsVersion: z.string().regex(POLICY_VERSION_RE),
    acceptedPrivacyVersion: z.string().regex(POLICY_VERSION_RE),
    acceptedCommunityRulesVersion: z.string().regex(POLICY_VERSION_RE),
    antiBotToken: z.string().min(1).max(4096),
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
    password: z.string().min(1).max(256),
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
    newPassword: z.string().min(1).max(256),
    newPasswordConfirmation: z.string().min(1).max(256),
  })
  .strict()
  .refine((data) => data.newPassword === data.newPasswordConfirmation, {
    message: "Password confirmation does not match",
    path: ["newPasswordConfirmation"],
  });

export type PasswordResetRequest = z.infer<typeof passwordResetRequestSchema>;

export const passwordChangeRequestSchema = z
  .object({
    currentPassword: z.string().min(1).max(256),
    newPassword: z.string().min(1).max(256),
    newPasswordConfirmation: z.string().min(1).max(256),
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
    currentPassword: z.string().min(1).max(256),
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
  csrfToken: string | null;
  sessionScope: SessionScope | null;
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
