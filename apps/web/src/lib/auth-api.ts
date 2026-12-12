/**
 * Same-origin authentication API client for `apps/web`.
 *
 * Security invariants:
 * - Calls same-origin `/api/auth/*` (rewritten by Next.js to NestJS `/v1/auth/*`).
 * - Always uses `credentials: "include"` so host-only HttpOnly cookies are managed by the browser.
 * - NEVER reads or writes authentication tokens to `localStorage` or `sessionStorage`.
 * - Sends `X-CSRF-Token` sourced strictly from live in-memory session state.
 */

export interface AuthErrorPayload {
  code: string;
  message: string;
  requestId?: string;
  retryAfterSeconds?: number;
  details?: Record<string, string>;
}

export interface AuthenticatedAccountSummary {
  publicAccountId: string;
  username: string;
  displayName: string;
  accountStatus: string;
  emailVerified: boolean;
  ageEligibility: string;
  ageAssuranceStatus: string;
  effectiveAgeRestrictions: Record<string, boolean>;
}

export interface AuthSessionResponse {
  authenticated: boolean;
  publicRegistrationEnabled: boolean;
  inviteOnlyRegistrationEnabled?: boolean;
  csrfToken: string | null;
  sessionScope: "standard" | "restricted_appeals" | null;
  sessionPrivilegeTier?: "user" | "staff" | null;
  mfaVerifiedAt?: string | null;
  isStaff?: boolean;
  account: AuthenticatedAccountSummary | null;
}

export interface LoginMfaChallengeResponse {
  authenticated: false;
  mfaRequired: true;
  mfaState: "challenge_required" | "enrollment_required";
  challengeToken: string;
  expiresAt: string;
  methods: Array<"totp" | "recovery_code">;
  redirectTo: string;
}

export type LoginEndpointResponse =
  (AuthSessionResponse & { mfaRequired?: false; redirectTo?: string }) | LoginMfaChallengeResponse;

export interface MfaStatusResponse {
  enrolled: boolean;
  required: boolean;
  isStaffAccount: boolean;
  sessionPrivilegeTier: "user" | "staff";
  mfaVerifiedAt: string | null;
  lastStepUpAt: string | null;
  activeFactor: {
    id: string;
    method: string;
    label: string | null;
    keyVersion: string | null;
    verifiedAt: string;
  } | null;
  remainingRecoveryCodes: number;
}

export interface MfaEnrollmentStartResponse {
  factorId: string;
  issuer: string;
  accountLabel: string;
  manualEntryKey: string;
  otpauthUri: string;
  qrCodeDataUrl: string;
  keyVersion: string;
}

export interface MfaEnrollmentConfirmResponse {
  enrolled: true;
  factorId: string;
  recoveryCodes: string[];
  session?: AuthSessionResponse & {
    sessionPrivilegeTier: "user" | "staff";
    redirectTo: string;
  };
}

export interface MfaChallengeVerifyResponse extends AuthSessionResponse {
  sessionPrivilegeTier: "user" | "staff";
  redirectTo: string;
  remainingRecoveryCodes?: number;
}

export interface MfaRegenerateRecoveryCodesResponse {
  recoveryCodes: string[];
  otherSessionsRevoked: number;
  csrfToken: string;
}

export interface ActiveSessionView {
  id: string;
  isCurrent: boolean;
  scope: "standard" | "restricted_appeals";
  deviceSummary: string;
  countryApprox: string | null;
  createdAt: string;
  lastSeenAt: string;
  idleExpiresAt: string;
}

export interface AccountSecurityOverview {
  primaryEmailMasked: string;
  emailVerified: boolean;
  pendingEmailMasked: string | null;
  passwordChangedAt: string;
  activeSessionCount: number;
  mfaEnabled: boolean;
}

export type RestrictedAccountStateKind =
  | "pending_verification"
  | "age_assurance_pending"
  | "age_restricted"
  | "suspended"
  | "terminated"
  | "mfa_required"
  | "mfa_enrollment_required"
  | "staff_mfa_session_required"
  | "step_up_mfa_required"
  | "insufficient_permissions"
  | "registration_disabled";

export const RESTRICTED_ERROR_CODE_TO_STATE: Record<string, RestrictedAccountStateKind> = {
  EMAIL_VERIFICATION_REQUIRED: "pending_verification",
  AGE_ASSURANCE_PENDING: "age_assurance_pending",
  AGE_INELIGIBLE: "age_restricted",
  ACCOUNT_SUSPENDED: "suspended",
  ACCOUNT_TERMINATED: "terminated",
  MFA_REQUIRED_UNAVAILABLE: "mfa_required",
  MFA_ENROLLMENT_REQUIRED: "mfa_enrollment_required",
  STAFF_MFA_SESSION_REQUIRED: "staff_mfa_session_required",
  STEP_UP_MFA_REQUIRED: "step_up_mfa_required",
  INSUFFICIENT_PERMISSIONS: "insufficient_permissions",
  INVESTIGATION_GRANT_REQUIRED: "insufficient_permissions",
  REGISTRATION_DISABLED: "registration_disabled",
};

export function mapAuthErrorToRestrictedState(
  code: string | undefined,
): RestrictedAccountStateKind | null {
  if (!code) return null;
  return RESTRICTED_ERROR_CODE_TO_STATE[code] ?? null;
}

/**
 * Prevents open redirects in client navigation: allows ONLY relative same-origin paths.
 */
export function sanitizeClientRedirectPath(raw: string | null | undefined, fallback = "/"): string {
  if (!raw) return fallback;
  const trimmed = raw.trim();
  if (!trimmed.startsWith("/") || trimmed.startsWith("//") || trimmed.includes("\\")) {
    return fallback;
  }
  if (/^\/[a-zA-Z0-9/_-]{0,200}(\?[a-zA-Z0-9_=&%-]{0,200})?$/.test(trimmed)) {
    return trimmed;
  }
  return fallback;
}

export type ApiCallResult<T> =
  { ok: true; status: number; data: T } | { ok: false; status: number; error: AuthErrorPayload };

export async function authApiRequest<T>(
  path: string,
  options: {
    method?: "GET" | "POST" | "DELETE";
    body?: Record<string, unknown>;
    csrfToken?: string | null;
  } = {},
): Promise<ApiCallResult<T>> {
  const method = options.method ?? "GET";
  const headers: Record<string, string> = {
    Accept: "application/json",
  };

  if (options.body !== undefined) {
    headers["Content-Type"] = "application/json";
  }
  if (options.csrfToken) {
    headers["X-CSRF-Token"] = options.csrfToken;
  }

  try {
    const res = await fetch(`/api/auth${path}`, {
      method,
      credentials: "include",
      headers,
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
      cache: "no-store",
    });

    const parsed = (await res.json().catch(() => null)) as T | AuthErrorPayload | null;
    if (res.ok && parsed !== null) {
      return { ok: true, status: res.status, data: parsed as T };
    }

    const errPayload = (parsed ?? {
      code: `HTTP_${res.status}`,
      message: "The request could not be completed. Please try again.",
    }) as AuthErrorPayload;

    return { ok: false, status: res.status, error: errPayload };
  } catch {
    return {
      ok: false,
      status: 0,
      error: {
        code: "NETWORK_ERROR",
        message: "Unable to reach the authentication service. Please check your connection.",
      },
    };
  }
}
