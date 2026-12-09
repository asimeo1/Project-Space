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
});
