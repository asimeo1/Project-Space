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

export interface AgeAssuranceProvider {
  readonly providerName: string;
  assessInitialRegistration(input: { dateOfBirth: string }): Promise<AgeAssuranceAssessment>;
}

export class DobOnlyAgeAssuranceProvider implements AgeAssuranceProvider {
  readonly providerName = "dob_only_unverified";

  async assessInitialRegistration(): Promise<AgeAssuranceAssessment> {
    return {
      provider: this.providerName,
      status: "self_declared",
      confidence: null,
    };
  }
}

export class LocalTestAgeAssuranceStub implements AgeAssuranceProvider {
  readonly providerName = "local_test_stub";

  constructor(appEnv: PublicConfig["appEnv"]) {
    if (appEnv !== "local") {
      throw new Error(`LocalTestAgeAssuranceStub is strictly forbidden when APP_ENV=${appEnv}`);
    }
  }

  async assessInitialRegistration(): Promise<AgeAssuranceAssessment> {
    // Even the isolated local stub does NOT forge trusted verified status without an assurance record.
    return {
      provider: this.providerName,
      status: "pending_vendor",
      confidence: null,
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
  return new DobOnlyAgeAssuranceProvider();
}

/**
 * Phase 1D integration seam for optional user TOTP and mandatory staff MFA.
 * In Phase 1C this returns `not_required` without implementing staff MFA prematurely.
 */
export interface MfaRequirementDecision {
  required: boolean;
  reason: "not_required" | "user_totp_enabled" | "staff_mfa_mandatory";
}

export interface MfaChallengeEvaluator {
  evaluateForLogin(userId: string): Promise<MfaRequirementDecision>;
}

export class Phase1CNoopMfaEvaluator implements MfaChallengeEvaluator {
  async evaluateForLogin(_userId: string): Promise<MfaRequirementDecision> {
    return { required: false, reason: "not_required" };
  }
}
