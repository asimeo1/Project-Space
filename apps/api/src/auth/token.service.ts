import { randomBytes, timingSafeEqual } from "node:crypto";
import type { AuthConfig } from "@retro-social/config";
import { CANONICAL_TOKEN_DIGEST_RE, hashTokenSha256 } from "@retro-social/db";

export type SessionScope = "standard" | "restricted_appeals";

export interface GeneratedOpaqueToken {
  /** Raw bearer token sent once to the user (cookie or email confirmation link). Never persist. */
  rawToken: string;
  /** Canonical 64-char lowercase hex SHA-256 digest stored in PostgreSQL. */
  tokenHash: string;
}

export interface SessionExpirySchedule {
  idleExpiresAt: Date;
  absoluteExpiresAt: Date;
}

export const MIN_TOKEN_ENTROPY_BYTES = 32; // 256 bits

export class TokenService {
  generateOpaqueToken(byteLength = MIN_TOKEN_ENTROPY_BYTES): GeneratedOpaqueToken {
    if (!Number.isInteger(byteLength) || byteLength < MIN_TOKEN_ENTROPY_BYTES) {
      throw new Error(
        `Opaque token entropy must be at least ${MIN_TOKEN_ENTROPY_BYTES} bytes (256 bits)`,
      );
    }
    const rawToken = randomBytes(byteLength).toString("base64url");
    const tokenHash = hashTokenSha256(rawToken);
    return { rawToken, tokenHash };
  }

  hashToken(rawToken: string): string {
    return hashTokenSha256(rawToken);
  }

  constantTimeEqualDigests(a: string, b: string): boolean {
    if (!CANONICAL_TOKEN_DIGEST_RE.test(a) || !CANONICAL_TOKEN_DIGEST_RE.test(b)) {
      return false;
    }
    const bufA = Buffer.from(a, "hex");
    const bufB = Buffer.from(b, "hex");
    if (bufA.length !== bufB.length) return false;
    return timingSafeEqual(bufA, bufB);
  }

  computeSessionExpirations(
    now: Date,
    scope: SessionScope,
    sessionsConfig: AuthConfig["sessions"],
    privilegeTier: "user" | "staff" = "user",
  ): SessionExpirySchedule {
    const idleSec =
      scope === "restricted_appeals"
        ? sessionsConfig.restrictedIdleTtlSeconds
        : privilegeTier === "staff"
          ? sessionsConfig.staffIdleTtlSeconds
          : sessionsConfig.idleTtlSeconds;
    const absSec =
      scope === "restricted_appeals"
        ? sessionsConfig.restrictedAbsoluteTtlSeconds
        : privilegeTier === "staff"
          ? sessionsConfig.staffAbsoluteTtlSeconds
          : sessionsConfig.absoluteTtlSeconds;

    return {
      idleExpiresAt: new Date(now.getTime() + idleSec * 1000),
      absoluteExpiresAt: new Date(now.getTime() + absSec * 1000),
    };
  }

  computeSlidingIdleExpiry(
    now: Date,
    absoluteExpiresAt: Date,
    scope: SessionScope,
    sessionsConfig: AuthConfig["sessions"],
    privilegeTier: "user" | "staff" = "user",
  ): Date {
    const idleSec =
      scope === "restricted_appeals"
        ? sessionsConfig.restrictedIdleTtlSeconds
        : privilegeTier === "staff"
          ? sessionsConfig.staffIdleTtlSeconds
          : sessionsConfig.idleTtlSeconds;
    const proposed = new Date(now.getTime() + idleSec * 1000);
    return proposed.getTime() > absoluteExpiresAt.getTime() ? absoluteExpiresAt : proposed;
  }

  isSessionActive(
    session: { revokedAt: Date | null; idleExpiresAt: Date; absoluteExpiresAt: Date },
    now: Date = new Date(),
  ): boolean {
    if (session.revokedAt !== null) return false;
    const t = now.getTime();
    return session.idleExpiresAt.getTime() > t && session.absoluteExpiresAt.getTime() > t;
  }

  shouldTouchLastSeen(lastSeenAt: Date, now: Date, throttleSeconds: number): boolean {
    return now.getTime() - lastSeenAt.getTime() >= throttleSeconds * 1000;
  }

  isRecentAuthValid(
    lastReauthenticatedAt: Date | null,
    now: Date,
    stepUpWindowSeconds: number,
  ): boolean {
    if (!lastReauthenticatedAt) return false;
    const elapsedMs = now.getTime() - lastReauthenticatedAt.getTime();
    return elapsedMs >= 0 && elapsedMs <= stepUpWindowSeconds * 1000;
  }

  computeTokenExpiry(
    now: Date,
    purpose: "email_verification" | "password_recovery" | "email_change_verification",
    tokensConfig: AuthConfig["tokens"],
  ): Date {
    const ttlSec =
      purpose === "email_verification"
        ? tokensConfig.emailVerifyTtlSeconds
        : purpose === "password_recovery"
          ? tokensConfig.passwordResetTtlSeconds
          : tokensConfig.emailChangeTtlSeconds;
    return new Date(now.getTime() + ttlSec * 1000);
  }
}
