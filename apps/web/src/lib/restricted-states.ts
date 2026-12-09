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
      "This account requires multi-factor authentication before a privileged session can be issued.",
    guidance:
      "Sign in again to complete your authenticator app (TOTP) challenge or enter one of your single-use recovery codes.",
    tone: "warning",
    actionHref: "/login",
    actionLabel: "Return to Sign In",
  },
  mfa_enrollment_required: {
    heading: "Mandatory MFA Enrolment Required",
    summary:
      "Staff and privileged accounts must enrol an authenticator app (TOTP) before privileged access is granted.",
    guidance:
      "Sign in to begin guided MFA enrolment, scan your QR code, verify a 6-digit code, and record your single-use recovery codes.",
    tone: "warning",
    actionHref: "/login",
    actionLabel: "Sign In to Enrol MFA",
  },
  staff_mfa_session_required: {
    heading: "Fresh Staff MFA Session Required",
    summary: "Your current session does not carry verified staff-tier MFA privileges.",
    guidance:
      "Existing ordinary sessions never inherit staff privileges automatically after role assignment. Sign out and sign in with MFA to obtain a staff session.",
    tone: "warning",
    actionHref: "/login",
    actionLabel: "Re-authenticate with MFA",
  },
  step_up_mfa_required: {
    heading: "Recent MFA Step-Up Verification Required",
    summary:
      "This sensitive security or administrative action requires a fresh 6-digit authenticator code.",
    guidance:
      "Complete MFA step-up verification in Account Security before retrying this operation.",
    tone: "warning",
    actionHref: "/account/security",
    actionLabel: "Go to Account Security",
  },
  insufficient_permissions: {
    heading: "Access Denied — Insufficient Permissions",
    summary:
      "Your account does not have the explicit server-side permission or active investigation grant required for this operation.",
    guidance:
      "Administrative and investigation endpoints deny access by default. Contact the Platform Owner if an authorised role or time-boxed case grant is needed.",
    tone: "error",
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
