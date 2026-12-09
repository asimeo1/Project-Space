import type { ServerConfig } from "@retro-social/config";

export const PROD_SESSION_COOKIE_NAME = "__Host-ps_session";
export const LOCAL_DEV_SESSION_COOKIE_NAME = "ps_session_dev";

const KNOWN_SESSION_COOKIE_NAMES = new Set([
  PROD_SESSION_COOKIE_NAME,
  LOCAL_DEV_SESSION_COOKIE_NAME,
]);
const MAX_COOKIE_HEADER_BYTES = 16_384;

export interface SessionCookieDescriptor {
  name: string;
  secure: boolean;
  httpOnly: true;
  sameSite: "Lax" | "Strict";
  path: "/";
  /** Always undefined — host-only cookie with no Domain attribute. */
  domain: undefined;
}

const SAFE_COOKIE_VALUE_RE = /^[A-Za-z0-9_-]{32,128}$/;

function isLocalHttpDevOrigin(origin: string): boolean {
  try {
    const u = new URL(origin);
    return (
      u.protocol === "http:" &&
      (u.hostname === "app.project-space.local" ||
        u.hostname === "127.0.0.1" ||
        u.hostname === "localhost")
    );
  } catch {
    return false;
  }
}

export class CookieService {
  readonly descriptor: SessionCookieDescriptor;

  constructor(config: Pick<ServerConfig, "public" | "cookieSecure" | "cookieSameSite">) {
    if (config.cookieSameSite === "none") {
      throw new Error("SameSite=None is forbidden for first-party host-only session cookies");
    }

    const sameSite: "Lax" | "Strict" = config.cookieSameSite === "strict" ? "Strict" : "Lax";

    if (config.public.appEnv !== "local") {
      if (!config.cookieSecure) {
        throw new Error("Non-local session cookies MUST set Secure=true and use __Host- prefix");
      }
      this.descriptor = {
        name: PROD_SESSION_COOKIE_NAME,
        secure: true,
        httpOnly: true,
        sameSite,
        path: "/",
        domain: undefined,
      };
      return;
    }

    if (config.cookieSecure) {
      this.descriptor = {
        name: PROD_SESSION_COOKIE_NAME,
        secure: true,
        httpOnly: true,
        sameSite,
        path: "/",
        domain: undefined,
      };
      return;
    }

    // Explicit, isolated local HTTP development exception only.
    if (config.public.publicOrigin && !isLocalHttpDevOrigin(config.public.publicOrigin)) {
      throw new Error(
        "Insecure local cookie exception is only permitted for local loopback/app.project-space.local HTTP origins",
      );
    }

    this.descriptor = {
      name: LOCAL_DEV_SESSION_COOKIE_NAME,
      secure: false,
      httpOnly: true,
      sameSite,
      path: "/",
      domain: undefined,
    };
  }

  serializeSetCookie(rawToken: string, maxAgeSeconds: number): string {
    if (!SAFE_COOKIE_VALUE_RE.test(rawToken)) {
      throw new Error("Session cookie value must be a valid high-entropy base64url token");
    }
    if (!Number.isInteger(maxAgeSeconds) || maxAgeSeconds <= 0) {
      throw new Error("Session cookie Max-Age must be a positive integer");
    }
    return this.formatCookieHeader(rawToken, maxAgeSeconds);
  }

  serializeClearCookie(): string {
    return this.formatCookieHeader("", 0);
  }

  /**
   * Parse the session cookie from a Cookie request header (single string or multiple headers).
   * Fails closed (returns null) if:
   * - Total Cookie header exceeds `MAX_COOKIE_HEADER_BYTES` (16 KiB).
   * - Duplicate session cookies appear (within one header or across multiple Cookie headers).
   * - Both production (`__Host-ps_session`) and local dev (`ps_session_dev`) cookies appear
   *   simultaneously (cookie-smuggling / downgrade confusion defense).
   * - The cookie value fails strict base64url token shape validation.
   */
  extractSessionCookie(cookieHeader: string | string[] | undefined): string | null {
    if (!cookieHeader) return null;
    const rawCombined = Array.isArray(cookieHeader) ? cookieHeader.join("; ") : cookieHeader;
    if (!rawCombined || Buffer.byteLength(rawCombined, "utf8") > MAX_COOKIE_HEADER_BYTES) {
      return null;
    }

    const parts = rawCombined.split(";");
    const targetMatches: string[] = [];
    let anyKnownSessionCookieCount = 0;

    for (const part of parts) {
      const idx = part.indexOf("=");
      if (idx === -1) continue;
      const name = part.slice(0, idx).trim();
      if (KNOWN_SESSION_COOKIE_NAMES.has(name)) {
        anyKnownSessionCookieCount += 1;
        if (name === this.descriptor.name) {
          targetMatches.push(part.slice(idx + 1).trim());
        }
      }
    }

    if (anyKnownSessionCookieCount !== 1 || targetMatches.length !== 1) {
      return null;
    }
    const value = targetMatches[0]!;
    return SAFE_COOKIE_VALUE_RE.test(value) ? value : null;
  }

  /**
   * Detects duplicate or mixed-prefix session cookies (cookie-smuggling / downgrade confusion).
   */
  hasSuspiciousSessionCookies(cookieHeader: string | string[] | undefined): boolean {
    if (!cookieHeader) return false;
    const rawCombined = Array.isArray(cookieHeader) ? cookieHeader.join("; ") : cookieHeader;
    if (!rawCombined) return false;
    if (Buffer.byteLength(rawCombined, "utf8") > MAX_COOKIE_HEADER_BYTES) {
      return true;
    }

    let knownCount = 0;
    for (const part of rawCombined.split(";")) {
      const idx = part.indexOf("=");
      if (idx === -1) continue;
      const name = part.slice(0, idx).trim();
      if (KNOWN_SESSION_COOKIE_NAMES.has(name)) {
        knownCount += 1;
      }
    }
    return knownCount > 1;
  }

  private formatCookieHeader(value: string, maxAgeSeconds: number): string {
    const attrs = [
      `${this.descriptor.name}=${value}`,
      `Path=${this.descriptor.path}`,
      `Max-Age=${maxAgeSeconds}`,
      "HttpOnly",
      `SameSite=${this.descriptor.sameSite}`,
    ];
    if (this.descriptor.secure) {
      attrs.push("Secure");
    }
    if (maxAgeSeconds === 0) {
      attrs.push("Expires=Thu, 01 Jan 1970 00:00:00 GMT");
    }
    return attrs.join("; ");
  }
}
