import type { RestrictedAccountStateKind } from "./auth-api";

export interface RestrictedStateCopy {
  heading: string;
  summary: string;
  guidance: string;
  tone: "warning" | "error" | "info";
  actionHref?: string;
  actionLabel?: string;
}

export const RESTRICTED_ACCOUNT_STATES: Record<RestrictedAccountStateKind, RestrictedStateCopy> = {
  pending_verification: {
    heading: "Email Verification Required",
    summary: "Your account has been created, but your email address is not yet verified.",
    guidance:
      "Confirm the verification link sent to your email address before signing in. You can request a fresh link below if needed.",
    tone: "warning",
    actionHref: "/verify-email",
    actionLabel: "Verify or resend email link",
  },
  age_assurance_pending: {
    heading: "Age Assurance Pending",
    summary: "Additional age verification is required before normal sign-in can be granted.",
    guidance:
      "Adult capabilities are never granted from a self-declared date of birth alone. Your account remains restricted until age assurance completes.",
    tone: "info",
  },
  age_restricted: {
    heading: "Age Eligibility Restriction",
    summary: "This account does not currently meet the minimum age eligibility requirements.",
    guidance:
      "Accounts below the platform minimum age cannot be activated. No platform access is granted.",
    tone: "error",
  },
  suspended: {
    heading: "Account Suspended",
    summary: "This account is currently suspended and cannot access standard platform features.",
    guidance:
      "Standard sessions are disabled while a suspension is active. Restricted appeal workflows are scheduled for Phase 2 and are not yet enabled.",
    tone: "error",
  },
  terminated: {
    heading: "Account Permanently Closed",
    summary: "This account has been terminated and is no longer eligible to sign in.",
    guidance: "All active sessions for this account have been revoked.",
    tone: "error",
  },
  mfa_required: {
    heading: "Multi-Factor Authentication Required",
    summary:
      "This account requires multi-factor authentication, which is not yet available on this endpoint.",
    guidance:
      "For security, accounts requiring MFA (including staff accounts) fail closed until MFA verification is enabled in a later phase.",
    tone: "warning",
  },
  registration_disabled: {
    heading: "Public Registration Currently Closed",
    summary: "New account registration is disabled in this environment.",
    guidance:
      "Public sign-ups remain closed until safety, age-assurance, and launch prerequisites are approved. Existing authorised accounts may sign in normally.",
    tone: "info",
    actionHref: "/login",
    actionLabel: "Go to Sign In",
  },
};
