import { HttpStatus } from "@nestjs/common";
import {
  computeEffectiveAgePermissions,
  DEFAULT_FAIL_CLOSED_AGE_RESTRICTIONS,
  type AgeRestrictionsRecord,
  type StoredAgeProjection,
} from "@retro-social/db";
import type { AccountStatus, AgeAssuranceStatus, AgeEligibility } from "@retro-social/shared";
import { AuthApiError } from "./auth.errors.js";
import type { AuthenticatedAccountSummary } from "./contracts/auth.contracts.js";
import type {
  MfaChallengeEvaluator,
  MfaRequirementDecision,
} from "./providers/security-boundaries.js";
import type { SessionScope } from "./token.service.js";

/**
 * Distinguished Phase 1C Stage 1C.2 account eligibility states.
 * Authentication success does NOT automatically imply ordinary platform authorisation.
 */
export type AccountEligibilityState =
  | "active_eligible"
  | "pending_verification"
  | "age_assurance_pending"
  | "age_restricted"
  | "suspended"
  | "terminated"
  | "deleted"
  | "mfa_required";

export interface AccountEligibilitySnapshot {
  userId: string;
  publicAccountId: string;
  username: string;
  displayName: string;
  accountStatus: AccountStatus;
  emailVerifiedAt: Date | null;
  deletedAt: Date | null;
  primaryEmailVerifiedAt: Date | null;
  ageState: StoredAgeProjection | null;
  hasEnrolledMfaFactor: boolean;
  /** True ONLY when an unrevoked MFA factor has been explicitly verified (`verified_at IS NOT NULL`). */
  hasVerifiedMfaFactor?: boolean;
  isStaffAccount: boolean;
}

export interface AccountEligibilityDecision {
  state: AccountEligibilityState;
  /** True ONLY when the account is permitted to hold an ordinary `standard` authenticated session. */
  allowStandardSession: boolean;
  /**
   * Future Phase 2 restricted-session capability indicator (documented, NOT active in Stage 1C.2).
   * Suspended accounts MUST NOT receive ordinary platform access or unimplemented appeal privileges.
   */
  futureRestrictedAppealsEligible: boolean;
  /**
   * True when the account has `accountStatus === 'restricted'` (e.g. future global mute):
   * restricts relevant platform actions without behaving as account termination.
   */
  isActionRestricted: boolean;
  effectiveAgeRestrictions: AgeRestrictionsRecord;
  mfaDecision: MfaRequirementDecision;
  /** Safe client-facing rejection reason when `allowStandardSession === false`. */
  denial?: {
    httpStatus: number;
    code: string;
    message: string;
    loginFailureEventReason:
      | "invalid_credentials"
      | "email_unverified"
      | "account_suspended"
      | "account_terminated"
      | "account_deleted"
      | "age_ineligible"
      | "mfa_required";
  };
  accountSummary: AuthenticatedAccountSummary;
}

/**
 * Centralised, fail-closed account eligibility evaluator.
 * Always evaluates live PostgreSQL account, email verification, age assurance, role, and MFA
 * state rather than trusting cached or stale session metadata.
 */
export class AccountEligibilityService {
  constructor(private readonly mfaEvaluator: MfaChallengeEvaluator) {}

  async evaluate(
    snapshot: AccountEligibilitySnapshot,
    now: Date = new Date(),
    requestedScope: SessionScope = "standard",
    options?: { mfaSatisfied?: boolean },
  ): Promise<AccountEligibilityDecision> {
    const emailVerified = Boolean(snapshot.emailVerifiedAt && snapshot.primaryEmailVerifiedAt);

    const effectiveAgeRestrictions: AgeRestrictionsRecord = snapshot.ageState
      ? computeEffectiveAgePermissions(snapshot.ageState, now).effective
      : { ...DEFAULT_FAIL_CLOSED_AGE_RESTRICTIONS };

    const ageEligibility: AgeEligibility | "unresolved" =
      snapshot.ageState?.ageEligibility ?? "unresolved";
    const ageAssuranceStatus: AgeAssuranceStatus =
      snapshot.ageState?.ageAssuranceStatus ?? "self_declared";

    const rawMfaDecision = await this.mfaEvaluator.evaluateForLogin({
      userId: snapshot.userId,
      hasEnrolledMfaFactor: snapshot.hasEnrolledMfaFactor,
      isStaffAccount: snapshot.isStaffAccount,
    });
    const mfaDecision: MfaRequirementDecision =
      options?.mfaSatisfied === true ? { ...rawMfaDecision, mfaSatisfied: true } : rawMfaDecision;

    const accountSummary: AuthenticatedAccountSummary = {
      publicAccountId: snapshot.publicAccountId,
      username: snapshot.username,
      displayName: snapshot.displayName,
      accountStatus: snapshot.accountStatus,
      emailVerified,
      ageEligibility,
      ageAssuranceStatus,
      effectiveAgeRestrictions,
    };

    const isActionRestricted = snapshot.accountStatus === "restricted";

    // 1. Deleted accounts — fail closed identically to unknown credentials on login.
    if (snapshot.accountStatus === "deleted" || snapshot.deletedAt !== null) {
      return {
        state: "deleted",
        allowStandardSession: false,
        futureRestrictedAppealsEligible: false,
        isActionRestricted: false,
        effectiveAgeRestrictions,
        mfaDecision,
        denial: {
          httpStatus: HttpStatus.UNAUTHORIZED,
          code: "INVALID_CREDENTIALS",
          message: "Invalid username, email, or password.",
          loginFailureEventReason: "account_deleted",
        },
        accountSummary,
      };
    }

    // 2. Terminated accounts — permanently denied ordinary access.
    if (snapshot.accountStatus === "terminated") {
      return {
        state: "terminated",
        allowStandardSession: false,
        futureRestrictedAppealsEligible: false,
        isActionRestricted: false,
        effectiveAgeRestrictions,
        mfaDecision,
        denial: {
          httpStatus: HttpStatus.FORBIDDEN,
          code: "ACCOUNT_TERMINATED",
          message: "This account is no longer eligible to sign in.",
          loginFailureEventReason: "account_terminated",
        },
        accountSummary,
      };
    }

    // 3. Suspended accounts — MUST NOT receive ordinary platform access.
    // Future Phase 2 restricted-appeals scope is documented only and NOT granted in Stage 1C.2.
    if (snapshot.accountStatus === "suspended") {
      return {
        state: "suspended",
        allowStandardSession: false,
        futureRestrictedAppealsEligible: true,
        isActionRestricted: false,
        effectiveAgeRestrictions,
        mfaDecision,
        denial: {
          httpStatus: HttpStatus.FORBIDDEN,
          code: "ACCOUNT_SUSPENDED",
          message:
            "This account is currently suspended and cannot access standard platform features.",
          loginFailureEventReason: "account_suspended",
        },
        accountSummary,
      };
    }

    // 4. Fail-closed MFA requirement (staff accounts or enrolled MFA factors blocked until Phase 1D).
    if (mfaDecision.required && !mfaDecision.mfaSatisfied) {
      return {
        state: "mfa_required",
        allowStandardSession: false,
        futureRestrictedAppealsEligible: false,
        isActionRestricted,
        effectiveAgeRestrictions,
        mfaDecision,
        denial: {
          httpStatus: HttpStatus.FORBIDDEN,
          code: "MFA_REQUIRED_UNAVAILABLE",
          message:
            "Multi-factor authentication is required for this account and is not yet enabled on this endpoint.",
          loginFailureEventReason: "mfa_required",
        },
        accountSummary,
      };
    }

    // 5. Email verification mandatory before ordinary account activation.
    if (snapshot.accountStatus === "pending_verification" || !emailVerified) {
      return {
        state: "pending_verification",
        allowStandardSession: false,
        futureRestrictedAppealsEligible: false,
        isActionRestricted: false,
        effectiveAgeRestrictions,
        mfaDecision,
        denial: {
          httpStatus: HttpStatus.FORBIDDEN,
          code: "EMAIL_VERIFICATION_REQUIRED",
          message: "Email verification is required before activating your account.",
          loginFailureEventReason: "email_unverified",
        },
        accountSummary,
      };
    }

    // 6. Fail-closed age eligibility checks.
    if (!snapshot.ageState || ageEligibility === "rejected_underage") {
      return {
        state: "age_restricted",
        allowStandardSession: false,
        futureRestrictedAppealsEligible: false,
        isActionRestricted,
        effectiveAgeRestrictions,
        mfaDecision,
        denial: {
          httpStatus: HttpStatus.FORBIDDEN,
          code: "AGE_INELIGIBLE",
          message: "This account does not meet minimum age eligibility requirements.",
          loginFailureEventReason: "age_ineligible",
        },
        accountSummary,
      };
    }

    if (
      ageEligibility === "unresolved" ||
      ageAssuranceStatus === "failed" ||
      ageAssuranceStatus === "manual_review"
    ) {
      return {
        state: "age_assurance_pending",
        allowStandardSession: false,
        futureRestrictedAppealsEligible: false,
        isActionRestricted,
        effectiveAgeRestrictions,
        mfaDecision,
        denial: {
          httpStatus: HttpStatus.FORBIDDEN,
          code: "AGE_ASSURANCE_PENDING",
          message: "Additional age assurance is required before accessing this account.",
          loginFailureEventReason: "age_ineligible",
        },
        accountSummary,
      };
    }

    // 7. Reject unimplemented `restricted_appeals` scope requests in Stage 1C.2.
    if (requestedScope === "restricted_appeals") {
      return {
        state: "suspended",
        allowStandardSession: false,
        futureRestrictedAppealsEligible: false,
        isActionRestricted,
        effectiveAgeRestrictions,
        mfaDecision,
        denial: {
          httpStatus: HttpStatus.FORBIDDEN,
          code: "RESTRICTED_SCOPE_UNAVAILABLE",
          message: "Restricted appeal sessions are not available.",
          loginFailureEventReason: "account_suspended",
        },
        accountSummary,
      };
    }

    // 8. Eligible for ordinary `standard` session (with live `effectiveAgeRestrictions` and
    // `isActionRestricted` for globally muted/restricted accounts rather than termination).
    if (ageAssuranceStatus === "pending_vendor") {
      return {
        state: "age_assurance_pending",
        allowStandardSession: true,
        futureRestrictedAppealsEligible: false,
        isActionRestricted,
        effectiveAgeRestrictions,
        mfaDecision,
        accountSummary,
      };
    }

    const isAgeRestricted =
      snapshot.ageState.ageBand === "minor_16_17" ||
      snapshot.ageState.manualAgeLock ||
      !effectiveAgeRestrictions.allowAdultCapabilities;

    return {
      state: isAgeRestricted ? "age_restricted" : "active_eligible",
      allowStandardSession: true,
      futureRestrictedAppealsEligible: false,
      isActionRestricted,
      effectiveAgeRestrictions,
      mfaDecision,
      accountSummary,
    };
  }

  toDenialError(decision: AccountEligibilityDecision): AuthApiError {
    const denial = decision.denial;
    if (!denial) {
      return new AuthApiError({
        statusCode: HttpStatus.FORBIDDEN,
        code: "ACCOUNT_INELIGIBLE",
        message: "Account is not eligible for this action.",
      });
    }
    return new AuthApiError({
      statusCode: denial.httpStatus,
      code: denial.code,
      message: denial.message,
    });
  }
}
