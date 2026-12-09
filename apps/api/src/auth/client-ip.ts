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
  // Normalize IPv4-mapped IPv6 literals case-insensitively (::ffff:127.0.0.1 -> 127.0.0.1)
  const unmapped = trimmed.toLowerCase().startsWith("::ffff:") ? trimmed.slice(7) : trimmed;
  return unmapped.length <= 64 && isIP(unmapped) !== 0 ? unmapped.toLowerCase() : null;
}

function getHeaderValuesCaseInsensitive(
  headers: Record<string, string | string[] | undefined>,
  targetName: string,
): string[] {
  const lowerTarget = targetName.toLowerCase();
  const out: string[] = [];
  for (const [key, val] of Object.entries(headers)) {
    if (key.toLowerCase() !== lowerTarget || val === undefined) continue;
    if (Array.isArray(val)) {
      out.push(...val);
    } else {
      out.push(val);
    }
  }
  return out;
}

/**
 * Resolve client IP strictly respecting trusted reverse-proxy hop count.
 * - When `trustedProxyHops <= 0`, ALL forwarding headers (`X-Forwarded-For`, `CF-Connecting-IP`,
 *   `Forwarded`, etc.) are ignored and ONLY `socket.remoteAddress` is trusted.
 * - When `trustedProxyHops > 0`, selects the client hop strictly `trustedProxyHops` positions
 *   from the right of `X-Forwarded-For`.
 * - If the `X-Forwarded-For` chain has fewer entries than `trustedProxyHops` (e.g. forged or
 *   direct bypass attempt), refuses to trust the leftmost entry and falls back to
 *   `socket.remoteAddress`.
 */
export function resolveTrustedClientIp(
  req: IncomingIpRequestLike,
  trustedProxyHops: number,
): string | null {
  if (!Number.isInteger(trustedProxyHops) || trustedProxyHops <= 0) {
    return normalizeIpLiteral(req.socket?.remoteAddress);
  }

  const xffHeaders = getHeaderValuesCaseInsensitive(req.headers, "x-forwarded-for");
  if (xffHeaders.length > 0) {
    const chain = xffHeaders
      .join(",")
      .split(",")
      .map((part) => part.trim())
      .filter(Boolean);
    if (chain.length >= trustedProxyHops) {
      const clientIndex = chain.length - trustedProxyHops;
      const candidate = normalizeIpLiteral(chain[clientIndex]);
      if (candidate) return candidate;
    }
  }

  return normalizeIpLiteral(req.socket?.remoteAddress);
}

/**
 * Resolve coarse 2-letter ISO country code ONLY when BOTH:
 * 1. `trustedProxyHops > 0`, AND
 * 2. `trustCloudflareHeaders === true` (explicitly confirming Cloudflare sits at the trusted edge
 *    so internal non-Cloudflare proxies cannot accidentally trust spoofed `CF-IPCountry` headers).
 * Rejects duplicate/conflicting `CF-IPCountry` headers and Cloudflare sentinel values (`XX`, `T1`).
 */
export function resolveTrustedCountryApprox(
  req: IncomingIpRequestLike,
  trustedProxyHops: number,
  trustCloudflareHeaders = false,
): string | null {
  if (!Number.isInteger(trustedProxyHops) || trustedProxyHops <= 0 || !trustCloudflareHeaders) {
    return null;
  }

  const values = getHeaderValuesCaseInsensitive(req.headers, "cf-ipcountry")
    .map((v) => v.trim().toUpperCase())
    .filter(Boolean);
  if (values.length !== 1) return null;

  const raw = values[0]!;
  if (raw === "XX" || raw === "T1") return null;
  return ISO_COUNTRY_ALPHA2_RE.test(raw) ? raw : null;
}
