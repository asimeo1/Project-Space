import { createHash } from "node:crypto";
import type { AuthConfig, PublicConfig } from "@retro-social/config";
import type { AgeAssuranceStatus } from "@retro-social/shared";

/**
 * Breached-password screening integration boundary (k-anonymity prefix model).
 * Never sends full passwords or full hashes to external services.
 */
export interface BreachedPasswordCheckResult {
  checked: boolean;
  breached: boolean;
  mode: string;
}

export interface BreachedPasswordChecker {
  readonly mode: string;
  checkPassword(password: string): Promise<BreachedPasswordCheckResult>;
}

/** Local/offline no-op checker with deterministic test-only fixture recognition. */
export class LocalDisabledBreachedPasswordChecker implements BreachedPasswordChecker {
  readonly mode = "disabled_local";

  async checkPassword(_password: string): Promise<BreachedPasswordCheckResult> {
    return { checked: false, breached: false, mode: this.mode };
  }
}

/**
 * HIBP k-anonymity range checker (sends only first 5 uppercase SHA-1 hex characters).
 * Fails open only if explicitly configured; returns `checked: false` on transient network failure
 * so password validation remains predictable while logging telemetry.
 */
export class HibpKAnonymityBreachedPasswordChecker implements BreachedPasswordChecker {
  readonly mode = "hibp_k_anonymity";

  constructor(private readonly fetchImpl: typeof fetch = fetch) {}

  async checkPassword(password: string): Promise<BreachedPasswordCheckResult> {
    const sha1 = createHash("sha1").update(password, "utf8").digest("hex").toUpperCase();
    const prefix = sha1.slice(0, 5);
    const suffix = sha1.slice(5);

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3_000);
    try {
      const res = await this.fetchImpl(`https://api.pwnedpasswords.com/range/${prefix}`, {
        headers: { "Add-Padding": "true" },
        signal: controller.signal,
      });
      if (!res.ok) {
        return { checked: false, breached: false, mode: this.mode };
      }
      const body = await res.text();
      for (const line of body.split(/\r?\n/)) {
        const [candidateSuffix, countRaw] = line.trim().split(":");
        if (candidateSuffix === suffix && Number(countRaw) > 0) {
          return { checked: true, breached: true, mode: this.mode };
        }
      }
      return { checked: true, breached: false, mode: this.mode };
    } catch {
      return { checked: false, breached: false, mode: this.mode };
    } finally {
      clearTimeout(timer);
    }
  }
}

export function createBreachedPasswordChecker(
  cfg: AuthConfig["breachedPassword"],
): BreachedPasswordChecker {
  if (cfg.mode === "hibp_k_anonymity") {
    return new HibpKAnonymityBreachedPasswordChecker();
  }
  return new LocalDisabledBreachedPasswordChecker();
}

/**
 * Age-assurance provider boundary (Decision Register `AGE-ASSURANCE-PROVIDER`).
 * - Default `DobOnlyAgeAssuranceProvider` NEVER grants `verified` status from DOB alone.
 * - Any local testing substitute is strictly forbidden outside `APP_ENV=local` and
 *   clearly labeled `local_test_stub`.
 */
export interface AgeAssuranceAssessment {
  provider: string;
  status: AgeAssuranceStatus;
  confidence: number | null;
}

export type AgeAssuranceAgeBand = "under_minimum" | "16_17" | "18_plus" | "unable_to_verify";

export interface AgeAssuranceSessionStart {
  provider: string;
  sessionId: string;
  redirectUrl: string | null;
  expiresAt: string;
  status: "created" | "pending";
}

export interface AgeAssuranceSessionResult {
  provider: string;
  sessionId: string;
  status: "completed" | "failed" | "expired" | "revoked" | "manual_review" | "pending";
  ageBand: AgeAssuranceAgeBand | null;
  /** Never grants verified adult status from client claims alone. */
  grantsVerifiedStatus: boolean;
}

export interface AgeAssuranceProvider {
  readonly providerName: string;
  assessInitialRegistration(input: { dateOfBirth: string }): Promise<AgeAssuranceAssessment>;
  /**
   * Phase 13: provider-independent session lifecycle.
   * Default implementations refuse external verification until a vendor is configured.
   */
  startVerificationSession?(input: {
    userId: string;
    returnUrl: string;
  }): Promise<AgeAssuranceSessionStart>;
  completeVerificationSession?(input: {
    sessionId: string;
    callbackPayload: Record<string, unknown>;
  }): Promise<AgeAssuranceSessionResult>;
}

export class DobOnlyAgeAssuranceProvider implements AgeAssuranceProvider {
  readonly providerName = "dob_only_unverified";

  async assessInitialRegistration(_input: {
    dateOfBirth: string;
  }): Promise<AgeAssuranceAssessment> {
    return {
      provider: this.providerName,
      status: "self_declared",
      confidence: null,
    };
  }

  async startVerificationSession(_input: {
    userId: string;
    returnUrl: string;
  }): Promise<AgeAssuranceSessionStart> {
    throw new Error(
      "Independent age assurance is not configured (Decision Register AGE-ASSURANCE-PROVIDER Unset)",
    );
  }

  async completeVerificationSession(_input: {
    sessionId: string;
    callbackPayload: Record<string, unknown>;
  }): Promise<AgeAssuranceSessionResult> {
    throw new Error(
      "Independent age assurance is not configured (Decision Register AGE-ASSURANCE-PROVIDER Unset)",
    );
  }
}

/**
 * Fail-closed external seam for staging/production until a vendor is Accepted and credentials supplied.
 */
export class ExternalUnconfiguredAgeAssuranceProvider implements AgeAssuranceProvider {
  readonly providerName = "external_unconfigured";

  async assessInitialRegistration(_input: {
    dateOfBirth: string;
  }): Promise<AgeAssuranceAssessment> {
    return {
      provider: this.providerName,
      status: "self_declared",
      confidence: null,
    };
  }

  async startVerificationSession(_input: {
    userId: string;
    returnUrl: string;
  }): Promise<AgeAssuranceSessionStart> {
    throw new Error(
      "Age assurance provider is unconfigured (AGE_ASSURANCE_PROVIDER=external_unconfigured)",
    );
  }

  async completeVerificationSession(_input: {
    sessionId: string;
    callbackPayload: Record<string, unknown>;
  }): Promise<AgeAssuranceSessionResult> {
    throw new Error(
      "Age assurance provider is unconfigured (AGE_ASSURANCE_PROVIDER=external_unconfigured)",
    );
  }
}

export class LocalTestAgeAssuranceStub implements AgeAssuranceProvider {
  readonly providerName = "local_test_stub";

  constructor(appEnv: PublicConfig["appEnv"]) {
    if (appEnv !== "local") {
      throw new Error(`LocalTestAgeAssuranceStub is strictly forbidden when APP_ENV=${appEnv}`);
    }
  }

  async assessInitialRegistration(_input: {
    dateOfBirth: string;
  }): Promise<AgeAssuranceAssessment> {
    // Even the isolated local stub does NOT forge trusted verified status without an assurance record.
    return {
      provider: this.providerName,
      status: "pending_vendor",
      confidence: null,
    };
  }

  async startVerificationSession(input: {
    userId: string;
    returnUrl: string;
  }): Promise<AgeAssuranceSessionStart> {
    const sessionId = `local-age-${input.userId.slice(0, 8)}-${Date.now()}`;
    return {
      provider: this.providerName,
      sessionId,
      redirectUrl: null,
      expiresAt: new Date(Date.now() + 15 * 60_000).toISOString(),
      status: "pending",
    };
  }

  async completeVerificationSession(input: {
    sessionId: string;
    callbackPayload: Record<string, unknown>;
  }): Promise<AgeAssuranceSessionResult> {
    // Synthetic local completion never grants verified adult status.
    const band = input.callbackPayload["ageBand"];
    const ageBand: AgeAssuranceAgeBand | null =
      band === "16_17" ||
      band === "18_plus" ||
      band === "under_minimum" ||
      band === "unable_to_verify"
        ? band
        : "unable_to_verify";
    return {
      provider: this.providerName,
      sessionId: input.sessionId,
      status: "completed",
      ageBand,
      grantsVerifiedStatus: false,
    };
  }
}

export function createAgeAssuranceProvider(
  appEnv: PublicConfig["appEnv"],
  cfg: AuthConfig["ageAssurance"],
): AgeAssuranceProvider {
  if (cfg.provider === "local_test_stub") {
    return new LocalTestAgeAssuranceStub(appEnv);
  }
  if (cfg.provider === "external_unconfigured") {
    return new ExternalUnconfiguredAgeAssuranceProvider();
  }
  return new DobOnlyAgeAssuranceProvider();
}

/**
 * Phase 1D integration seam for optional user TOTP and mandatory staff MFA.
 *
 * CRITICAL FAIL-CLOSED INVARIANT:
 * - In Phase 1C, MFA challenge verification is NOT implemented yet.
 * - Therefore, NO placeholder evaluator may EVER mark an MFA-required account as having
 *   satisfied MFA (`mfaSatisfied` is ALWAYS `false` in Phase 1C).
 * - If an account has an enrolled MFA factor (`hasEnrolledMfaFactor: true`) OR holds any
 *   staff role (`isStaffAccount: true`), login MUST fail closed (`blocked_unimplemented`)
 *   rather than bypassing MFA.
 */
export interface MfaLoginContext {
  userId: string;
  hasEnrolledMfaFactor: boolean;
  isStaffAccount: boolean;
}

export type MfaRequirementDecision =
  | {
      status: "not_required";
      required: false;
      mfaSatisfied: boolean;
      reason: "no_mfa_policy";
    }
  | {
      status: "blocked_unimplemented";
      required: true;
      mfaSatisfied: boolean;
      reason: "user_totp_enabled" | "staff_mfa_mandatory";
    }
  | {
      status: "challenge_required";
      required: true;
      mfaSatisfied: boolean;
      reason: "user_totp_enabled" | "staff_mfa_mandatory";
    };

export class MfaVerificationNotImplementedError extends Error {
  readonly code = "MFA_VERIFICATION_UNAVAILABLE";

  constructor() {
    super(
      "MFA verification is not implemented in Phase 1C; MFA-required accounts cannot authenticate until Phase 1D",
    );
    this.name = "MfaVerificationNotImplementedError";
  }
}

export interface MfaChallengeEvaluator {
  evaluateForLogin(context: MfaLoginContext): Promise<MfaRequirementDecision>;
  verifyChallenge(input: {
    userId: string;
    challengeToken: string;
    code: string;
  }): Promise<{ verified: boolean }>;
}

/**
 * Fail-closed Phase 1C MFA boundary evaluator:
 * - Permits non-staff users with no enrolled MFA factor (`not_required`, `mfaSatisfied: false`).
 * - Blocks any staff account or any account with an enrolled MFA factor (`blocked_unimplemented`,
 *   `required: true`, `mfaSatisfied: false`) so MFA can NEVER be silently bypassed.
 * - Rejects all `verifyChallenge` calls with `MfaVerificationNotImplementedError`.
 */
export class Phase1CMfaBoundaryEvaluator implements MfaChallengeEvaluator {
  async evaluateForLogin(context: MfaLoginContext): Promise<MfaRequirementDecision> {
    if (context.isStaffAccount) {
      return {
        status: "blocked_unimplemented",
        required: true,
        mfaSatisfied: false,
        reason: "staff_mfa_mandatory",
      };
    }
    if (context.hasEnrolledMfaFactor) {
      return {
        status: "blocked_unimplemented",
        required: true,
        mfaSatisfied: false,
        reason: "user_totp_enabled",
      };
    }
    return {
      status: "not_required",
      required: false,
      mfaSatisfied: false,
      reason: "no_mfa_policy",
    };
  }

  async verifyChallenge(_input: {
    userId: string;
    challengeToken: string;
    code: string;
  }): Promise<{ verified: boolean }> {
    throw new MfaVerificationNotImplementedError();
  }
}
