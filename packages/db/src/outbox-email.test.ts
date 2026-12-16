import { describe, expect, it } from "vitest";
import { MAX_OUTBOX_PAYLOAD_BYTES, validateSafeJsonObject } from "./events.js";
import {
  buildVerificationEmailContent,
  maskEmailAddress,
  sealAuthOutboxEmailPayload,
  unsealAuthOutboxEmailPayload,
} from "./outbox-email.js";

const SECRET_A = "unit-test-session-secret-a-0123456789abcdef";
const SECRET_B = "unit-test-session-secret-b-fedcba9876543210";

describe("outbox-email sealed envelopes", () => {
  it("seals and unseals auth email payloads with AES-256-GCM without leaking plaintext tokens or prohibited keys", () => {
    const rawToken = "AbCdEfGhIjKlMnOpQrStUvWxYz0123456789-_ABCDEF";
    const content = buildVerificationEmailContent({
      recipientEmail: "alice@example.com",
      publicOrigin: "http://app.project-space.local:3000",
      rawToken,
      expiresHours: 24,
    });
    expect(content.subject).toMatch(/Weblune/);
    expect(content.subject).not.toMatch(/Project Space/);

    const sealed = sealAuthOutboxEmailPayload({
      eventType: "auth.email.verification_requested",
      idempotencyKey: "email-verify:test-1",
      content,
      sessionSecret: SECRET_A,
    });

    // Must pass fail-closed outbox validator and contain ZERO plaintext token/email strings
    expect(() => validateSafeJsonObject(sealed, MAX_OUTBOX_PAYLOAD_BYTES, "outbox")).not.toThrow();
    const serialized = JSON.stringify(sealed);
    expect(serialized).not.toContain(rawToken);
    expect(serialized).not.toContain("alice@example.com");

    const unsealed = unsealAuthOutboxEmailPayload({
      eventType: "auth.email.verification_requested",
      idempotencyKey: "email-verify:test-1",
      payload: sealed,
      sessionSecret: SECRET_A,
    });
    expect(unsealed).toEqual(content);
  });

  it("rejects tampered AAD (eventType / idempotencyKey) and wrong secret", () => {
    const content = buildVerificationEmailContent({
      recipientEmail: "bob@example.com",
      publicOrigin: "http://app.project-space.local:3000",
      rawToken: "0123456789abcdefghijklmnopqrstuvwxyzABCDEFGH",
      expiresHours: 24,
    });
    const sealed = sealAuthOutboxEmailPayload({
      eventType: "auth.email.verification_requested",
      idempotencyKey: "email-verify:aad-check",
      content,
      sessionSecret: SECRET_A,
    });

    expect(() =>
      unsealAuthOutboxEmailPayload({
        eventType: "auth.email.password_recovery_requested",
        idempotencyKey: "email-verify:aad-check",
        payload: sealed,
        sessionSecret: SECRET_A,
      }),
    ).toThrow();

    expect(() =>
      unsealAuthOutboxEmailPayload({
        eventType: "auth.email.verification_requested",
        idempotencyKey: "email-verify:wrong-key",
        payload: sealed,
        sessionSecret: SECRET_A,
      }),
    ).toThrow();

    expect(() =>
      unsealAuthOutboxEmailPayload({
        eventType: "auth.email.verification_requested",
        idempotencyKey: "email-verify:aad-check",
        payload: sealed,
        sessionSecret: SECRET_B,
      }),
    ).toThrow();
  });

  it("masks email addresses safely for account security overviews", () => {
    expect(maskEmailAddress("alice@example.com")).toBe("a***e@example.com");
    expect(maskEmailAddress("ab@example.com")).toBe("a***@example.com");
    expect(maskEmailAddress("x@example.org")).toBe("x***@example.org");
  });

  it("supports v2 key-separated outbox encryption, multi-version rotation, unique nonces, and fail-closed unconfigured KMS", () => {
    const keyV1 = "11".repeat(32);
    const keyV2 = "22".repeat(32);
    const content = buildVerificationEmailContent({
      recipientEmail: "rotate@example.com",
      publicOrigin: "http://app.project-space.local:3000",
      rawToken: "rotateToken_0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ",
      expiresHours: 24,
    });

    // Seal with dedicated key ring v1 (completely independent of SESSION_SECRET)
    const sealedA = sealAuthOutboxEmailPayload({
      eventType: "auth.email.verification_requested",
      idempotencyKey: "rotate:1",
      content,
      outboxKeyRing: {
        provider: "local_key_ring",
        activeKeyVersion: "outbox-v1",
        localKeyRing: { "outbox-v1": keyV1 },
      },
    });
    const sealedB = sealAuthOutboxEmailPayload({
      eventType: "auth.email.verification_requested",
      idempotencyKey: "rotate:1",
      content,
      outboxKeyRing: {
        provider: "local_key_ring",
        activeKeyVersion: "outbox-v1",
        localKeyRing: { "outbox-v1": keyV1 },
      },
    });
    expect(sealedA.version).toBe(2);
    expect(sealedA.keyVersion).toBe("outbox-v1");
    // Unique 96-bit CSPRNG nonces produce distinct ciphertexts even for identical plaintext & key
    expect(sealedA.sealedEnvelope).not.toBe(sealedB.sealedEnvelope);

    // Rotate activeKeyVersion to outbox-v2 while keeping outbox-v1 in the decryption ring:
    // previously sealed outbox-v1 messages MUST still decrypt cleanly without touching SESSION_SECRET!
    const rotatedRing = {
      provider: "local_key_ring" as const,
      activeKeyVersion: "outbox-v2",
      localKeyRing: { "outbox-v1": keyV1, "outbox-v2": keyV2 },
    };
    const unsealedOld = unsealAuthOutboxEmailPayload({
      eventType: "auth.email.verification_requested",
      idempotencyKey: "rotate:1",
      payload: sealedA,
      outboxKeyRing: rotatedRing,
    });
    expect(unsealedOld).toEqual(content);

    // Tampering keyVersion in envelope breaks AAD authentication
    expect(() =>
      unsealAuthOutboxEmailPayload({
        eventType: "auth.email.verification_requested",
        idempotencyKey: "rotate:1",
        payload: { ...sealedA, keyVersion: "outbox-v2" },
        outboxKeyRing: rotatedRing,
      }),
    ).toThrow();

    // Unconfigured KMS fails closed
    expect(() =>
      sealAuthOutboxEmailPayload({
        eventType: "auth.email.verification_requested",
        idempotencyKey: "rotate:2",
        content,
        outboxKeyRing: {
          provider: "kms_unconfigured",
          activeKeyVersion: "kms-v1",
          localKeyRing: {},
        },
      }),
    ).toThrow(/unconfigured/i);
  });
});
