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

export interface AuthenticatedMutationCheckInput extends SameOriginCheckInput {
  sessionId: string;
  csrfToken: string | undefined;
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
    // On state-changing requests, any browser-supplied Sec-Fetch-Site other than "same-origin"
    // (including "cross-site", "same-site" from sibling subdomains, or "none") is rejected.
    if (fetchSite && fetchSite !== "same-origin") {
      return { allowed: false, reason: `Non-same-origin Sec-Fetch-Site rejected (${fetchSite})` };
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

    if (input.origin !== undefined) {
      const trimmedOrigin = input.origin.trim();
      if (!trimmedOrigin || trimmedOrigin.toLowerCase() === "null") {
        return { allowed: false, reason: "Null or empty Origin header rejected" };
      }
      try {
        const parsed = new URL(trimmedOrigin);
        // Reject Origin values containing path, query, fragment, or userinfo smuggling.
        if (parsed.origin !== trimmedOrigin) {
          return { allowed: false, reason: "Malformed Origin header" };
        }
        if (normalizedAllowed.has(parsed.origin)) {
          return { allowed: true };
        }
        return { allowed: false, reason: "Origin header mismatch" };
      } catch {
        return { allowed: false, reason: "Malformed Origin header" };
      }
    }

    if (input.referer !== undefined) {
      const trimmedReferer = input.referer.trim();
      if (!trimmedReferer) {
        return { allowed: false, reason: "Empty Referer header rejected" };
      }
      try {
        const refererOrigin = new URL(trimmedReferer).origin;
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

  /**
   * Origin/Fetch-Metadata protection for unauthenticated state-changing auth endpoints
   * (`POST /v1/auth/login`, `/register`, `/password/forgot`, `/email/verify`, etc.) to prevent
   * login CSRF, registration CSRF, and cross-site recovery abuse.
   */
  verifyUnauthenticatedMutation(input: SameOriginCheckInput): SameOriginCheckResult {
    return this.verifySameOrigin(input);
  }

  /**
   * Full defense-in-depth CSRF protection for cookie-authenticated state-changing endpoints:
   * requires BOTH same-origin validation AND a valid session-bound `X-CSRF-Token`.
   */
  verifyAuthenticatedMutation(input: AuthenticatedMutationCheckInput): SameOriginCheckResult {
    const originCheck = this.verifySameOrigin(input);
    if (!originCheck.allowed) {
      return originCheck;
    }
    if (!this.verifyTokenForSession(input.sessionId, input.csrfToken)) {
      return { allowed: false, reason: "Invalid or missing session-bound CSRF token" };
    }
    return { allowed: true };
  }
}
