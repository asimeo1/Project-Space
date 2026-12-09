import { describe, expect, it } from "vitest";
import {
  assertCanonicalTokenDigest,
  assertStoredPasswordRepresentation,
  hashTokenSha256,
} from "./crypto-format.js";
import {
  formatSafeOutboxError,
  MAX_AUDIT_META_BYTES,
  validateOptionalCountryApprox,
  validateOptionalIdempotencyKey,
  validateOptionalIpAddress,
  validateOptionalRequestId,
  validateOptionalSourceContext,
  validateSafeJsonObject,
} from "./events.js";

describe("P1B-06 & P1B-09 crypto format and metadata/outbox validation", () => {
  it("validates canonical 64-char lowercase hex SHA-256 token digests", () => {
    const digest = hashTokenSha256("high-entropy-raw-token-value-123456");
    expect(digest).toMatch(/^[0-9a-f]{64}$/);
    expect(assertCanonicalTokenDigest(digest)).toBe(digest);

    expect(() => assertCanonicalTokenDigest("not-a-sha256")).toThrow(/SHA-256/);
    expect(() => assertCanonicalTokenDigest(digest.toUpperCase())).toThrow(/SHA-256/);
    expect(() => assertCanonicalTokenDigest("raw_plaintext_token")).toThrow(/SHA-256/);
  });

  it("validates structural password representations without claiming cryptographic proof", () => {
    expect(() =>
      assertStoredPasswordRepresentation(
        "argon2id",
        "$argon2id$v=19$m=65536,t=3,p=1$c29tZXNhbHR2YWx1ZQ$c29tZWhhc2h2YWx1ZQ",
      ),
    ).not.toThrow();

    expect(() =>
      assertStoredPasswordRepresentation(
        "synthetic_disabled",
        "!disabled:synthetic_dev_fixture_not_for_auth",
      ),
    ).not.toThrow();

    expect(() => assertStoredPasswordRepresentation("argon2id", "plaintext")).toThrow();
    expect(() => assertStoredPasswordRepresentation("argon2id", "$argon2id$invalid")).toThrow();
    expect(() =>
      assertStoredPasswordRepresentation(
        "synthetic_disabled",
        "$argon2id$v=19$m=65536,t=3,p=1$abc$def",
      ),
    ).toThrow();
  });

  it("rejects prohibited sensitive keys and secret-shaped values in metadata/payloads", () => {
    const forbiddenInputs: Array<Record<string, unknown>> = [
      { password: "secret" },
      { nested: { passwordHash: "anything" } },
      { rawToken: "abc" },
      { session_token: "abc" },
      { mfaSecret: "JBSWY3DPEHPK3PXP" },
      { recovery_code: "1234-5678" },
      { headers: { authorization: "Bearer xyz" } },
      { cookie: "sid=123" },
      { dateOfBirth: "2008-01-01" },
      { note: "$argon2id$v=19$m=65536,t=3,p=1$abc$def" },
      { note: ["-----BEGIN ", "RSA PRIVATE KEY-----\nMIIE..."].join("") },
      {
        note: [
          "eyJ",
          "hbGciOiJIUzI1NiJ9",
          ".",
          "eyJzdWIiOiIxMjM0NTY3ODkwIn0",
          ".",
          "dozjgNryP4J3jVmNHl0w5N_XgL0n3I9PlFUP0THsR8U",
        ].join(""),
      },
      { note: "postgres://admin:secretpw@db.internal:5432/app" },
    ];

    for (const bad of forbiddenInputs) {
      expect(() => validateSafeJsonObject(bad, MAX_AUDIT_META_BYTES)).toThrow(/Prohibited/i);
    }
  });

  it("rejects oversized metadata and excessive nesting depth", () => {
    const oversized = { text: "a".repeat(MAX_AUDIT_META_BYTES + 100) };
    expect(() => validateSafeJsonObject(oversized, MAX_AUDIT_META_BYTES)).toThrow(
      /exceeds maximum/i,
    );

    const deep = { a: { b: { c: { d: { e: { f: { g: { h: "too-deep" } } } } } } } };
    expect(() => validateSafeJsonObject(deep, MAX_AUDIT_META_BYTES)).toThrow(/nesting depth/i);
  });

  it("scrubs credentials and bounds outbox error strings", () => {
    const err = new Error(
      `Connection failed to postgres://admin:TopSecret123@127.0.0.1:5432/app ${"x".repeat(3000)}`,
    );
    const safe = formatSafeOutboxError(err);
    expect(safe).not.toContain("TopSecret123");
    expect(safe.length).toBeLessThanOrEqual(2000);
  });

  it("validates free-form audit/security/outbox fields strictly to limit sensitive-data exposure (REV1-05)", () => {
    expect(validateOptionalRequestId("req_01J-abc:123")).toBe("req_01J-abc:123");
    expect(() => validateOptionalRequestId("Authorization: Bearer secret")).toThrow(/requestId/i);
    expect(() => validateOptionalRequestId("a".repeat(129))).toThrow(/requestId/i);

    expect(validateOptionalSourceContext("api.admin/roles:v1")).toBe("api.admin/roles:v1");
    expect(() =>
      validateOptionalSourceContext("https://user:pass@example.com/reset?token=abc"),
    ).toThrow(/sourceContext/i);
    expect(() => validateOptionalSourceContext("User submitted password=123")).toThrow(
      /sourceContext/i,
    );

    expect(validateOptionalIpAddress("203.0.113.42")).toBe("203.0.113.42");
    expect(validateOptionalIpAddress("2001:db8::1")).toBe("2001:db8::1");
    expect(() => validateOptionalIpAddress("203.0.113.42, X-Forwarded-For: evil")).toThrow(/IP/i);

    expect(validateOptionalCountryApprox("US")).toBe("US");
    expect(() => validateOptionalCountryApprox("United States")).toThrow(/countryApprox/i);

    expect(validateOptionalIdempotencyKey("user.registered:12345")).toBe("user.registered:12345");
    expect(() => validateOptionalIdempotencyKey("has spaces and ?query=secret")).toThrow(
      /idempotencyKey/i,
    );
  });
});
