import { createHmac, timingSafeEqual } from "node:crypto";

const SAFE_HTTP_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);
const HEX_64_RE = /^[0-9a-f]{64}$/;

export interface SameOriginCheckInput {
  method: string;
  origin?: string;
  referer?: string;
  secFetchSite?: string;
  allowedOrigins: readonly string[];
}

export interface SameOriginCheckResult {
  allowed: boolean;
  reason?: string;
}

export class CsrfService {
  constructor(private readonly sessionSecret: string) {
    if (!sessionSecret || sessionSecret.length < 32) {
      throw new Error("CsrfService requires a sessionSecret of at least 32 characters");
    }
  }

  /**
   * Derive a deterministic session-bound CSRF token from the internal session UUID
   * (never from the raw session cookie value).
   */
  generateTokenForSession(sessionId: string): string {
    if (!sessionId || sessionId.length < 8) {
      throw new Error("sessionId is required to derive a CSRF token");
    }
    return createHmac("sha256", this.sessionSecret)
      .update(`ps-csrf-v1:${sessionId}`, "utf8")
      .digest("hex");
  }

  verifyTokenForSession(sessionId: string, providedToken: string | undefined): boolean {
    if (!providedToken || !HEX_64_RE.test(providedToken)) {
      return false;
    }
    const expected = this.generateTokenForSession(sessionId);
    const a = Buffer.from(expected, "hex");
    const b = Buffer.from(providedToken, "hex");
    if (a.length !== b.length) return false;
    return timingSafeEqual(a, b);
  }

  verifySameOrigin(input: SameOriginCheckInput): SameOriginCheckResult {
    const method = input.method.toUpperCase();
    if (SAFE_HTTP_METHODS.has(method)) {
      return { allowed: true };
    }

    const fetchSite = input.secFetchSite?.trim().toLowerCase();
    if (fetchSite && fetchSite !== "same-origin" && fetchSite !== "none") {
      return { allowed: false, reason: `Cross-site Sec-Fetch-Site rejected (${fetchSite})` };
    }

    const normalizedAllowed = new Set<string>();
    for (const allowed of input.allowedOrigins) {
      try {
        normalizedAllowed.add(new URL(allowed).origin);
      } catch {
        // Ignore malformed configured origin entries
      }
    }

    if (normalizedAllowed.size === 0) {
      return { allowed: false, reason: "No allowed origins configured" };
    }

    if (input.origin) {
      try {
        const origin = new URL(input.origin).origin;
        if (normalizedAllowed.has(origin)) {
          return { allowed: true };
        }
        return { allowed: false, reason: "Origin header mismatch" };
      } catch {
        return { allowed: false, reason: "Malformed Origin header" };
      }
    }

    if (input.referer) {
      try {
        const refererOrigin = new URL(input.referer).origin;
        if (normalizedAllowed.has(refererOrigin)) {
          return { allowed: true };
        }
        return { allowed: false, reason: "Referer origin mismatch" };
      } catch {
        return { allowed: false, reason: "Malformed Referer header" };
      }
    }

    return {
      allowed: false,
      reason: "Missing Origin and Referer headers on state-changing request",
    };
  }
}
