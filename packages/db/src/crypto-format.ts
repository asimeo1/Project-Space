import { createHash } from "node:crypto";

/**
 * Canonical opaque token digest representation (P1B-06):
 * Lowercase 64-character hexadecimal SHA-256 digest (`^[0-9a-f]{64}$`).
 *
 * Used uniformly across:
 * - `sessions.token_hash`
 * - `device_sessions.device_token_hash`
 * - `account_tokens.token_hash`
 * - `mfa_recovery_codes.code_hash`
 * - `staff_invites.token_hash`
 */
export const CANONICAL_TOKEN_DIGEST_RE = /^[0-9a-f]{64}$/;

/**
 * Structural Argon2id PHC shape check.
 * IMPORTANT: Matching this pattern is ONLY a structural storage guard against accidental
 * plaintext or weak-algorithm insertion — it is NOT cryptographic proof of Argon2id strength.
 * Actual password hashing parameters and verification belong to Phase 1C authentication services.
 */
export const ARGON2ID_PHC_RE =
  /^\$argon2id\$v=19\$m=[0-9]+,t=[0-9]+,p=[0-9]+\$[A-Za-z0-9+/=_-]+\$[A-Za-z0-9+/=_-]+$/;

/**
 * Non-authenticable marker reserved exclusively for synthetic local development fixtures.
 */
export const SYNTHETIC_DISABLED_HASH_RE = /^!disabled:[a-z0-9_:-]{8,128}$/;

export function hashTokenSha256(rawToken: string): string {
  if (!rawToken || rawToken.length < 16) {
    throw new Error("Raw token must be a non-empty high-entropy string (at least 16 chars)");
  }
  return createHash("sha256").update(rawToken, "utf8").digest("hex");
}

export function isCanonicalTokenDigest(digest: string): boolean {
  return CANONICAL_TOKEN_DIGEST_RE.test(digest);
}

export function assertCanonicalTokenDigest(digest: string, label = "tokenHash"): string {
  if (!CANONICAL_TOKEN_DIGEST_RE.test(digest)) {
    throw new Error(`Invalid ${label}: expected canonical 64-char lowercase hex SHA-256 digest`);
  }
  return digest;
}

export function assertStoredPasswordRepresentation(
  passwordAlgo: "argon2id" | "synthetic_disabled",
  passwordHash: string,
): void {
  if (passwordAlgo === "argon2id") {
    if (!ARGON2ID_PHC_RE.test(passwordHash)) {
      throw new Error(
        "Invalid argon2id credential representation: must be a well-formed Argon2id PHC string",
      );
    }
    return;
  }
  if (passwordAlgo === "synthetic_disabled") {
    if (!SYNTHETIC_DISABLED_HASH_RE.test(passwordHash)) {
      throw new Error("Invalid synthetic_disabled credential marker: must begin with !disabled:");
    }
    return;
  }
  throw new Error(`Unsupported password algorithm: ${String(passwordAlgo)}`);
}
