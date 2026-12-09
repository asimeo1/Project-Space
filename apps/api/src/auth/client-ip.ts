import { isIP } from "node:net";
import { ISO_COUNTRY_ALPHA2_RE } from "@retro-social/db";

export interface IncomingIpRequestLike {
  headers: Record<string, string | string[] | undefined>;
  socket?: { remoteAddress?: string | undefined };
}

function normalizeIpLiteral(raw: string | undefined): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  // Normalize IPv4-mapped IPv6 literals (::ffff:127.0.0.1 -> 127.0.0.1)
  const unmapped = trimmed.startsWith("::ffff:") ? trimmed.slice(7) : trimmed;
  return unmapped.length <= 64 && isIP(unmapped) !== 0 ? unmapped : null;
}

function firstHeaderString(value: string | string[] | undefined): string | undefined {
  if (Array.isArray(value)) return value.join(",");
  return value;
}

/**
 * Resolve client IP strictly respecting trusted reverse-proxy hop count.
 * - When `trustedProxyHops === 0`, ALL forwarding headers (`X-Forwarded-For`, `CF-Connecting-IP`, etc.)
 *   are ignored and only `socket.remoteAddress` is trusted.
 * - When `trustedProxyHops > 0`, selects the client hop `trustedProxyHops` positions from the right
 *   of `X-Forwarded-For` (never blindly taking the attacker-controlled leftmost entry).
 */
export function resolveTrustedClientIp(
  req: IncomingIpRequestLike,
  trustedProxyHops: number,
): string | null {
  if (trustedProxyHops <= 0) {
    return normalizeIpLiteral(req.socket?.remoteAddress);
  }

  const xffRaw = firstHeaderString(req.headers["x-forwarded-for"]);
  if (xffRaw) {
    const chain = xffRaw
      .split(",")
      .map((part) => part.trim())
      .filter(Boolean);
    const clientIndex = Math.max(0, chain.length - trustedProxyHops);
    const candidate = normalizeIpLiteral(chain[clientIndex]);
    if (candidate) return candidate;
  }

  return normalizeIpLiteral(req.socket?.remoteAddress);
}

/**
 * Resolve coarse 2-letter ISO country code ONLY when behind a trusted edge proxy.
 */
export function resolveTrustedCountryApprox(
  req: IncomingIpRequestLike,
  trustedProxyHops: number,
): string | null {
  if (trustedProxyHops <= 0) return null;
  const raw = firstHeaderString(req.headers["cf-ipcountry"])?.trim().toUpperCase();
  if (!raw || raw === "XX" || raw === "T1") return null;
  return ISO_COUNTRY_ALPHA2_RE.test(raw) ? raw : null;
}
