import { describe, expect, it } from "vitest";
import { redactValue } from "./index.js";

describe("logger redaction", () => {
  it("redacts secrets, credentials, DOB, and private message plaintext/ciphertext fields", () => {
    const redacted = redactValue({
      requestId: "req-123",
      conversationId: "conv-123",
      bodyText: "TOP SECRET PRIVATE MESSAGE",
      body_ciphertext: "v1:iv:tag:ct",
      decryptedBody: "NEVER LOG THIS",
      messagePlaintext: "SENSITIVE EVIDENCE",
      nested: {
        subject_ciphertext: "v1:iv:tag:subj",
        token: "secret-tok",
        safeCount: 3,
      },
    }) as Record<string, unknown>;

    expect(redacted.requestId).toBe("req-123");
    expect(redacted.conversationId).toBe("conv-123");
    expect(redacted.bodyText).toBe("[REDACTED]");
    expect(redacted.body_ciphertext).toBe("[REDACTED]");
    expect(redacted.decryptedBody).toBe("[REDACTED]");
    expect(redacted.messagePlaintext).toBe("[REDACTED]");
    const nested = redacted.nested as Record<string, unknown>;
    expect(nested.subject_ciphertext).toBe("[REDACTED]");
    expect(nested.token).toBe("[REDACTED]");
    expect(nested.safeCount).toBe(3);
  });
});
