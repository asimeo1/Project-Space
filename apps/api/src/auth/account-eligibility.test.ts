import { describe, expect, it } from "vitest";
import { DEFAULT_FAIL_CLOSED_AGE_RESTRICTIONS, type StoredAgeProjection } from "@retro-social/db";
import type { DbHandle } from "@retro-social/db/client";
import { verifyApiRuntimeDatabaseIdentity } from "../app.module.js";
import {
  AccountEligibilityService,
  type AccountEligibilitySnapshot,
} from "./account-eligibility.service.js";
import { Phase1CMfaBoundaryEvaluator } from "./providers/security-boundaries.js";

const NOW = new Date("2026-12-09T12:00:00.000Z");
const VERIFIED_RECORD_ID = "11111111-1111-4111-8111-111111111111";

function baseSnapshot(
  overrides: Partial<AccountEligibilitySnapshot> = {},
): AccountEligibilitySnapshot {
  const verifiedAdultAge: StoredAgeProjection = {
    dateOfBirth: "1995-05-15",
    ageEligibility: "eligible_16_plus",
    ageBand: "adult",
    ageAssuranceStatus: "verified",
    ageAssuranceConfidence: 95,
    verifiedAssuranceRecordId: VERIFIED_RECORD_ID,
    ageRestrictions: {
      ...DEFAULT_FAIL_CLOSED_AGE_RESTRICTIONS,
      allowAdultCapabilities: true,
    },
    manualAgeLock: false,
  };

  return {
    userId: "22222222-2222-4222-8222-222222222222",
    publicAccountId: "33333333-3333-4333-8333-333333333333",
    username: "retro_user",
    displayName: "Retro User",
    accountStatus: "active",
    emailVerifiedAt: new Date("2026-12-01T00:00:00.000Z"),
    deletedAt: null,
    primaryEmailVerifiedAt: new Date("2026-12-01T00:00:00.000Z"),
    ageState: verifiedAdultAge,
    hasEnrolledMfaFactor: false,
    isStaffAccount: false,
    ...overrides,
  };
}

describe("AccountEligibilityService (Stage 1C.2 centralised evaluator)", () => {
  const evaluator = new AccountEligibilityService(new Phase1CMfaBoundaryEvaluator());

  it("permits active verified adult accounts as active_eligible with adult capabilities only when verified", async () => {
    const decision = await evaluator.evaluate(baseSnapshot(), NOW);
    expect(decision.state).toBe("active_eligible");
    expect(decision.allowStandardSession).toBe(true);
    expect(decision.effectiveAgeRestrictions.allowAdultCapabilities).toBe(true);
    expect(decision.isActionRestricted).toBe(false);
  });

  it("distinguishes self-declared adults and 16-17 minors as age_restricted with fail-closed restrictions", async () => {
    const selfDeclaredAdult = await evaluator.evaluate(
      baseSnapshot({
        ageState: {
          dateOfBirth: "1995-05-15",
          ageEligibility: "eligible_16_plus",
          ageBand: "adult",
          ageAssuranceStatus: "self_declared",
          ageAssuranceConfidence: null,
          verifiedAssuranceRecordId: null,
          ageRestrictions: { ...DEFAULT_FAIL_CLOSED_AGE_RESTRICTIONS },
          manualAgeLock: false,
        },
      }),
      NOW,
    );
    expect(selfDeclaredAdult.state).toBe("age_restricted");
    expect(selfDeclaredAdult.allowStandardSession).toBe(true);
    expect(selfDeclaredAdult.effectiveAgeRestrictions.allowAdultCapabilities).toBe(false);

    const minor16 = await evaluator.evaluate(
      baseSnapshot({
        ageState: {
          dateOfBirth: "2010-01-01",
          ageEligibility: "eligible_16_plus",
          ageBand: "minor_16_17",
          ageAssuranceStatus: "self_declared",
          ageAssuranceConfidence: null,
          verifiedAssuranceRecordId: null,
          ageRestrictions: { ...DEFAULT_FAIL_CLOSED_AGE_RESTRICTIONS },
          manualAgeLock: false,
        },
      }),
      NOW,
    );
    expect(minor16.state).toBe("age_restricted");
    expect(minor16.allowStandardSession).toBe(true);
    expect(minor16.effectiveAgeRestrictions.allowAdultCapabilities).toBe(false);
  });

  it("denies pending_verification accounts and accounts with unverified primary email", async () => {
    const pendingStatus = await evaluator.evaluate(
      baseSnapshot({ accountStatus: "pending_verification", emailVerifiedAt: null }),
      NOW,
    );
    expect(pendingStatus.state).toBe("pending_verification");
    expect(pendingStatus.allowStandardSession).toBe(false);
    expect(pendingStatus.denial?.code).toBe("EMAIL_VERIFICATION_REQUIRED");

    const unverifiedEmail = await evaluator.evaluate(
      baseSnapshot({ primaryEmailVerifiedAt: null }),
      NOW,
    );
    expect(unverifiedEmail.state).toBe("pending_verification");
    expect(unverifiedEmail.allowStandardSession).toBe(false);
  });

  it("distinguishes age_assurance_pending (pending_vendor vs unresolved/failed/manual_review)", async () => {
    const pendingVendor = await evaluator.evaluate(
      baseSnapshot({
        ageState: {
          dateOfBirth: "1995-05-15",
          ageEligibility: "eligible_16_plus",
          ageBand: "adult",
          ageAssuranceStatus: "pending_vendor",
          ageAssuranceConfidence: null,
          verifiedAssuranceRecordId: null,
          ageRestrictions: { ...DEFAULT_FAIL_CLOSED_AGE_RESTRICTIONS },
          manualAgeLock: false,
        },
      }),
      NOW,
    );
    expect(pendingVendor.state).toBe("age_assurance_pending");
    expect(pendingVendor.allowStandardSession).toBe(true);
    expect(pendingVendor.effectiveAgeRestrictions.allowAdultCapabilities).toBe(false);

    const manualReview = await evaluator.evaluate(
      baseSnapshot({
        ageState: {
          dateOfBirth: "1995-05-15",
          ageEligibility: "unresolved",
          ageBand: "unknown",
          ageAssuranceStatus: "manual_review",
          ageAssuranceConfidence: null,
          verifiedAssuranceRecordId: null,
          ageRestrictions: { ...DEFAULT_FAIL_CLOSED_AGE_RESTRICTIONS },
          manualAgeLock: false,
        },
      }),
      NOW,
    );
    expect(manualReview.state).toBe("age_assurance_pending");
    expect(manualReview.allowStandardSession).toBe(false);
    expect(manualReview.denial?.code).toBe("AGE_ASSURANCE_PENDING");
  });

  it("treats globally muted/restricted accounts as action-restricted rather than terminated", async () => {
    const restricted = await evaluator.evaluate(baseSnapshot({ accountStatus: "restricted" }), NOW);
    expect(restricted.allowStandardSession).toBe(true);
    expect(restricted.isActionRestricted).toBe(true);
    expect(restricted.accountSummary.accountStatus).toBe("restricted");
  });

  it("denies suspended, terminated, deleted, underage, and MFA-required/staff accounts fail-closed", async () => {
    const suspended = await evaluator.evaluate(baseSnapshot({ accountStatus: "suspended" }), NOW);
    expect(suspended.state).toBe("suspended");
    expect(suspended.allowStandardSession).toBe(false);
    expect(suspended.futureRestrictedAppealsEligible).toBe(true);
    expect(suspended.denial?.code).toBe("ACCOUNT_SUSPENDED");

    const terminated = await evaluator.evaluate(baseSnapshot({ accountStatus: "terminated" }), NOW);
    expect(terminated.state).toBe("terminated");
    expect(terminated.allowStandardSession).toBe(false);
    expect(terminated.denial?.code).toBe("ACCOUNT_TERMINATED");

    const deleted = await evaluator.evaluate(
      baseSnapshot({ accountStatus: "deleted", deletedAt: NOW }),
      NOW,
    );
    expect(deleted.state).toBe("deleted");
    expect(deleted.allowStandardSession).toBe(false);
    expect(deleted.denial?.code).toBe("INVALID_CREDENTIALS");

    const staffMfa = await evaluator.evaluate(baseSnapshot({ isStaffAccount: true }), NOW);
    expect(staffMfa.state).toBe("mfa_required");
    expect(staffMfa.allowStandardSession).toBe(false);
    expect(staffMfa.denial?.code).toBe("MFA_REQUIRED_UNAVAILABLE");

    const userTotp = await evaluator.evaluate(baseSnapshot({ hasEnrolledMfaFactor: true }), NOW);
    expect(userTotp.state).toBe("mfa_required");
    expect(userTotp.allowStandardSession).toBe(false);
    expect(userTotp.denial?.code).toBe("MFA_REQUIRED_UNAVAILABLE");

    const underage = await evaluator.evaluate(
      baseSnapshot({
        ageState: {
          dateOfBirth: "2014-01-01",
          ageEligibility: "rejected_underage",
          ageBand: "underage",
          ageAssuranceStatus: "self_declared",
          ageAssuranceConfidence: null,
          verifiedAssuranceRecordId: null,
          ageRestrictions: { ...DEFAULT_FAIL_CLOSED_AGE_RESTRICTIONS },
          manualAgeLock: false,
        },
      }),
      NOW,
    );
    expect(underage.state).toBe("age_restricted");
    expect(underage.allowStandardSession).toBe(false);
    expect(underage.denial?.code).toBe("AGE_INELIGIBLE");
  });
});

describe("verifyApiRuntimeDatabaseIdentity (non-local DB role guard)", () => {
  it("enforces retro_api_runtime non-elevated identity in staging/production and skips in local", async () => {
    const fakeHandle = (row: {
      role_name: string;
      rolsuper: boolean;
      rolcreaterole: boolean;
      rolcreatedb: boolean;
      rolbypassrls: boolean;
    }) =>
      ({
        pool: {
          query: async () => ({ rows: [row] }),
        },
      }) as unknown as DbHandle;

    await expect(
      verifyApiRuntimeDatabaseIdentity(
        fakeHandle({
          role_name: "retro_api_runtime.proj123",
          rolsuper: false,
          rolcreaterole: false,
          rolcreatedb: false,
          rolbypassrls: false,
        }),
        "production",
      ),
    ).resolves.toBeUndefined();

    await expect(
      verifyApiRuntimeDatabaseIdentity(
        fakeHandle({
          role_name: "retro_migrator",
          rolsuper: false,
          rolcreaterole: false,
          rolcreatedb: false,
          rolbypassrls: false,
        }),
        "production",
      ),
    ).rejects.toThrow(/unexpected PostgreSQL role/i);

    await expect(
      verifyApiRuntimeDatabaseIdentity(
        fakeHandle({
          role_name: "retro_api_runtime",
          rolsuper: true,
          rolcreaterole: false,
          rolcreatedb: false,
          rolbypassrls: false,
        }),
        "staging",
      ),
    ).rejects.toThrow(/disallowed elevated/i);
  });
});
