import { describe, expect, it } from "vitest";
import {
  isStaffRoleKey,
  PERMISSION_DEFINITIONS,
  PERMISSION_MAP,
  ROLE_DEFINITIONS,
  ROLE_HIERARCHY_RANK,
  STAFF_ROLE_KEYS,
} from "@retro-social/db/client";
import {
  LocalVersionedMfaKeyProvider,
  MfaEncryptionError,
  UnconfiguredKmsMfaKeyProvider,
} from "./mfa-key-provider.js";
import { TokenService } from "./token.service.js";

const KEY_V1 = "11".repeat(32);
const KEY_V2 = "22".repeat(32);

describe("Phase 1D MFA encryption key provider & versioned AES-256-GCM", () => {
  it("encrypts and decrypts TOTP secrets with unique nonces, AAD binding, and versioned key rotation", () => {
    const providerV1 = new LocalVersionedMfaKeyProvider({
      appEnv: "local",
      activeKeyVersion: "local-v1",
      keyRingHex: { "local-v1": KEY_V1 },
    });

    const aad = { userId: "user-aaa", factorId: "factor-111" };
    const secret = "JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP";

    const enc1 = providerV1.encryptSecret(secret, aad);
    const enc2 = providerV1.encryptSecret(secret, aad);

    expect(enc1.keyVersion).toBe("local-v1");
    expect(enc1.secretEncrypted).not.toContain(secret);
    // Unique 96-bit AES-GCM nonces every call
    expect(enc1.secretEncrypted).not.toBe(enc2.secretEncrypted);
    expect(providerV1.decryptSecret(enc1.secretEncrypted, enc1.keyVersion, aad)).toBe(secret);

    // Cross-user or cross-factor AAD mismatch fails closed
    expect(() =>
      providerV1.decryptSecret(enc1.secretEncrypted, enc1.keyVersion, {
        userId: "user-bbb",
        factorId: "factor-111",
      }),
    ).toThrow(MfaEncryptionError);
    expect(() =>
      providerV1.decryptSecret(enc1.secretEncrypted, enc1.keyVersion, {
        userId: "user-aaa",
        factorId: "factor-222",
      }),
    ).toThrow(MfaEncryptionError);

    // Ciphertext tampering fails closed
    const tampered = `${enc1.secretEncrypted.slice(0, -2)}AA`;
    expect(() => providerV1.decryptSecret(tampered, enc1.keyVersion, aad)).toThrow(
      MfaEncryptionError,
    );

    // Key rotation: active rotates to v2 while v1 stays in ring for decrypting existing factors
    const providerV2 = new LocalVersionedMfaKeyProvider({
      appEnv: "local",
      activeKeyVersion: "local-v2",
      keyRingHex: { "local-v1": KEY_V1, "local-v2": KEY_V2 },
    });
    expect(providerV2.decryptSecret(enc1.secretEncrypted, "local-v1", aad)).toBe(secret);
    const encV2 = providerV2.encryptSecret(secret, aad);
    expect(encV2.keyVersion).toBe("local-v2");
    expect(providerV2.decryptSecret(encV2.secretEncrypted, "local-v2", aad)).toBe(secret);

    // Missing key version fails closed without leaking key material
    expect(() => providerV1.decryptSecret(encV2.secretEncrypted, "local-v2", aad)).toThrow(
      MfaEncryptionError,
    );
  });

  it("forbids local key ring outside APP_ENV=local and fails closed on UnconfiguredKmsMfaKeyProvider", () => {
    expect(
      () =>
        new LocalVersionedMfaKeyProvider({
          appEnv: "production",
          activeKeyVersion: "local-v1",
          keyRingHex: { "local-v1": KEY_V1 },
        }),
    ).toThrow(MfaEncryptionError);

    expect(
      () =>
        new LocalVersionedMfaKeyProvider({
          appEnv: "local",
          activeKeyVersion: "local-v1",
          keyRingHex: { "local-v1": "not-valid-hex" },
        }),
    ).toThrow(MfaEncryptionError);

    const kms = new UnconfiguredKmsMfaKeyProvider();
    expect(() => kms.encryptSecret("SECRET", { userId: "u", factorId: "f" })).toThrow(
      MfaEncryptionError,
    );
    expect(() => kms.decryptSecret("v1.a.b.c", "kms-v1", { userId: "u", factorId: "f" })).toThrow(
      MfaEncryptionError,
    );
  });
});

describe("Phase 1D RBAC catalogue & staff session security invariants", () => {
  it("defines all 10 master-specification roles with strict hierarchy, no wildcards, and ordinary-staff boundaries", () => {
    expect(ROLE_DEFINITIONS.length).toBe(10);
    expect(ROLE_HIERARCHY_RANK.owner).toBeGreaterThan(ROLE_HIERARCHY_RANK.super_admin);
    expect(ROLE_HIERARCHY_RANK.super_admin).toBeGreaterThan(ROLE_HIERARCHY_RANK.admin);
    expect(ROLE_HIERARCHY_RANK.admin).toBeGreaterThan(ROLE_HIERARCHY_RANK.trust_safety_lead);
    expect(ROLE_HIERARCHY_RANK.trust_safety_lead).toBeGreaterThan(ROLE_HIERARCHY_RANK.moderator);

    // Separation of ordinary / creator accounts from staff roles
    expect(isStaffRoleKey("user")).toBe(false);
    expect(isStaffRoleKey("official_creator")).toBe(false);
    for (const staffKey of STAFF_ROLE_KEYS) {
      expect(isStaffRoleKey(staffKey)).toBe(true);
    }

    // Zero wildcard permissions anywhere
    for (const perm of PERMISSION_DEFINITIONS) {
      expect(perm.key).not.toContain("*");
      expect(PERMISSION_MAP.has(perm.key)).toBe(true);
    }

    // Ordinary staff NEVER receive role-assignment, grant-management, or unrestricted investigation rights
    const restrictedOrdinaryStaffRoles = [
      "moderator",
      "support_agent",
      "business_analyst",
      "content_manager",
      "official_creator",
      "user",
    ] as const;

    for (const roleKey of restrictedOrdinaryStaffRoles) {
      const def = ROLE_DEFINITIONS.find((r) => r.key === roleKey)!;
      expect(def.permissions).not.toContain("rbac.roles.assign");
      expect(def.permissions).not.toContain("rbac.roles.revoke");
      expect(def.permissions).not.toContain("rbac.investigation_grants.manage");
      expect(def.permissions).not.toContain("investigation.private_messages.read");
      expect(def.permissions).not.toContain("investigation.age_assurance.read");
      expect(def.permissions).not.toContain("investigation.security_records.read");
    }
  });

  it("enforces strictly shorter staff-tier session idle and absolute expirations than ordinary sessions", () => {
    const tokens = new TokenService();
    const now = new Date("2026-12-09T12:00:00.000Z");
    const policy = {
      idleTtlSeconds: 604_800,
      absoluteTtlSeconds: 2_592_000,
      restrictedIdleTtlSeconds: 1_800,
      restrictedAbsoluteTtlSeconds: 14_400,
      staffIdleTtlSeconds: 1_800,
      staffAbsoluteTtlSeconds: 28_800,
      staffStepUpWindowSeconds: 600,
      stepUpWindowSeconds: 900,
      lastSeenUpdateThrottleSeconds: 300,
    };

    const userSched = tokens.computeSessionExpirations(now, "standard", policy, "user");
    const staffSched = tokens.computeSessionExpirations(now, "standard", policy, "staff");

    expect(staffSched.idleExpiresAt.getTime()).toBeLessThan(userSched.idleExpiresAt.getTime());
    expect(staffSched.absoluteExpiresAt.getTime()).toBeLessThan(
      userSched.absoluteExpiresAt.getTime(),
    );
    expect(staffSched.idleExpiresAt.getTime() - now.getTime()).toBe(1_800 * 1000);
    expect(staffSched.absoluteExpiresAt.getTime() - now.getTime()).toBe(28_800 * 1000);
  });
});
